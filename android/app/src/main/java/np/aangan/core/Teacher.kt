package np.aangan.core

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import np.aangan.ui.showFound
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.sqrt

/** One message of the conversation. who is me or teacher. */
class Message(val who: String, text: String, val photo: Boolean = false, board: Board? = null, error: String = "", /** Whether the chat it begins was a call. */ val spoken: Boolean = false) {
    var text by mutableStateOf(text)
    var error by mutableStateOf(error)
    var board by mutableStateOf(board)
    /** What was found on the internet, to choose from. */
    var found by mutableStateOf(emptyList<JSONObject>())
}
/** One of the chats so far, as the list shows it. */
class Chat(val id: Int, val title: String, val last: String, val spoken: Boolean)
class Line(val who: String, val text: String)
/** What a tool may do to the conversation it is used in. */
interface Hands {
    val live: Boolean
    suspend fun board(what: String, given: JSONObject): Any
    /** While our own voice speaks: Habre is silent, and does not hear it. */
    suspend fun <T> hold(work: suspend () -> T): T
    /** What the reader says, as samples of 16 kHz for our own ear, or why it cannot be heard. */
    suspend fun listen(): Any
    /** What the camera sees, or the photo that was sent last. */
    suspend fun picture(): Bitmap?
    suspend fun camera(on: Boolean): Boolean
    fun found(all: List<JSONObject>)
    fun end()
}

/**
 * Habre: the key, the conversation, the call and the written answers. All of it lives here and not in a screen, so a call goes on
 * while the reader looks around. core/js/teacher.js decides what is said and when; it runs in the native core.
 */
object Teacher {
    class Voice(val id: String, val label: String, val about: String)
    class Model(val id: String, val name: String, val label: String, val about: String)
    var voices = listOf<Voice>(); private set
    var models = listOf<Model>(); private set
    var liveModel = ""; private set
    /** Other addresses, for the tests. */
    var live: String? = null
    var chat: String? = null
    var offered by mutableStateOf(true); private set

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var app: Context
    private val folder by lazy { File(app.noBackupFilesDir, "teacher") }
    private var key by mutableStateOf("")
    private lateinit var about: JSONObject
    val thread = mutableStateListOf<Message>()
    // Every chat has its own thread. The open one is kept in thread.json, those before it in chats.json, newest first.
    private class Kept(val id: Int, val thread: List<Message>)
    private var past by mutableStateOf(emptyList<Kept>())
    private var here by mutableIntStateOf(1)
    var used by mutableStateOf(JSONObject()); private set
    var previewStatus by mutableStateOf("idle"); private set
    var previewVoiceId by mutableStateOf(""); private set
    var previewError by mutableStateOf(""); private set
    private val sampleCache = mutableMapOf<String, ShortArray>()
    private var previewJob: Job? = null
    private var previewSocket: WebSocket? = null
    private var previewRun: Talk? = null
    /** Says something to the reader, whatever is on the screen. */
    var say: (String) -> Unit = {}

