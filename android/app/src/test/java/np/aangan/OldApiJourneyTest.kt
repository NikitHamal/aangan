package np.aangan

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import np.aangan.core.State
import np.aangan.core.Tools
import np.aangan.core.Words
import np.aangan.core.t
import np.aangan.ui.Overlay
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Android 5 smoke test in its own class so its LEGACY Robolectric sandbox gets a fresh JVM. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [21], qualifiers = "w320dp-h568dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.LEGACY)
class OldApiJourneyTest {
    @get:Rule(order = 0) val reset = object : org.junit.rules.ExternalResource() {
        override fun before() { State.ready = false; State.app = "en"; State.both = false; Overlay.note = null; Overlay.clear(); Nav.stack.clear(); Tools.loadSaved(); Words.load() }
        override fun after() { Nav.stack.clear(); Tools.rest() }
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    private fun wait(why: String, ms: Long = 20000, ok: () -> Boolean) = rule.waitUntil(why, ms) { org.robolectric.shadows.ShadowLooper.idleMainLooper(20, java.util.concurrent.TimeUnit.MILLISECONDS); ok() }
    private fun there(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    private fun tap(text: String) { wait("text $text") { there(text) }; val n = rule.onAllNodesWithText(text); n[n.fetchSemanticsNodes().lastIndex].performSemanticsAction(SemanticsActions.OnClick); rule.waitForIdle() }

    @Test fun old() {
        tap(t("hello.start")); tap(t("next")); tap(t("four.own")); wait("home") { Nav.now == Route.Pages }
        rule.runOnUiThread { Nav.go(Route.Words) }; rule.waitForIdle(); rule.runOnUiThread { Nav.go(Route.Settings) }; wait("the tools") { there(t("tool.voice")) }
    }
}
