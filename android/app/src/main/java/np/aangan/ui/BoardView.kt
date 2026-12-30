package np.aangan.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationState
import androidx.compose.animation.core.animateDecay
import androidx.compose.animation.splineBasedDecay
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.Ask
import np.aangan.core.Board
import np.aangan.core.Chalk
import np.aangan.core.t
import org.json.JSONArray
import org.json.JSONObject

/** What a call gives the board, where the reader may draw. drawn: they paused. look: Habre should look. big: fill the screen or not. */
class BoardHands(val drawn: () -> Unit, val look: () -> Unit, val big: (Boolean) -> Unit)
private val COLOURS = listOf("", "red", "blue", "green")

/** The board: the teacher's drawings come in stroke by stroke, and in a call the reader can draw on them, zoom and keep them. */
@Composable
fun BoardView(board: Board, modifier: Modifier = Modifier, hands: BoardHands? = null, isBig: Boolean = false) {
    val wood = palette.wood
    // A blackboard in a wooden frame, in both themes
    CompositionLocalProvider(LocalPalette provides Slate) { Slab(board, modifier.clip(RoundedCornerShape(14.dp)).background(wood).padding(7.dp).clip(RoundedCornerShape(8.dp)), hands, isBig) }
}
@Composable
private fun Slab(board: Board, modifier: Modifier, hands: BoardHands?, isBig: Boolean) {
    val scope = rememberCoroutineScope()
    val had = board.marks.isNotEmpty()
    var tool by remember(board) { mutableStateOf(if (hands != null && !had) "pen" else "") }
    var ink by remember { mutableStateOf("") }
    val pause = remember { arrayOfNulls<Job>(1) }
    fun paused() { pause[0]?.cancel(); pause[0] = scope.launch { delay(1200); hands?.drawn?.invoke() } }
    LaunchedEffect(board) { board.ready() }
    Column(modifier.background(palette.surface).padding(start = 12.dp, end = 6.dp, top = 4.dp, bottom = 12.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), Arrangement.spacedBy(if (tool.isEmpty()) 0.dp else 2.dp), Alignment.CenterVertically) {
            if (tool.isEmpty()) {
                Text(if (had) board.title else "", Type.body.copy(fontSize = 16.sp, lineHeight = 22.sp), modifier = Modifier.weight(1f).padding(start = 6.dp), lines = 2)
                if (hands != null) IconButton("pen", t("board.pen")) { tool = "pen" }
                if (hands != null && had) IconButton("eye", t("board.look")) { hands.look() }
                if (had) IconButton("download", t("board.save")) { save(board) }
                if (hands != null) IconButton(if (isBig) "smaller" else "bigger", t(if (isBig) "board.smaller" else "board.bigger")) { hands.big(!isBig) }
            } else Row(Modifier.widthIn(max = 360.dp).fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                for (c in COLOURS) { val on = tool == "pen" && ink == c; val name = t("board.ink." + c.ifEmpty { "dark" }); Box(Modifier.press { ink = c; tool = "pen" }.size(38.dp, 44.dp).clip(CircleShape).background(if (on) palette.surface3 else Color.Transparent).semantics { contentDescription = name; toggleableState = if (on) ToggleableState.On else ToggleableState.Off }, Alignment.Center) { Box(Modifier.size(20.dp).clip(CircleShape).background(inkOf(c))) } }
                IconButton("rub", t("board.rub"), Modifier.clip(CircleShape).background(if (tool == "rub") palette.surface3 else Color.Transparent)) { tool = "rub" }
                IconButton("undo", t("board.undo")) { scope.launch { board.change("undo") }; paused() }
                IconButton("check", t("board.done")) { tool = "" }
            }
        }
        BoxWithConstraints(Modifier.fillMaxWidth().then(if (hands != null) Modifier.weight(1f) else Modifier).padding(end = 6.dp).clipToBounds()) {
            // As large as its place allows, all of it in sight if that needs no shrinking. It keeps its size while the pen is out.
            val kept = remember(board) { floatArrayOf(1f) }
            val across = (maxWidth.value - 12) / board.width
            if (tool.isEmpty() || kept[0] > across) { board.marks; kept[0] = minOf(if (hands != null) 1.7f else 1.35f, across, if (hands != null) maxOf(1f, maxHeight.value / (board.high + 22)) else 9f).coerceAtLeast(.4f) }
            val base = kept[0]
            Sheet(board, base, if (hands != null) Modifier.fillMaxSize() else Modifier.fillMaxWidth().height(((board.high + 14) * base).dp), hands != null, tool, ink, { tool = "pen" }, ::paused)
        }
    }
}
@Composable
private fun inkOf(c: String) = when (c) { "red" -> palette.accent; "blue" -> palette.indigo.ink; "green" -> palette.translit.ink; else -> palette.ink }
private fun save(board: Board) = Overlay.show(t("board.save")) { close ->
    val context = LocalContext.current.applicationContext
    val name = board.title.replace(Regex("[\\\\/:*?\"<>|\\s]+"), " ").trim().ifEmpty { t("call.board") }
    // The sheet closes at once, so this work belongs to the app and not to the sheet
    fun give(file: String, kind: String, bytes: suspend () -> ByteArray) { close(); kotlinx.coroutines.MainScope().launch { Ask.saveAs(file, kind)?.let { to -> val b = bytes(); withContext(Dispatchers.IO) { runCatching { context.contentResolver.openOutputStream(to)!!.use { it.write(b) } } } } } }
    Button(t("board.picture"), icon = "image") { give("$name.png", "image/png") { withContext(Dispatchers.Default) { java.io.ByteArrayOutputStream().also { Chalk(context).photo(board, 2400).compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() } } }
    Button(t("board.file"), icon = "shapes") { give("$name.excalidraw", "application/octet-stream") { board.file().toByteArray() } }
}

@Composable
private fun Sheet(board: Board, base: Float, modifier: Modifier, moves: Boolean, tool: String, ink: String, onPen: () -> Unit, onPause: () -> Unit) {
    val scope = rememberCoroutineScope()
    val chalk = LocalContext.current.applicationContext.let { remember { Chalk(it) } }
    val density = LocalDensity.current.density
    val unit = density * base  // pixels for one step on the board, before zooming
    var zoom by remember { mutableFloatStateOf(1f) }
    var from by remember { mutableStateOf(Offset.Zero) }  // how far it is scrolled, in pixels
    var space by remember { mutableStateOf(androidx.compose.ui.geometry.Size.Zero) }
    val drawing by rememberUpdatedState(tool)
    val colour by rememberUpdatedState(ink)
    val air = 8 * density
    fun bound(o: Offset, z: Float = zoom): Offset {
        val k = unit * z
        val wide = board.width * k; val high = (board.high + if (drawing.isEmpty()) 14 else 160) * k + air
        val x = if (wide <= space.width) -(space.width - wide) / 2 else o.x.coerceIn(0f, wide - space.width)
        return Offset(x, o.y.coerceIn(0f, maxOf(0f, high - space.height)))
    }
    // The clock runs only while something is being drawn
    val calm = calm()
    var now by remember { mutableLongStateOf(-1L) }
    LaunchedEffect(board.marks, calm) {
        if (calm || board.marks.none { it.born > 0 && android.os.SystemClock.uptimeMillis() < it.born + it.at + it.ms }) { now = -1; return@LaunchedEffect }
        val until = board.marks.maxOf { it.born + it.at + it.ms }
        val start = android.os.SystemClock.uptimeMillis(); val first = withFrameMillis { it }
        do { now = start + withFrameMillis { it } - first } while (now < until)
        now = -1
    }
    // New writing comes into view
    LaunchedEffect(board.fresh) {
        if (!moves || board.fresh.isEmpty() || space.height == 0f) return@LaunchedEffect
        val k = unit * zoom
        val top = board.fresh.minOf { it.top } * k - 12 * density
        val to = bound(Offset(0f, minOf(top, (board.high + 14) * k + air - space.height)))
        val start = from
        Animatable(0f).snapOrAnimateTo(1f, calm, open(600)) { from = bound(Offset(start.x, start.y + (to.y - start.y) * value)) }
    }
    var wet by remember { mutableStateOf<List<Offset>>(emptyList()) }
    fun rub(p: Offset) { scope.launch { board.change("rub", JSONObject().put("x", p.x).put("y", p.y).put("r", 12f * density / unit / zoom)) } }
    fun place(p: Offset): Offset { val o = bound(from); val k = unit * zoom; return Offset((p.x + o.x) / k, (p.y + o.y - air) / k) }
    val touch = if (!moves) Modifier else Modifier.pointerInput(board, unit) {
        val decay = splineBasedDecay<Float>(this)
        var fling: Job? = null
        awaitEachGesture {
            val first = awaitFirstDown(requireUnconsumed = false)
            fling?.cancel()
            if (first.type == PointerType.Stylus && drawing.isEmpty()) onPen()
            val pen = if (first.type == PointerType.Stylus && drawing.isEmpty()) "pen" else drawing
            var two = false
            var mine = if (pen.isEmpty()) emptyList() else listOf(place(first.position))
            if (pen == "rub") rub(mine[0]) else wet = mine
            if (pen.isNotEmpty()) first.consume()
            val speed = VelocityTracker()
            while (true) {
                val e = awaitPointerEvent()
                val down = e.changes.filter { it.pressed }
                if (down.isEmpty()) break
                if (down.size > 1) {  // two fingers zoom and move the board, also while the pen is out
                    if (!two) { two = true; mine = emptyList(); wet = mine }
                    val a = down[0]; val b = down[1]
                    val was = (a.previousPosition + b.previousPosition) / 2f; val mid = (a.position + b.position) / 2f
                    val far = (a.previousPosition - b.previousPosition).getDistance()
                    val z = (zoom * if (far > 1f) (a.position - b.position).getDistance() / far else 1f).coerceIn(1f, 5f)
                    val o = bound(from)
                    from = bound(Offset((was.x + o.x) * z / zoom - mid.x, (was.y + o.y - air) * z / zoom + air - mid.y), z); zoom = z
                } else if (!two && pen.isNotEmpty()) {
                    val c = down[0]
                    for (p in c.historical.map { it.position } + c.position) { val q = place(p); if ((q - mine.last()).getDistance() > 1.2f) { mine = mine + q; if (pen == "rub") rub(q) else wet = mine } }
                } else if (!two) { speed.addPosition(down[0].uptimeMillis, down[0].position); from = bound(from - down[0].positionChange()) }
                e.changes.forEach { it.consume() }
            }
            if (pen.isEmpty() && !two) {
                val v = speed.calculateVelocity().y; var last = 0f
                if (kotlin.math.abs(v) > 200) fling = scope.launch { AnimationState(0f, -v).animateDecay(decay) { from = bound(from + Offset(0f, value - last)); last = value } }
            } else if (mine.isNotEmpty()) {
                if (pen == "pen") { val done = mine; scope.launch { board.change("ink", JSONObject().put("p", JSONArray(done.flatMap { listOf(it.x.toDouble(), it.y.toDouble()) })).put("ink", colour).put("w", 3.4)); if (wet === done) wet = emptyList() } }
                onPause()
            }
        }
    }
    val p = palette
    val colours = remember(p) { mapOf("" to Tone(p.surface2, p.ink, p.surface3), "red" to Tone(p.voice.fill, p.accent, p.voice.tide), "green" to p.translit, "blue" to p.indigo, "gold" to p.recognition, "grey" to Tone(p.surface2, p.third, p.surface3), "faint" to Tone(p.surface2, p.line, p.surface3), "ground" to Tone(p.surface, p.surface, p.surface)) }
    val marks = board.marks
    val spoken = remember(marks) { board.spoken }
    Canvas(modifier.onSizeChanged { space = androidx.compose.ui.geometry.Size(it.width.toFloat(), it.height.toFloat()) }.then(touch).semantics { contentDescription = spoken }) {
        val k = unit * zoom; val o = bound(from)
        val c = drawContext.canvas.nativeCanvas
        c.save(); c.translate(-o.x, air - o.y); c.scale(k, k)
        chalk.draw(c, marks, now) { name, pale -> (colours[name] ?: colours.getValue("")).let { if (pale) it.fill else it.ink }.toArgb() }
        c.restore()
        if (wet.isNotEmpty()) {
            val path = Path(); wet.forEachIndexed { i, q -> val x = q.x * k - o.x; val y = q.y * k + air - o.y; if (i == 0) path.moveTo(x, y) else path.lineTo(x, y) }
            if (wet.size == 1) path.lineTo(wet[0].x * k - o.x + .1f, wet[0].y * k + air - o.y)
            drawPath(path, colours[colour]?.ink ?: p.ink, style = Stroke(3.6f * k, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}
