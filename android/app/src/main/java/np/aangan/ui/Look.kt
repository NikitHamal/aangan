package np.aangan.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import np.aangan.core.Net

// What the app shares with the look of the web app (web/js/look.js, web/css/look.css): the printed pictures, the logo, paper with a
// corner turned down, the plants of the word garden, and headings whose lines come out equally long.

/** Text whose lines are about equally long, so that no single word is left over on the last one. A longer paragraph is tidy: only its last line is kept from being a single short word. */
@Composable
fun Balanced(text: String, style: TextStyle = Type.body, color: Color = palette.ink, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE, tidy: Boolean = false) {
    val measurer = rememberTextMeasurer(4)
    Text(text, style, color, modifier.layout { m, c ->
        val wide = if (c.hasBoundedWidth) (if (tidy) tidyWidth(measurer, text, style, c.maxWidth) else evenWidth(measurer, text, style, c.maxWidth)) else Constraints.Infinity
        val p = m.measure(c.copy(minWidth = 0, maxWidth = wide))
        layout(p.width.coerceAtLeast(c.minWidth.coerceAtMost(if (c.hasBoundedWidth) c.maxWidth else p.width)), p.height) { p.place(0, 0) }
    }, lines)
}
// Measured a hair narrower than it is shown, because a text that only just fits here may not fit there
/** The narrowest width at which the text still has as few lines as at its full width. */
private fun evenWidth(m: TextMeasurer, text: String, style: TextStyle, most: Int): Int {
    fun lines(w: Int) = m.measure(text, style, constraints = Constraints(maxWidth = w - w / 60)).lineCount
    val n = lines(most)
    if (n < 2 || n > 6 || most < 40) return most
    var low = most / 2; var high = most
    while (high - low > maxOf(4, most / 60)) { val mid = (low + high) / 2; if (lines(mid) <= n) high = mid else low = mid }
    return high
}

/** A little narrower than there is room for, if that brings a second word to a last line that has only a short one. */
private fun tidyWidth(m: TextMeasurer, text: String, style: TextStyle, most: Int): Int {
    if (text.length > 600 || most < 40) return most
    for (step in 0..10) {
        val w = most - most * step / 40
        val l = m.measure(text, style, constraints = Constraints(maxWidth = w - w / 60)); val last = l.lineCount - 1
        if (last < 1 || l.getLineRight(last) - l.getLineLeft(last) >= most * .22f) return w
    }
    return most
}

/** Paper: round corners, and the one at the top right turned down. */
class Folded(private val round: Dp, private val turn: Dp) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline = Outline.Generic(with(density) {
        val r = minOf(round.toPx(), size.minDimension / 2); val f = turn.toPx(); val w = size.width; val h = size.height
        Path().apply { moveTo(0f, r); quadraticTo(0f, 0f, r, 0f); lineTo(w - f, 0f); lineTo(w, f); lineTo(w, h - r); quadraticTo(w, h, w - r, h); lineTo(r, h); quadraticTo(0f, h, 0f, h - r); close() }
    })
}
/** A sheet of coloured paper with its corner turned down. */
fun Modifier.fold(tone: Sheen, round: Dp = 18.dp, turn: Dp = 22.dp) = fold(tone.fill, tone.deep, round, turn)
fun Modifier.fold(fill: Color, deep: Color, round: Dp = 18.dp, turn: Dp = 22.dp) = clip(Folded(round, turn)).background(fill).drawWithContent {
    drawContent()
    val f = turn.toPx(); val r = 8.dp.toPx(); val w = size.width
    drawPath(Path().apply { moveTo(w - f, 0f); lineTo(w - f, f - r); quadraticTo(w - f, f, w - f + r, f); lineTo(w, f); close() }, deep)
}

