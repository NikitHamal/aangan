package np.aangan.core

import android.graphics.Bitmap
import android.os.Process
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExecutorCoroutineDispatcher
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.util.concurrent.Executors

fun JSONObject.strings(key: String): List<String> = optJSONArray(key)?.strings() ?: emptyList()
fun JSONArray.strings(): List<String> = List(length()) { getString(it) }
fun JSONArray.objects(): List<JSONObject> = List(length()) { getJSONObject(it) }

internal object Native {
    init { System.loadLibrary("aangan") }
    @JvmStatic external fun open(kind: Int, dir: ByteArray): Long
    @JvmStatic external fun close(h: Long)
    @JvmStatic external fun error(h: Long): ByteArray?
    @JvmStatic external fun say(h: Long, text: ByteArray, lang: ByteArray, rate: Float): ShortArray?
    @JvmStatic external fun marks(h: Long): IntArray
    @JvmStatic external fun follow(h: Long, pcm: FloatArray, expected: ByteArray): ByteArray?
    @JvmStatic external fun heardText(h: Long): ByteArray?
    @JvmStatic external fun readPage(h: Long, page: Bitmap): ByteArray?
    @JvmStatic external fun progress(): Long
    @JvmStatic external fun paperCorners(picture: Bitmap): FloatArray?
    @JvmStatic external fun paperSize(w: Int, h: Int, corners: FloatArray?, most: Int): IntArray
    @JvmStatic external fun paperFlatten(from: Bitmap, corners: FloatArray?, to: Bitmap)
    @JvmStatic external fun translate(h: Long, text: ByteArray): ByteArray?
    @JvmStatic external fun ask(h: Long, name: ByteArray, given: ByteArray): ByteArray?
    @JvmStatic external fun convert(h: Long, text: ByteArray): ByteArray?
    @JvmStatic external fun choices(h: Long, word: ByteArray): ByteArray?
}

class Speech(val pcm: ShortArray, val marks: IntArray)
class Heard(val words: IntArray, val text: String)

/** The engines that work on the device. Each downloads when asked for, runs on its own thread and leaves memory when it rests. */
object Tools {
    class Part(val name: String, val parts: List<String>, /** where it downloads from */ val urls: List<String>, val bundled: Boolean, val size: Long, val sha256: String)
    class Tool(val id: String, val credit: String, val link: String, val files: List<Part>) { /** bytes to download */ val size = files.filter { !it.bundled }.sumOf { it.size } }

    private fun kind(id: String) = when (id) { "voice", "voice-hq" -> 0; "ear" -> 1; "eye" -> 2; "keys" -> 3; "ne-en", "en-ne" -> 4; else -> 5 }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var known: List<Tool>? = null
    private val jobs = HashMap<String, Deferred<Unit>>()
    val here = mutableStateMapOf<String, Boolean>()
    val coming = mutableStateMapOf<String, Float>()

    private class Running(val thread: ExecutorCoroutineDispatcher) { var handle = 0L }
    private val running = HashMap<String, Running>()

    private fun folder(id: String) = File(Net.files, "tool/$id")

    private fun read(text: String) = JSONObject(text).getJSONArray("tools").objects().map { o ->
        Tool(o.getString("id"), o.getString("credit"), o.getString("link"), o.getJSONArray("files").objects().filter { it.optString("for") != "web" }.map { Part(it.getString("name"), it.strings("parts"), it.strings("urls"), it.optBoolean("bundled"), it.getLong("size"), it.getString("sha256")) })
    }

    /** The translator rewrites weights.bin as fast.bin when it is first opened, and then deletes it. */
    private fun complete(id: String, f: Part): Boolean {
        val at = File(folder(id), f.name)
        val ok = File(at.path + ".ok")
        return ok.exists() && ok.readText() == f.sha256 && (at.length() == f.size || f.name == "weights.bin" && File(folder(id), "fast.bin").exists())
    }
    private fun complete(tool: Tool) = tool.files.all { complete(tool.id, it) }

    fun loadSaved() {
        for (tool in list()) {
            // What is wholly inside the app is put in its place at once: there is nothing to ask the reader
            if (tool.size == 0L) for (f in tool.files) if (!complete(tool.id, f)) runCatching { unpack(tool.id, f) }
            here[tool.id] = complete(tool)
        }
    }

    fun list(): List<Tool> = known ?: read(Net.asset("models.json").use { it.reader().readText() }).also { known = it }

    private fun unpack(id: String, f: Part) {
        val to = File(folder(id), f.name)
        to.parentFile!!.mkdirs()
        val bundleDir = if (id == "voice-hq") "voice" else id
        Net.asset("bundle/$bundleDir/${f.name}").use { from -> to.outputStream().use { from.copyTo(it) } }
        if (to.length() != f.size) throw DownloadError("file")
        File(to.path + ".ok").writeText(f.sha256)
    }

    fun has(id: String) = here[id] == true
    fun activeVoice(): String {
        val pref = if (State.voiceModel == "voice-hq") "voice-hq" else "voice"
        val alt = if (pref == "voice-hq") "voice" else "voice-hq"
        return when {
            has(pref) -> pref
            has(alt) -> alt
            else -> pref
        }
    }

