package np.aangan

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import np.aangan.core.*
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Walks through the whole app against the real files of the site, served from this computer. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JourneyTest {
    @get:Rule(order = 0) val site = object : org.junit.rules.ExternalResource() {
        override fun before() { State.server = "http://127.0.0.1:${server.localPort}/"; State.ready = false; State.app = "en"; State.bridge = 2; np.aangan.ui.Overlay.note = null; Nav.stack.clear(); Books.loadSaved() }
        override fun after() { Nav.stack.clear() }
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
                val f = File(web, path.trim('/')); val o = it.getOutputStream()
                if (f.isFile) { o.write("HTTP/1.1 200 OK\r\nContent-Length: ${f.length()}\r\nConnection: close\r\n\r\n".toByteArray()); f.inputStream().use { x -> x.copyTo(o) } } else o.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                o.flush()
            } } } }
        }
        @AfterClass @JvmStatic fun stop() = server.close()
    }

    private fun wait(why: String, ms: Long = 20000, ok: () -> Boolean) = rule.waitUntil(why, ms) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); ok() }
    private fun there(text: String, part: Boolean = false) = rule.onAllNodesWithText(text, part).fetchSemanticsNodes().isNotEmpty()
    private fun tap(text: String) { wait("text $text") { there(text) }; rule.onAllNodesWithText(text)[0].performSemanticsAction(SemanticsActions.OnClick); rule.waitForIdle() }
    private fun press(name: String) { rule.onAllNodesWithContentDescription(name)[0].performSemanticsAction(SemanticsActions.OnClick); rule.waitForIdle() }
    private fun shot(name: String) {
        val to = System.getProperty("shots").orEmpty().ifEmpty { return }; if (name.startsWith("-")) return
        repeat(4) { rule.waitForIdle(); org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(150) }
        val v = rule.activity.window.decorView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b))
        File(to).mkdirs(); File(to, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** The page count is left out where there is no room for it. */
    private fun small() = rule.activity.resources.configuration.screenWidthDp < 360

    private fun journey(tag: String) {
        wait("catalog") { Books.all.size == 75 }
        shot("$tag-1-hello"); tap(t("hello.start")); tap(t("thl")); shot("$tag-2-home"); assertEquals("thl", State.home)
        tap(t("next")); tap(t("class.0".replace("0", "2"))); shot("$tag-3-class"); assertEquals(2, State.level)
        tap(t("next")); shot("$tag-4-bridge"); tap(t("next")); shot("$tag-5-first"); tap(t("skip"))
        assertTrue(State.ready); shot("$tag-6-read")
        val b = Books.all.filter { "thl" in it.langs && it.level == 2 && it.id != "603230bd" }.minBy { it.size }
        rule.runOnUiThread { np.aangan.screens.showBook(b) }; shot("$tag-7-book")
        tap(t("book.get", "size" to sizeText(b.size)))
        wait("the reader") { Nav.now is Route.Reader && (small() || there(t("reader.page", "n" to 1, "total" to b.pages))) }
        shot("$tag-8-reader")
        for (n in 2..b.pages) { press(t("next")); assertTrue(there(t("reader.page", "n" to n, "total" to b.pages)) || small()) }
        press(t("back")); rule.runOnUiThread { State.bridge = 4 }; shot("$tag-9-school"); press(t("next")); press(t("next"))
        wait("the end") { there(t("reader.end")) }; shot("$tag-10-end")
        tap(t("book.practise")); shot("$tag-11-quiz")
        rule.runOnUiThread { Nav.go(Route.Practise) }; rule.waitForIdle(); shot("$tag-12-practise"); assertTrue(there(b.name))
        rule.runOnUiThread { Nav.go(Route.Studio) }; shot("$tag-13-studio")
        rule.runOnUiThread { Nav.go(Route.Begin(b.id, "dty")) }; rule.waitForIdle(); shot("$tag-14-begin")
        rule.onNode(hasSetTextAction()).performTextInput("Test Speaker"); rule.onAllNodes(isToggleable())[0].performSemanticsAction(SemanticsActions.OnClick); tap(t("studio.begin"))
        wait("the editor") { Nav.now is Route.Edit && rule.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(hasSetTextAction()).performTextInput("नमुना"); Thread.sleep(600); rule.waitForIdle(); shot("$tag-15-edit")
        wait("the layer saved") { Books.layers.any { it.pages[0]?.text == "नमुना" } }
        tap(t("studio.check")); rule.onAllNodes(hasSetTextAction() and hasContentDescription(t("studio.checker")) or hasSetTextAction())[1].performTextInput("Test Speaker"); tap(t("save"))
        assertFalse(Books.layers.first().pages[0]!!.checked)
        rule.onAllNodes(hasSetTextAction())[1].performTextReplacement("Second Person"); tap(t("save"))
        assertEquals("Second Person", Books.layers.first().pages[0]!!.checkedBy); shot("$tag-16-checked")
        val f = File(RuntimeEnvironment.getApplication().cacheDir, "x.aangan"); Books.shareLayer(Books.layers.first(), f)
        rule.runOnUiThread { Books.removeLayer(Books.layers.first().id) }; assertTrue(Books.layers.isEmpty())
        kotlinx.coroutines.runBlocking { assertEquals(b.id, Books.openShared(f)) }; assertEquals("नमुना", Books.layers.first().pages[0]!!.text)
        rule.runOnUiThread { Nav.go(Route.Settings) }; wait("the tools") { there(t("tool.voice")) }; shot("$tag-17-settings")
        rule.runOnUiThread { Books.removeLayer(Books.layers.first().id); Books.remove(b.id) }; assertFalse(Books.isHere(b.id))
    }

    @Test fun phone() = journey("phone")
    @Test @Config(sdk = [34], qualifiers = "w1280dp-h800dp-land-notnight-mdpi") fun tablet() = journey("wide")
    @Test @Config(sdk = [34], qualifiers = "w340dp-h600dp-night-xhdpi") fun smallDark() = journey("small")
    /** Android 5, where Robolectric cannot draw, so without pictures. */
    @Test @Config(sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY) fun old() = journey("")
}
