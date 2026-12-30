package np.aangan

import android.app.Application
import android.provider.Settings
import androidx.activity.compose.setContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import np.aangan.core.State
import np.aangan.core.t
import np.aangan.ui.*
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class MotionTest {
    @get:Rule(order = 0) val env = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            State.load(app)
            Icons.load(app)
            State.ready = false
            State.app = "en"
            Overlay.note = null
            Overlay.clear()
            Nav.stack.clear()
            Settings.Global.putFloat(app.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        }
        override fun after() {
            Overlay.note = null
            Overlay.clear()
            Nav.stack.clear()
            Settings.Global.putFloat(RuntimeEnvironment.getApplication().contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        }
    }

    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    @After
    fun restore() {
        setAnimatorScale(1f)
    }

    private fun setAnimatorScale(scale: Float) {
        val resolver = rule.activity.contentResolver
        Settings.Global.putFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, scale)
        val uri = Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE)
        if (uri != null) resolver.notifyChange(uri, null)
        ShadowLooper.idleMainLooper()
    }

    private fun setTestContent(content: @Composable () -> Unit) {
        rule.runOnUiThread { rule.activity.setContent(content = content) }
    }

    private fun verifyReactivity() {
        var observedLocal: Boolean? = null
        var observedCalm: Boolean? = null
        setTestContent {
            AanganTheme {
                observedLocal = LocalReducedMotion.current
                observedCalm = calm()
            }
        }
        rule.waitForIdle()
        assertEquals(false, observedLocal)
        assertEquals(false, observedCalm)

        // Toggle to reduced motion at runtime without recreating MainActivity
        setAnimatorScale(0f)
        rule.waitForIdle()
        assertEquals(true, observedLocal)
        assertEquals(true, observedCalm)

        // Toggle back to normal motion at runtime
        setAnimatorScale(1f)
        rule.waitForIdle()
        assertEquals(false, observedLocal)
        assertEquals(false, observedCalm)

        // Toggle in-app motion preference to off at runtime
        State.motion = "off"
        rule.waitForIdle()
        assertEquals(true, observedLocal)
        assertEquals(true, observedCalm)

        // Restore in-app motion preference
        State.motion = "auto"
        rule.waitForIdle()
        assertEquals(false, observedLocal)
        assertEquals(false, observedCalm)
    }

    private fun verifyInfiniteStaticFallback() {
        setAnimatorScale(0f)
        var observedInfinite = -1f
        var busyModifierApplied = false
        setTestContent {
            AanganTheme {
                val v by motionInfiniteFloat(
                    initialValue = 0.3f,
                    targetValue = 1f,
                    animationSpec = infiniteRepeatable(tween(700), RepeatMode.Reverse),
                    restingValue = 0.65f,
                    label = "wait",
                )
                observedInfinite = v
                Box(Modifier.size(40.dp).busy(true).also { busyModifierApplied = true })
            }
        }
        rule.waitForIdle()
        assertTrue(busyModifierApplied)
        assertEquals(0.65f, observedInfinite, 0.0001f)

        // Advance clock and confirm value never animates away from restingValue
        rule.mainClock.advanceTimeBy(1500L)
        rule.waitForIdle()
        assertEquals(0.65f, observedInfinite, 0.0001f)
    }

    private fun verifyValueAndContainerHelpers() {
        setAnimatorScale(0f)
        var targetOn by mutableStateOf(false)
        var step by mutableIntStateOf(0)
        var observedDp: Dp = 0.dp
        var observedFloat = 0f
        var observedColor = Color.Unspecified
        val anim = Animatable(0f)

        rule.mainClock.autoAdvance = false
        setTestContent {
            AanganTheme {
                val reduced = LocalReducedMotion.current
                val dp by motionDpAsState(if (targetOn) 28.dp else 8.dp, open(350))
                val fl by motionFloatAsState(if (targetOn) 1f else 0f, tween(400))
                val col by motionColorAsState(if (targetOn) Color.Red else Color.Blue, tween(160))
                observedDp = dp
                observedFloat = fl
                observedColor = col

                LaunchedEffect(targetOn, reduced) {
                    anim.snapOrAnimateTo(if (targetOn) 1f else 0f, reduced, tween(500))
                }

                Column {
                    MotionVisibility(visible = targetOn, enter = fadeIn(tween(600)), exit = fadeOut(tween(100))) {
                        Text("revealed-in-place")
                    }
                    MotionContent(targetState = step, transitionSpec = { ContentTransform(fadeIn(tween(300)), fadeOut(tween(100))) }) { s ->
                        val remembered = remember { "step-$s" }
                        Text(remembered)
                    }
                }
            }
        }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        assertEquals(8.dp, observedDp)
        assertEquals(0f, observedFloat, 0.0001f)
        assertEquals(Color.Blue, observedColor)
        assertEquals(0f, anim.value, 0.0001f)
        rule.onNodeWithText("revealed-in-place").assertDoesNotExist()
        rule.onNodeWithText("step-0").assertExists()

        // Flip states without advancing animation time: values must snap immediately
        rule.runOnUiThread {
            targetOn = true
            step = 1
        }
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        assertEquals(28.dp, observedDp)
        assertEquals(1f, observedFloat, 0.0001f)
        assertEquals(Color.Red, observedColor)
        assertEquals(1f, anim.value, 0.0001f)
        rule.onNodeWithText("revealed-in-place").assertExists()
        rule.onNodeWithText("step-1").assertExists()
        rule.onNodeWithText("step-0").assertDoesNotExist()
    }

    private fun verifyOverlayHostSheetUnderReducedMotion() {
        setAnimatorScale(0f)
        rule.mainClock.autoAdvance = false
        setTestContent {
            AanganTheme {
                OverlayHost(0.dp)
            }
        }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()

        // Open sheet
        rule.runOnUiThread {
            Overlay.show("Reduced Sheet") { Text("Sheet Body") }
        }
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        rule.onNodeWithText("Reduced Sheet").assertExists()
        rule.onNodeWithText("Sheet Body").assertExists()

        // Close sheet — must clear shown immediately without waiting for finishedListener
        rule.runOnUiThread {
            Overlay.close()
        }
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        assertNull(Overlay.sheet)
        rule.onNodeWithText("Reduced Sheet").assertDoesNotExist()
        rule.onNodeWithText("Sheet Body").assertDoesNotExist()
    }

    private fun verifyOverlayHostToastUnderReducedMotion() {
        setAnimatorScale(0f)
        rule.mainClock.autoAdvance = false
        setTestContent {
            AanganTheme {
                OverlayHost(0.dp)
            }
        }
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()

        rule.runOnUiThread {
            Overlay.say("Saved in place")
        }
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        rule.onNodeWithText("Saved in place").assertExists()

        // Toast dismissal timing (4600ms) is preserved under reduced motion
        rule.mainClock.advanceTimeBy(4700L)
        rule.waitForIdle()
        assertNull(Overlay.note)
        rule.onNodeWithText("Saved in place").assertDoesNotExist()
    }

    private fun verifyStartScreenUnderReducedMotion() {
        setAnimatorScale(0f)
        rule.waitForIdle()
        rule.onNodeWithText(t("hello.title")).assertExists()
        rule.onNodeWithText(t("hello.start")).performClick()
        rule.waitForIdle()
        rule.onNodeWithText(t("two.title")).assertExists()
        rule.onNodeWithText(t("next")).performClick()
        rule.waitForIdle()
        rule.onNodeWithText(t("four.sample")).assertExists()
    }

    @Test fun reactivitySdk34() = verifyReactivity()
    @Test fun infiniteStaticFallbackSdk34() = verifyInfiniteStaticFallback()
    @Test fun valueAndContainerHelpersSdk34() = verifyValueAndContainerHelpers()
    @Test fun overlayHostSheetSdk34() = verifyOverlayHostSheetUnderReducedMotion()
    @Test fun overlayHostToastSdk34() = verifyOverlayHostToastUnderReducedMotion()
    @Test fun startScreenReducedMotionSdk34() = verifyStartScreenUnderReducedMotion()

    @Test @Config(application = Application::class, sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun reactivitySdk21() = verifyReactivity()

    @Test @Config(application = Application::class, sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun infiniteStaticFallbackSdk21() = verifyInfiniteStaticFallback()

    @Test @Config(application = Application::class, sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun valueAndContainerHelpersSdk21() = verifyValueAndContainerHelpers()

    @Test @Config(application = Application::class, sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun overlayHostSheetSdk21() = verifyOverlayHostSheetUnderReducedMotion()

    @Test @Config(application = Application::class, sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun overlayHostToastSdk21() = verifyOverlayHostToastUnderReducedMotion()

    @Test @Config(application = Application::class, sdk = [21], qualifiers = "w320dp-h568dp-xhdpi") @GraphicsMode(GraphicsMode.Mode.LEGACY)
    fun startScreenReducedMotionSdk21() = verifyStartScreenUnderReducedMotion()
}
