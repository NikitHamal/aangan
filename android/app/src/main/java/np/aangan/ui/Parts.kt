package np.aangan.ui

import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.FocusInteraction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import np.aangan.Ask
import np.aangan.core.*
import org.json.JSONObject

/** Room around a page with tabs. */
@Composable
fun pagePadding(side: Dp = gutter()): PaddingValues {
    val bars = WindowInsets.safeDrawing.asPaddingValues()
    return PaddingValues(side, bars.calculateTopPadding() + if (wide()) 28.dp else 14.dp, side, bars.calculateBottomPadding() + Dock.high + if (wide()) 40.dp else 92.dp)
}

@Composable
fun Dots(count: Int, at: Int, done: List<Color> = emptyList()) = Row(horizontalArrangement = Arrangement.spacedBy(if (LocalSpace.current.width < 360) 6.dp else 8.dp), verticalAlignment = Alignment.CenterVertically) {
    for (i in 0 until count) { val w by motionDpAsState(if (i == at) 28.dp else if (i < done.size) 14.dp else 8.dp, open(350)); Box(Modifier.size(w, 8.dp).clip(CircleShape).background(if (i == at) palette.ink else done.getOrElse(i) { palette.surface3 })) }
}

/** A gold line that runs along the foot while something is being opened. */
@Composable
fun Modifier.busy(on: Boolean): Modifier {
    if (!on) return this
    val at by motionInfiniteFloat(-1f, 1f, infiniteRepeatable(tween(1200, easing = Ease)), restingValue = 0f, label = "busy")
    return drawWithContent { drawContent(); drawRect(SchoolAmber, Offset(size.width * at, size.height - 4.dp.toPx()), Size(size.width, 4.dp.toPx())) }
}

@Composable
fun Credit(tool: Tools.Tool) {
    val uri = LocalUriHandler.current
    Box(Modifier.press { runCatching { uri.openUri(tool.link) } }.heightIn(min = 44.dp).padding(vertical = 6.dp), Alignment.CenterStart) {
        Balanced(tool.credit, Type.compact.copy(textDecoration = TextDecoration.Underline), palette.third)
    }
}

fun errorOf(e: Exception) = t("error." + ((e as? DownloadError)?.kind ?: "net"))
suspend fun fetchTool(id: String): Boolean = try { Jobs.download(id); Tools.has(id) } catch (e: CancellationException) { throw e } catch (e: Exception) { Overlay.say(errorOf(e)); false }

/** Asks before a tool is downloaded, wherever it is first needed. True when it is here, or was downloaded just now. With patient it also waits for a download that goes on after the card was closed. */
suspend fun need(id: String, patient: Boolean = false): Boolean {
    if (Tools.has(id)) return true
    val tool = Tools.list().first { it.id == id }
    val done = CompletableDeferred<Boolean>()
    Overlay.show(t("tool.$id"), { done.complete(Tools.has(id)) }) { close ->
        val scope = rememberCoroutineScope()
        val part = Tools.coming[id]
        Lead(t("tool.$id.text"))
        if (part != null) Meter(part, height = 6.dp)
        Button(if (part != null) t("downloading", "p" to (part * 100).toInt()) else t("tool.get", "size" to sizeText(tool.size)), look = Look.gold, icon = "download", enabled = part == null) { scope.launch { if (fetchTool(id)) close() } }
        Credit(tool)
    }
    return done.await() || patient && Jobs.find("download", id) != null && fetchTool(id)
}

/** Asks once before the first translation, because the text goes to a service on the internet. */
suspend fun canTranslate(from: String, patient: Boolean = false): Boolean {
    if (Translate.way(from) != null) return true
    val done = CompletableDeferred<Unit>()
    Overlay.show(t("tr.title"), { done.complete(Unit) }) { close ->
        Lead(t("tr.ask"))
        Answers { Button(t("tr.yes"), look = Look.gold, icon = "translate") { State.online = true; close() }; Button(t("tr.no"), onClick = close) }
    }
    done.await()
    return State.online
}

/** The answers to a question, side by side or under each other when they need more room. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Answers(content: @Composable () -> Unit) = FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }

/** The microphone, for one phrase. Pressing again ends it early. */
class Dictation(private val scope: CoroutineScope) {
    var on by mutableStateOf(false); private set
    var busy by mutableStateOf(false); private set
    var loud by mutableFloatStateOf(0f); private set
    fun stop() { on = false }
    fun press(onText: (String) -> Unit) {
        if (on) { on = false; return }
        scope.launch {
            if (!need("ear")) return@launch
            Tools.warm("ear")
            if (!Ask.allow(android.Manifest.permission.RECORD_AUDIO)) { Overlay.say(t("mic.denied")); return@launch }
            on = true
            val wave = try { Sound.record(pause = true, most = 20, going = { on }) { loud = it } } finally { on = false; loud = 0f }
            if (wave == null) { Overlay.say(t("mic.denied")); return@launch }
            if (wave.size < 5000) return@launch
            busy = true
            try { val s = Tools.dictate(wave); if (s.isEmpty()) Overlay.say(t("ear.none")) else onText(s) } catch (_: IllegalStateException) { Overlay.say(t("ear.none")) } finally { busy = false }
        }
    }
}

