package np.aangan

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import kotlinx.coroutines.runBlocking
import np.aangan.core.Bring
import np.aangan.core.BringError
import np.aangan.core.Docs
import np.aangan.core.State
import np.aangan.core.Tools
import np.aangan.ui.Overlay
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FilterInputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class BringUriSecurityTest {
    private lateinit var context: Context
    private lateinit var markerFile: File

    @Before
    fun setUp() {
        context = RuntimeEnvironment.getApplication()
        State.ready = false
        Overlay.note = null
        Overlay.clear()
        Nav.stack.clear()
        for (doc in Docs.list) runBlocking { Docs.remove(doc) }
        markerFile = File(context.noBackupFilesDir, "teacher/key.json").apply {
            parentFile?.mkdirs()
            writeText("""{"key":"secret-marker"}""")
        }
    }

    @After
    fun tearDown() {
        for (doc in Docs.list) runBlocking { Docs.remove(doc) }
        markerFile.delete()
        Nav.stack.clear()
        Overlay.note = null
        Overlay.clear()
        Tools.rest()
    }

    private fun waitUntil(timeoutMs: Long = 10_000, condition: () -> Boolean): Boolean {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            ShadowLooper.idleMainLooper(20, TimeUnit.MILLISECONDS)
            if (condition()) return true
            Thread.sleep(20)
        }
        ShadowLooper.idleMainLooper()
        return condition()
    }

    private fun hasNativeLibrary(): Boolean = runCatching {
        System.loadLibrary("aangan")
        true
    }.getOrDefault(false)

    private fun trackingStream(content: ByteArray, readFlag: AtomicBoolean) =
        object : FilterInputStream(ByteArrayInputStream(content)) {
            override fun read(): Int {
                readFlag.set(true)
                return super.read()
            }

            override fun read(b: ByteArray, off: Int, len: Int): Int {
                readFlag.set(true)
                return super.read(b, off, len)
            }
        }

    @Test
    fun allowedRejectsNonContentAndInternalUris() {
        val pkg = context.packageName
        assertFalse(Bring.allowed(context, Uri.fromFile(markerFile)))
        assertFalse(Bring.allowed(context, Uri.parse("FILE://${markerFile.absolutePath}")))
        assertFalse(Bring.allowed(context, Uri.parse("android.resource://$pkg/raw/secret")))
        assertFalse(Bring.allowed(context, Uri.parse("/etc/passwd")))
        assertFalse(Bring.allowed(context, Uri.parse("content:///no/authority")))
        assertFalse(Bring.allowed(context, Uri.parse("content://$pkg/teacher/key.json")))
        assertFalse(Bring.allowed(context, Uri.parse("content://${pkg.uppercase()}/teacher/key.json")))
        assertFalse(Bring.allowed(context, Uri.parse("content://$pkg.fileprovider/files/key.json")))
        assertFalse(Bring.allowed(context, Uri.parse("content://0@$pkg.fileprovider/files/key.json")))

        assertTrue(Bring.allowed(context, Uri.parse("content://com.example.docs/note.txt")))
        assertTrue(Bring.allowed(context, Uri.parse("Content://com.example.docs/note.txt")))
        assertTrue(Bring.allowed(context, Uri.parse("content://${pkg}other.provider/note.txt")))
    }

    @Test
    fun bringFilesAndLookRejectDisallowedUris() {
        val pkg = context.packageName
        val disallowed = listOf(
            Uri.fromFile(markerFile),
            Uri.parse("FILE://${markerFile.absolutePath}"),
            Uri.parse("android.resource://$pkg/raw/secret"),
            Uri.parse("content://$pkg/teacher/key.json"),
            Uri.parse("content://$pkg.fileprovider/teacher/key.json"),
        )
        for (uri in disallowed) {
            val err = assertThrows(BringError::class.java) {
                runBlocking { Bring.files(context, listOf(uri)) }
            }
            assertEquals("Expected BringError(\"bad\") for $uri", "bad", err.kind)
        }
        assertTrue("No document should be imported from disallowed URIs", Docs.list.isEmpty())

        val lookErr = assertThrows(BringError::class.java) {
            Bring.look(context, Uri.fromFile(markerFile))
        }
        assertEquals("bad", lookErr.kind)
        assertFalse("Disallowed look() must not leave cache file", File(context.cacheDir, "look").exists())
    }

    @Test
    fun bringLookImportsValidContentUri() {
        val uri = Uri.parse("content://com.example.photos/pic.png")
        val png = ByteArrayOutputStream().also { out ->
            Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, out)
        }.toByteArray()
        Shadows.shadowOf(context.contentResolver)
            .registerInputStream(uri, ByteArrayInputStream(png))

        val bitmap = Bring.look(context, uri)
        assertEquals(4, bitmap.width)
        assertEquals(4, bitmap.height)
    }

    @Test
    fun bringFilesImportsValidContentUri() {
        val uri = Uri.parse("content://com.example.docs/story.txt")
        val wasRead = AtomicBoolean(false)
        Shadows.shadowOf(context.contentResolver)
            .registerInputStream(uri, trackingStream("Hello from external provider.".toByteArray(), wasRead))

        if (hasNativeLibrary()) {
            val doc = runBlocking { Bring.files(context, listOf(uri)) }
            assertNotNull(doc)
            assertTrue("Valid content:// stream should be read", wasRead.get())
            assertEquals(1, Docs.list.size)
            assertTrue(doc!!.pages.any { "Hello from external provider." in it.text })
        } else {
            // Without host JNI libaangan.so, Bring.text reaches Tools.ask -> Native and throws LinkageError.
            // Verify the URI passed Bring.allowed and Bring.copy read the stream instead of throwing BringError("bad").
            try {
                runBlocking { Bring.files(context, listOf(uri)) }
            } catch (e: BringError) {
                fail("Valid content:// URI should not be rejected with BringError(${e.kind})")
            } catch (_: LinkageError) {
                // Expected when host libaangan.so is not built
            }
            assertTrue("Valid content:// stream should have been opened and read", wasRead.get())
        }
    }

    @Test
    fun mainActivityReceiveDropsDisallowedIntentsWithoutModifyingState() {
        val pkg = context.packageName
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            data = Uri.fromFile(markerFile)
        }
        val controller = Robolectric.buildActivity(MainActivity::class.java, viewIntent).setup()
        ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)

        assertFalse("ACTION_VIEW with file:// must not set State.ready", State.ready)
        assertEquals(Route.Start, Nav.now)
        assertTrue(Docs.list.isEmpty())
        assertNull(Overlay.note)

        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_STREAM, Uri.parse("android.resource://$pkg/raw/secret"))
        }
        controller.newIntent(sendIntent)
        ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)

        assertFalse("ACTION_SEND with android.resource:// must not set State.ready", State.ready)
        assertEquals(Route.Start, Nav.now)
        assertTrue(Docs.list.isEmpty())

        val sendMultipleIntent = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
            type = "text/plain"
            putParcelableArrayListExtra(
                Intent.EXTRA_STREAM,
                arrayListOf(
                    Uri.fromFile(markerFile),
                    Uri.parse("content://$pkg.fileprovider/teacher/key.json"),
                ),
            )
        }
        controller.newIntent(sendMultipleIntent)
        ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)

        assertFalse("ACTION_SEND_MULTIPLE with only disallowed URIs must not set State.ready", State.ready)
        assertEquals(Route.Start, Nav.now)
        assertTrue(Docs.list.isEmpty())

        controller.destroy()
    }

    @Test
    fun mainActivityReceiveImportsValidContentUriAndFiltersDisallowed() {
        val validUri = Uri.parse("content://com.example.docs/shared.txt")
        val wasRead = AtomicBoolean(false)
        Shadows.shadowOf(context.contentResolver)
            .registerInputStream(validUri, trackingStream("Shared content text.".toByteArray(), wasRead))

        val intent = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
            type = "text/plain"
            putParcelableArrayListExtra(
                Intent.EXTRA_STREAM,
                arrayListOf(Uri.fromFile(markerFile), validUri),
            )
        }
        val controller = Robolectric.buildActivity(MainActivity::class.java, intent).setup()

        assertTrue(
            "Valid content:// URI should be opened and read by Bring.files",
            waitUntil { wasRead.get() },
        )
        assertTrue(State.ready)
        if (hasNativeLibrary()) {
            assertTrue(
                "Valid content:// URI should produce a persisted Doc",
                waitUntil { Docs.list.isNotEmpty() && !opens },
            )
            assertEquals(1, Docs.list.size)
            val importedText = Docs.list.first().pages.joinToString("\n") { it.text }
            assertTrue(importedText, "Shared content text." in importedText)
            assertFalse("Private marker file must not be imported", "secret-marker" in importedText)
        } else {
            assertTrue(
                "Private marker file must not be imported",
                Docs.list.none { doc -> doc.pages.any { "secret-marker" in it.text } },
            )
        }

        controller.destroy()
    }
}
