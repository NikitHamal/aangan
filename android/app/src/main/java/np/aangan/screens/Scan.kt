package np.aangan.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.os.SystemClock
import android.view.Surface
import android.view.TextureView
import android.view.WindowManager
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import np.aangan.Ask
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import kotlin.math.abs
import kotlin.math.hypot

/** The back camera through the old interface, which every device from Android 5 on has. */
@Suppress("DEPRECATION")
private class Camera(private val context: Context) : TextureView.SurfaceTextureListener, android.hardware.Camera.PreviewCallback {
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
            val id = (0 until android.hardware.Camera.getNumberOfCameras()).firstOrNull { android.hardware.Camera.getCameraInfo(it, info); info.facing == android.hardware.Camera.CameraInfo.CAMERA_FACING_BACK } ?: 0
            android.hardware.Camera.getCameraInfo(id, info)
            val c = android.hardware.Camera.open(id).also { camera = it }
            val held = when ((context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).defaultDisplay.rotation) { Surface.ROTATION_90 -> 90; Surface.ROTATION_180 -> 180; Surface.ROTATION_270 -> 270; else -> 0 }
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

    /** The newest frame, small and the right way up, for finding the sheet. */
    fun look(): Bitmap? {
        val d = frame ?: return null
        val side = turn % 180 != 0
        val k = maxOf(1, maxOf(w, h) / 360)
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
        return withContext(Dispatchers.Default) { Bring.open({ BitmapFactory.decodeByteArray(data, 0, data.size, it) }, turn) }
    }
    fun close() { frame = null; camera?.let { runCatching { it.setPreviewCallbackWithBuffer(null); it.stopPreview() }; it.release() }; camera = null }
}

private class Taken(val shot: Shot, val face: ImageBitmap)
// A small grey picture of the page, to tell whether it is the one that was just taken
private fun glance(flat: Bitmap): FloatArray { val s = Bitmap.createScaledBitmap(flat, 24, 32, true); val p = IntArray(768); s.getPixels(p, 0, 24, 0, 0, 24, 32); val g = FloatArray(768) { (p[it] shr 8 and 255).toFloat() }; val m = g.average().toFloat(); return FloatArray(768) { g[it] - m } }
private fun differs(a: FloatArray?, b: FloatArray?) = a == null || b == null || a.indices.sumOf { abs(a[it] - b[it]).toDouble() } / 768 > 7

