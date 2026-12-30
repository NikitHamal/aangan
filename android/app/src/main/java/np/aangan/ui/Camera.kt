package np.aangan.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.display.DisplayManager
import android.view.Display
import android.view.Surface
import android.view.TextureView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import np.aangan.core.Bring
import kotlin.math.abs

/** The camera, through the interface that every device since Android 5 has. */
@Suppress("DEPRECATION")
class Camera(private val context: Context, private val front: Boolean = false) : TextureView.SurfaceTextureListener, android.hardware.Camera.PreviewCallback {
    private var camera: android.hardware.Camera? = null
    private var turn = 0
    private var frame: ByteArray? = null
    private var w = 0
    private var h = 0
    /** Width over height of the picture as it is seen. */
    var shape by mutableFloatStateOf(.75f)
    var failed by mutableStateOf(false)

    override fun onSurfaceTextureAvailable(s: SurfaceTexture, width: Int, height: Int) {
        try {
            val info = android.hardware.Camera.CameraInfo()
            val id = (0 until android.hardware.Camera.getNumberOfCameras()).firstOrNull { android.hardware.Camera.getCameraInfo(it, info); info.facing == (if (front) android.hardware.Camera.CameraInfo.CAMERA_FACING_FRONT else android.hardware.Camera.CameraInfo.CAMERA_FACING_BACK) } ?: 0
            android.hardware.Camera.getCameraInfo(id, info)
            val c = android.hardware.Camera.open(id).also { camera = it }
            val held = when (displayRotation()) { Surface.ROTATION_90 -> 90; Surface.ROTATION_180 -> 180; Surface.ROTATION_270 -> 270; else -> 0 }
            turn = if (info.facing == android.hardware.Camera.CameraInfo.CAMERA_FACING_FRONT) (360 - (info.orientation + held) % 360) % 360 else (info.orientation - held + 360) % 360
            val p = c.parameters
            fun list(all: List<android.hardware.Camera.Size>, most: Int) = all.filter { maxOf(it.width, it.height) <= most }.ifEmpty { all }.let { fit -> fit.filter { abs(it.width / it.height.toFloat() - 4 / 3f) < .02f }.ifEmpty { fit } }.maxBy { it.width * it.height }
            val see = list(p.supportedPreviewSizes, 1440)
            val take = list(p.supportedPictureSizes, 3300)
            p.setPreviewSize(see.width, see.height); p.setPictureSize(take.width, take.height)
            p.previewFormat = ImageFormat.NV21; p.jpegQuality = 92
            p.supportedFocusModes?.let { m -> listOf("continuous-picture", "auto").firstOrNull { it in m }?.let { p.focusMode = it } }
            c.parameters = p
            w = see.width; h = see.height
            shape = if (turn % 180 == 0) w / h.toFloat() else h / w.toFloat()
            c.setDisplayOrientation(turn); c.setPreviewTexture(s)
            repeat(2) { c.addCallbackBuffer(ByteArray(w * h * 3 / 2)) }
            c.setPreviewCallbackWithBuffer(this)
            c.startPreview()
        } catch (e: Exception) { android.util.Log.w("aangan", e); failed = true; close() }
    }
    override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, width: Int, height: Int) = Unit
    override fun onSurfaceTextureUpdated(s: SurfaceTexture) = Unit
    override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean { close(); return true }
    override fun onPreviewFrame(data: ByteArray, c: android.hardware.Camera) { val old = frame; frame = data; if (old != null) c.addCallbackBuffer(old) }

    /** The newest frame, small and the right way up. */
    fun look(most: Int = 360): Bitmap? {
        val d = frame ?: return null
        val turn = if (front && turn % 180 != 0) 360 - turn else turn
        val side = turn % 180 != 0
        val k = maxOf(1, maxOf(w, h) / most)
        val ow = (if (side) h else w) / k
        val oh = (if (side) w else h) / k
        val px = IntArray(ow * oh)
        for (y in 0 until oh) for (x in 0 until ow) {
            val sx = when (turn) { 90 -> y; 180 -> ow - 1 - x; 270 -> oh - 1 - y; else -> x } * k
            val sy = when (turn) { 90 -> ow - 1 - x; 180 -> oh - 1 - y; 270 -> x; else -> y } * k
            val l = d[sy * w + sx].toInt() and 255
            val c = w * h + (sy shr 1) * w + (sx and 1.inv())
            val v = (d[c].toInt() and 255) - 128
            val u = (d[c + 1].toInt() and 255) - 128
            fun cut(a: Float) = a.toInt().coerceIn(0, 255)
            px[y * ow + x] = 0xFF shl 24 or (cut(l + 1.402f * v) shl 16) or (cut(l - .344f * u - .714f * v) shl 8) or cut(l + 1.772f * u)
        }
        return Bitmap.createBitmap(px, ow, oh, Bitmap.Config.ARGB_8888)
    }
    suspend fun take(): Bitmap? {
        val c = camera ?: return null
        val got = CompletableDeferred<ByteArray?>()
        try { c.takePicture(null, null) { data, _ -> got.complete(data); runCatching { c.startPreview() } } } catch (e: RuntimeException) { return null }
        val data = kotlinx.coroutines.withTimeoutOrNull(6000) { got.await() } ?: return null
        return withContext(Dispatchers.Default) { Bring.open({ BitmapFactory.decodeByteArray(data, 0, data.size, it) }, if (front && turn % 180 != 0) 360 - turn else turn) }
    }
    internal fun displayRotation(): Int = (context.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager)?.getDisplay(Display.DEFAULT_DISPLAY)?.rotation ?: Surface.ROTATION_0
    fun close() { frame = null; camera?.let { runCatching { it.setPreviewCallbackWithBuffer(null); it.stopPreview() }; it.release() }; camera = null }
}
