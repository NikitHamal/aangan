package np.aangan.ui

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import np.aangan.core.objects
import org.json.JSONObject
import kotlin.math.roundToInt

private class Scene(val name: String, val w: Float, val h: Float, val focus: Float)

/** The painted wall: five scenes from Kailari side by side between two triangle borders, seen through a window that pans to [at]. */
@Composable
fun Frieze(at: Int, modifier: Modifier = Modifier) = BoxWithConstraints(modifier.clipToBounds().background(palette.wall)) {
    val context = LocalContext.current
    val scenes = remember { read(context) }
    val images = remember { mutableStateListOf<ImageBitmap?>(null, null, null, null, null) }
    LaunchedEffect(Unit) { for (i in scenes.indices) images[i] = withContext(Dispatchers.IO) { context.assets.open(scenes[i].name + ".webp").use { BitmapFactory.decodeStream(it) }?.asImageBitmap() } }
    val h = constraints.maxHeight.toFloat()
    val w = constraints.maxWidth.toFloat()
    val band = (maxWidth * .024f).coerceIn(12.dp, 18.dp)
    val inner = h - 2 * with(androidx.compose.ui.platform.LocalDensity.current) { band.toPx() }
    val widths = scenes.map { it.w * inner / it.h }
    val target = (widths.take(at).sum() + widths[at] * scenes[at].focus - w / 2).coerceIn(0f, maxOf(0f, widths.sum() - w))
    val x by animateFloatAsState(target, tween(1400, easing = CubicBezierEasing(.45f, .05f, .15f, 1f)))
    Canvas(Modifier.fillMaxSize()) {
        val b = band.toPx()
        var left = -x
        for (i in scenes.indices) {
            val image = images[i]
            if (image != null && left < size.width && left + widths[i] > 0) drawImage(image, IntOffset.Zero, IntSize(image.width, image.height), IntOffset(left.roundToInt(), b.roundToInt()), IntSize(widths[i].roundToInt() + 1, (size.height - 2 * b).roundToInt()), filterQuality = FilterQuality.Medium)
            left += widths[i]
        }
        val line = Color(0xFF1D1A18)
        val step = b * 1.7f
        val edge = 2.dp.toPx()
        val triangles = Path()
        var t = -(x % step) - step
        while (t < size.width + step) { triangles.moveTo(t, b - edge / 2); triangles.lineTo(t + step / 2, edge); triangles.lineTo(t + step, b - edge / 2); triangles.close(); t += step }
        for (top in floatArrayOf(0f, size.height - b)) translate(0f, top) {
            drawRect(Color(0xFF25805D), size = Size(size.width, b))
            drawPath(triangles, Color(0xFFD01F42)); drawPath(triangles, line, style = Stroke(1.dp.toPx()))
            for (y in floatArrayOf(edge / 2, b - edge / 2)) drawLine(line, Offset(0f, y), Offset(size.width, y), edge)
        }
    }
}

private fun read(context: Context) = JSONObject(context.assets.open("frieze.json").use { it.reader().readText() }).getJSONArray("scenes").objects().map { Scene(it.getString("name"), it.getInt("w").toFloat(), it.getInt("h").toFloat(), it.getInt("focus") / 1000f) }