    suspend fun load(context: Context) {
        app = context
        offered = JSONObject(context.assets.open("site.json").use { it.reader().readText() }).optBoolean("teacher")
        if (!offered) return
        about = own("about") as JSONObject
        voices = about.getJSONArray("voices").objects().map { Voice(it.getString("id"), it.getString("label"), it.getString("about")) }
        models = about.getJSONArray("models").objects().map { Model(it.getString("id"), it.getString("name"), it.getString("label"), it.getString("about")) }
        liveModel = about.getString("live")
        withContext(Dispatchers.IO) { listOf("key", "thread", "used", "chats").map(::read) }.let { (k, all, u, old) ->
            key = k?.optString("key").orEmpty()
            thread += messages(all); here = all?.optInt("id", 1) ?: 1
            past = old?.optJSONArray("chats")?.objects().orEmpty().map { Kept(it.getInt("id"), messages(it)) }
            used = u ?: JSONObject()
        }
        count()
    }
    private fun read(name: String) = runCatching { JSONObject(File(folder, "$name.json").readText()) }.getOrNull()
    /** One write after the other, so that the newest is the one that stays. */
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    private val writer = Dispatchers.IO.limitedParallelism(1)
    private fun write(name: String, what: JSONObject) { val text = what.toString(); scope.launch(writer) { synchronized(folder) { folder.mkdirs(); val half = File(folder, "$name.part"); half.writeText(text); half.renameTo(File(folder, "$name.json")) } } }
    private suspend fun own(name: String, vararg given: Any): Any = JSONTokener(Tools.own("talk", name, JSONArray(given.toList()).toString())).nextValue()
    private fun messages(o: JSONObject?) = o?.optJSONArray("all")?.objects().orEmpty().map { Message(it.getString("who"), it.optString("text"), it.optBoolean("photo"), it.optJSONObject("board")?.let { b -> Board(b) }, it.optString("error"), it.optBoolean("spoken")) }
    private fun saved(id: Int, all: List<Message>) = JSONObject().put("id", id).put("all", JSONArray(all.takeLast(120).map { m -> JSONObject().put("who", m.who).put("text", m.text).put("photo", m.photo).put("error", m.error).put("spoken", m.spoken).put("board", m.board?.raw) }))
    private fun keep() = write("thread", saved(here, thread))
    private fun keepPast() = write("chats", JSONObject().put("chats", JSONArray(past.map { saved(it.id, it.thread) })))

    fun titleOf(all: List<Message> = thread) = (all.find { it.who == "me" && it.text.isNotEmpty() } ?: all.find { it.text.isNotEmpty() })?.text?.replace("**", "")?.take(120) ?: t("teacher.name")
    private fun about(id: Int, all: List<Message>) = Chat(id, titleOf(all), all.lastOrNull { it.who == "teacher" && it.text.isNotEmpty() }?.text?.replace("**", "")?.replace(Regex("(?m)^\\s*[-*•]\\s+"), "")?.replace(Regex("\\s+"), " ")?.take(160).orEmpty(), all.firstOrNull()?.spoken == true)
    /** All chats, the open one first. */
    val chats get() = (if (thread.isEmpty()) emptyList() else listOf(about(here, thread))) + past.map { about(it.id, it.thread) }
    private fun swap(next: List<Message>, id: Int) {
        answer?.stop(); shown = ""
        past = ((if (thread.isEmpty()) emptyList() else listOf(Kept(here, thread.toList()))) + past).filter { it.id != id }.take(30)
        thread.clear(); thread += next; here = id
        keepPast(); keep()
    }
    /** Starts an empty chat. The one before it stays in the list. While a call goes on, its own chat stays open. */
    fun fresh() { if (call == null && thread.isNotEmpty()) swap(emptyList(), maxOf(here, past.maxOfOrNull { it.id } ?: 0) + 1) }
    fun openChat(id: Int) { val c = past.find { it.id == id }; if (call == null && c != null) swap(c.thread, id) }
    fun dropChat(id: Int) { if (id == here) clear() else { past = past.filter { it.id != id }; keepPast() } }

    val ready get() = key.isNotEmpty()
    fun forget() { stopPreview(); hangUp(); answer?.stop(); key = ""; sampleCache.clear(); File(folder, "key.json").delete() }
    fun clear() { shown = ""; answer?.stop(); thread.clear(); keep() }
    suspend fun count(add: JSONObject = JSONObject()) {
        used = own("count", used, System.currentTimeMillis(), add) as JSONObject
        if (add.length() > 0) write("used", used)
    }
    private fun spend(vararg add: Pair<String, Any>) { scope.launch { count(JSONObject().apply { add.forEach { put(it.first, it.second) } }) } }

