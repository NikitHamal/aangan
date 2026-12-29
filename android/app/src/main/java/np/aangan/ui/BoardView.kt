package np.aangan.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import np.aangan.core.Board
import np.aangan.core.Chalk

/** The teacher's board. New lines and strokes are drawn in one after the other; what is there stays still. */
@Composable
fun BoardView(board: Board, modifier: Modifier = Modifier, live: Boolean = true, scrolls: Boolean = true) {
    val scroll = rememberScrollState()
    if (scrolls && live) LaunchedEffect(board) { delay(80); scroll.animateScrollTo(scroll.maxValue, open(600)) }
    // How many lines were there before the newest ones came
    val seen = remember { intArrayOf(if (live) 0 else Int.MAX_VALUE, 0, 0) }
    if (seen[2] != board.turn) { seen[2] = board.turn; seen[0] = 0; seen[1] = 0 }
    if (live && board.items.size != seen[1]) { seen[0] = seen[1]; seen[1] = board.items.size }
    Column(modifier.clip(RoundedCornerShape(26.dp)).background(palette.surface).then(if (scrolls) Modifier.verticalScroll(scroll) else Modifier).padding(24.dp, 22.dp), Arrangement.spacedBy(14.dp)) {
        if (board.title.isNotEmpty()) Head(board.title)
        board.items.forEachIndexed { i, x -> key(board.turn, i) { Row1(x, if (i < seen[0]) -1 else i - seen[0]) } }
    }
}
@Composable
private fun Row1(x: Chalk, order: Int) {
    if (x.kind == "drawing") return Drawing(x, order)
    val still = calm() || order < 0
    val come = remember { Animatable(if (still) 1f else 0f) }
    LaunchedEffect(Unit) { if (!still) { delay(order * 260L); come.animateTo(1f, open(620)) } }
    val m = Modifier.graphicsLayer { alpha = minOf(1f, come.value * 2); translationY = (1 - come.value) * 12.dp.toPx() }.drawWithContent { clipRect(right = if (come.value >= 1f) Float.MAX_VALUE else size.width * come.value, top = -40f, bottom = size.height + 40f) { this@drawWithContent.drawContent() } }
    val body = Type.body.copy(fontSize = 19.sp, lineHeight = 29.sp)
    when (x.kind) {
        "step" -> Row(m, Arrangement.spacedBy(12.dp)) { Box(Modifier.size(32.dp).clip(CircleShape).background(palette.indigo.fill), Alignment.Center) { Text(np.aangan.core.number(x.n.toIntOrNull() ?: 0), Type.label, palette.indigo.ink) }; Text(x.text, body, modifier = Modifier.weight(1f)) }
        "sum" -> Text(x.text, body.copy(fontSize = 25.sp, lineHeight = 38.sp, fontWeight = FontWeight.Light), modifier = m)
        "answer", "ask" -> { val tone = if (x.kind == "answer") palette.translit else palette.recognition; Row(m.clip(RoundedCornerShape(18.dp)).background(tone.fill).padding(18.dp, 12.dp), Arrangement.spacedBy(12.dp)) { if (x.kind == "answer") Icon("check", tone.ink, modifier = Modifier.padding(top = 2.dp)); Text(x.text, body.copy(fontWeight = FontWeight.Medium), tone.ink) } }
        else -> Text(x.text, body, modifier = m)
    }
}

private class Pen(val path: Path, val colour: String, val dash: Boolean, val full: Boolean, val from: Float, val ms: Float)
@Composable
private fun Drawing(x: Chalk, order: Int) {
    val still = calm() || order < 0
    var all = 0f
    val pens = remember(x) {
        all = 0f
        x.shapes.flatMap { s -> s.strokes.map { d ->
            val p = Path().apply { moveTo(d[0], d[1]); for (i in 2 until d.size - 5 step 6) cubicTo(d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]) }
            val ms = minOf(700f, 160 + PathMeasure().apply { setPath(p, false) }.length * 5)
            Pen(p, s.colour, s.dash, s.full, all, ms).also { all += ms * .8f }
        } } to all
    }
    val time = remember { Animatable(if (still) 1f else 0f) }
    val whole = pens.second + 700
    LaunchedEffect(Unit) { if (!still) { delay(order * 260L); time.animateTo(1f, tween(whole.toInt(), easing = LinearEasing)) } }
    val p = palette
    fun ink(c: String): Color = when (c) { "red" -> p.accent; "green" -> p.translit.ink; "blue" -> p.indigo.ink; "gold" -> p.recognition.ink; else -> p.ink }
    val measure = rememberTextMeasurer()
    Canvas(Modifier.widthIn(max = 560.dp).fillMaxWidth().aspectRatio(104f / (x.h + 4))) {
        val k = size.width / 104f
        val at = time.value * whole
        drawContext.canvas.save(); drawContext.canvas.scale(k, k); drawContext.canvas.translate(2f, 2f)
        for (pen in pens.first) {
            val part = ((at - pen.from) / pen.ms).coerceIn(0f, 1f)
            if (part <= 0f) continue
            val c = ink(pen.colour)
            if (pen.full) drawPath(pen.path, c, alpha = part)
            else if (pen.dash) drawPath(pen.path, c, alpha = part, style = Stroke(.8f, cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2f, 2f))))
            else {
                val m = PathMeasure().apply { setPath(pen.path, false) }
                val some = if (part >= 1f) pen.path else Path().also { m.getSegment(0f, m.length * part, it, true) }
                drawPath(some, c, style = Stroke(.8f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
        }
        drawContext.canvas.restore()
        val shown = if (still) 1f else ((at - pens.second) / 500f).coerceIn(0f, 1f)
        if (shown > 0) for (s in x.shapes) if (s.text.isNotEmpty()) {
            val words = measure.measure(s.text, Type.body.copy(fontSize = (4.4f * k).toSp(), lineHeight = (6f * k).toSp()))
            translate((s.x + 2) * k, (s.y + 2) * k - words.firstBaseline) { drawText(words, ink(s.colour), alpha = shown) }
        }
    }
}
