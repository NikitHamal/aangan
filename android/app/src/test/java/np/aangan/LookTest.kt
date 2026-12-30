package np.aangan

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.text.TextLayoutResult
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import np.aangan.core.*
import np.aangan.ui.Overlay
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Every screen on small, usual and large devices, in both languages and themes: no word is broken in two, and no name of a button is cut. With AANGAN_SHOTS it keeps a picture of each. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class LookTest {
    @get:Rule(order = 0) val fresh = object : org.junit.rules.ExternalResource() {
        override fun before() { State.ready = false; State.both = false; State.theme = "light"; Overlay.note = null; Overlay.clear(); Nav.stack.clear(); Tools.loadSaved(); Words.load() }
        override fun after() { Nav.stack.clear(); Tools.rest(); State.app = "en"; State.theme = "auto" }
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    @Test @Config(qualifiers = "w340dp-h600dp-xhdpi") fun smallEnglish() = look("340-en", "en", "light")
    @Test @Config(qualifiers = "w340dp-h600dp-xhdpi") fun smallNepali() = look("340-ne-dark", "ne", "dark")
    @Test @Config(qualifiers = "w360dp-h740dp-xhdpi") fun usualNepali() = look("360-ne", "ne", "light")
    @Test @Config(qualifiers = "w390dp-h844dp-xhdpi") fun phoneEnglish() = look("390-en", "en", "light")
    @Test @Config(qualifiers = "w390dp-h844dp-xhdpi") fun phoneDark() = look("390-en-dark", "en", "dark")
    @Test @Config(qualifiers = "w800dp-h1180dp-mdpi") fun tablet() = look("800-ne", "ne", "light")
    @Test @Config(qualifiers = "w1200dp-h800dp-land-mdpi") fun tabletWide() = look("1200-en", "en", "light")
    @Test @Config(qualifiers = "w780dp-h360dp-land-xhdpi") fun phoneOnItsSide() = look("780-en-dark", "en", "dark")

    private val wrong = mutableListOf<String>()
    private fun settle(n: Int = 5) = repeat(n) { rule.waitForIdle(); org.robolectric.shadows.ShadowLooper.idleMainLooper(60, java.util.concurrent.TimeUnit.MILLISECONDS); Thread.sleep(30) }
    private fun see(tag: String, name: String) {
        settle()
        fun check(n: SemanticsNode) {
            val all = mutableListOf<TextLayoutResult>()
            n.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(all)
            for (l in all) {
                val s = l.layoutInput.text.text
                for (i in 0 until l.lineCount - 1) { val e = l.getLineEnd(i); if (e in 1 until s.length && s[e - 1].isLetter() && s[e].isLetter() && Character.getType(s[e]) != Character.NON_SPACING_MARK.toInt()) wrong += "$tag $name: broken word in \"${s.take(60)}\"" }
                val last = l.lineCount - 1
                if (last in 1..3 && s.length < 140 && l.getLineRight(last) - l.getLineLeft(last) < l.size.width * .2f) wrong += "$tag $name: one short word left over in \"${s.take(80)}\""
                val button = generateSequence(n) { it.parent }.take(3).any { it.config.contains(SemanticsActions.OnClick) }
                if (l.isLineEllipsized(last) && button && s.length < 26) wrong += "$tag $name: cut \"$s\""
            }
            n.children.forEach(::check)
        }
        for (r in rule.onAllNodes(isRoot()).fetchSemanticsNodes()) check(r)
        val to = System.getProperty("shots").orEmpty().ifEmpty { return }
        val v = rule.activity.window.decorView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b))
        File(to).mkdirs(); File(to, "$tag-$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    private fun ui(work: () -> Unit) { rule.runOnUiThread(work); settle(2) }
    private fun <T> run(work: suspend () -> T): T { var out: Result<T>? = null; rule.runOnUiThread { kotlinx.coroutines.MainScope().launch { out = runCatching { work() } } }; rule.waitUntil(30000) { settle(1); out != null }; return out!!.getOrThrow() }
    private fun press(name: String) { rule.onAllNodesWithContentDescription(name)[0].performSemanticsAction(SemanticsActions.OnClick); settle(3) }

    private fun look(tag: String, app: String, theme: String) {
        ui { State.app = app; State.theme = theme }
        settle(12); see(tag, "01-start")
        ui { State.ready = true; Nav.go(Route.Pages) }; settle(6); see(tag, "02-home")
        val docs = Samples.list.map { s -> run { Samples.open(s.id) } } + run { Bring.text(if (app == "ne") "मेरो टिपोट" else "What I learned about rain", "घरमा पानी छ। बादल कसरी बन्छ भनेर हामीले आज सिक्यौँ।") }
        ui { for ((i, w) in listOf("जमिन" to "ground, land", "वर्षा" to "rain, rainy season, year", "थोपा" to "drop", "बादल" to "cloud", "समुद्र" to "sea, ocean").withIndex()) { Words.add(Word(w.first, w.second, "केही पानी जमिनमुनि पनि जान्छ।", "ne")); repeat(i) { Words.answer(w.first, true) } } }
        ui { Nav.go(Route.Pages) }; rule.onNode(hasScrollToIndexAction()).performScrollToIndex(5); see(tag, "03-shelf")
        press(t("pages.search")); see(tag, "04-search")
        ui { State.both = true; Nav.go(Route.Read(docs[0].id)) }; settle(10); see(tag, "05-read")
        press(t("page.menu")); settle(6); see(tag, "06-menu"); ui { Overlay.clear() }
        ui { np.aangan.ui.wordCard("पानी", "पानी", "केही पानी जमिनमुनि पनि जान्छ।", {}, {}, {}, {}) }; settle(10); see(tag, "07-word"); ui { Overlay.clear() }
        ui { Nav.go(Route.Read(docs[2].id)) }; settle(8); see(tag, "08-read-text")
        ui { State.both = false; Nav.go(Route.Words) }; settle(6); see(tag, "09-words")
        ui { Nav.go(Route.Practise) }; settle(5); see(tag, "10-practise")
        ui { Nav.go(Route.Write) }; settle(5); see(tag, "11-write")
        ui { Nav.go(Route.Settings) }; settle(5); see(tag, "12-settings")
        rule.onNodeWithText(t("tool.eye")).performScrollTo(); settle(3); see(tag, "13-tools"); rule.onNodeWithText(t("set.about")).performScrollTo(); settle(3); see(tag, "13-about")
        ui { Teacher.forget(); Nav.go(Route.Teacher) }; settle(5); see(tag, "14-meet")
        press2(t("teacher.setup.start")); settle(6); see(tag, "15-key"); ui { Overlay.clear() }
        ui { Teacher.keepKey("AIza-not-a-key-0000000000"); Teacher.fresh(); Teacher.thread += Message("me", t("ask.page", "name" to docs[0].name)); Teacher.thread += Message("teacher", if (app == "ne") "घामले पानी **तताउँछ**, अनि पानी बाफ बन्छ।\n- बाफ माथि जान्छ\n- चिसिएर बादल बन्छ" else "Your page says it in **three steps**.\n- The sun warms the sea\n- Vapour rises and cools\n- Small drops join into a cloud") }
        settle(4); see(tag, "16-teacher")
        ui { Nav.go(Route.Chat) }; settle(6); see(tag, "17-chat")
        ui { Teacher.fresh() }; settle(5); see(tag, "18-new-chat")
        ui { Nav.leave(Route.Teacher) }; press(t("teacher.options")); settle(6); see(tag, "19-options"); ui { Overlay.clear() }
        var asked = false; ui { kotlinx.coroutines.MainScope().launch { np.aangan.ui.canTranslate("ne"); asked = true } }; settle(6); see(tag, "20-translate"); ui { Overlay.clear() }
        ui { Overlay.say(t("tr.limit.day")) }; settle(5); see(tag, "21-note")
        ui { Teacher.clear(); for (c in Teacher.chats) Teacher.dropChat(c.id); Teacher.forget(); for (w in Words.list) Words.remove(w.word) }
        for (d in Docs.list) runBlocking { Docs.remove(d) }
        println("WRAP " + wrong.joinToString("\nWRAP "))
        assertTrue(wrong.joinToString("\n"), wrong.none { "broken word" in it || ": cut" in it })
    }
    private fun press2(text: String) { val n = rule.onAllNodesWithText(text); n[n.fetchSemanticsNodes().lastIndex].performSemanticsAction(SemanticsActions.OnClick); settle(3) }
}
