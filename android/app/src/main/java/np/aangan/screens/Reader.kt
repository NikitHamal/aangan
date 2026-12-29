package np.aangan.screens

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*

/** The home language to show: the chosen one, or the one this book has. */
fun homeOf(b: Book): String = Books.langsOf(b).let { all -> if (State.home in all) State.home else all.firstOrNull { it == "thl" || it == "thr" } ?: all.firstOrNull { it != State.school } ?: "" }
fun schoolOf(b: Book): String = if (State.school in Books.langsOf(b) && State.school != homeOf(b)) State.school else "ne"

/** Opens a book for a screen and closes it when the screen goes. */
@Composable
fun rememberBook(id: String): OpenBook? {
    var book by remember(id) { mutableStateOf<OpenBook?>(null) }
    LaunchedEffect(id) { try { book = Books.open(id) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Nav.back() } }
    DisposableEffect(id) { onDispose { book?.close() } }
    return book
}

/** Asks for the microphone when it is first needed. */
@Composable
fun rememberMicrophone(): suspend () -> Boolean {
    val context = LocalContext.current
    var waiting by remember { mutableStateOf<CompletableDeferred<Boolean>?>(null) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (!ok) Overlay.say(t("mic.denied")); waiting?.complete(ok) }
    return { ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED || CompletableDeferred<Boolean>().also { waiting = it; ask.launch(Manifest.permission.RECORD_AUDIO) }.await() }
}

@Composable
fun FullHeader(title: String, count: String = "", part: Float? = null, onClose: () -> Unit = Nav::back, actions: @Composable RowScope.() -> Unit = {}) = Column {
    Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(start = gutter() - 10.dp, end = gutter()), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        IconButton("close", t("close"), onClick = onClose)
        Text(title, Type.name, modifier = Modifier.weight(1f), lines = 1)
        if (count.isNotEmpty() && LocalSpace.current.width >= 360) Text(count, Type.small, palette.third)
        actions()
    }
    part?.let { Meter(it, height = 3.dp, corner = 0.dp) }
}

