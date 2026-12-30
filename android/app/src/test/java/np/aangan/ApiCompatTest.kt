package np.aangan

import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.hardware.display.DisplayManager
import android.net.Uri
import android.view.Display
import android.view.Surface
import np.aangan.core.Jobs
import np.aangan.core.State
import np.aangan.core.Translate
import np.aangan.core.Work
import np.aangan.core.t
import np.aangan.ui.Camera
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [21, 34])
@GraphicsMode(GraphicsMode.Mode.LEGACY)
class ApiCompatTest {
    @Before
    fun setUp() {
        Jobs.list.clear()
        Nav.stack.clear()
        State.app = "en"
        State.ready = false
    }

    @After
    fun tearDown() {
        Jobs.list.clear()
        Nav.stack.clear()
    }

    @Test
    fun mainActivityReceiveHandlesSendAndSendMultiple() {
        val sendUri = Uri.parse("content://com.example.share/single.txt")
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_STREAM, sendUri)
        }
        val controller = Robolectric.buildActivity(MainActivity::class.java, sendIntent).create()
        try {
            assertTrue("ACTION_SEND with EXTRA_STREAM should mark State.ready", State.ready)
            assertEquals(Route.Pages, Nav.now)

            State.ready = false
            Nav.stack.clear()
            Nav.stack += Route.Start

            val multiIntent = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
                type = "image/*"
                putParcelableArrayListExtra(
                    Intent.EXTRA_STREAM,
                    arrayListOf(
                        Uri.parse("content://com.example.share/one.jpg"),
                        Uri.parse("content://com.example.share/two.jpg"),
                    ),
                )
            }
            controller.newIntent(multiIntent)
            assertTrue("ACTION_SEND_MULTIPLE with EXTRA_STREAM should mark State.ready", State.ready)
            assertEquals(Route.Pages, Nav.now)

            State.ready = false
            Nav.stack.clear()
            Nav.stack += Route.Start
            controller.newIntent(Intent(Intent.ACTION_SEND))
            assertFalse("ACTION_SEND without extras should be ignored", State.ready)
            assertEquals(Route.Start, Nav.now)
        } finally {
            controller.destroy()
        }
    }

    @Test
    fun workServiceBuildsNotificationActionsAndStopsForeground() {
        val work = Work("translate", "doc1", { "Sample" }, 1f).apply { begin() }
        Jobs.list += work
        val controller = Robolectric.buildService(WorkService::class.java).create()
        try {
            val service = controller.get()
            val shadow = Shadows.shadowOf(service)
            val runningNote = shadow.lastForegroundNotification
            assertNotNull(runningNote)
            assertEquals(2, runningNote.actions.size)
            assertEquals(t("job.pause"), runningNote.actions[0].title.toString())
            assertEquals(t("job.cancel"), runningNote.actions[1].title.toString())

            service.onStartCommand(Intent(service, WorkService::class.java).setAction("pause"), 0, 1)
            assertEquals(Work.Is.paused, work.state)
            val pausedNote = shadow.lastForegroundNotification
            assertNotNull(pausedNote)
            assertEquals(2, pausedNote.actions.size)
            assertEquals(t("job.continue"), pausedNote.actions[0].title.toString())
            assertEquals(t("job.cancel"), pausedNote.actions[1].title.toString())

            Jobs.list.clear()
            service.onStartCommand(Intent(service, WorkService::class.java), 0, 2)
            assertTrue(shadow.isForegroundStopped)
            assertTrue(shadow.notificationShouldRemoved)
            assertTrue(shadow.isStoppedBySelf)
        } finally {
            controller.destroy()
        }
    }

    @Test
    fun translateDecodesHtmlEntities() {
        assertEquals("Tom & Jerry <3's \"tea\"", Translate.decodeHtml("Tom &amp; Jerry &lt;3&#39;s &quot;tea&quot;"))
        assertEquals("घर & आँगन", Translate.decodeHtml("घर &amp; आँगन"))
        assertEquals("Plain text", Translate.decodeHtml("Plain text"))
    }

    @Test
    fun cameraReadsDisplayRotationFromApplicationContext() {
        val appContext = RuntimeEnvironment.getApplication().applicationContext
        val camera = Camera(appContext)
        val dm = appContext.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val display = dm.getDisplay(Display.DEFAULT_DISPLAY)
        assertNotNull(display)

        Shadows.shadowOf(display).setRotation(Surface.ROTATION_0)
        assertEquals(Surface.ROTATION_0, camera.displayRotation())

        Shadows.shadowOf(display).setRotation(Surface.ROTATION_90)
        assertEquals(Surface.ROTATION_90, camera.displayRotation())

        Shadows.shadowOf(display).setRotation(Surface.ROTATION_180)
        assertEquals(Surface.ROTATION_180, camera.displayRotation())

        Shadows.shadowOf(display).setRotation(Surface.ROTATION_270)
        assertEquals(Surface.ROTATION_270, camera.displayRotation())

        val noDisplayContext = object : ContextWrapper(appContext) {
            override fun getSystemService(name: String): Any? = if (name == DISPLAY_SERVICE) null else super.getSystemService(name)
        }
        assertEquals(Surface.ROTATION_0, Camera(noDisplayContext).displayRotation())
    }
}