    /** Asks Google whether the key works and keeps it if it does. Returns an empty text or what went wrong. */
    suspend fun saveKey(typed: String): String {
        val k = typed.filter { it in '!'..'~' }
        if (k.length < 20) return "key"
        val (code, text) = try { withContext(Dispatchers.IO) {
            val c = URL("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1").openConnection() as HttpURLConnection
            try { c.connectTimeout = 10000; c.readTimeout = 15000; c.setRequestProperty("x-goog-api-key", k); c.responseCode to (if (c.responseCode == 200) "" else c.errorStream?.reader()?.readText().orEmpty()) } finally { c.disconnect() }
        } } catch (_: IOException) { return "net" }
        if (code != 200) return (own("failure", JSONObject().put("http", code).put("message", text)) as JSONObject).getString("kind").replace("refused", "key")
        keepKey(k)
        return ""
    }
    fun keepKey(k: String) { key = k; write("key", JSONObject().put("key", k)) }

    /** The machine of a call or an answer: one step at a time, in the order in which things happened. */
    internal abstract class Talk(private val kind: String) {
        var n = 0
        var over = false
        abstract fun act(todo: JSONObject)
        abstract fun show(r: JSONObject)
        suspend fun begin(given: JSONObject) { n = own("begin", kind, given) as Int; step("start") }
        fun step(what: String, vararg given: Any) { scope.launch { take(own("talk", n, what, *given)) } }
        private fun take(r: Any) { if (r !is JSONObject || over) return; show(r); for (x in r.getJSONArray("do").objects()) act(x) }
    }
    private suspend fun settings() = JSONObject().put("app", State.app).put("now", Hand.now()).put("before", JSONArray(thread.takeLast(24).map { JSONObject().put("who", it.who).put("text", it.text) }))

    // The call
    class Call internal constructor() {
        val from = System.currentTimeMillis()
        var state by mutableStateOf("connecting"); internal set
        var lines by mutableStateOf(emptyList<Line>()); internal set
        var busy by mutableStateOf(""); internal set
        var muted by mutableStateOf(false); internal set
        val board = Board(wide = app.resources.displayMetrics.let { it.widthPixels / it.density }.let { if (it >= 900) it * .6f - 110 else it - 72 }.toInt())
        /** Whether the board is on the screen. */
        var open by mutableStateOf(false)
        var camera by mutableStateOf(0); internal set  // 0 off, 1 the back, 2 the front
        var glad by mutableStateOf(false); internal set
        internal var held = 0
        internal var sounding = false
        /** Our own ear, while it listens: it gets the pieces instead of Google. */
        @Volatile internal var ear: ((String) -> Unit)? = null
        /** Takes a full picture, while the camera is open. */
        var lens: (suspend () -> Bitmap?)? = null
        internal val work = SupervisorJob()
        internal var ready = false
        internal lateinit var sound: CallSound
        internal var socket: WebSocket? = null
        internal val talk = CallTalk(this)
        val mic get() = sound.mic
        val voice get() = sound.voice
        val bright get() = sound.bright
        fun seconds() = ((System.currentTimeMillis() - from) / 1000).toInt()
        internal val sends get() = ready && !muted && held == 0
        internal fun smile(ms: Long) { glad = true; scope.launch { delay(ms); glad = false } }
        /** A camera picture for the teacher, as base64 JPEG. */
        fun picture(b64: String) { if (ready) socket?.send(frame[0] + b64 + frame[1]) }
        internal val frame = about.getJSONArray("frame").strings()
        internal val piece = about.getJSONArray("sound").strings()
    }
    var call by mutableStateOf<Call?>(null); private set
    private val main = Handler(Looper.getMainLooper())

