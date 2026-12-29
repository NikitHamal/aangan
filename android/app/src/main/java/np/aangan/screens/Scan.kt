package np.aangan.screens

import android.graphics.Bitmap
import android.os.SystemClock
import android.view.TextureView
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
// A small grey picture of the page, to tell whether it is the one that was just taken
private fun glance(flat: Bitmap): FloatArray { val s = Bitmap.createScaledBitmap(flat, 24, 32, true); val p = IntArray(768); s.getPixels(p, 0, 24, 0, 0, 24, 32); s.recycle(); val g = FloatArray(768) { (p[it] shr 8 and 255).toFloat() }; val m = g.average().toFloat(); return FloatArray(768) { g[it] - m } }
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
    val taken = remember { mutableStateListOf<PendingPage>() }
    var auto by remember { mutableStateOf(true) }
    var sheet by remember { mutableStateOf<FloatArray?>(null) }
    var still by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var seen by remember { mutableStateOf<FloatArray?>(null) }
    var retakeAt by remember { mutableStateOf<Int?>(null) }
    val flash = remember { Animatable(0f) }
    val list = rememberLazyListState()

    suspend fun take() {
        if (busy || Overlay.sheet != null) return
        busy = true; still = 0
        try {
            val whole = camera.take() ?: return
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            scope.launch { flash.snapTo(.75f); flash.animateTo(0f, tween(350)) }
            val one = withContext(Dispatchers.Default) {
                try {
                    val pending = Bring.prepare(whole)
                    val quad = Bring.corners(whole)
                    seen = if (quad != null) { val f = Bring.flatten(whole, quad, 320); try { glance(f) } finally { f.recycle() } } else null
                    pending
                } finally { whole.recycle() }
            }
            val slot = retakeAt
            if (slot != null && slot in taken.indices) {
                taken[slot] = one
                retakeAt = null
                list.animateScrollToItem(slot)
            } else {
                taken += one
                list.animateScrollToItem(taken.lastIndex)
            }
        } catch (e: OutOfMemoryError) { Overlay.say(t("bring.bad")) } finally { busy = false }
    }
    LaunchedEffect(allowed) {
        var last: FloatArray? = null
        var wait = 0L
        while (isActive) {
            delay(110)
            if (busy || Overlay.sheet != null) continue
            val (now, small) = withContext(Dispatchers.Default) { camera.look()?.let { Bring.corners(it) to it } } ?: continue
            val before = last
            val moved = if (now != null && before != null) (0..3).maxOf { hypot(now[it * 2] - before[it * 2], now[it * 2 + 1] - before[it * 2 + 1]) } else 1f
            still = if (moved < .018f) still + 1 else 0
            last = now; sheet = now
            if (auto && still >= 6 && now != null && SystemClock.uptimeMillis() > wait) {
                if (differs(withContext(Dispatchers.Default) { val f = Bring.flatten(small, now, 320); try { glance(f) } finally { f.recycle() } }, seen)) take()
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
                Box(Modifier.animateItem().graphicsLayer { alpha = come.value; translationY = (1 - come.value) * -60.dp.toPx(); val s = 1.6f - .6f * come.value; scaleX = s; scaleY = s }.press(label = t("scan.review.page", "n" to i + 1)) {
                    openReviewSheet(
                        items = taken,
                        startIndex = i,
                        isImport = false,
                        onRetake = { slot, close -> retakeAt = slot; close() },
                        onDone = { close -> close() },
                    )
                }.height(76.dp).clip(RoundedCornerShape(10.dp)).semantics { contentDescription = t("scan.review.page", "n" to i + 1) }) {
                    Image(x.thumb, null, Modifier.fillMaxHeight(), contentScale = ContentScale.FillHeight)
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
                        val shots = withContext(Dispatchers.Default) { taken.map { if (it.dirty) Bring.reflatten(it).shot else it.shot } }
                        val doc = into?.let(Docs::find)
                        if (doc != null) { val from = doc.pages.size; Docs.addPages(doc, shots.map { Page(it.w, it.h) }, shots.map { it.picture }); Nav.go(Route.Pages); Nav.go(Route.Read(doc.id, from)) }
                        else { val fresh = Bring.shots(shots); Nav.swap(Route.Read(fresh.id)) }
                    }
                }
            }
        }
    }
}
