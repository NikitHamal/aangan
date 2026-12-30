package np.aangan.core

<<<<<<< HEAD
import kotlinx.coroutines.CancellationException
=======
import androidx.core.text.HtmlCompat
>>>>>>> origin/stitch/fix-deprecated-android-apis-jm0-985a53d5-f469-44c7-a5c1-262f6a03dd0c
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

/** Nepali and English, both ways: on the device with IndicTrans2, or through MyMemory when the reader allows the network. */
object Translate {
    class Limit : IOException("limit")
    private const val MAX_IN_FLIGHT = 4
    internal var endpoint = "https://api.mymemory.translated.net/get"
    internal var ask: suspend (String, Array<out Any>) -> Any = { name, args -> Tools.ask(name, *args) }
    private val known = ConcurrentHashMap<String, String>()
    private val limiter = Semaphore(MAX_IN_FLIGHT)

    internal fun clearCache() = known.clear()

    fun target(lang: String) = if (lang == "ne") "en" else "ne"
    fun tool(from: String) = "$from-${target(from)}"
    /** device, net, or null when the reader has to choose first. */
    fun way(from: String) = if (Tools.has(tool(from))) "device" else if (State.online) "net" else null

    private suspend fun online(text: String, from: String): String = withContext(Dispatchers.IO) {
        currentCoroutineContext().ensureActive()
        val c = URL("$endpoint?langpair=$from%7C${target(from)}&q=${URLEncoder.encode(text, "UTF-8")}").openConnection() as HttpURLConnection
        c.connectTimeout = 10000; c.readTimeout = 20000
        val code = c.responseCode
        if (code == 429) {
            runCatching { c.errorStream?.use { it.readBytes() } }
            throw Limit()
        }
        if (code != 200) {
            runCatching { c.errorStream?.use { it.readBytes() } }
            throw IOException("$code")
        }
        // Close the input stream cleanly without disconnect() so HttpURLConnection reuses keep-alive sockets.
        val body = c.inputStream.bufferedReader().use { it.readText() }
        val o = JSONObject(body)
        if (o.optInt("responseStatus") == 429) throw Limit()
        val s = o.optJSONObject("responseData")?.optString("translatedText").orEmpty()
        if (o.optInt("responseStatus") != 200 || s.isEmpty()) throw IOException("answer")
        decodeHtml(s)
    }
    internal fun decodeHtml(s: String): String = HtmlCompat.fromHtml(s, HtmlCompat.FROM_HTML_MODE_LEGACY).toString()
    // The service takes 500 bytes at a time
    internal fun fits(text: String): List<String> {
        val out = mutableListOf<String>()
        var line = ""
        for (w in text.split(' ')) { val more = if (line.isEmpty()) w else "$line $w"; if (more.toByteArray(Charsets.UTF_8).size > 480 && line.isNotEmpty()) { out += line; line = w } else line = more }
        return if (line.isEmpty()) out else out + line
    }

    private class Group(val key: String, count: Int) {
        val chunks = arrayOfNulls<String>(count)
        var left = count
        val slots = mutableListOf<Pair<Int, String>>()
    }
    private class ChunkJob(val group: Int, val chunk: Int, val text: String)
    private class ChunkDone(val group: Int, val chunk: Int, val text: String)