    internal class CallTalk(private val me: Call) {
        private var seen = 0L
        private var tick: Job? = null
        private var glad = false
        val run = object : Talk("call") {
            override fun show(r: JSONObject) {
                val v = r.getJSONObject("view")
                me.ready = r.getBoolean("ready"); me.state = v.getString("state")
                me.lines = v.getJSONArray("lines").objects().map { Line(it.getString("who"), it.getString("text")) }
                me.busy = v.getJSONArray("busy").let { if (it.length() > 0) it.getJSONObject(0).getString("name") else "" }
                val tokens = v.getLong("tokens")
                if (tokens > seen) { spend("model" to liveModel, "tokens" to tokens - seen); seen = tokens }
            }
            override fun act(todo: JSONObject) {
                when {
                    todo.has("open") -> {
                        lateinit var w: WebSocket
                        w = WebSocket("${live ?: about.getString("socket")}?key=${java.net.URLEncoder.encode(key, "UTF-8")}", { main.post { if (me.socket === w) step("opened") } }, { m -> main.post { if (me.socket === w) step("message", m) } }, { http, close, why -> main.post { if (me.socket === w) { me.socket = null; me.ready = false; step("closed", JSONObject().put("http", http).put("close", close).put("message", why)) } } })
                        me.socket = w
                    }
                    todo.has("close") -> { me.ready = false; me.socket?.close(); me.socket = null }
                    todo.has("send") -> me.socket?.send(todo.getString("send"))
                    todo.has("play") -> { if (!glad) { glad = true; me.smile(2200) }; me.sound.play(todo.getString("play")) }
                    todo.has("hush") -> me.sound.hush()
                    todo.has("tool") -> todo.getJSONObject("tool").let { x -> scope.launch(me.work) {
                        val r = Hand.act(x.getString("name"), x.getJSONObject("args"), hands)
                        if (x.getString("name") == "save_word") me.smile(1500)
                        if (call === me) step("done", x.getString("id"), r.result, r.image)
                    } }
                    todo.has("wake") -> scope.launch { delay(todo.getLong("wake")); if (call === me) step("woke") }
                    todo.has("over") -> finish(todo.getString("over"))
                }
            }
        }
        private val hands = object : Hands {
            override suspend fun board(what: String, given: JSONObject): Any { val said = me.board.change(what, given); me.open = true; return said }
            // The app's own voice speaks: the microphone waits, or the teacher would hear it
            override suspend fun <T> hold(work: suspend () -> T): T { me.held++; try { silence(); return work() } finally { me.held-- } }
            private suspend fun silence() { withTimeoutOrNull(20000) { while (me.sounding) delay(80) } }
            override val live = true
            override suspend fun listen(): Any {
                if (me.muted) return "The microphone is off. Ask the reader to turn it on."
                me.held++
                val parts = java.util.Collections.synchronizedList(mutableListOf<FloatArray>())
                try {
                    silence()
                    val done = CompletableDeferred<Unit>(); val ending = Ending(); var size = 0
                    me.ear = { b ->
                        val d = Base64.decode(b, Base64.DEFAULT)
                        val x = FloatArray(d.size / 2) { (d[2 * it + 1].toInt() shl 8 or (d[2 * it].toInt() and 255)) / 32768f }
                        parts += x; size += x.size
                        if (ending.over(sqrt(x.fold(0f) { s, v -> s + v * v } / x.size), x.size / 16000f) || size > 22 * 16000) done.complete(Unit)
                    }
                    withTimeoutOrNull(24000) { done.await() }
                } finally { me.ear = null; me.held-- }
                return withContext(Dispatchers.Default) { FloatArray(parts.sumOf { it.size }).also { all -> var at = 0; for (p in parts.toList()) { p.copyInto(all, at); at += p.size } } }
            }
            override suspend fun picture() = me.lens?.invoke()
            override suspend fun camera(on: Boolean): Boolean { Teacher.camera(if (on) 1 else 0); if (on) withTimeoutOrNull(4000) { while (me.lens == null && me.camera != 0) delay(60) }; return me.camera != 0 }
            override fun found(all: List<JSONObject>) = showFound(all)
            override fun end() { scope.launch { delay(900); while (call === me && me.state == "speaking") delay(300); if (call === me) hangUp() } }
        }
        suspend fun begin() {
            run.begin(settings().put("voice", State.voice).put("before", JSONArray(thread.takeLast(12).map { JSONObject().put("who", it.who).put("text", it.text) })))
            tick = scope.launch { while (true) { delay(1000); run.step("second", me.muted || me.held > 0) } }
        }
        private fun finish(why: String) {
            if (call !== me) return
            call = null; run.over = true; tick?.cancel(); me.work.cancel(); me.camera = 0; me.sound.close(); me.socket?.close()
            val s = me.seconds()
            spend("model" to liveModel, "seconds" to s, "requests" to 1, "full" to (why == "limit"))
            thread += me.lines.filter { it.text.isNotBlank() }.map { Message(it.who, it.text.trim(), spoken = true) }
            if (me.board.marks.isNotEmpty()) thread += Message("teacher", "", board = me.board)
            keep()
            say(if (why.isEmpty()) t("call.ended", "time" to clock(s)) else t("teacher.error.$why"))
        }
    }
    fun clock(s: Int) = "${number(s / 60)}:${if (s % 60 < 10) number(0) else ""}${number(s % 60)}"