private val ROMAN = Regex("[A-Za-z']+$")
private val ENDED = Regex("([A-Za-z']+)([\\s.,!?।]+)$")

/** Where a text box stands: line is a search field, pill the one under a chat, box a few lines on a sheet, page a whole screen. */
enum class Room { line, pill, box, page }

/** The text box used everywhere: type Nepali with Roman letters, or say it. */
@Composable
fun Writing(start: String, label: String, modifier: Modifier = Modifier, kind: Room = Room.box, before: @Composable () -> Unit = {}, after: (@Composable () -> Unit)? = null, onChange: (String) -> Unit) {
    var value by remember { mutableStateOf(TextFieldValue(start, TextRange(start.length))) }
    var roman by remember { mutableStateOf(false) }
    var choices by remember { mutableStateOf(emptyList<String>()) }
    val scope = rememberCoroutineScope()
    val mic = remember { Dictation(scope) }
    DisposableEffect(Unit) { onDispose { mic.stop() } }
    // Words may wait here while the model opens. One that is replaced moves the places of those after it
    val waiting = remember { mutableListOf<IntArray>() }
    fun put(from: Int, was: String, now: String) {
        if (!value.text.startsWith(was, from)) return
        for (w in waiting) if (w[0] > from) w[0] += now.length - was.length
        val caret = value.selection.start.let { if (it >= from + was.length) it + now.length - was.length else it }
        value = TextFieldValue(value.text.replaceRange(from, from + was.length, now), TextRange(caret)); onChange(value.text)
    }
    fun typed(v: TextFieldValue) {
        val fresh = v.text != value.text
        value = v
        if (!fresh) return
        onChange(v.text)
        if (!roman) return
        val head = v.text.substring(0, v.selection.start)
        val ended = ENDED.find(head)
        val word = ROMAN.find(head)?.value
        scope.launch {
            if (ended != null) { choices = emptyList(); val w = ended.groupValues[1]; val at = intArrayOf(ended.range.first); waiting += at; val now = runCatching { Tools.convert(w) }.getOrDefault(w); waiting -= at; put(at[0], w, now) }
            else choices = if (word == null) emptyList() else runCatching { Tools.choices(word) }.getOrDefault(emptyList()).also { if (ROMAN.find(value.text.substring(0, value.selection.start))?.value != word) return@launch }
        }
    }
    val source = remember { MutableInteractionSource() }
    val line = kind == Room.line
    val style = Type.body.copy(fontSize = 15.sp, lineHeight = if (kind == Room.page) 26.sp else 23.sp)
    val editor: @Composable (Modifier) -> Unit = { m ->
        BasicTextField(value, ::typed, m.semantics { contentDescription = label }, textStyle = style.copy(color = palette.ink), singleLine = line, cursorBrush = SolidColor(palette.accent), interactionSource = source,
            keyboardOptions = if (roman) KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Password) else KeyboardOptions.Default) { inner -> Box(contentAlignment = if (line || kind == Room.pill) Alignment.CenterStart else Alignment.TopStart) { if (value.text.isEmpty()) Text(label, style, palette.third, lines = if (kind == Room.page || kind == Room.box) 3 else 1); inner() } }
    }
    val letters: @Composable () -> Unit = {
        Box(Modifier.size(44.dp).clip(CircleShape).background(if (roman) palette.ink else Color.Transparent).toggleable(roman, role = Role.Switch) { scope.launch { if (roman || need("keys")) { roman = !roman; choices = emptyList(); if (roman) Tools.warm("keys") } } }.semantics { contentDescription = t("write.roman") }, Alignment.Center) { Text("अ", Type.name.copy(fontSize = 18.sp, lineHeight = 24.sp), if (roman) palette.ground else palette.ink) }
    }
    val speak: @Composable () -> Unit = {
        Box(Modifier.press(!mic.busy) { mic.press { s ->
            if (line) { value = TextFieldValue(s, TextRange(s.length)); onChange(s) }
            else { val at = value.selection.start; val gap = if (at > 0 && !value.text[at - 1].isWhitespace()) " " else ""; val whole = value.text.replaceRange(at, at, "$gap$s "); value = TextFieldValue(whole, TextRange(at + gap.length + s.length + 1)); onChange(whole) }
        } }.size(44.dp).graphicsLayer { alpha = if (mic.busy) .45f else 1f }.clip(CircleShape).background(if (mic.on) palette.voice.ink else Color.Transparent).semantics { contentDescription = t("write.speak") }, Alignment.Center) {
            Icon("mic", if (mic.on) palette.ground else palette.voice.ink, modifier = Modifier.graphicsLayer { val s = 1 + mic.loud * .6f; scaleX = s; scaleY = s })
        }
    }
    val guesses: @Composable () -> Unit = {
        if (choices.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp)) {
            for ((i, w) in choices.withIndex()) Box(Modifier.press { ROMAN.find(value.text.substring(0, value.selection.start))?.let { put(it.range.first, it.value, if (line) w else "$w "); choices = emptyList() } }.clip(CircleShape).background(if (i == 0) palette.translit.tide else palette.translit.fill).heightIn(min = 44.dp).padding(16.dp, 8.dp), Alignment.Center) { Text(w, Type.body, palette.translit.ink, lines = 1) }
        }
    }
    var focus by remember { mutableStateOf(false) }
    LaunchedEffect(source) { source.interactions.collect { if (it is FocusInteraction) focus = it is FocusInteraction.Focus } }
    val edge = if (focus) palette.ink else palette.line
    when (kind) {
        Room.line -> Column(modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
            Row(Modifier.fillMaxWidth().border(1.dp, edge, CircleShape).heightIn(min = 54.dp).padding(start = 20.dp, end = 5.dp), verticalAlignment = Alignment.CenterVertically) { editor(Modifier.weight(1f)); letters(); speak() }
            guesses()
        }
        Room.pill -> Column(modifier.fillMaxWidth().clip(RoundedCornerShape(27.dp)).background(palette.surface).padding(5.dp), Arrangement.spacedBy(6.dp)) {
            guesses()
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) { before(); editor(Modifier.weight(1f).heightIn(min = 44.dp, max = 180.dp).padding(6.dp, 10.dp)); letters(); if (after == null || mic.on || mic.busy) speak() else after() }
        }
        Room.box -> Column(modifier.fillMaxWidth().border(1.dp, edge, RoundedCornerShape(20.dp)).padding(5.dp), Arrangement.spacedBy(4.dp)) {
            editor(Modifier.fillMaxWidth().heightIn(min = 92.dp, max = 260.dp).padding(13.dp, 10.dp)); guesses()
            Row(Modifier.fillMaxWidth(), Arrangement.End) { letters(); speak() }
        }
        Room.page -> Column(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
            editor(Modifier.weight(1f).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(palette.sheet).padding(16.dp, 13.dp)); guesses()
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) { letters(); speak(); Spacer(Modifier.weight(1f)); after?.invoke() }
        }
    }
}

