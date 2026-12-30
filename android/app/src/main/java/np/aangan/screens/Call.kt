package np.aangan.screens

import android.view.TextureView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.Ask
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*

/** A call with Habre: the face, the board, what is being said, and the few things a call needs. */
@Composable
fun CallScreen() {
    val call = Teacher.call
    LaunchedEffect(call == null) { if (call == null && Nav.now == Route.Call) { if (Nav.stack.size > 1) Nav.back() else Nav.go(Route.Teacher) } }
    if (call == null) return
    DisposableEffect(call) { onDispose { Teacher.camera(0) } }
    val board = call.board.takeIf { call.open }
    var isBig by remember { mutableStateOf(false) }
    val hands = remember(call) { BoardHands({ Teacher.showBoard(false) }, { Teacher.showBoard(true) }) { isBig = it } }
    val wide = wide() && LocalSpace.current.width >= 900
    val space = LocalSpace.current
    val side = gutter()
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = side - 10.dp, end = side), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            IconButton("down", t("call.away")) { Nav.back() }
            Text(t("teacher.name"), Type.name)
            Text(if (call.busy.isNotEmpty()) t("did.${call.busy}") else t("state." + if (Teacher.mood == "happy") call.state else Teacher.mood), Type.small, palette.second, Modifier.weight(1f), 1)
            var clock by remember { mutableIntStateOf(call.seconds()) }
            LaunchedEffect(call) { while (true) { clock = call.seconds(); delay(500) } }
            Text(Teacher.clock(clock), Type.small, palette.third)
        }
        val big = min(320.dp, min((space.width * .74f).dp, (space.height * .44f).dp))
        val face by motionDpAsState(if (board != null && !wide) 104.dp else if (board != null) min(big, (space.width * .28f).dp) else big, open(500))
        if (board != null && isBig) BoardView(board, Modifier.weight(1f).fillMaxWidth().padding(horizontal = side).padding(bottom = 12.dp), hands, true)
        else if (board != null && wide) Row(Modifier.weight(1f).fillMaxWidth().padding(horizontal = side), Arrangement.spacedBy(12.dp)) {
            BoardView(board, Modifier.weight(1.5f).fillMaxHeight().padding(bottom = 12.dp), hands)
            Column(Modifier.weight(1f).fillMaxHeight().padding(bottom = 12.dp).clip(RoundedCornerShape(26.dp)).background(palette.indigo.fill).padding(16.dp), Arrangement.spacedBy(20.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Who(call, face); Captions(call, true, Modifier) }
        } else if (board != null) {
            Row(Modifier.fillMaxWidth().padding(horizontal = side).padding(bottom = 10.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) { Who(call, face); Captions(call, false, Modifier.weight(1f).heightIn(max = 104.dp)) }
            BoardView(board, Modifier.weight(1f).fillMaxWidth().padding(horizontal = side).padding(bottom = 12.dp), hands)
        } else Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal = side).clip(RoundedCornerShape(26.dp)).background(palette.indigo.fill).padding(16.dp), Arrangement.spacedBy(20.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { Who(call, face); Captions(call, true, Modifier.weight(1f, false)) }
        val scope = rememberCoroutineScope()
        Row(Modifier.align(Alignment.CenterHorizontally).widthIn(max = 520.dp).fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 12.dp, bottom = 14.dp), Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally)) {
            Act(if (call.muted) "mic-off" else "mic", "call.mic", call.muted) { Teacher.mute(!call.muted) }
            Act("camera", "call.camera", call.camera != 0) { scope.launch { if (call.camera != 0) Teacher.camera(0) else if (Ask.allow(android.Manifest.permission.CAMERA)) Teacher.camera(1) else Overlay.say(t("camera.denied")) } }
            Act("write", "call.write") { Overlay.show(t("teacher.write")) { close -> var text by remember { mutableStateOf("") }; Writing("", t("teacher.write")) { text = it }; Button(t("teacher.send"), look = Look.gold, icon = "send", enabled = text.isNotBlank()) { Teacher.write(text.trim()); close() } } }
            Act("board", "call.board", call.open) { call.open = !call.open }
            Act("phone-end", "call.end", end = true) { Teacher.hangUp() }
        }
    }
}
@Composable
private fun Act(icon: String, name: String, on: Boolean = false, end: Boolean = false, onClick: () -> Unit) =
    Box(Modifier.press(onClick = onClick).semantics { contentDescription = t(name); if (!end && icon != "write") toggleableState = if (on) ToggleableState.On else ToggleableState.Off }.size(52.dp).clip(CircleShape).background(if (end) palette.wall1 else if (on) palette.ink else palette.surface2), Alignment.Center) { Icon(icon, if (end) Color.White else if (on) palette.ground else palette.ink) }
