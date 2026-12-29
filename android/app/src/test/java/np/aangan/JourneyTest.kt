package np.aangan

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import np.aangan.core.*
import np.aangan.ui.Overlay
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Walks through the app against the real files of the site, with the real engines built for this computer (see CONTRIBUTING.md). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JourneyTest {
    @get:Rule(order = 0) val site = object : org.junit.rules.ExternalResource() {
        override fun before() { Net.mirror = "http://127.0.0.1:${server.localPort}/"; State.ready = false; State.app = "en"; State.both = false; Overlay.note = null; Overlay.clear(); Nav.stack.clear(); Tools.loadSaved(); Words.load() }
        override fun after() { Nav.stack.clear(); Tools.rest() }
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    companion object {
        private lateinit var server: ServerSocket
        @BeforeClass @JvmStatic fun serve() {
            val web = File(System.getProperty("root")!!, "web")
            server = ServerSocket(0)
            thread(isDaemon = true) { while (!server.isClosed) { val s = runCatching { server.accept() }.getOrNull() ?: break; thread(isDaemon = true) { s.use {
                val i = it.getInputStream().bufferedReader(); val path = i.readLine()?.split(' ')?.getOrNull(1)?.substringBefore('?') ?: return@use
                while (!i.readLine().isNullOrEmpty()) Unit
                val o = it.getOutputStream()
                val body = if (path == "/front") (0..13).joinToString("") { n -> "<a href=\"/story?$n\">A headline that is long enough $n</a>" }.toByteArray() else if (path == "/story") ("<title>Site</title><nav><p>Home and other things that nobody wants to read here at all</p></nav><article><h1>Snow</h1>" + "<p>Snow melts in spring, and the water fills the rivers of the hills.</p>".repeat(2) + "</article>").toByteArray() else File(web, path.trim('/')).takeIf(File::isFile)?.readBytes()
                if (body != null) { o.write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray()); o.write(body) } else o.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                o.flush()
            } } } }
        }
        @AfterClass @JvmStatic fun stop() = server.close()
    }

    private fun wait(why: String, ms: Long = 20000, ok: () -> Boolean) = try { rule.waitUntil(why, ms) { org.robolectric.shadows.ShadowLooper.idleMainLooper(20, java.util.concurrent.TimeUnit.MILLISECONDS); ok() } } catch (e: ComposeTimeoutException) { println("DBG $why: ${Teacher.call?.state} ${Teacher.call?.lines?.map { it.text }} ${Overlay.note} ${Nav.stack.toList()}"); throw e }
    private fun there(text: String, part: Boolean = false) = rule.onAllNodesWithText(text, part).fetchSemanticsNodes().isNotEmpty()
    private fun tap(text: String) { wait("text $text") { there(text) }; val n = rule.onAllNodesWithText(text); n[n.fetchSemanticsNodes().lastIndex].performSemanticsAction(SemanticsActions.OnClick); rule.waitForIdle() }
    private fun press(name: String) { rule.onAllNodesWithContentDescription(name)[0].performSemanticsAction(SemanticsActions.OnClick); rule.waitForIdle() }
    private fun shot(name: String) {
        val to = System.getProperty("shots").orEmpty().ifEmpty { return }; if (name.startsWith("-")) return
        repeat(4) { rule.waitForIdle(); org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(120) }
        val v = rule.activity.window.decorView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b))
        File(to).mkdirs(); File(to, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** Every screen, with the small downloads, on one shape of device. */
    private fun journey(tag: String) {
        shot("$tag-1-hello"); tap(t("hello.start")); shot("$tag-2-two"); tap(t("next")); shot("$tag-3-first"); tap(t("four.sample"))
        wait("the sample page") { Nav.now is Route.Read && there("घामले तताएपछि", true) }; shot("$tag-4-read")
        press(t("page.menu")); shot("$tag-5-more"); assertTrue(there(t("page.rename"))); rule.runOnUiThread { Overlay.clear() }
        press(t("page.note").let { _ -> t("close") }); wait("home") { Nav.now == Route.Pages }; shot("$tag-6-pages")
        tap(t("bring.text")); rule.onNode(hasSetTextAction()).performTextInput("घरमा पानी छ ।\nबिरालो सुत्यो।"); shot("$tag-7-write"); tap(t("bring.read"))
        wait("the text") { Nav.now is Route.Read && there("बिरालो सुत्यो।") }
        rule.onAllNodesWithText("घरमा पानी", true)[1].performTouchInput { click(Offset(20f, height / 2f)) }
        wait("the word") { Overlay.sheet != null }  // the dictionary came inside the app
        wait("the meaning") { there("house", true) || there("home", true) }; tap(t("word.save")); shot("$tag-8-word"); assertTrue(Words.has("घर"))
        rule.runOnUiThread { Nav.go(Route.Words) }; wait("my words") { there("घर") }; shot("$tag-9-words")
        rule.onNode(hasSetTextAction()).performTextInput("water"); wait("results") { there("पानी") }; shot("$tag-10-search")
        rule.runOnUiThread { Nav.go(Route.Practise) }; tap(t("words.show")); shot("$tag-11-practise"); tap(t("words.yes")); wait("the end") { there(t("words.over")) }; assertTrue(Words.due().isEmpty())
        rule.runOnUiThread { Nav.go(Route.Settings) }; wait("the tools") { there(t("tool.voice")) }; shot("$tag-12-settings")
        rule.runOnUiThread { Words.remove("घर"); Tools.remove("dict") }; for (d in Docs.list) runBlocking { Docs.remove(d) }
    }

    @Test fun phone() = journey("phone")
    @Test @Config(sdk = [34], qualifiers = "w1280dp-h800dp-land-notnight-mdpi") fun tablet() = journey("wide")
    @Test @Config(sdk = [34], qualifiers = "w340dp-h600dp-night-xhdpi") fun smallDark() = journey("small")
    /** Android 5, where Robolectric cannot draw, so without pictures. */
    @Test @Config(sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY) fun old() {
        tap(t("hello.start")); tap(t("next")); tap(t("four.own")); wait("home") { Nav.now == Route.Pages }
        rule.runOnUiThread { Nav.go(Route.Words) }; rule.waitForIdle(); rule.runOnUiThread { Nav.go(Route.Settings) }; wait("the tools") { there(t("tool.voice")) }
    }

    /** Habre: the key, a chat with the board, a call that uses the app, and the count. Google is played by tests/gemini.cjs. */
    @Test fun teacher() = teaching("phone")
    @Test @Config(sdk = [34], qualifiers = "w1280dp-h800dp-land-night-mdpi") fun teacherWide() = teaching("wide")
    private val said = ArrayDeque<Byte>()
    private fun teaching(tag: String) {
        val google = ProcessBuilder("node", File(System.getProperty("root")!!, "tests/gemini.cjs").path, "0").redirectError(ProcessBuilder.Redirect.INHERIT).start()
        val hears = google.inputStream.bufferedReader(); val tells = google.outputStream.bufferedWriter()
        fun tell(vararg x: Any) { tells.write(org.json.JSONArray(x.toList()).toString() + "\n"); tells.flush() }
        fun seen(): org.json.JSONObject { tell("seen"); return org.json.JSONObject(hears.readLine()) }
        fun obj(vararg x: Pair<String, Any>) = org.json.JSONObject(x.toMap())
        try {
            org.json.JSONObject(hears.readLine()).let { Teacher.live = it.getString("live"); Teacher.chat = it.getString("chat") }
            // A microphone at the pace of a real one, or its sound would pile up on the way. What is put into it is what the reader says.
            org.robolectric.shadows.ShadowAudioRecord.setSourceProvider { object : org.robolectric.shadows.ShadowAudioRecord.AudioRecordSource {
                override fun readInByteArray(to: ByteArray, at: Int, size: Int, wait: Boolean): Int { Thread.sleep(size / 64L); to.fill(0, at, at + size); synchronized(said) { repeat(minOf(size, said.size)) { to[at + it] = said.removeFirst() } }; return size }
            } }
            org.robolectric.Shadows.shadowOf(rule.activity.application).grantPermissions(android.Manifest.permission.RECORD_AUDIO)
            rule.runOnUiThread { State.ready = true; Teacher.forget(); Teacher.clear(); Nav.go(Route.Pages); Nav.go(Route.Teacher) }
            wait("the start") { there(t("teacher.setup")) }; shot("$tag-20-meet"); tap(t("teacher.setup.start")); shot("$tag-21-key")
            rule.runOnUiThread { Overlay.clear(); Teacher.keepKey("AIza-not-a-key-0000000000") }; wait("hello") { there(t("teacher.hello")) }; shot("$tag-22-hello")
            rule.onNode(hasSetTextAction()).performTextInput("How do I solve this?"); press(t("teacher.send"))
            wait("the answer") { Teacher.answer == null && there("as vapour", true) }; assertEquals("x² + 3x = 10", Teacher.thread[1].board!!.title); shot("$tag-23-chat")
            val asked = seen().getJSONArray("chats"); assertEquals(2, asked.length()); assertTrue("c2ln" in asked.getString(1))
            tap(t("teacher.call")); wait("the call") { Nav.now == Route.Call && Teacher.call!!.state == "thinking" }
            tell("hear", "How does rain form?"); tell("speak", "Good question. Rain begins as water that the sun warms.", 1); wait("the words") { there("Good question", true) }; shot("$tag-24-call")
            tell("use", "board", obj("title" to "Rain", "lines" to "1. The sun warms water\n= 100/2 = 50\n! It falls as rain\n? What is vapour?"), "b1")
            tell("use", "draw", obj("kind" to "cycle", "rows" to "(sun) Sun -> (water) Vapour -> (cloud) Cloud -> (rain) Rain"), "b2")
            wait("the board") { "Vapour" in Teacher.call!!.board.spoken && there("What is vapour?", true).let { true } }; Thread.sleep(300); shot("$tag-25-board")
            val before = seen().getInt("pictures"); press(t("board.pen")); press(t("board.ink.red"))
            rule.onNode(hasContentDescription(Teacher.call!!.board.spoken)).performTouchInput { down(Offset(60f, 60f)); for (n in 1..20) moveTo(Offset(60f + n * width / 40f, 60f + 30 * kotlin.math.sin(n / 3f))); up() }
            wait("the stroke") { Teacher.call!!.board.marks.any { it.mine } }; shot("$tag-25-pen"); wait("he sees it") { seen().getInt("pictures") > before }
            press(t("board.undo")); wait("it is gone") { Teacher.call!!.board.marks.none { it.mine } }; press(t("board.done")); press(t("board.bigger")); shot("$tag-25-big"); press(t("board.smaller"))
            press(t("board.save")); assertTrue(there(t("board.file"))); rule.runOnUiThread { Overlay.clear() }; assertTrue("excalidraw" in runBlocking { Teacher.call!!.board.file() })
            tell("use", "new_page", obj("title" to "Rain", "text" to "Water rises as vapour.\n\nIt cools and falls as rain."), "p1"); wait("the page") { Nav.now is Route.Read && there("Water rises as vapour.") }
            tell("use", "show", obj("paragraph" to 2, "words" to "cools and falls"), "s1"); tell("use", "note", obj("text" to "Ask about hail"), "n1"); wait("the note") { there("Ask about hail") }; shot("$tag-26-page")
            tell("use", "save_word", obj("word" to "vapour", "meaning" to "बाफ"), "w1"); wait("the word") { Words.has("vapour") }
            // Our own voice and ear, headlines from a front page, and a question before the camera opens
            fun answer(id: String): String { var r = ""; wait("the answer $id", 60000) { val all = seen().getJSONArray("tools"); (0 until all.length()).map { all.getJSONObject(it) }.firstOrNull { it.getString("id") == id }?.let { r = it.getJSONObject("response").get("result").toString() } != null }; return r }
            fun fetched(vararg ids: String) { var done = false; rule.runOnUiThread { kotlinx.coroutines.MainScope().launch { for (x in ids) Tools.get(x); done = true } }; wait("the models", 60000) { done } }
            fetched("voice", "ear", "eye")
            tell("use", "say", obj("text" to "नमस्ते। Good morning."), "o1"); assertEquals("Said.", answer("o1"))
            tell("use", "open_link", obj("address" to Net.mirror + "front"), "o2"); assertTrue("A headline" in answer("o2")); wait("the sheet") { Overlay.sheet?.title == t("found.title") }; shot("$tag-26-found")
            tell("use", "open_link", obj("result" to 3), "o3"); assertTrue("Snow" in answer("o3")); wait("the article") { Overlay.sheet == null && there("Snow melts", true) }
            tell("use", "listen", obj("expected" to "पानी पर्छ"), "o4"); wait("our ear") { Teacher.call!!.busy == "listen" }
            val voice = kotlinx.coroutines.runBlocking { Tools.say("पानी पर्छ ।", "ne", .9f) }.pcm
            synchronized(said) { for (i in 0 until voice.size - 2 step 3) for (v in listOf((voice[i] + voice[i + 1]) / 2, voice[i + 2].toInt())) { said += v.toByte(); said += (v shr 8).toByte() } }
            answer("o4").let { assertTrue(it, "\"clear\":\"पानी" in it) }
            tell("use", "scan", obj(), "o5"); wait("the question") { Overlay.sheet?.title == t("ask.photo") }; shot("$tag-26-photo"); tap(t("cancel")); assertEquals("The reader chose no photo.", answer("o5"))
            Teacher.call!!.lens = { rule.activity.assets.open("sample.jpg").use { android.graphics.BitmapFactory.decodeStream(it) } }
            tell("use", "scan", obj(), "o6"); assertTrue("पोखरी" in answer("o6")); Teacher.call!!.lens = null; val kept = Docs.list.size
            tell("use", "delete_page", obj(), "d1"); wait("the question") { Overlay.sheet?.title == t("page.delete") }; assertEquals(kept, Docs.list.size); tap(t("cancel"))
            assertEquals("The reader kept it.", answer("d1")); wait("the answers") { seen().getJSONArray("tools").length() == 13 }
            val said = seen(); val done = said.getJSONArray("tools").toString()
            for (w in listOf("On the board.", "a cycle of 4", "Marked.", "Written.", "Saved.", "The reader kept it.")) assertTrue("$w in $done", w in done)
            assertTrue("sound", said.getInt("sound") > 0)
            tell("drop"); wait("a new connection") { seen().getJSONArray("setups").length() == 2 && Teacher.call!!.state != "again" }
            assertEquals("h1", seen().getJSONArray("setups").getJSONObject(1).getJSONObject("sessionResumption").getString("handle"))
            press(t("call.end")); wait("the end") { Teacher.call == null }; assertNotNull(Overlay.note)
            wait("the count") { Teacher.used.optJSONObject("models")?.length() == 2 }; rule.runOnUiThread { Nav.go(Route.Teacher) }; press(t("teacher.options")); wait("used") { there(t("teacher.used")) }; shot("$tag-27-used")
            tap(t("teacher.key.remove")); assertFalse(Teacher.ready)
        } finally { google.destroy(); rule.runOnUiThread { Teacher.hangUp(); Teacher.clear(); Words.remove("vapour") }; for (d in Docs.list) runBlocking { Docs.remove(d) } }
    }
    /** A whole document is translated while the reader is elsewhere, with a pause. */
    @Test fun work() {
        fun <T> run(work: suspend () -> T): T { var out: Result<T>? = null; rule.runOnUiThread { kotlinx.coroutines.MainScope().launch { out = runCatching { work() } } }; wait("work", 60000) { out != null }; return out!!.getOrThrow() }
        org.robolectric.Shadows.shadowOf(rule.activity.application).grantPermissions("android.permission.POST_NOTIFICATIONS")
        run { Jobs.download("ne-en") }; assertTrue(Tools.has("ne-en"))
        val doc = run { Bring.text("Work", "पानी आकाशबाट झर्छ।\n\n".repeat(3) + "English stays as it is.\n\n" + "मेरो घर ठूलो छ।\n\n".repeat(60)) }
        rule.runOnUiThread { State.ready = true; Nav.go(Route.Pages); assertNotNull(Jobs.translateAll(doc)) }
        wait("the first words") { doc.pages[0].paras[0].tr != null }; rule.runOnUiThread { Jobs.list[0].pause() }; wait("the pause") { there(t("job.paused")) }; shot("phone-30-work")
        rule.runOnUiThread { Jobs.list[0].resume() }; wait("the end", 60000) { Jobs.list.isEmpty() }
        assertTrue(doc.pages.all { p -> p.paras.all { it.tr != null || "English" in it.text } }); assertTrue(there(t("job.done.translate", "name" to "Work")))
        rule.runOnUiThread { Tools.remove("ne-en"); Jobs.readAll(Doc("x", "", "scan", null, 0, 0, 0, false, listOf(Page()))) }; wait("nothing left") { Jobs.list.isEmpty() }
        run { Docs.remove(doc) }
    }

    /** Without the site's mirror, as a reader has it: no translator to download, so only the internet is offered. */
    @Test fun published() {
        Net.mirror = ""; State.online = false
        assertFalse(Tools.offered("ne-en")); assertFalse(Tools.offered("en-ne")); for (id in listOf("voice", "ear", "eye", "keys", "dict")) assertTrue(id, Tools.offered(id))
        rule.runOnUiThread { State.ready = true; Nav.go(Route.Pages); kotlinx.coroutines.MainScope().launch { np.aangan.ui.canTranslate("ne") } }
        wait("the question") { there(t("tr.net")) }; assertFalse(there(t("tr.device"))); shot("phone-40-translate"); rule.runOnUiThread { Overlay.clear(); Nav.go(Route.Settings) }
        wait("the tools") { there(t("tool.voice")) }; assertFalse(there(t("tool.ne-en")))
    }

    /** A page on a dark table, a web article, and translation, all with the engines themselves. */
    @Test fun engines() {
        val sample = rule.activity.assets.open("sample.jpg").use { android.graphics.BitmapFactory.decodeStream(it) }
        val table = Bitmap.createBitmap(1500, 1700, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.rgb(70, 56, 44)) }
        val lean = Matrix().apply { setPolyToPoly(floatArrayOf(0f, 0f, 900f, 0f, 900f, 1070f, 0f, 1070f), 0, floatArrayOf(240f, 210f, 1290f, 150f, 1370f, 1500f, 170f, 1420f), 0, 4) }
        Canvas(table).drawBitmap(sample, lean, android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
        val quad = Bring.corners(table)!!
        for ((i, v) in listOf(240, 210, 1290, 150, 1370, 1500, 170, 1420).withIndex()) assertEquals(v.toFloat(), quad[i] * if (i % 2 == 0) 1500 else 1700, 22f)
        val shot = Bring.shot(Bring.flatten(table, quad))
        lateinit var doc: Doc
        fun <T> run(work: suspend () -> T): T { var out: Result<T>? = null; rule.runOnUiThread { kotlinx.coroutines.MainScope().launch { out = runCatching { work() } } }; wait("work", 60000) { out != null }; return out!!.getOrThrow() }
        run { for (id in listOf("eye", "ne-en")) Tools.get(id) }
        run { doc = Bring.shots(listOf(shot)); assertTrue(Bring.read(doc, 0)) }
        val text = doc.pages[0].text
        for (w in listOf("पानीको चक्र", "पोखरी", "थोपा मिलेर", "बादल कसरी")) assertTrue("$w in $text", w in text)
        val english = run { Translate.paragraph("(क) पानी कहाँबाट आउँछ? बादल कसरी बन्छ?", "ne") }
        assertTrue(english, "water" in english.lowercase() && "cloud" in english.lowercase())
        run { Tools.rest(); assertTrue(Translate.paragraph("मेरो घर ठूलो छ।", "ne").contains("house")) }  // opens again from the rewritten weights
        val article = run { Bring.link(rule.activity, Net.mirror + "story") }
        assertEquals("Snow", article.title); assertEquals(2, article.pages[0].paras.size)
        rule.runOnUiThread { State.both = true; State.ready = true; Nav.go(Route.Pages); Nav.go(Route.Read(doc.id)) }
        rule.waitForIdle(); wait("the translation", 20000) { doc.pages[0].paras.all { it.tr != null } }; shot("phone-13-translated")
        run { Docs.remove(doc); Docs.remove(article); Tools.remove("eye"); Tools.remove("ne-en") }
    }

    /** Tapping a word during read-aloud feedback speaks it inline and keeps feedback visible. */
    @Test fun aloudWordTap() {
        fun <T> run(work: suspend () -> T): T { var out: Result<T>? = null; rule.runOnUiThread { kotlinx.coroutines.MainScope().launch { out = runCatching { work() } } }; wait("work", 60000) { out != null }; return out!!.getOrThrow() }
        org.robolectric.shadows.ShadowAudioRecord.setSourceProvider { object : org.robolectric.shadows.ShadowAudioRecord.AudioRecordSource {
            override fun readInByteArray(to: ByteArray, at: Int, size: Int, wait: Boolean): Int { Thread.sleep(size / 64L); to.fill(0, at, at + size); synchronized(said) { repeat(minOf(size, said.size)) { to[at + it] = said.removeFirst() } }; return size }
        } }
        org.robolectric.Shadows.shadowOf(rule.activity.application).grantPermissions(android.Manifest.permission.RECORD_AUDIO)
        run { for (id in listOf("voice", "ear")) Tools.get(id) }
        val doc = run { Bring.text("Aloud", "पानी समुद्रमा पुग्छ।") }
        try {
            rule.runOnUiThread { State.ready = true; Nav.go(Route.Pages); Nav.go(Route.Read(doc.id)) }
            wait("the page") { Nav.now is Route.Read && there("पानी समुद्रमा पुग्छ।") }
            val voice = runBlocking { Tools.say("पानी समुद्रमा पुग्छ ।", "ne", .9f) }.pcm
            synchronized(said) { said.clear(); for (i in 0 until voice.size - 2 step 3) for (v in listOf((voice[i] + voice[i + 1]) / 2, voice[i + 2].toInt())) { said += v.toByte(); said += (v shr 8).toByte() } }
            tap(t("reader.aloud"))
            wait("the feedback", 40000) { there(t("again")) }
            val para = rule.onAllNodesWithText("पानी समुद्रमा", true).let { it[it.fetchSemanticsNodes().lastIndex] }
            para.performTouchInput { click(Offset(20f, height / 2f)) }
            rule.waitForIdle(); Thread.sleep(400); org.robolectric.shadows.ShadowLooper.idleMainLooper()
            assertNull("dictionary sheet should not open during read-aloud feedback", Overlay.sheet)
            assertTrue("Try again should stay visible", there(t("again")))
            // Closing the feedback bar restores normal dictionary word tap
            val closes = rule.onAllNodesWithContentDescription(t("close"))
            closes[closes.fetchSemanticsNodes().lastIndex].performSemanticsAction(SemanticsActions.OnClick)
            wait("feedback closed") { !there(t("again")) }
            para.performTouchInput { click(Offset(20f, height / 2f)) }
            wait("the word card") { Overlay.sheet != null }
            rule.runOnUiThread { Overlay.clear() }
        } finally {
            run { Docs.remove(doc) }
        }
    }
}
