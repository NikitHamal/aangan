package np.aangan

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import np.aangan.core.Doc
import np.aangan.core.Net
import np.aangan.core.Page
import np.aangan.core.Para
import np.aangan.core.State
import np.aangan.screens.Block
import np.aangan.screens.Mark
import np.aangan.screens.Photo
import np.aangan.screens.Reader
import np.aangan.screens.Sent
import np.aangan.screens.Stage
import np.aangan.screens.Written
import np.aangan.ui.Icons
import np.aangan.ui.LocalSpace
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Regression tests verifying per-paragraph draw-phase word mark scoping and cached sents. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi", application = android.app.Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ReadRecompositionTest {
    @get:Rule(order = 0) val setup = object : ExternalResource() {
        override fun before() {
            val context = ApplicationProvider.getApplicationContext<android.content.Context>()
            State.load(context)
            Net.load(context)
            Icons.load(context)
            State.ready = true
            State.both = false
            Nav.stack.clear()
        }
        override fun after() {
            Nav.stack.clear()
        }
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    private fun buildPage(paragraphCount: Int = 15): Pair<Reader, List<Block>> {
        val paras = List(paragraphCount) { p ->
            Para(
                text = "Para$p one two three four. Para$p five six seven eight.",
                box = listOf(10f, 10f + p * 40f, 200f, 30f)
            )
        }
        val page = Page(w = 300, h = 800, read = true, paras = paras)
        val doc = Doc("test-doc", "Test", "scan", null, 0L, 0L, 0, false, listOf(page))
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        State.load(context)
        Net.load(context)
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        val reader = Reader(context, doc, 0, scope)
        val blocks = paras.mapIndexed { p, para ->
            val words1 = listOf("Para$p", "one", "two", "three", "four.")
            val words2 = listOf("Para$p", "five", "six", "seven", "eight.")
            var text = ""
            fun makeSent(words: List<String>): Sent {
                val starts = words.map { w ->
                    if (text.isNotEmpty()) text += ' '
                    val at = text.length
                    text += w
                    at
                }
                return Sent(words.joinToString(" "), "en", words, starts, p)
            }
            val s1 = makeSent(words1)
            val s2 = makeSent(words2)
            Block(para, text, "en", listOf(s1, s2), head = false)
        }
        reader.blocks = blocks
        reader.stage = Stage.ready
        return reader to blocks
    }

    private fun verifyWordUpdates(captureShotPath: String? = null) {
        val paragraphCount = 15
        val (reader, _) = buildPage(paragraphCount)
        State.both = false

        val paraComposes = IntArray(paragraphCount)
        var photoComposes = 0
        val activeBlockEmissions = mutableListOf<Int?>()

        rule.runOnUiThread {
            rule.activity.setContent {
                LaunchedEffect(reader) {
                    snapshotFlow { reader.activeBlock }.collect { activeBlockEmissions.add(it) }
                }
                CompositionLocalProvider(LocalSpace provides Size(390f, 844f)) {
                    Column(Modifier.fillMaxSize()) {
                        Photo(
                            reader,
                            Modifier.weight(1f).fillMaxWidth(),
                            onCompose = { photoComposes++ }
                        )
                        Written(
                            reader,
                            Modifier.weight(1f).fillMaxWidth(),
                            onParagraphCompose = { paraComposes[it]++ }
                        )
                    }
                }
            }
        }
        rule.waitForIdle()

        val initParaComposes = paraComposes.copyOf()
        val initPhotoComposes = photoComposes
        val initialSents = reader.sents
        var sentsReallocations = 0
        activeBlockEmissions.clear()

        // Drive 30 simulated word updates across 3 paragraphs (2 sentences x 5 words each = 10 words/paragraph)
        for (step in 0 until 30) {
            val sentIdx = step / 5
            val wordIdx = step % 5
            rule.runOnUiThread {
                reader.only(sentIdx, wordIdx)
                if (reader.sents !== initialSents) sentsReallocations++
            }
            rule.waitForIdle()
            if (captureShotPath != null && step == 12) {
                val v = rule.activity.window.decorView
                if (v.width > 0 && v.height > 0) {
                    val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
                    v.draw(Canvas(bmp))
                    File(captureShotPath).outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
                }
            }
        }

        val deltaParaComposes = IntArray(paragraphCount) { paraComposes[it] - initParaComposes[it] }
        val deltaPhotoComposes = photoComposes - initPhotoComposes
        val activeParaComposes = (0..2).sumOf { deltaParaComposes[it] }
        val nonActiveParaComposes = (3 until paragraphCount).sumOf { deltaParaComposes[it] }

        println(
            "METRICS: " +
                "nonActiveParaComposes=$nonActiveParaComposes, " +
                "activeParaComposes=$activeParaComposes, " +
                "photoComposes=$deltaPhotoComposes, " +
                "activeBlockTransitions=${activeBlockEmissions.size} ($activeBlockEmissions), " +
                "sentsReallocations=$sentsReallocations"
        )

        assertEquals("Non-active paragraphs must not recompose on word updates", 0, nonActiveParaComposes)
        assertEquals("Active paragraphs must not recompose on word updates", 0, activeParaComposes)
        assertEquals("Photo must not recompose on word updates", 0, deltaPhotoComposes)
        assertEquals("activeBlock must update only on paragraph boundaries", listOf(0, 1, 2), activeBlockEmissions)
        assertEquals("sents must not reallocate during word updates", 0, sentsReallocations)
        assertSame("sents must remain the cached list instance", initialSents, reader.sents)
    }

    @Test
    fun wordUpdatesDoNotRecomposeParagraphsOrPhotoAndDoNotReallocateSents() {
        val dir = System.getProperty("shots").orEmpty()
        val shotPath = if (dir.isNotEmpty()) File(dir).apply { mkdirs() }.resolve("read-highlight.png").path else null
        verifyWordUpdates(shotPath)
    }

    @Test
    @Config(sdk = [21], qualifiers = "w320dp-h568dp-xhdpi", application = android.app.Application::class)
    @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun wordUpdatesDoNotRecomposeOnAndroid5() {
        verifyWordUpdates()
    }

    @Test
    fun allMarkTypesAndLifecycleArePreserved() {
        val (reader, _) = buildPage(5)

        // 1. Mark.now via only() scopes to target paragraph and updates activeBlock
        reader.only(2, 1) // sentence 2 -> block 1
        assertEquals(Mark.now, reader.markAt(2 to 1))
        assertEquals(1, reader.activeBlock)
        assertEquals(1, reader.marksOf(1).size)
        assertTrue(reader.marksOf(0).isEmpty())
        assertTrue(reader.marksOf(2).isEmpty())

        // Moving to another paragraph clears old paragraph's Mark.now and updates activeBlock
        reader.only(6, 3) // sentence 6 -> block 3
        assertNull(reader.markAt(2 to 1))
        assertTrue(reader.marksOf(1).isEmpty())
        assertEquals(Mark.now, reader.markAt(6 to 3))
        assertEquals(3, reader.activeBlock)

        // 2. stop() removes Mark.now and clears activeBlock
        reader.stop()
        assertTrue(reader.marksOf(3).isEmpty())
        assertNull(reader.activeBlock)

        // 3. show() highlights matching phrase with Mark.now and sets activeBlock
        assertTrue(reader.show(2, "two three"))
        assertEquals(2, reader.activeBlock)
        assertEquals(Mark.now, reader.markAt(4 to 2))
        assertEquals(Mark.now, reader.markAt(4 to 3))
        assertEquals(-1, reader.pointed)

        // show() with missing words points to the paragraph and clears marks
        assertFalse(reader.show(4, "nonexistent phrase"))
        assertEquals(4, reader.pointed)
        assertNull(reader.activeBlock)
        assertTrue(reader.marksOf(2).isEmpty())

        // 4. Mark.ask sets activeBlock; Mark.good and Mark.soft do not light up Photo
        reader.clean()
        reader.mark(0 to 0, Mark.ask)
        reader.mark(0 to 1, Mark.ask)
        assertEquals(0, reader.activeBlock)
        assertEquals(Mark.ask, reader.markAt(0 to 0))

        reader.clean()
        assertNull(reader.activeBlock)
        reader.mark(0 to 0, Mark.good)
        reader.mark(0 to 1, Mark.soft)
        assertEquals(Mark.good, reader.markAt(0 to 0))
        assertEquals(Mark.soft, reader.markAt(0 to 1))
        assertNull(reader.activeBlock)

        // 5. selectParagraph (Photo tap) clears old marks and marks first word of paragraph
        reader.selectParagraph(3)
        assertTrue(reader.marksOf(0).isEmpty())
        assertEquals(Mark.now, reader.markAt(6 to 0))
        assertEquals(3, reader.activeBlock)

        // 6. unmark (word-card dismiss) removes mark and clears activeBlock
        reader.unmark(6 to 0)
        assertNull(reader.markAt(6 to 0))
        assertNull(reader.activeBlock)
    }
}