@Composable
private fun Captions(call: Teacher.Call, middle: Boolean, modifier: Modifier) {
    val scroll = rememberScrollState()
    val last = call.lines.takeLast(3)
    val theirs = last.lastOrNull { it.who == "teacher" }?.text.orEmpty()
    LaunchedEffect(theirs) { scroll.scrollTo(scroll.maxValue) }
    LaunchedEffect(scroll.maxValue) { scroll.scrollTo(scroll.maxValue) }
    val way = if (middle) TextAlign.Center else TextAlign.Start
    Column(modifier.widthIn(max = 672.dp).fillMaxWidth().then(if (middle) Modifier.heightIn(max = (LocalSpace.current.height * .34f).dp) else Modifier).verticalScroll(scroll), Arrangement.spacedBy(10.dp)) {
        last.lastOrNull { it.who == "me" }?.let { if (middle && it.text.isNotEmpty()) Text(it.text, Type.body.copy(textAlign = way), palette.third, Modifier.fillMaxWidth()) }
        if (theirs.isNotEmpty()) Text(theirs, (if (middle) Type.body.copy(fontSize = 17.sp, lineHeight = 27.sp) else Type.body).copy(textAlign = way), modifier = Modifier.fillMaxWidth())
    }
}
@Composable
private fun Who(call: Teacher.Call, size: Dp) = Box(Modifier.size(size)) {
    Avatar(size)
    if (call.camera != 0) key(call.camera) { Eye(call, Modifier.align(Alignment.BottomEnd).offset(12.dp).width(size * if (size < 150.dp) .6f else .38f)) }
}
/** What the teacher sees: a picture a second goes to it. */
@Composable
private fun Eye(call: Teacher.Call, modifier: Modifier) {
    val context = LocalContext.current
    val camera = remember { Camera(context.applicationContext, call.camera == 2) }
    DisposableEffect(Unit) { val lens: suspend () -> android.graphics.Bitmap? = { camera.take() ?: withContext(Dispatchers.Default) { camera.look(1440) } }; call.lens = lens; onDispose { if (call.lens === lens) call.lens = null; camera.close() } }
    LaunchedEffect(camera.failed) { if (camera.failed) { Overlay.say(t("camera.denied")); Teacher.camera(0) } }
    LaunchedEffect(Unit) { while (true) { delay(1000); withContext(Dispatchers.Default) { camera.look(900)?.let { Hand.jpeg(it) } }?.let(call::picture) } }
    Box(modifier.aspectRatio(camera.shape).clip(RoundedCornerShape(18.dp)).background(Color(0xFF0B0C10)).border(3.dp, palette.ground, RoundedCornerShape(18.dp)).semantics { contentDescription = t("call.camera") }) {
        AndroidView({ TextureView(it).apply { surfaceTextureListener = camera } }, Modifier.fillMaxSize())
        IconButton("flip", t("call.flip"), Modifier.align(Alignment.BottomEnd), tint = Color.White) { Teacher.camera(3 - call.camera) }
    }
}