@Composable
fun ReaderScreen(id: String) {
    val info = remember(id) { Books.book(id) } ?: return LaunchedEffect(id) { Nav.back() }
    val book = rememberBook(id) ?: return
    val home = remember { homeOf(info) }
    val school = remember { schoolOf(info) }
    val last = book.pages.lastIndex
    var page by remember { mutableIntStateOf(State.progress(id).let { if (it.done) 0 else it.page.coerceIn(0, last) }) }
    var way by remember { mutableIntStateOf(0) }
    val slide = remember { Animatable(1f) }
    val scope = rememberCoroutineScope()
    val marks = remember { Marks() }
    var playing by remember { mutableStateOf<Boolean?>(null) }
    var work by remember { mutableStateOf<Job?>(null) }
    // Reading aloud: null when quiet, else what the button says
    var ear by remember { mutableStateOf<String?>(null) }
    var stopEar by remember { mutableStateOf(false) }
    var loud by remember { mutableFloatStateOf(0f) }
    var message by remember { mutableStateOf<String?>(null) }
    var action by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    var sentence by remember { mutableIntStateOf(0) }
    val microphone = rememberMicrophone()

    val homeText = remember(page, Books.layers.toList()) { book.text(page, home) }
    val schoolText = remember(page, Books.layers.toList()) { book.text(page, school) }
    val step = if (homeText.isEmpty()) 4 else if (schoolText.isEmpty()) 1 else State.bridge
    // The helper hears Nepali only, and only a line the child can see
    val aloudHome = if (school == "ne" && step > 1 && schoolText.isNotEmpty()) false else if (home == "ne" && step < 4 && homeText.isNotEmpty()) true else null

    fun quiet() { work?.cancel(); work = null; playing = null; ear = null; loud = 0f; marks.clear() }
    fun turn(by: Int) {
        if (page + by < 0) return
        quiet(); message = null; action = null; sentence = 0
        if (page + by > last) { State.note(id) { it.copy(page = 0, done = true) }; Nav.swap(Route.Quiz(id, true)); return }
        page += by; way = by
        scope.launch { slide.snapTo(0f); slide.animateTo(1f, open(460)) }
    }
    LaunchedEffect(page) { State.note(id) { it.copy(page = page) }; Pictures.get("$id/${page + 1}", 1400) { book.picture(page + 1) } }
    DisposableEffect(Unit) { onDispose { quiet() } }

    fun hear(isHome: Boolean) {
        val again = playing == isHome
        quiet()
        if (again) return
        val lang = if (isHome) home else school
        val text = if (isHome) homeText else schoolText
        work = scope.launch {
            val layer = Books.soundOf(id, page, lang)
            if (layer != null) { playing = isHome; runCatching { Sound.playWav(Books.readSound(layer, page)) } }
            else if (lang == "ne" || lang == "en") {
                if (!need("voice")) return@launch
                playing = isHome
                val list = words(text)
                val owner = list.flatMapIndexed { i, w -> w.split(' ').map { i } }  // "word ।" is one word here and two to the voice
                try { val s = Tools.say(list.joinToString(" "), lang, .92f); Sound.play(s.pcm, 24000, s.marks) { marks.only(isHome, owner.getOrElse(it) { -1 }, Mark.now) } } catch (e: IllegalStateException) { if (e is kotlinx.coroutines.CancellationException) throw e }
            } else { message = t("reader.nospeech"); action = t("reader.record") to { Nav.go(Route.Begin(id, lang)) } }
            playing = null; marks.clear()
        }
    }
    fun sayWord(isHome: Boolean, i: Int) {
        val lang = if (isHome) home else school
        if (lang != "ne" && lang != "en" || ear != null) return
        if (!Tools.has("voice")) return hear(isHome)
        val word = words(if (isHome) homeText else schoolText).getOrNull(i) ?: return
        work?.cancel(); playing = null
        work = scope.launch { try { val s = Tools.say(word, lang, .85f); marks.only(isHome, i, Mark.now); Sound.play(s.pcm, 24000) } finally { marks.only(isHome, -1, Mark.now) } }
    }
    fun listen() {
        if (ear != null) { stopEar = true; return }
        val isHome = aloudHome ?: return
        val all = sentences(if (isHome) homeText else schoolText)
        if (all.isEmpty()) return
        quiet(); message = null; action = null
        work = scope.launch {
            if (!need("ear") || !microphone()) return@launch
            Tools.warm("ear")
            val n = sentence.coerceAtMost(all.lastIndex)
            val list = words(all[n])
            val from = all.take(n).sumOf { words(it).size }
            for (i in list.indices) marks.of(isHome)[from + i] = Mark.ask
            message = t("ear.note"); ear = t("ear.listening"); stopEar = false
            val wave = Sound.record(true, 20, { !stopEar }) { loud = it }
            loud = 0f
            if (wave == null) { ear = null; marks.clear(); message = null; Overlay.say(t("mic.denied")); return@launch }
            ear = t("tool.opening")
            val heard = try { Tools.follow(wave, list.joinToString(" ")) } catch (e: IllegalStateException) { if (e is kotlinx.coroutines.CancellationException) throw e; null }
            ear = null; marks.clear()
            if (heard == null || heard.text.isBlank()) { message = t("ear.none"); return@launch }
            // Joined signs such as "word ।" count as one word on the page, so the scores are shared out again
            var at = 0
            val scores = list.map { w -> val k = w.split(' ').size; (at until at + k).maxOf { heard.words.getOrElse(it) { 0 } }.also { at += k } }
            val good = scores.count { it >= 60 }
            message = if (good == list.size) t("ear.all") else t("ear.result", "n" to good, "total" to list.size)
            if (n < all.lastIndex && good * 3 >= list.size * 2) action = t("reader.nextsentence") to { sentence++; listen() }
            for ((i, s) in scores.withIndex()) { marks.of(isHome)[from + i] = if (s >= 60) Mark.good else Mark.soft; delay(70) }
        }
    }

    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    val across = LocalSpace.current.let { it.width > it.height }
    val shape = book.pages[page].let { if (it.h > 0) it.w.toFloat() / it.h else 1.33f }.coerceIn(1.05f, 2.4f)
    Column(Modifier.fillMaxSize().focusRequester(focus).focusable().onKeyEvent { e ->
        if (e.type != KeyEventType.KeyDown) return@onKeyEvent false
        when (e.key) { Key.DirectionRight, Key.PageDown -> turn(1); Key.DirectionLeft, Key.PageUp -> turn(-1); Key.One -> State.bridge = 1; Key.Two -> State.bridge = 2; Key.Three -> State.bridge = 3; Key.Four -> State.bridge = 4; else -> return@onKeyEvent false }
        true
    }) {
        FullHeader(info.name, t("reader.page", "n" to page + 1, "total" to book.pages.size), (page + 1f) / book.pages.size)
        val picture: @Composable (Modifier) -> Unit = { m ->
            var drag by remember { mutableFloatStateOf(0f) }
            Box(m.clipToBounds().background(palette.surface).draggable(rememberDraggableState { drag += it }, Orientation.Horizontal, onDragStarted = { drag = 0f }, onDragStopped = { v -> if (kotlin.math.abs(drag) > 100 || kotlin.math.abs(v) > 900) turn(if (drag < 0) 1 else -1) })) {
                val k = 1 - slide.value
                if (way != 0 && k > 0 && page - way in 0..last) Picture("$id/${page - way}", Modifier.fillMaxSize().graphicsLayer { val g = slide.value; translationX = -way * .18f * size.width * g; scaleX = 1 - .06f * g; scaleY = scaleX; alpha = (1 - g * 1.3f).coerceAtLeast(0f) }, 1400, false) { book.picture(page - way) }
                key(page) { Picture("$id/$page", Modifier.fillMaxSize().graphicsLayer { translationX = way * .34f * size.width * (1 - slide.value); alpha = slide.value }, 1400, false) { book.picture(page) } }
            }
        }
        val text: @Composable (Modifier) -> Unit = { m ->
            Column(m) {
                Box(Modifier.weight(1f).fillMaxWidth().verticalScroll(key(page) { rememberScrollState() }), if (across) Alignment.CenterStart else Alignment.TopStart) {
                    key(page) { Crossing(homeText, schoolText, home, school, State.bridge, Modifier.fillMaxWidth().padding(vertical = 10.dp).graphicsLayer { translationX = way * 40.dp.toPx() * (1 - slide.value); alpha = slide.value }, marks, playing, ::hear, ::sayWord) }
                }
                message?.let { Text(it, if (ear != null) Type.compact else Type.body, if (ear != null) palette.third else palette.ink, Modifier.padding(vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
                action?.let { (name, go) -> Button(name, Modifier.padding(bottom = 10.dp), icon = "mic", onClick = go) }
                if (aloudHome != null) VoiceButton(ear ?: t("reader.aloud"), ear == t("ear.listening"), loud, ear != t("tool.opening"), Modifier.padding(bottom = 4.dp)) { listen() }
            }
        }
        if (across) Row(Modifier.weight(1f).fillMaxWidth().padding(horizontal = gutter()).padding(top = 14.dp), Arrangement.spacedBy(32.dp)) { picture(Modifier.weight(1.15f).fillMaxHeight().clip(RoundedCornerShape(26.dp))); text(Modifier.weight(1f).fillMaxHeight()) }
        else { picture(Modifier.fillMaxWidth().height(minOf(LocalSpace.current.width / shape, LocalSpace.current.height * .46f).dp)); text(Modifier.weight(1f).fillMaxWidth().padding(horizontal = gutter())) }
        val round = if (LocalSpace.current.width < 360) 48.dp else 56.dp
        Row(Modifier.fillMaxWidth().padding(gutter(), 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            if (page > 0) IconButton("back", t("back"), size = round, look = Look.plain) { turn(-1) } else Spacer(Modifier.size(round))
            Bridge(State.bridge) { State.bridge = it }
            IconButton("next", t("next"), size = round, look = Look.gold) { turn(1) }
        }
    }
}

@Composable
fun VoiceButton(text: String, on: Boolean, loud: Float, enabled: Boolean = true, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val p = palette
    val grow by androidx.compose.animation.core.animateFloatAsState(1 + loud * .6f, androidx.compose.animation.core.tween(90))
    val ink = if (on) p.ground else p.voice.ink
    Row(modifier.press(enabled, onClick = onClick).clip(RoundedCornerShape(24.dp)).background(if (on) p.voice.ink else p.voice.fill).heightIn(min = 48.dp).padding(20.dp, 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Icon("mic", ink, modifier = Modifier.graphicsLayer { scaleX = grow; scaleY = grow }); Text(text, Type.name, ink) }
}

/** Asks before a tool is downloaded, wherever it is first needed. True when it is here, or came just now. */
suspend fun need(id: String): Boolean {
    if (Tools.has(id)) return true
    val tool = try { Tools.list().first { it.id == id } } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Overlay.say(t("error.net")); return false }
    val answer = CompletableDeferred<Boolean>()
    Overlay.sheet = Sheet(t("tool.$id"), { answer.complete(Tools.has(id)) }) { close ->
        val scope = rememberCoroutineScope()
        val part = Tools.coming[id]
        Lead(t("tool.$id.text"))
        part?.let { Meter(it, height = 6.dp) }
        Button(if (part != null) t("downloading", "p" to (part * 100).toInt()) else t("tool.get", "size" to sizeText(tool.size)), look = Look.gold, icon = "download", enabled = part == null) { scope.launch { if (fetchTool(id)) close() } }
        Credit(tool)
    }
    return answer.await()
}
suspend fun fetchTool(id: String): Boolean = try { Tools.get(id); true } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { Overlay.say(t("error." + ((e as? DownloadError)?.kind ?: "net"))); false }

@Composable
fun Credit(tool: Tools.Tool) {
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    Text(tool.credit, Type.compact.copy(textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline), palette.third, Modifier.press { runCatching { uri.openUri(tool.link) } }.padding(vertical = 6.dp))
}