/** The printed pictures of web/art/plates. They say nothing that the words beside them do not say, so they have no description. */
object Plates {
    private val small = mapOf("b-scan" to 420, "growing-en" to 320, "growing-ne" to 320)
    private val only = setOf("yard-tall", "t-dict-s")
    private val kept = java.util.Collections.synchronizedMap(HashMap<String, ImageBitmap?>())
    private fun name(scene: String, px: Int, dark: Boolean) = scene + (if (scene !in only && px <= (small[scene] ?: 240) * 1.12f) "-s" else "") + if (dark) "-dark" else "-light"
    private fun read(name: String) = runCatching { Net.asset("plates/$name.webp").use { BitmapFactory.decodeStream(it) }?.asImageBitmap() }.getOrNull()
    fun get(scene: String, px: Int, dark: Boolean): ImageBitmap? { val n = name(scene, px, dark); return kept[n] ?: read(n).also { kept[n] = it } }
    fun clear() = kept.clear()
}
@Composable
fun Plate(scene: String, width: Dp, modifier: Modifier = Modifier) {
    val dark = palette.dark
    val px = with(androidx.compose.ui.platform.LocalDensity.current) { width.roundToPx() }
    val image = remember(scene, px, dark) { Plates.get(scene, px, dark) } ?: return
    Image(image, null, modifier.width(width).aspectRatio(image.width / image.height.toFloat()), contentScale = ContentScale.Fit)
}

private val Wall by lazy { path("M26 59V41A15 15 0 0 1 41 26H59A15 15 0 0 1 74 41V59H90V40A30 30 0 0 0 60 10H40A30 30 0 0 0 10 40V59Z") }
private val Pages by lazy { path("M10 56C25 51.5 42 52.5 48.7 63.3V90H40A30 30 0 0 1 10 60ZM90 56C75 51.5 58 52.5 51.3 63.3V90H84A6 6 0 0 0 90 84Z") }
private fun path(d: String) = PathParser().parsePathString(d).toPath()
/** The logo: the letter a, made of a yard wall, an open book and the sun. rise lifts the sun into its place. */
@Composable
fun Logo(size: Dp, modifier: Modifier = Modifier, rise: () -> Float = { 1f }) {
    val p = palette
    Canvas(modifier.size(size)) { scale(this.size.width / 100, Offset.Zero) {
        drawCircle(p.sun, 11.5f, Offset(50f, 43.5f + 34 * (1 - rise()))); drawPath(Wall, p.wall1); drawPath(Pages, p.book)
    } }
}

/** How often a saved word was remembered, as a plant: a seed, then a leaf more each time, then a flower. */
@Composable
fun Sprout(step: Int, modifier: Modifier = Modifier) {
    val p = palette
    val stem = Color(0xFF2F8A5D); val leaf = Color(0xFF3F9D6D)
    Canvas(modifier.size(54.dp, 72.dp)) { scale(size.width / 48, Offset.Zero) {
        val top = 42 - step * 6.4f
        drawPath(Path().apply { moveTo(24f, 46f); quadraticTo(if (step % 2 == 1) 21f else 27f, (46 + top) / 2, 24f, top) }, stem, style = Stroke(2.4f, cap = StrokeCap.Round))
        for (i in 0..minOf(step, 4)) { val y = 41 - i * 6.2f; val s = if (i % 2 == 1) 1 else -1; val r = 11f - i
            drawPath(Path().apply { moveTo(24f, y); relativeQuadraticTo(s * r * .3f, -r * .8f, s * r, -r * .72f); relativeQuadraticTo(-s * r * .1f, r * .86f, -s * r, r * .72f); close() }, leaf) }
        if (step >= 5) for (i in 0 until 6) { val a = i * Math.PI / 3; drawCircle(p.wall1, 3.4f, Offset(24 + 4.6f * kotlin.math.cos(a).toFloat(), top + 4.6f * kotlin.math.sin(a).toFloat())) }
        if (step > 3) drawCircle(p.sun, 3f, Offset(24f, top))
        drawPath(Path().apply { moveTo(12f, 45f); lineTo(36f, 45f); lineTo(36f, 50f); lineTo(34f, 50f); lineTo(31.6f, 62f); lineTo(16.4f, 62f); lineTo(14f, 50f); lineTo(12f, 50f); close() }, p.wall1)
    } }
}

/** The round main button of a card. Without onClick it is only the sign on a card that is pressed as a whole. */
@Composable
fun Disc(icon: String, modifier: Modifier = Modifier, label: String? = null, main: Boolean = true, onClick: (() -> Unit)? = null) = Box(
    modifier.then(if (onClick != null) Modifier.press(onClick = onClick) else Modifier).then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier).size(56.dp).clip(CircleShape).background(if (main) Action else palette.ground).then(if (main) Modifier.border(1.dp, Gold, CircleShape) else Modifier), Alignment.Center,
) { Icon(icon, if (main) Color.White else palette.ink) }

/** The wooden board on which books and documents stand. */
@Composable
fun Plank(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(10.dp).background(palette.wood))
