package np.aangan.screens

import androidx.compose.animation.animateBounds
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*

@Composable
fun PractisePick() {
    val mine = Books.all.filter { Books.isHere(it.id) }
    LazyVerticalGrid(cells(), Modifier.fillMaxSize(), contentPadding = pagePadding(), horizontalArrangement = Arrangement.spacedBy(if (wide()) 20.dp else 14.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        full("top") { Title(t("nav.practise")) }
        full("text") { Column(verticalArrangement = Arrangement.spacedBy(20.dp)) { Lead(t(if (mine.isEmpty()) "practice.first" else "practice.pick")); if (mine.isEmpty()) Button(t("nav.read"), look = Look.gold) { Nav.go(Route.Read) } } }
        items(mine, { it.id }) { b -> BookCard(b) { Nav.go(Route.Quiz(it.id)) } }
    }
}

/** Practice: six questions made from the book that was read. The score only moves the bridge; no one else sees it. */
@Composable
fun QuizScreen(id: String, end: Boolean) {
    val info = remember(id) { Books.book(id) } ?: return LaunchedEffect(id) { Nav.back() }
    val book = rememberBook(id) ?: return
    val home = remember { homeOf(info) }
    val school = remember { schoolOf(info) }
    fun make() = practice(book.pages.indices.map { book.text(it, home) to book.text(it, school) }, seedOf(id, State.progress(id).rounds))
    var list by remember { mutableStateOf(if (end) null else make()) }
    var at by remember { mutableIntStateOf(0) }
    val results = remember { mutableStateListOf<Boolean?>() }
    var moved by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()

    fun begin() { list = make(); at = 0; results.clear() }
    fun forward() {
        at++
        val total = list!!.size
        if (at == total) {
            val right = results.count { it == true }
            val step = nextBridge(State.bridge, right, total)
            moved = step - State.bridge
            State.note(id) { it.copy(rounds = it.rounds + 1, best = maxOf(it.best, right)) }
            State.bridge = step
        }
    }
    fun hear(text: String) { if ((school == "ne" || school == "en") && Tools.has("voice")) scope.launch { runCatching { val s = Tools.say(text, school, .92f); Sound.play(s.pcm, 24000) } } }

    Column(Modifier.fillMaxSize()) {
        val questions = list
        FullHeader(info.name) {
            if (questions != null && at < questions.size) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { for (i in questions.indices) { val r = results.getOrNull(i); Box(Modifier.size(if (r == null) 8.dp else 14.dp, 8.dp).clip(CircleShape).background(when (r) { true -> HomeGreen; false -> SchoolAmber; null -> palette.surface3 })) } }
        }
        BoxWithConstraints(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).heightIn(min = maxHeight).padding(gutter(), 12.dp), Arrangement.spacedBy(20.dp, if (wide()) Alignment.CenterVertically else Alignment.Top), Alignment.CenterHorizontally) {
                Column(Modifier.widthIn(max = 840.dp).fillMaxWidth(), Arrangement.spacedBy(18.dp)) {
                    when {
                        questions == null -> {
                            // The end of a book: a moment for the child before any question
                            Picture("$id/${book.pages.lastIndex}", Modifier.arrive(0).fillMaxWidth().height((LocalSpace.current.height * .4f).dp).clip(RoundedCornerShape(26.dp)).background(palette.surface), 1400, false) { book.picture(book.pages.lastIndex) }
                            Title(t("reader.end"), Modifier.arrive(2)); Row(Modifier.arrive(4), Arrangement.spacedBy(10.dp)) { Button(t("book.practise"), look = Look.gold, onClick = ::begin); Button(t("nav.read")) { Nav.go(Route.Read) } }
                        }
                        questions.isEmpty() -> { Lead(t("practice.few")); Button(t("nav.read"), look = Look.gold) { Nav.go(Route.Read) } }
                        at < questions.size -> key(at) { Ask(book, questions[at], home, school, { ok -> if (results.size == at) results += ok }, ::hear, ::forward) }
                        else -> Score(results.count { it == true }, questions.size, moved, home, school, id, ::begin)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Ask(book: OpenBook, q: Question, home: String, school: String, onResult: (Boolean) -> Unit, hear: (String) -> Unit, forward: () -> Unit) {
    var won by remember { mutableStateOf(false) }
    var said by remember { mutableStateOf("") }
    val missed = remember { mutableStateListOf<Int>() }
    val shake = remember { Animatable(0f) }
    var shaken by remember { mutableIntStateOf(-1) }
    val scope = rememberCoroutineScope()
    fun win(text: String?) { won = true; onResult(true); said = t("practice.right"); text?.let(hear) }
    fun miss(i: Int) { onResult(false); said = t("practice.wrong"); shaken = i; scope.launch { for (x in listOf(-7f, 6f, 0f)) shake.animateTo(x, tween(80)) } }
    fun Modifier.shaking(i: Int) = graphicsLayer { if (shaken == i) translationX = shake.value.dp.toPx() }

    Text(t("practice.${q.kind.name}", "lang" to t(school)), Type.small, palette.third, Modifier.arrive(0))
    Text(q.text, Type.asked, modifier = Modifier.arrive(1))
    when (q.kind) {
        Kind.picture, Kind.meaning -> {
            val picture = q.kind == Kind.picture
            val one: @Composable (Int, Modifier) -> Unit = { i, m ->
                val right = won && i == q.answer
                val fade by animateFloatAsState(if (i in missed) .4f else 1f, tween(300))
                val corner by androidx.compose.animation.core.animateDpAsState(if (right) 28.dp else 18.dp, open(350))
                Box(m.shaking(i).graphicsLayer { alpha = fade }.press(!won && i !in missed) { if (i == q.answer) win(if (picture) null else q.options[i]) else { missed += i; miss(i) } }.clip(RoundedCornerShape(corner)).background(if (right) palette.translit.tide else palette.surface)
                    .then(if (picture && right) Modifier.border(4.dp, HomeGreen, RoundedCornerShape(corner)) else Modifier)) {
                    if (picture) { val n = q.options[i].toInt(); Picture("${book.id}/$n", Modifier.fillMaxSize().semantics { contentDescription = number(i + 1) }, 1400) { book.picture(n) } } else Text(q.options[i], Type.body.copy(fontSize = 18.sp), modifier = Modifier.padding(20.dp, 16.dp))
                }
            }
            if (picture && wide()) Row(Modifier.arrive(2), Arrangement.spacedBy(12.dp)) { for (i in q.options.indices) one(i, Modifier.weight(1f).aspectRatio(4 / 3f)) }
            else Column(Modifier.arrive(2), Arrangement.spacedBy(12.dp)) { for (i in q.options.indices) one(i, if (picture) Modifier.fillMaxWidth().aspectRatio(if (LocalSpace.current.height < 700) 2.1f else 1.75f) else Modifier.fillMaxWidth().heightIn(min = 56.dp)) }
        }
        Kind.order -> {
            val chosen = remember { mutableStateListOf<Int>() }
            fun put(i: Int) {
                if (won) return
                if (i in chosen) { chosen -= i; return }
                chosen += i
                if (chosen.size < q.options.size) return
                val wrong = chosen.indices.firstOrNull { q.options[chosen[it]] != q.words[it] }
                if (wrong == null) win(q.words.joinToString(" ")) else { miss(99); while (chosen.size > wrong) chosen.removeAt(chosen.lastIndex) }
            }
            val tile: @Composable (Int) -> Unit = { i -> Box(Modifier.press { put(i) }.clip(RoundedCornerShape(12.dp)).background(palette.recognition.fill).heightIn(min = 52.dp).padding(16.dp, 10.dp), Alignment.Center) { Text(q.options[i], Type.body.copy(fontSize = 20.sp), palette.recognition.ink) } }
            // Words glide between the line and the bank
            androidx.compose.ui.layout.LookaheadScope {
                val tiles = remember { q.options.indices.map { i -> movableContentOf { Box(Modifier.glide(this@LookaheadScope)) { tile(i) } } } }
                FlowRow(Modifier.arrive(2).shaking(99).fillMaxWidth().heightIn(min = 72.dp).clip(RoundedCornerShape(18.dp)).background(if (won) palette.translit.tide else Color.Transparent).border(1.5.dp, if (won) Color.Transparent else palette.line, RoundedCornerShape(18.dp)).padding(10.dp), Arrangement.spacedBy(10.dp), Arrangement.spacedBy(10.dp)) { for (i in chosen) tiles[i]() }
                FlowRow(Modifier.arrive(3).heightIn(min = 56.dp), Arrangement.spacedBy(10.dp), Arrangement.spacedBy(10.dp)) { for (i in q.options.indices) if (i !in chosen) tiles[i]() }
            }
        }
    }
    Row(Modifier.arrive(3).fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        Text(said, Type.name, if (won) palette.translit.ink else palette.recognition.ink, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
        Button(t("next"), look = Look.gold, enabled = won, onClick = forward)
    }
}

@OptIn(androidx.compose.animation.ExperimentalSharedTransitionApi::class)
private fun Modifier.glide(scope: androidx.compose.ui.layout.LookaheadScope) = animateBounds(scope, boundsTransform = { _, _ -> open(320) })

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Score(right: Int, total: Int, moved: Int, home: String, school: String, id: String, again: () -> Unit) {
    // The score is a small sun: one ray for each question
    val text = t("practice.score", "n" to right, "total" to total)
    Box(Modifier.size(168.dp).semantics { contentDescription = text }, Alignment.Center) {
        for (i in 0 until total) { val grow = remember { Animatable(0f) }; LaunchedEffect(Unit) { kotlinx.coroutines.delay(150L * i); grow.animateTo(1f, open(500)) }; Box(Modifier.graphicsLayer { rotationZ = 360f / total * i }.size(16.dp, 158.dp)) { Box(Modifier.graphicsLayer { scaleY = grow.value }.size(16.dp, 30.dp).clip(CircleShape).background(if (i < right) SchoolAmber else palette.surface3)) } }
        Box(Modifier.size(80.dp).clip(CircleShape).background(SchoolAmber), Alignment.Center) { Text(number(right), Type.title.copy(fontSize = 44.sp), Color(0xFF16120E)) }
    }
    Title(text, Modifier.arrive(2))
    Lead(if (moved > 0) t("practice.up", "lang" to t(school)) else if (moved < 0) t("practice.down", "lang" to t(home)) else t("practice.stay"), Modifier.arrive(4))
    FlowRow(Modifier.arrive(6), Arrangement.spacedBy(10.dp), Arrangement.spacedBy(10.dp)) { Button(t("practice.more"), look = Look.gold, onClick = again); Button(t("book.open")) { Nav.swap(Route.Reader(id)) }; Button(t("nav.read"), look = Look.quiet) { Nav.go(Route.Read) } }
}
