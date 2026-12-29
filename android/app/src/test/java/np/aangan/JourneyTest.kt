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
        override fun before() { State.server = "http://127.0.0.1:${server.localPort}/"; State.ready = false; State.app = "en"; State.both = false; Overlay.note = null; Overlay.clear(); Nav.stack.clear(); Tools.loadSaved(); Words.load() }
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
                val body = if (path == "/story") ("<title>Site</title><nav><p>Home and other things that nobody wants to read here at all</p></nav><article><h1>Snow</h1>" + "<p>Snow melts in spring, and the water fills the rivers of the hills.</p>".repeat(2) + "</article>").toByteArray() else File(web, path.trim('/')).takeIf(File::isFile)?.readBytes()
                if (body != null) { o.write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray()); o.write(body) } else o.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                o.flush()
            } } } }
        }
        @AfterClass @JvmStatic fun stop() = server.close()
    }

    private fun wait(why: String, ms: Long = 20000, ok: () -> Boolean) = rule.waitUntil(why, ms) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); ok() }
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
        wait("the word") { Overlay.sheet != null && there(t("dict.get")) }; tap(t("dict.get")); tap(t("tool.get", "size" to "639 KB".let { sizeText(639069) }))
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
        val article = run { Bring.link(rule.activity, State.server + "story") }
        assertEquals("Snow", article.title); assertEquals(2, article.pages[0].paras.size)
        rule.runOnUiThread { State.both = true; State.ready = true; Nav.go(Route.Pages); Nav.go(Route.Read(doc.id)) }
        rule.waitForIdle(); wait("the translation", 20000) { doc.pages[0].paras.all { it.tr != null } }; shot("phone-13-translated")
        run { Docs.remove(doc); Docs.remove(article); Tools.remove("eye"); Tools.remove("ne-en") }
    }
}
