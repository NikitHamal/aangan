package np.aangan

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import np.aangan.core.State
import np.aangan.core.Tools
import np.aangan.core.Translate
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.ServerSocket
import java.net.URLDecoder
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TranslateTest {
    private var prevEndpoint = ""
    private var prevOnline = false
    private lateinit var prevAsk: suspend (String, Array<out Any>) -> Any

    private val leadRe = Regex("^\\(?\\s*(?:[क-ह]|[०-९0-9]{1,3}|[a-zA-Z]|[ivx]{1,4})\\s*[).।]\\s*")

    private fun testAsk(name: String, args: Array<out Any>): Any = when (name) {
        "phrases" -> {
            val text = args[0] as String
            val sents = text.split(Regex("(?<=[।?!])\\s+")).map { it.trim() }.filter { it.isNotEmpty() }
            org.json.JSONArray().apply {
                for (s in sents) {
                    val m = leadRe.find(s)
                    val lead = m?.value ?: ""
                    put(org.json.JSONArray().put(lead).put(s.substring(lead.length)))
                }
            }
        }
        "plain" -> args[0] as String
        "digits" -> {
            val s = args[0] as String
            val to = args[1] as String
            if (to == "ne") s.replace(Regex("\\d")) { "०१२३४५६७८९"[it.value[0] - '0'].toString() }
            else s.replace(Regex("[०-९]")) { (it.value[0].code - 0x966).toString() }
        }
        "fits" -> {
            val text = args[0] as String
            val out = org.json.JSONArray()
            var line = ""
            for (w in text.split(' ')) {
                val more = if (line.isEmpty()) w else "$line $w"
                if (more.toByteArray(Charsets.UTF_8).size > 480 && line.isNotEmpty()) { out.put(line); line = w }
                else line = more
            }
            if (line.isNotEmpty()) out.put(line)
            out
        }
        "onlineUrl" -> {
            val text = args[0] as String
            val from = args[1] as String
            val base = (args.getOrNull(2) as? String)?.ifEmpty { null } ?: "https://api.mymemory.translated.net/get"
            val to = if (from == "ne") "en" else "ne"
            "$base?langpair=$from%7C$to&q=${java.net.URLEncoder.encode(text, "UTF-8")}"
        }
        "onlineRead" -> {
            val status = (args[0] as Number).toInt()
            val body = args[1] as String
            if (status == 429) JSONObject().put("error", "limit")
            else {
                val o = runCatching { JSONObject(body) }.getOrNull()
                val code = o?.optInt("responseStatus", 0) ?: 0
                val text = o?.optJSONObject("responseData")?.optString("translatedText").orEmpty()
                when {
                    code == 429 -> JSONObject().put("error", "limit")
                    status != 200 || code != 200 || text.isEmpty() -> JSONObject().put("error", "net")
                    else -> JSONObject().put("text", text)
                }
            }
        }
        else -> error("unexpected ask: $name")
    }

    @Before
    fun setUp() {
        Tools.loadSaved()
        prevEndpoint = Translate.endpoint
        prevOnline = State.online
        prevAsk = Translate.ask
        Translate.ask = ::testAsk
        State.online = true
        Translate.clearCache()
    }

    @After
    fun tearDown() {
        Translate.endpoint = prevEndpoint
        Translate.ask = prevAsk
        State.online = prevOnline
        Translate.clearCache()
    }

    private class MockServer(
        private val handler: (seq: Int, q: String) -> Triple<Int, String, Long>
    ) : AutoCloseable {
        val server = ServerSocket(0)
        val url = "http://127.0.0.1:${server.localPort}/get"
        val stop = AtomicBoolean(false)
        val connections = AtomicInteger(0)
        val requests = AtomicInteger(0)
        val inFlight = AtomicInteger(0)
        val maxInFlight = AtomicInteger(0)

        init {
            thread(isDaemon = true) {
                while (!stop.get() && !server.isClosed) {
                    val sock = runCatching { server.accept() }.getOrNull() ?: break
                    connections.incrementAndGet()
                    thread(isDaemon = true) {
                        sock.use { s ->
                            s.soTimeout = 3000
                            val reader = BufferedReader(InputStreamReader(s.getInputStream()))
                            val out = s.getOutputStream()
                            while (!stop.get()) {
                                val line = runCatching { reader.readLine() }.getOrNull() ?: break
                                val path = line.split(' ').getOrNull(1) ?: "/"
                                var close = false
                                while (true) {
                                    val hdr = runCatching { reader.readLine() }.getOrNull()
                                    if (hdr.isNullOrEmpty()) break
                                    if (hdr.lowercase().startsWith("connection:") && "close" in hdr.lowercase()) close = true
                                }
                                val qs = path.substringAfter('?', "")
                                val q = qs.split('&').firstOrNull { it.startsWith("q=") }?.substringAfter("q=")?.let { URLDecoder.decode(it, "UTF-8") }.orEmpty()
                                val seq = requests.getAndIncrement()
                                val cur = inFlight.incrementAndGet()
                                maxInFlight.accumulateAndGet(cur, ::maxOf)
                                val (status, body, delayMs) = handler(seq, q)
                                if (delayMs > 0) Thread.sleep(delayMs)
                                inFlight.decrementAndGet()
                                val bodyBytes = body.toByteArray(Charsets.UTF_8)
                                val reason = if (status == 200) "OK" else if (status == 429) "Too Many Requests" else "Error"
                                val connHdr = if (close) "close" else "keep-alive"
                                val head = "HTTP/1.1 $status $reason\r\nContent-Type: application/json\r\nContent-Length: ${bodyBytes.size}\r\nConnection: $connHdr\r\n\r\n"
                                runCatching {
                                    out.write(head.toByteArray(Charsets.ISO_8859_1))
                                    out.write(bodyBytes)
                                    out.flush()
                                }.onFailure { break }
                                if (close) break
                            }
                        }
                    }
                }
            }
        }

        override fun close() {
            stop.set(true)
            runCatching { server.close() }
        }
    }

    private fun okJson(text: String) = JSONObject(mapOf("responseStatus" to 200, "responseData" to mapOf("translatedText" to text))).toString()

    @Test
    fun outOfOrderResponsesProduceOrderedTextAndMonotonicParts() = runBlocking {
        val delays = mapOf(
            "पहिलो वाक्य हो।" to 180L,
            "दोस्रो वाक्य हो।" to 120L,
            "तेस्रो वाक्य हो।" to 60L,
            "चौथो वाक्य हो।" to 10L,
        )
        val answers = mapOf(
            "पहिलो वाक्य हो।" to "First sentence.",
            "दोस्रो वाक्य हो।" to "Second sentence.",
            "तेस्रो वाक्य हो।" to "Third sentence.",
            "चौथो वाक्य हो।" to "Fourth sentence.",
        )
        MockServer { _, q -> Triple(200, okJson(answers[q] ?: q), delays[q] ?: 20L) }.use { srv ->
            Translate.endpoint = srv.url
            val parts = mutableListOf<String>()
            val result = Translate.paragraph(
                "१. पहिलो वाक्य हो। २. दोस्रो वाक्य हो। ३. तेस्रो वाक्य हो। ४. चौथो वाक्य हो।",
                "ne"
            ) { parts += it }

            assertEquals("1. First sentence. 2. Second sentence. 3. Third sentence. 4. Fourth sentence.", result)
            assertTrue("expected part callbacks", parts.isNotEmpty())
            assertEquals(result, parts.last())
            for (i in 1 until parts.size) {
                assertTrue("non-monotonic: ${parts[i - 1]} -> ${parts[i]}", parts[i].startsWith(parts[i - 1]) && parts[i].length > parts[i - 1].length)
            }
            assertTrue("first part must start with sentence 1: ${parts.first()}", parts.first().startsWith("1. First sentence."))
        }
    }

    @Test
    fun http429StopsQueuedChunksAndThrowsLimit() = runBlocking {
        MockServer { seq, q ->
            if (seq == 0) Triple(429, """{"responseStatus":429}""", 10L)
            else Triple(200, okJson("T:$q"), 80L)
        }.use { srv ->
            Translate.endpoint = srv.url
            val para = (1..12).joinToString(" ") { "वाक्य नम्बर $it यहाँ छ।" }
            var caught: Throwable? = null
            try {
                Translate.paragraph(para, "ne")
            } catch (e: Throwable) {
                caught = e
            }
            delay(150)
            assertTrue("expected Translate.Limit, got $caught", caught is Translate.Limit)
            assertTrue("queued chunks should stop on 429, got ${srv.requests.get()}", srv.requests.get() <= 4)
        }
    }

    @Test
    fun cancellingCoroutineMidParagraphStopsQueuedChunks() = runBlocking {
        MockServer { _, q -> Triple(200, okJson("T:$q"), 120L) }.use { srv ->
            Translate.endpoint = srv.url
            val para = (1..12).joinToString(" ") { "रद्द गर्ने वाक्य $it हो।" }
            val job = launch {
                try {
                    Translate.paragraph(para, "ne")
                } catch (_: CancellationException) {
                    // expected
                }
            }
            val deadline = System.currentTimeMillis() + 5000
            while (srv.requests.get() == 0 && System.currentTimeMillis() < deadline) delay(5)
            job.cancel()
            job.join()
            delay(250)
            assertTrue("queued chunks should stop on cancel, got ${srv.requests.get()}", srv.requests.get() <= 4)
        }
    }

    @Test
    fun benchmark12SentenceParagraphAndKeepAliveReuse() = runBlocking {
        val longA = "नेपालको हिमाल पहाड तराईमा पानी पर्छ".repeat(7) + "।"
        val longB = "विद्यार्थीहरूले किताब पढेर नयाँ कुरा सिक्छन्".repeat(6) + "।"
        assertTrue(longA.toByteArray(Charsets.UTF_8).size > 480)
        assertTrue(longB.toByteArray(Charsets.UTF_8).size > 480)
        val sents = (1..10).map { "यो परीक्षण वाक्य नम्बर $it हो।" }.toMutableList()
        sents.add(3, longA)
        sents.add(8, longB)
        val para = sents.joinToString(" ")

        val delayMs = 150L
        // Warm up Robolectric Html.fromHtml before timing the benchmark.
        @Suppress("DEPRECATION") android.text.Html.fromHtml("warmup").toString()
        MockServer { _, q ->
            assertTrue("chunk > 480 bytes", q.toByteArray(Charsets.UTF_8).size <= 480)
            Triple(200, okJson("EN[$q]"), delayMs)
        }.use { srv ->
            Translate.endpoint = srv.url
            val t0 = System.currentTimeMillis()
            val out = Translate.paragraph(para, "ne")
            val parallelMs = System.currentTimeMillis() - t0

            val totalReqs = srv.requests.get()
            val totalConns = srv.connections.get()
            val maxInf = srv.maxInFlight.get()
            val baselineMs = totalReqs * delayMs

            println("Android benchmark (12 sentences, $totalReqs chunks @ ${delayMs}ms): baseline_seq~${baselineMs}ms, patched=${parallelMs}ms, max_in_flight=$maxInf, tcp_conns=$totalConns")

            assertTrue("expected >12 chunks, got $totalReqs", totalReqs >= 14)
            assertTrue("concurrency exceeded 4: $maxInf", maxInf <= 4)
            assertTrue("expected parallel execution: $maxInf", maxInf >= 2)
            assertTrue("expected keep-alive reuse: $totalConns conns for $totalReqs reqs", totalConns < totalReqs)
            assertTrue("expected >=50% speedup: patched=${parallelMs}ms vs baseline=${baselineMs}ms", parallelMs * 2 <= baselineMs)
            assertTrue(out.isNotEmpty())
        }
    }
}