    /** Receive-only voice preview with session-level in-memory cache; never requests microphone permission. */
    fun stopPreview() {
        previewJob?.cancel(); previewJob = null
        previewRun?.over = true; previewRun = null
        previewSocket?.close(); previewSocket = null
        previewStatus = "idle"; previewVoiceId = ""
    }
    fun clearPreviewError() { previewError = "" }
    fun previewVoice(voice: String = State.voice) {
        if (previewStatus != "idle" && previewVoiceId == voice) { stopPreview(); return }
        stopPreview()
        if (!ready) { previewError = "key"; return }
        val cacheKey = "$voice:${State.app}"
        fun playSamples(pcm: ShortArray) {
            previewStatus = "playing"; previewVoiceId = voice; previewError = ""
            previewJob = scope.launch {
                try { Sound.play(pcm, 24000) } finally { if (previewVoiceId == voice && previewStatus == "playing") { previewStatus = "idle"; previewVoiceId = "" } }
            }
        }
        sampleCache[cacheKey]?.let { playSamples(it); return }
        previewStatus = "loading"; previewVoiceId = voice; previewError = ""
        val parts = mutableListOf<ShortArray>()
        var total = 0
        var timeout: Job? = null
        val run = object : Talk("sample") {
            var tokens = 0L
            override fun show(r: JSONObject) { tokens = r.getJSONObject("view").optLong("tokens", tokens) }
            override fun act(todo: JSONObject) {
                when {
                    todo.has("open") -> {
                        lateinit var w: WebSocket
                        w = WebSocket("${live ?: about.getString("socket")}?key=${java.net.URLEncoder.encode(key, "UTF-8")}",
                            { main.post { if (previewSocket === w && !over) step("opened") } },
                            { m -> main.post { if (previewSocket === w && !over) step("message", m) } },
                            { http, close, why -> main.post { if (previewSocket === w && !over) { previewSocket = null; step("closed", JSONObject().put("http", http).put("close", close).put("message", why)) } } })
                        previewSocket = w
                    }
                    todo.has("close") -> { previewSocket?.close(); previewSocket = null }
                    todo.has("send") -> previewSocket?.send(todo.getString("send"))
                    todo.has("chunk") -> {
                        val raw = Base64.decode(todo.getString("chunk"), Base64.DEFAULT)
                        val count = raw.size / 2
                        if (count > 0) {
                            val pcm = ShortArray(count) { (raw[2 * it + 1].toInt() shl 8 or (raw[2 * it].toInt() and 255)).toShort() }
                            parts += pcm; total += count
                        }
                    }
                    todo.has("over") -> {
                        timeout?.cancel(); over = true; previewRun = null; previewSocket?.close(); previewSocket = null
                        val why = todo.getString("over")
                        if (tokens > 0) spend("model" to liveModel, "requests" to 1, "tokens" to tokens, "full" to (why == "limit"))
                        if (why.isNotEmpty()) { previewStatus = "idle"; previewVoiceId = ""; previewError = why; return }
                        if (total == 0) { previewStatus = "idle"; previewVoiceId = ""; previewError = "empty"; return }
                        val all = ShortArray(total); var at = 0; for (p in parts) { p.copyInto(all, at); at += p.size }
                        sampleCache[cacheKey] = all
                        playSamples(all)
                    }
                }
            }
        }
        previewRun = run
        previewJob = scope.launch {
            timeout = launch { delay(15000); if (previewRun === run && !run.over) { run.over = true; previewRun = null; previewSocket?.close(); previewSocket = null; previewStatus = "idle"; previewVoiceId = ""; previewError = "net" } }
            run.begin(JSONObject().put("voice", voice).put("app", State.app))
        }
    }