/** The scanner: point at a page and hold still. It finds the sheet, takes it, and waits for the next one. */
@Composable
fun ScanScreen(into: String?) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    var allowed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { if (Ask.allow(android.Manifest.permission.CAMERA)) allowed = true else { Overlay.say(t("scan.denied")); Nav.back() } }
    val camera = remember { Camera(context.applicationContext) }
    DisposableEffect(Unit) { onDispose { camera.close() } }
    LaunchedEffect(camera.failed) { if (camera.failed) { Overlay.say(t("scan.denied")); Nav.back() } }
    val taken = remember { mutableStateListOf<Taken>() }
    var auto by remember { mutableStateOf(true) }
    var sheet by remember { mutableStateOf<FloatArray?>(null) }
    var still by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var seen by remember { mutableStateOf<FloatArray?>(null) }
    val flash = remember { Animatable(0f) }
    val list = rememberLazyListState()

    suspend fun take() {
        if (busy) return
        busy = true; still = 0
        try {
            val whole = camera.take() ?: return
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            scope.launch { flash.snapTo(.75f); flash.animateTo(0f, tween(350)) }
            val one = withContext(Dispatchers.Default) {
                val quad = Bring.corners(whole)
                val flat = Bring.flatten(whole, quad)
                seen = if (quad != null) glance(flat) else null
                Taken(Bring.shot(flat), Bitmap.createScaledBitmap(flat, maxOf(1, 220 * flat.width / flat.height), 220, true).asImageBitmap())
            }
            taken += one
            list.animateScrollToItem(taken.lastIndex)
        } catch (e: OutOfMemoryError) { Overlay.say(t("bring.bad")) } finally { busy = false }
    }
    LaunchedEffect(allowed) {
        var last: FloatArray? = null
        var wait = 0L
        while (isActive) {
            delay(110)
            if (busy) continue
            val (now, small) = withContext(Dispatchers.Default) { camera.look()?.let { Bring.corners(it) to it } } ?: continue
            val before = last
            val moved = if (now != null && before != null) (0..3).maxOf { hypot(now[it * 2] - before[it * 2], now[it * 2 + 1] - before[it * 2 + 1]) } else 1f
            still = if (moved < .018f) still + 1 else 0
            last = now; sheet = now
            if (auto && still >= 6 && now != null && SystemClock.uptimeMillis() > wait) {
                if (differs(withContext(Dispatchers.Default) { glance(Bring.flatten(small, now, 320)) }, seen)) take()
                wait = SystemClock.uptimeMillis() + 1200; still = 0; last = null
            }
        }
    }
    Column(Modifier.fillMaxSize().background(Color(0xFF0B0C10)).windowInsetsPadding(WindowInsets.safeDrawing)) {
        Row(Modifier.fillMaxWidth().padding(gutter(), 10.dp), Arrangement.SpaceBetween) {
            IconButton("close", t("close"), tint = Color.White) { Nav.back() }
            Toggle(t("scan.auto"), auto, Color(0xFF234A30), Color(0xFFC9F0D2), Color(0xFF212229)) { auto = !auto }
        }
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().clipToBounds(), Alignment.Center) {
            val w = maxOf(maxWidth, maxHeight * camera.shape)
            val h = w / camera.shape
            if (allowed) AndroidView({ TextureView(it).apply { surfaceTextureListener = camera } }, Modifier.requiredSize(w, h))
            val sure by animateFloatAsState((still / 6f).coerceAtMost(1f), tween(120))
            Canvas(Modifier.requiredSize(w, h)) {
                sheet?.let { q ->
                    val path = Path().apply { moveTo(q[0] * size.width, q[1] * size.height); for (i in 1..3) lineTo(q[i * 2] * size.width, q[i * 2 + 1] * size.height); close() }
                    drawPath(path, SchoolAmber, alpha = .12f + sure * .25f); drawPath(path, SchoolAmber, style = Stroke(4.dp.toPx(), join = StrokeJoin.Round))
                }
                if (flash.value > 0) drawRect(Color.White, alpha = flash.value)
            }
        }
        LazyRow(Modifier.fillMaxWidth().height(96.dp), list, PaddingValues(gutter(), 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(taken, { _, x -> System.identityHashCode(x) }) { i, x ->
                val come = remember { Animatable(0f) }
                LaunchedEffect(Unit) { come.animateTo(1f, open(450)) }
                Box(Modifier.animateItem().graphicsLayer { alpha = come.value; translationY = (1 - come.value) * -60.dp.toPx(); val s = 1.6f - .6f * come.value; scaleX = s; scaleY = s }.press(label = t("scan.remove", "n" to i + 1)) { taken.remove(x) }.height(76.dp).clip(RoundedCornerShape(10.dp)).semantics { contentDescription = t("scan.remove", "n" to i + 1) }) {
                    Image(x.face, null, Modifier.fillMaxHeight(), contentScale = ContentScale.FillHeight)
                    Box(Modifier.align(Alignment.TopEnd).padding(3.dp).size(20.dp).clip(CircleShape).background(Color(0xFF0B0C10)), Alignment.Center) { Icon("close", Color.White, 14.dp) }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(gutter(), 6.dp).padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Spacer(Modifier.weight(1f))
            Box(Modifier.press(!busy) { scope.launch { take() } }.size(78.dp).border(3.dp, Color.White, CircleShape).padding(8.dp).clip(CircleShape).background(Color.White).semantics { contentDescription = t("scan.take") })
            Box(Modifier.weight(1f), Alignment.CenterEnd) {
                if (taken.isNotEmpty()) Button(t("scan.done", "n" to taken.size), look = Look.gold, enabled = !busy) {
                    busy = true
                    scope.launch {
                        val shots = taken.map { it.shot }
                        val doc = into?.let(Docs::find)
                        if (doc != null) { val from = doc.pages.size; Docs.addPages(doc, shots.map { Page(it.w, it.h) }, shots.map { it.picture }); Nav.go(Route.Pages); Nav.go(Route.Read(doc.id, from)) }
                        else { val fresh = Bring.shots(shots); Nav.swap(Route.Read(fresh.id)) }
                    }
                }
            }
        }
    }
}