    /** Whether it can be had at all: the translators have no public address yet. */
    fun offered(id: String) = has(id) || Net.mirror.isNotEmpty() || list().first { it.id == id }.files.all { it.bundled || it.urls.isNotEmpty() }

    suspend fun get(id: String, gate: suspend () -> Unit = {}, onPart: (Float) -> Unit = {}) {
        val tool = list().first { it.id == id }
        jobs.getOrPut(id) {
            scope.async {
                try {
                    coming[id] = 0f
                    var before = 0L
                    var shown = 0f
                    for (f in tool.files) {
                        if (!complete(id, f)) {
                            val to = File(folder(id), f.name)
                            val start = before
                            File(folder(id), "fast.bin").delete()
                            if (f.bundled) withContext(Dispatchers.IO) { unpack(id, f) } else {
                                val at = if (Net.mirror.isEmpty()) f.urls else f.parts.map { "${Net.mirror}models/$it" }
                                Net.download(at, f.size, f.sha256, to, gate) { n -> val p = (start + n).toFloat() / tool.size; if (p - shown > .005f) { shown = p; scope.launch { if (id in coming) { coming[id] = p; onPart(p) } } } }
                                File(to.path + ".ok").writeText(f.sha256)
                            }
                        }
                        if (!f.bundled) before += f.size
                    }
                    here[id] = true
                } finally { coming.remove(id); jobs.remove(id) }
            }
        }.await()
    }

    fun remove(id: String) {
        here[id] = false
        close(if (id == "dict") "mind" else id)
        scope.launch(Dispatchers.IO) { folder(id).deleteRecursively() }
    }

    private fun close(id: String) {
        val r = running.remove(id) ?: return
        if (id == "mind") book = false
        scope.launch(r.thread) { if (r.handle != 0L) Native.close(r.handle); r.handle = 0 }.invokeOnCompletion { r.thread.close() }
    }
    /** Called when the app is hidden or memory is short. A tool opens again in well under a second. */
    fun rest() { if (Jobs.active.isEmpty()) running.keys.filter { it != "talk" }.forEach(::close) }

    private suspend fun <T> use(id: String, f: (Long) -> T): T {
        val r = running.getOrPut(id) { Running(Executors.newSingleThreadExecutor { task -> Thread({ Process.setThreadPriority(if (id == "talk") Process.THREAD_PRIORITY_DISPLAY else Process.THREAD_PRIORITY_DEFAULT); task.run() }, id) }.asCoroutineDispatcher()) }
        return withContext(r.thread) {
            if (r.handle == 0L) r.handle = Native.open(kind(id), folder(if (kind(id) == 5) "dict" else id).path.toByteArray())
            f(r.handle)
        }
    }
    private fun <T : Any> T?.orFail(h: Long): T = this ?: throw IllegalStateException(Native.error(h)?.let { String(it) } ?: "tool")

    fun warm(id: String) { if (has(id)) scope.launch { runCatching { use(id) {} } } }
    suspend fun say(text: String, lang: String, rate: Float = 1f) = use(activeVoice()) { h -> Speech(Native.say(h, text.toByteArray(), lang.toByteArray(), rate).orFail(h), Native.marks(h)) }
    suspend fun follow(wave: FloatArray, expected: String) = use("ear") { h -> Heard(Native.follow(h, wave, expected.toByteArray()).orFail(h).let { b -> IntArray(b.size) { b[it].toInt() and 255 } }, Native.heardText(h)?.let { String(it) } ?: "") }
    /** Speech to text. */
    suspend fun dictate(wave: FloatArray) = follow(wave, "").text
    /** The lines of a page as the scripts take them: text, how sure, and place. onLine hears how far it has come. */
    suspend fun readPage(page: Bitmap, onLine: (Int, Int) -> Unit): JSONArray {
        val watch = scope.launch { delay(120); while (true) { val n = Native.progress(); if (n and 0xffffffff > 0) onLine((n shr 32).toInt(), n.toInt()); delay(90) } }
        try { return use("eye") { h -> JSONArray(String(Native.readPage(h, page).orFail(h))) } } finally { watch.cancel() }
    }
    suspend fun translate(id: String, sentence: String) = use(id) { h -> String(Native.translate(h, sentence.toByteArray()).orFail(h)) }
    /** Asks the scripts that all three apps share: core/js/mind.js. */
    suspend fun ask(name: String, vararg given: Any): Any = use("mind") { h ->
        if (name == "look" || name == "find") if (!book) { Native.ask(h, "open".toByteArray(), "[]".toByteArray()).orFail(h); book = true }
        JSONTokener(String(Native.ask(h, name.toByteArray(), JSONArray(given.toList()).toString().toByteArray()).orFail(h))).nextValue()
    }
    /** The same scripts once more, so that a call never waits for a dictionary: "talk" keeps calls and answers, "face" draws the teacher. */
    suspend fun own(id: String, name: String, given: String): String = use(id) { h -> String(Native.ask(h, name.toByteArray(), given.toByteArray()).orFail(h)) }
    @Volatile private var book = false
    suspend fun convert(text: String) = use("keys") { h -> String(Native.convert(h, text.toByteArray()).orFail(h)) }
    suspend fun choices(word: String) = use("keys") { h -> JSONArray(String(Native.choices(h, word.toByteArray()).orFail(h))).let { a -> List(a.length()) { a.getString(it) } } }
}