@Composable
fun Toggle(text: String, on: Boolean, fill: Color = palette.ink, ink: Color = palette.ground, rest: Color = palette.surface2, restInk: Color = palette.ink, icon: String? = null, onClick: () -> Unit) =
    Row(Modifier.clip(CircleShape).background(if (on) fill else rest).toggleable(on, role = Role.Switch) { onClick() }.heightIn(min = 44.dp).padding(17.dp, 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { icon?.let { Icon(it, if (on) ink else restInk, 20.dp) }; Text(text, Type.label, if (on) ink else restInk) }

/** Says a word or a line, after asking for the voice when it is not here yet. */
suspend fun sayIt(text: String) {
    if (!need(Tools.activeVoice())) return
    try { val s = Tools.say(text, Tools.ask("langOf", text) as String); Sound.play(s.pcm, 24000) } catch (e: CancellationException) { throw e } catch (_: IllegalStateException) { }
}

class Meaning(val word: String, val lang: String, val means: List<String>, val part: String, val machine: Boolean)
suspend fun lookUp(word: String): Pair<String, List<Meaning>>? = (Tools.ask("look", word) as? org.json.JSONObject)?.let { it.getString("word") to meanings(it.getJSONArray("rows")) }
suspend fun meanings(rows: org.json.JSONArray) = rows.objects().map { Meaning(it.getString("word"), Tools.ask("langOf", it.getString("word")) as String, it.strings("means"), it.optString("part"), it.optString("kind") == "m") }

@Composable
fun MeaningRow(text: String, under: String) = Column { Text(text, Type.body.copy(fontSize = 16.5.sp, lineHeight = 25.sp)); if (under.isNotEmpty()) Text(under, Type.compact, palette.third) }

/** What a tapped word opens: its sound, its meaning, and a way to keep it. */
fun wordCard(word: String, clean: String, sentence: String = "", onClose: () -> Unit = {}, hear: (() -> Unit)? = null, aloud: (() -> Unit)? = null, edit: (() -> Unit)? = null) {
    val plain = clean.ifEmpty { word }
    Overlay.show(plain, onClose, big = true, side = { val scope = rememberCoroutineScope(); IconButton("speaker", t("reader.listen"), Modifier.clip(CircleShape).background(palette.voice.fill), tint = palette.voice.ink) { scope.launch { sayIt(plain) } } }) { close ->
        val scope = rememberCoroutineScope()
        val lang = remember { mutableStateOf("ne") }
        var entry by remember { mutableStateOf(plain) }
        var rows by remember { mutableStateOf<List<Pair<String, String>>?>(null) }
        var line by remember { mutableStateOf("") }
        val has = Tools.has("dict")
        LaunchedEffect(has) {
            lang.value = Tools.ask("langOf", plain) as String
            if (!has) return@LaunchedEffect
            val found = lookUp(word)
            if (found != null) {
                entry = found.first
                rows = found.second.take(5).map { m -> if (lang.value == "en" && m.lang == "ne") m.word to (if (m.machine) t("dict.machine") else "") else m.means.take(5).joinToString("; ") to listOf(if (m.part.isEmpty()) "" else t("part.${m.part}"), if (m.machine) t("dict.machine") else "").filter { it.isNotEmpty() }.joinToString(" · ") }
                line = if (lang.value == "en") found.second.map { if (it.lang == "ne") it.word else it.means.first() }.take(3).joinToString("; ") else found.second.flatMap { it.means }.take(3).joinToString("; ")
            } else {
                rows = emptyList()
                if (Translate.way(lang.value) != null) runCatching { Translate.paragraph(plain, lang.value) }.onSuccess { line = it; rows = listOf(it to t("dict.machine")) }
            }
        }
        if (!has) Button(t("dict.get"), icon = "download") { scope.launch { need("dict") } }
        rows?.let { list ->
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(palette.leaf.fill).padding(20.dp, 17.dp), Arrangement.spacedBy(12.dp)) {
                if (entry != plain && !entry.equals(plain, true)) Text(entry, Type.small, palette.second)
                if (list.isEmpty()) Balanced(t("dict.none")) else for ((a, b) in list) MeaningRow(a, b)
                if (line.isNotEmpty()) { val kept = Words.has(entry); Toggle(t(if (kept) "word.saved" else "word.save"), kept, rest = palette.ground, icon = if (kept) "check" else "plus") { if (kept) Words.remove(entry) else Words.add(Word(entry, line, sentence, lang.value)) } }
            }
        }
        val deeds = listOfNotNull(
            hear?.let { Deed("play", t("word.from")) { close(); it() } }, aloud?.let { Deed("mic", t("word.aloud")) { close(); it() } },
            if ((hear != null || aloud != null || edit != null) && Teacher.offered && sentence.isNotEmpty()) Deed("teacher", t("page.ask")) { close(); askHabre(t("ask.word", "word" to plain, "sentence" to sentence)) } else null,
            edit?.let { Deed("write", t("page.correct")) { close(); it() } },
        )
        if (deeds.isNotEmpty()) Tiles(deeds, bare = true)
    }
}

/** What Habre found on the internet, for the reader to choose from: in a written answer, or on a sheet in a call. */
@Composable
fun FoundRows(all: List<JSONObject>, onOpen: () -> Unit) = Column(Modifier.widthIn(max = 608.dp).fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    var at by remember { mutableStateOf("") }
    for (x in all.take(8)) {
        val address = x.getString("address")
        val about = if (x.has("paper")) listOf(x.getString("paper"), x.optString("time").drop(5)).filter { it.isNotEmpty() }.joinToString(" · ") else x.optString("about")
        Row(Modifier.fillMaxWidth().press { if (at.isEmpty()) { at = address; scope.launch { try { if (np.aangan.opening { np.aangan.core.Bring.link(context, address) }) onOpen() } finally { at = "" } } } }.clip(RoundedCornerShape(18.dp)).background(palette.surface).busy(at == address).heightIn(min = 60.dp).padding(16.dp, 10.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
            Icon("link", palette.third)
            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) { Text(x.getString("title"), Type.name, lines = 3); if (about.isNotEmpty()) Text(about, Type.compact, palette.second, lines = 1) }
        }
    }
}
private var found: Sheet? = null
fun hideFound() { found?.let { Overlay.close(it) }; found = null }
fun showFound(all: List<JSONObject>) { hideFound(); found = Overlay.show(t("found.title")) { close -> FoundRows(all, close) } }
