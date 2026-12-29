package np.aangan.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.Books
import np.aangan.core.State
import np.aangan.core.strings
import np.aangan.core.t
import np.aangan.ui.*
import org.json.JSONObject

/** Getting started: five steps along the painted wall. */
@Composable
fun StartScreen() {
    var at by remember { mutableIntStateOf(0) }
    val finish = { State.ready = true; Nav.stack.clear(); Nav.stack += Route.Read }
    BackHandler(at > 0) { at-- }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(gutter(), 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Text("आँगन", Type.head.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium))
            Segments(listOf("ne" to "नेपाली", "en" to "English"), State.app) { State.app = it }
        }
        Frieze(at, Modifier.fillMaxWidth().height((LocalSpace.current.height * if (wide()) .38f else .29f).coerceIn(150f, 440f).coerceAtMost((LocalSpace.current.height - 550f).coerceAtLeast(150f)).dp))
        AnimatedContent(at, Modifier.weight(1f).fillMaxWidth(), transitionSpec = { ContentTransform(fadeIn(tween(200, 120)), fadeOut(tween(120))) }) { step ->
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(gutter(), 22.dp), if (wide()) Arrangement.Center else Arrangement.Top, Alignment.CenterHorizontally) {
                Column(Modifier.widthIn(max = 700.dp).fillMaxWidth(), Arrangement.spacedBy(16.dp)) { Step(step, finish) }
            }
        }
        Row(Modifier.fillMaxWidth().padding(gutter(), 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { if (at > 0) IconButton("back", t("back"), size = 52.dp) { at-- } }
            Row(horizontalArrangement = Arrangement.spacedBy(if (LocalSpace.current.width < 360) 6.dp else 8.dp)) { for (i in 0..4) { val w by animateDpAsState(if (i == at) 28.dp else 8.dp, open(350)); Box(Modifier.size(w, 8.dp).clip(CircleShape).background(if (i == at) palette.ink else palette.surface3)) } }
            Box(Modifier.weight(1f), Alignment.CenterEnd) { Button(t(when (at) { 0 -> "hello.start"; 4 -> "skip"; else -> "next" }), Modifier.widthIn(min = 112.dp), if (at == 4) Look.plain else Look.gold) { if (at < 4) at++ else finish() } }
        }
    }
}

@Composable
private fun Rows(options: List<Pair<Any, String>>, chosen: Any, columns: Int, onPick: (Any) -> Unit) = Column(Modifier.widthIn(max = 544.dp).selectableGroup(), Arrangement.spacedBy(8.dp)) {
    for (row in options.chunked(columns)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for ((v, name) in row) Chosen(v == chosen, { onPick(v) }, palette.recognition.fill, palette.recognition.ink, palette.surface, Modifier.weight(1f).heightIn(min = 56.dp), 20.dp) { ink -> Text(name, if (v == chosen) Type.name else Type.body, ink, Modifier.fillMaxWidth()) }
    }
}

@Composable
private fun Step(n: Int, finish: () -> Unit) {
    val context = LocalContext.current
    when (n) {
        0 -> { Title(t("hello.title"), Modifier.arrive(0)); Lead(t("hello.text"), Modifier.arrive(2)) }
        1 -> {
            Title(t("home.title"), Modifier.arrive(0))
            Box(Modifier.arrive(2)) { Rows(listOf("thl" to t("thl"), "thr" to t("thr"), "ne" to t("home.ne")), State.home, 1) { State.pickHome(it as String) } }
            var open by remember { mutableStateOf(false) }
            Column(Modifier.arrive(4)) { Text(t("home.other"), Type.body.copy(textDecoration = TextDecoration.Underline), palette.second, Modifier.press { open = !open }.heightIn(min = 44.dp).padding(vertical = 8.dp)); if (open) Text(t("home.other.text")) }
        }
        2 -> { Title(t("class.title"), Modifier.arrive(0)); Box(Modifier.arrive(2)) { Rows(listOf(1, 2, 3, 4, 0).map { it to t(if (it == 0) "class.any" else "class.$it") }, State.level, 2) { State.level = it as Int } } }
        3 -> {
            // Two printed lines from the books, not written for this screen
            val demo = remember(State.home) { JSONObject(context.assets.open("demo.json").use { it.reader().readText() }).strings(State.home) }
            Title(t("bridge.title"), Modifier.arrive(0)); Lead(t("bridge.text"), Modifier.arrive(1))
            Bridge(State.bridge, Modifier.arrive(2)) { State.bridge = it }
            Box(Modifier.arrive(3).heightIn(min = 168.dp), Alignment.CenterStart) { Crossing(demo[0], demo[1], State.home, State.school, State.bridge) }
        }
        else -> {
            Title(t("first.title"), Modifier.arrive(0)); Lead(t("first.text"), Modifier.arrive(1))
            val mine = Books.all.filter { State.home in it.langs && it.id != "603230bd" }
            val fit = mine.filter { State.level == 0 || it.level == State.level }.ifEmpty { mine }.sortedBy { it.size }.take(3)
            if (fit.isEmpty()) Text(t("error.catalog"))
            Row(Modifier.arrive(2), Arrangement.spacedBy(12.dp)) { for (b in fit) BookCard(b, Modifier.weight(1f), small = true, direct = true) { finish(); Nav.go(Route.Reader(b.id)) } }
        }
    }
}