    /** Starts a call. The microphone must be allowed by now. */
    suspend fun startCall(): Boolean {
        if (call != null || !ready) return call != null
        stopPreview()
        answer?.stop()
        val me = Call()
        me.sound = CallSound(app, { b -> val ear = me.ear; if (ear != null) ear(b) else if (me.sends) me.socket?.send(me.piece[0] + b + me.piece[1]) }, { on -> me.sounding = on; if (call === me) me.talk.run.step("sounding", on) })
        if (!withContext(Dispatchers.IO) { me.sound.open() }) { say(t("call.nomic")); return false }
        call = me
        me.talk.begin()
        return true
    }
    fun hangUp() { call?.talk?.run?.step("end") }
    fun mute(on: Boolean) { call?.let { it.muted = on; it.sound.mute(on) } }
    fun write(text: String) { call?.talk?.run?.step("write", text) }
    /** Shows Habre the board as it is, and asks what he thinks of it if ask is set. */
    fun showBoard(ask: Boolean) {
        val me = call ?: return
        if (me.board.marks.isEmpty()) return
        scope.launch { val b64 = withContext(Dispatchers.Default) { Hand.jpeg(Chalk(app).photo(me.board, 1024), 1024) }; if (call === me) me.talk.run.step("seen", b64, ask) }
    }
    fun camera(which: Int) { call?.camera = which }

    /** The app is out of sight: nothing is heard or seen, and after a moment the call ends. */
    private var away: Job? = null
    fun hidden(on: Boolean) {
        away?.cancel()
        val me = call ?: return
        me.sound.mute(on || me.muted)
        // While they choose a file for him the call waits longer
        if (on) { me.camera = 0; away = scope.launch { delay(if (np.aangan.Ask.choosing) 180_000 else 20_000); hangUp(); say(t("call.left")) } }
    }

    // Written answers
    class Answer internal constructor(val reply: Message) {
        var state by mutableStateOf("thinking"); internal set
        var doing by mutableStateOf(""); internal set
        internal var stopper: () -> Unit = {}
        fun stop() = stopper()
    }
    var answer by mutableStateOf<Answer?>(null); private set
    /** The photo that was sent last, so that it can still be read a question later. */
    private var shown = ""

