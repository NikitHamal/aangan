package np.aangan.core

import android.content.Context
import android.os.Process
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExecutorCoroutineDispatcher
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

internal object Native {
    init { System.loadLibrary("aangan") }
    @JvmStatic external fun open(kind: Int, dir: ByteArray): Long
    @JvmStatic external fun close(h: Long)
    @JvmStatic external fun error(h: Long): ByteArray?
    @JvmStatic external fun say(h: Long, text: ByteArray, lang: ByteArray, rate: Float): ShortArray?
    @JvmStatic external fun marks(h: Long): IntArray
    @JvmStatic external fun follow(h: Long, pcm: FloatArray, expected: ByteArray): ByteArray?
    @JvmStatic external fun heardText(h: Long): ByteArray?
    @JvmStatic external fun readPage(h: Long, argb: IntArray, w: Int, height: Int): ByteArray?
    @JvmStatic external fun convert(h: Long, text: ByteArray): ByteArray?
    @JvmStatic external fun choices(h: Long, word: ByteArray): ByteArray?
}

class Speech(val pcm: ShortArray, val marks: IntArray)
class Heard(val words: IntArray, val text: String)
class PrintLine(val text: String, val x: Float, val y: Float, val w: Float, val h: Float)

/** The four on-device models. Each downloads when asked for, runs on its own thread and leaves memory when it rests. */
object Tools {
    class Part(val name: String, val parts: List<String>, val size: Long, val sha256: String)
    class Tool(val id: String, val credit: String, val link: String, val files: List<Part>, val size: Long)

    private val order = listOf("voice", "ear", "eye", "keys")
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var known: List<Tool>? = null
    private val jobs = HashMap<String, Deferred<Unit>>()
    val here = mutableStateMapOf<String, Boolean>()
    val coming = mutableStateMapOf<String, Float>()

    private class Running(val thread: ExecutorCoroutineDispatcher) { var handle = 0L }
    private val running = HashMap<String, Running>()

    private fun folder(id: String) = File(Net.files, "tool/$id")

    private fun read(text: String) = JSONObject(text).getJSONArray("tools").objects().map { o ->
        Tool(o.getString("id"), o.getString("credit"), o.getString("link"), o.getJSONArray("files").objects().map { Part(it.getString("name"), it.strings("parts"), it.getLong("size"), it.getString("sha256")) }, o.getLong("size"))
    }.also { known = it }

    private fun complete(tool: Tool) = tool.files.all { File(folder(tool.id), it.name).length() == it.size && File(folder(tool.id), it.name + ".ok").let { ok -> ok.exists() && ok.readText() == it.sha256 } }

    fun loadSaved() {
        val f = File(Net.files, "models.json")
        if (f.exists()) runCatching { for (tool in read(f.readText())) here[tool.id] = complete(tool) }
    }

    suspend fun list(): List<Tool> = known ?: Net.text("models/models.json").let { text ->
        withContext(Dispatchers.IO) { File(Net.files, "models.json").writeText(text) }
        read(text)
    }

    fun has(id: String) = here[id] == true

    suspend fun get(id: String) {
        val tool = list().first { it.id == id }
        jobs.getOrPut(id) {
            scope.async {
                try {
                    coming[id] = 0f
                    var before = 0L
                    var shown = 0f
                    for (f in tool.files) {
                        val to = File(folder(id), f.name)
                        val ok = File(to.path + ".ok")
                        if (!(ok.exists() && ok.readText() == f.sha256 && to.length() == f.size)) {
                            val start = before
                            Net.download(f.parts.map { "models/$it" }, f.size, f.sha256, to) { n -> val p = (start + n).toFloat() / tool.size; if (p - shown > .005f) { shown = p; scope.launch { if (id in coming) coming[id] = p } } }
                            ok.writeText(f.sha256)
                        }
                        before += f.size
                    }
                    here[id] = true
                } finally { coming.remove(id); jobs.remove(id) }
            }
        }.await()
    }

    fun remove(id: String) {
        here[id] = false
        close(id)
        scope.launch(Dispatchers.IO) { folder(id).deleteRecursively() }
    }

    private fun close(id: String) {
        val r = running.remove(id) ?: return
        scope.launch(r.thread) { if (r.handle != 0L) Native.close(r.handle); r.handle = 0 }.invokeOnCompletion { r.thread.close() }
    }
    /** Called when the app is hidden or memory is short. A tool opens again in well under a second. */
    fun rest() = running.keys.toList().forEach(::close)

    private suspend fun <T> use(id: String, f: (Long) -> T): T {
        val r = running.getOrPut(id) { Running(Executors.newSingleThreadExecutor { task -> Thread({ Process.setThreadPriority(Process.THREAD_PRIORITY_DEFAULT); task.run() }, id) }.asCoroutineDispatcher()) }
        return withContext(r.thread) {
            if (r.handle == 0L) r.handle = Native.open(order.indexOf(id), folder(id).path.toByteArray())
            f(r.handle)
        }
    }
    private fun <T : Any> T?.orFail(h: Long): T = this ?: throw IllegalStateException(Native.error(h)?.let { String(it) } ?: "tool")

    fun warm(id: String) { if (has(id)) scope.launch { runCatching { use(id) {} } } }
    suspend fun say(text: String, lang: String, rate: Float = 1f) = use("voice") { h -> Speech(Native.say(h, text.toByteArray(), lang.toByteArray(), rate).orFail(h), Native.marks(h)) }
    suspend fun follow(wave: FloatArray, expected: String) = use("ear") { h -> Heard(Native.follow(h, wave, expected.toByteArray()).orFail(h).let { b -> IntArray(b.size) { b[it].toInt() and 255 } }, Native.heardText(h)?.let { String(it) } ?: "") }
    suspend fun readPage(argb: IntArray, w: Int, h: Int) = use("eye") { at ->
        JSONArray(String(Native.readPage(at, argb, w, h).orFail(at))).objects().map { o -> val b = o.getJSONArray("b"); PrintLine(o.getString("t"), b.getDouble(0).toFloat() / w, b.getDouble(1).toFloat() / h, b.getDouble(2).toFloat() / w, b.getDouble(3).toFloat() / h) }
    }
    suspend fun convert(text: String) = use("keys") { h -> String(Native.convert(h, text.toByteArray()).orFail(h)) }
    suspend fun choices(word: String) = use("keys") { h -> JSONArray(String(Native.choices(h, word.toByteArray()).orFail(h))).let { a -> List(a.length()) { a.getString(it) } } }
}