    /** Translates a paragraph, sentence by sentence. onPart gets what there is so far. */
    suspend fun paragraph(text: String, from: String, onPart: (String) -> Unit = {}): String {
        val by = way(from) ?: throw IOException("choose")
        val parts = ask("phrases", arrayOf(text)) as JSONArray

        // Offline IndicTrans2 remains strictly sequential because it shares local CPU and model state.
        if (by == "device") {
            val out = mutableListOf<String>()
            for (i in 0 until parts.length()) {
                val lead = parts.getJSONArray(i).getString(0)
                val s = ask("plain", arrayOf(parts.getJSONArray(i).getString(1), from)) as String
                if (s.isEmpty()) { out += lead; continue }
                val key = by + from + s
                if (!known.containsKey(key)) known[key] = ask("digits", arrayOf(Tools.translate(tool(from), s), target(from))) as String
                out += (ask("digits", arrayOf(lead, target(from))) as String) + known[key]
                onPart(out.joinToString(" "))
            }
            return out.joinToString(" ")
        }

        // Online path: pre-split sentences and 480-byte chunks, check cache, and dispatch through bounded concurrency.
        val total = parts.length()
        val done = arrayOfNulls<String>(total)
        val nonEmpty = BooleanArray(total)
        val groups = mutableListOf<Group>()
        val byKey = HashMap<String, Int>()
        val queue = ConcurrentLinkedQueue<ChunkJob>()
        var pending = 0

        for (i in 0 until total) {
            val lead = parts.getJSONArray(i).getString(0)
            val s = ask("plain", arrayOf(parts.getJSONArray(i).getString(1), from)) as String
            if (s.isEmpty()) { done[i] = lead; continue }
            nonEmpty[i] = true
            val leadDigits = ask("digits", arrayOf(lead, target(from))) as String
            val key = by + from + s
            val cached = known[key]
            if (cached != null) {
                done[i] = leadDigits + cached
                continue
            }
            val existing = byKey[key]
            if (existing != null) {
                groups[existing].slots += i to leadDigits
                continue
            }
            val pieces = fits(s)
            if (pieces.isEmpty()) {
                val translated = ask("digits", arrayOf("", target(from))) as String
                known[key] = translated
                done[i] = leadDigits + translated
                continue
            }
            val g = groups.size
            val grp = Group(key, pieces.size)
            grp.slots += i to leadDigits
            groups += grp
            byKey[key] = g
            pieces.forEachIndexed { c, piece ->
                queue.add(ChunkJob(g, c, piece))
                pending++
            }
        }

        var emitted = 0
        fun flush() {
            val start = emitted
            while (emitted < total && done[emitted] != null) emitted++
            if (emitted > start && (start until emitted).any { nonEmpty[it] }) {
                onPart((0 until emitted).joinToString(" ") { done[it] ?: "" })
            }
        }
        flush()

        if (pending > 0) {
            val stop = AtomicBoolean(false)
            val results = Channel<Result<ChunkDone>>(Channel.UNLIMITED)
            try {
                coroutineScope {
                    val workerCount = minOf(pending, MAX_IN_FLIGHT)
                    val workers = List(workerCount) {
                        launch(Dispatchers.IO) {
                            while (!stop.get() && isActive) {
                                val job = queue.poll() ?: break
                                try {
                                    limiter.withPermit {
                                        if (stop.get() || !isActive) return@withPermit
                                        val translated = online(job.text, from)
                                        results.send(Result.success(ChunkDone(job.group, job.chunk, translated)))
                                    }
                                } catch (e: CancellationException) {
                                    stop.set(true)
                                    throw e
                                } catch (e: Throwable) {
                                    stop.set(true)
                                    results.send(Result.failure(e))
                                    break
                                }
                            }
                        }
                    }

                    try {
                        var received = 0
                        while (received < pending) {
                            val r = results.receive()
                            val item = r.getOrElse { err ->
                                stop.set(true)
                                workers.forEach { it.cancel() }
                                throw err
                            }
                            received++
                            val grp = groups[item.group]
                            grp.chunks[item.chunk] = item.text
                            grp.left--
                            if (grp.left == 0) {
                                val raw = grp.chunks.joinToString(" ") { it ?: "" }
                                val translated = ask("digits", arrayOf(raw, target(from))) as String
                                known[grp.key] = translated
                                for ((slot, leadDigits) in grp.slots) done[slot] = leadDigits + translated
                                flush()
                            }
                        }
                    } finally {
                        stop.set(true)
                        workers.forEach { it.cancel() }
                    }
                }
            } finally {
                stop.set(true)
                results.close()
            }
        }

        return (0 until total).joinToString(" ") { done[it] ?: "" }
    }
}