    fun ask(text: String, photo: String = "") {
        if (!ready || answer != null || call != null || text.isBlank() && photo.isEmpty()) return
        val mine = Message("me", text.trim().ifEmpty { t("teacher.photo.added") }, photo.isNotEmpty())
        val reply = Message("teacher", "")
        val me = Answer(reply)
        answer = me
        if (photo.isNotEmpty()) shown = photo
        val work = SupervisorJob()
        val hands = object : Hands {
            // One for the whole answer, also when he writes and draws at once
            private val slate = Board(wide = app.resources.displayMetrics.let { it.widthPixels / it.density - 96 }.coerceAtMost(560f).toInt())
            override suspend fun board(what: String, given: JSONObject): Any { val said = slate.change(what, given); if (slate.marks.isNotEmpty()) reply.board = slate; return said }
            override suspend fun <T> hold(work: suspend () -> T) = work()
            override val live = false
            override suspend fun listen(): Any = if (!np.aangan.Ask.allow(android.Manifest.permission.RECORD_AUDIO)) "The microphone is not allowed." else Sound.record(pause = true, most = 22, going = { answer === me }) { } ?: "The microphone is not allowed."
            override suspend fun picture() = shown.takeIf { it.isNotEmpty() }?.let { s -> withContext(Dispatchers.Default) { val d = Base64.decode(s, Base64.DEFAULT); BitmapFactory.decodeByteArray(d, 0, d.size) } }
            override suspend fun camera(on: Boolean) = false
            override fun found(all: List<JSONObject>) { reply.found = all.take(8) }
            override fun end() = Unit
        }
        var net: Job? = null
        val run = object : Talk("answer") {
            var tokens = 0L; var requests = 0
            override fun show(r: JSONObject) {
                val v = r.getJSONObject("view")
                reply.text = v.getString("text").trim(); me.state = v.getString("state"); me.doing = v.getJSONArray("used").strings().lastOrNull().orEmpty()
                tokens = v.getLong("tokens"); requests = v.getInt("requests")
            }
            override fun act(todo: JSONObject) {
                when {
                    todo.has("fetch") -> todo.getJSONObject("fetch").let { f -> net = scope.launch { send(this@launch, f.getString("url"), f.getString("body")) } }
                    todo.has("tool") -> todo.getJSONObject("tool").let { x -> scope.launch(work) { val r = Hand.act(x.getString("name"), x.getJSONObject("args"), hands); if (answer === me) step("done", x.getString("id"), r.result, r.image) } }
                    todo.has("over") -> {
                        val why = todo.getString("over")
                        over = true; answer = null; net?.cancel(); work.cancel()
                        spend("model" to State.model, "requests" to requests, "tokens" to tokens, "full" to (why == "limit"))
                        reply.error = why
                        if (reply.text.isEmpty() && why.isEmpty() && reply.board == null && reply.found.isEmpty()) thread -= reply
                        keep()
                    }
                }
            }
            private suspend fun send(within: CoroutineScope, url: String, body: String) {
                var c: HttpURLConnection? = null
                // Reading blocks, so stopping closes the connection from outside
                val stop = within.launch { try { kotlinx.coroutines.awaitCancellation() } finally { val open = c; if (open != null) kotlin.concurrent.thread { open.disconnect() } } }
                try {
                    withContext(Dispatchers.IO) {
                        val h = (URL(chat ?: url).openConnection() as HttpURLConnection).also { c = it }
                        h.connectTimeout = 10000; h.readTimeout = 60000; h.requestMethod = "POST"; h.doOutput = true
                        h.setRequestProperty("Content-Type", "application/json"); h.setRequestProperty("x-goog-api-key", key)
                        val bytes = body.toByteArray()
                        h.setFixedLengthStreamingMode(bytes.size); h.outputStream.use { it.write(bytes) }
                        val code = h.responseCode
                        if (code != 200) { val why = h.errorStream?.reader()?.readText().orEmpty(); withContext(Dispatchers.Main) { step("failed", JSONObject().put("http", code).put("message", why)) } }
                        else { h.inputStream.bufferedReader().useLines { all -> for (l in all) if (l.startsWith("data:")) withContext(Dispatchers.Main) { step("line", l) } }; withContext(Dispatchers.Main) { step("ended") } }
                    }
                } catch (_: IOException) { if (answer === me) step("failed", JSONObject().put("message", "")) } finally { stop.cancel() }
            }
        }
        me.stopper = { if (run.n > 0) run.step("stop") }
        scope.launch {
            val given = settings().put("model", State.model).put("ask", mine.text).put("image", photo)
            thread += mine; thread += reply; keep()
            run.begin(given)
        }
    }
    /** The face Habre makes now. */
    val mood: String get() {
        val c = call
        val a = answer
        return if (c != null) (if (c.glad) "happy" else if (c.muted && c.state == "listening") "muted" else c.state) else a?.state ?: "idle"
    }
}
