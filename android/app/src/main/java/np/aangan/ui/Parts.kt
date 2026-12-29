package np.aangan.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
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
    return PaddingValues(side, bars.calculateTopPadding() + if (wide()) 36.dp else 16.dp, side, bars.calculateBottomPadding() + Dock.high + if (wide()) 40.dp else 112.dp)
}

@Composable
fun Dots(count: Int, at: Int, done: List<Color> = emptyList()) = Row(horizontalArrangement = Arrangement.spacedBy(if (LocalSpace.current.width < 360) 6.dp else 8.dp), verticalAlignment = Alignment.CenterVertically) {
    for (i in 0 until count) { val w by animateDpAsState(if (i == at) 28.dp else if (i < done.size) 14.dp else 8.dp, open(350)); Box(Modifier.size(w, 8.dp).clip(CircleShape).background(if (i == at) palette.ink else done.getOrElse(i) { palette.surface3 })) }
}

/** A gold line that runs along the foot while something is being opened. */
@Composable
fun Modifier.busy(on: Boolean): Modifier {
    if (!on) return this
    val at by rememberInfiniteTransition(label = "busy").animateFloat(-1f, 1f, infiniteRepeatable(tween(1200, easing = Ease)), label = "busy")
    return drawWithContent { drawContent(); drawRect(SchoolAmber, Offset(size.width * at, size.height - 4.dp.toPx()), Size(size.width, 4.dp.toPx())) }
}

/** A row in a menu. */
@Composable
fun MenuRow(icon: String, text: String, color: Color = palette.ink, onClick: () -> Unit) = Row(Modifier.press(onClick = onClick).fillMaxWidth().heightIn(min = 52.dp).padding(vertical = 8.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) { Icon(icon, color); Text(text, color = color) }

@Composable
fun Credit(tool: Tools.Tool) {
    val uri = LocalUriHandler.current
    Text(tool.credit, Type.compact.copy(textDecoration = TextDecoration.Underline), palette.third, Modifier.press { runCatching { uri.openUri(tool.link) } }.padding(vertical = 6.dp))
}

fun errorOf(e: Exception) = t("error." + ((e as? DownloadError)?.kind ?: "net"))
suspend fun fetchTool(id: String): Boolean = try { Jobs.download(id); Tools.has(id) } catch (e: CancellationException) { throw e } catch (e: Exception) { Overlay.say(errorOf(e)); false }

/** Asks before a tool is downloaded, wherever it is first needed. True when it is here, or was downloaded just now. With patient it also waits for a download that goes on after the card was closed. */
suspend fun need(id: String, patient: Boolean = false): Boolean {
    if (Tools.has(id)) return true
    val tool = try { Tools.list().first { it.id == id } } catch (e: CancellationException) { throw e } catch (e: Exception) { Overlay.say(t("error.site")); return false }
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

/** Lets the reader choose how to translate, the first time. */
suspend fun canTranslate(from: String, patient: Boolean = false): Boolean {
    if (Translate.way(from) != null) return true
    val id = Translate.tool(from)
    val size = runCatching { Tools.list().first { it.id == id }.size }.getOrNull()
    val done = CompletableDeferred<String>()
    Overlay.show(t("tr.title"), { done.complete("") }) { close ->
        val ways: @Composable (Modifier) -> Unit = { m ->
            Way("download", t("tr.device"), t("tr.device.text", "size" to (size?.let(::sizeText) ?: "")), palette.indigo, m) { done.complete("device"); close() }
            Way("link", t("tr.net"), t("tr.net.text"), null, m) { done.complete("net"); close() }
        }
        if (wide()) Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(12.dp)) { ways(Modifier.weight(1f).fillMaxHeight()) } else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { ways(Modifier.fillMaxWidth()) }
    }
    return when (done.await()) { "device" -> need(id, patient); "net" -> { State.online = true; true }; else -> false }
}
@Composable
private fun Way(icon: String, name: String, text: String, tone: Tone?, modifier: Modifier, onClick: () -> Unit) = Column(modifier.press(onClick = onClick).clip(RoundedCornerShape(22.dp)).background(tone?.fill ?: palette.surface).padding(20.dp), Arrangement.spacedBy(8.dp)) {
    val ink = tone?.ink ?: palette.ink
    Icon(icon, ink); Text(name, Type.name.copy(fontSize = 18.sp), ink); Text(text, Type.small, ink)
}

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

/** The text box used everywhere: type Nepali with Roman letters, or say it. */
@Composable
fun Writing(start: String, label: String, modifier: Modifier = Modifier, line: Boolean = false, low: Boolean = false, before: @Composable () -> Unit = {}, after: @Composable () -> Unit = {}, onChange: (String) -> Unit) {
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
    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        BasicTextField(value, ::typed, Modifier.fillMaxWidth().then(if (low) Modifier.heightIn(max = 180.dp) else Modifier).semantics { contentDescription = label }, textStyle = Type.body.copy(fontSize = 20.sp, lineHeight = 32.sp, color = palette.ink), singleLine = line, cursorBrush = SolidColor(palette.accent), interactionSource = source,
            keyboardOptions = if (roman) KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Password) else KeyboardOptions.Default) { inner -> Boxed(source, line, if (line || low) 52.dp else 112.dp) { if (value.text.isEmpty()) Text(label, Type.body.copy(fontSize = if (line) 17.sp else 20.sp), palette.third); inner() } }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
            before()
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(Modifier.weight(1f), Arrangement.spacedBy(6.dp), Arrangement.spacedBy(6.dp)) { for (w in choices) Box(Modifier.press { ROMAN.find(value.text.substring(0, value.selection.start))?.let { put(it.range.first, it.value, if (line) w else "$w "); choices = emptyList() } }.clip(RoundedCornerShape(12.dp)).background(palette.translit.fill).heightIn(min = 44.dp).padding(14.dp, 8.dp), Alignment.Center) { Text(w, Type.body, palette.translit.ink) } }
            Toggle(t("write.roman"), roman) { scope.launch { if (roman || need("keys")) { roman = !roman; choices = emptyList(); if (roman) Tools.warm("keys") } } }
            Box(Modifier.press(!mic.busy) { mic.press { s ->
                if (line) { value = TextFieldValue(s, TextRange(s.length)); onChange(s) }
                else { val at = value.selection.start; val gap = if (at > 0 && !value.text[at - 1].isWhitespace()) " " else ""; val whole = value.text.replaceRange(at, at, "$gap$s "); value = TextFieldValue(whole, TextRange(at + gap.length + s.length + 1)); onChange(whole) }
            } }.size(44.dp).graphicsLayer { alpha = if (mic.busy) .45f else 1f }.clip(CircleShape).background(if (mic.on) palette.voice.ink else palette.voice.fill).semantics { contentDescription = t("write.speak") }, Alignment.Center) {
                Icon("mic", if (mic.on) palette.ground else palette.voice.ink, modifier = Modifier.graphicsLayer { val s = 1 + mic.loud * .6f; scaleX = s; scaleY = s })
            }
            after()
        }
    }
}

@Composable
fun Toggle(text: String, on: Boolean, fill: Color = palette.translit.fill, ink: Color = palette.translit.ink, rest: Color = palette.surface2, onClick: () -> Unit) {
    val corner by animateDpAsState(if (on) 22.dp else 12.dp, open(350))
    Box(Modifier.clip(RoundedCornerShape(corner)).background(if (on) fill else rest).toggleable(on, role = Role.Switch) { onClick() }.heightIn(min = 44.dp).padding(14.dp, 8.dp), Alignment.Center) { Text(text, Type.label, if (on) ink else if (rest == palette.surface2) palette.ink else Color.White) }
}

/** Says a word or a line, after asking for the voice when it is not here yet. */
suspend fun sayIt(text: String) {
    if (!need("voice")) return
    try { val s = Tools.say(text, Tools.ask("langOf", text) as String); Sound.play(s.pcm, 24000) } catch (e: CancellationException) { throw e } catch (_: IllegalStateException) { }
}

class Meaning(val word: String, val lang: String, val means: List<String>, val part: String, val machine: Boolean)
suspend fun lookUp(word: String): Pair<String, List<Meaning>>? = (Tools.ask("look", word) as? org.json.JSONObject)?.let { it.getString("word") to meanings(it.getJSONArray("rows")) }
suspend fun meanings(rows: org.json.JSONArray) = rows.objects().map { Meaning(it.getString("word"), Tools.ask("langOf", it.getString("word")) as String, it.strings("means"), it.optString("part"), it.optString("kind") == "m") }

@Composable
fun MeaningRow(text: String, under: String) = Column { Text(text, Type.body.copy(fontSize = 19.sp, lineHeight = 28.sp)); if (under.isNotEmpty()) Text(under, Type.compact, palette.third) }

/** What a tapped word opens: its sound, its meaning, and a way to keep it. */
fun wordCard(word: String, clean: String, sentence: String = "", onClose: () -> Unit = {}, hear: (() -> Unit)? = null, aloud: (() -> Unit)? = null, edit: (() -> Unit)? = null) {
    val plain = clean.ifEmpty { word }
    Overlay.show(plain, onClose) { close ->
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
        IconButton("speaker", t("reader.listen"), Modifier.clip(CircleShape).background(palette.indigo.fill), tint = palette.indigo.ink) { scope.launch { sayIt(plain) } }
        if (!has) Button(t("dict.get"), icon = "download") { scope.launch { need("dict") } }
        rows?.let { list ->
            if (entry != plain && !entry.equals(plain, true)) Text(entry, color = palette.second)
            if (list.isEmpty()) Lead(t("dict.none")) else Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { for ((a, b) in list) MeaningRow(a, b) }
            if (line.isNotEmpty()) { val kept = Words.has(entry); Toggle(t(if (kept) "word.saved" else "word.save"), kept) { if (kept) Words.remove(entry) else Words.add(Word(entry, line, sentence, lang.value)) } }
        }
        if (hear != null || aloud != null || edit != null) Column {
            Box(Modifier.fillMaxWidth().height(1.dp).background(palette.line))
            if (Teacher.offered && sentence.isNotEmpty()) MenuRow("teacher", t("page.ask")) { close(); askHabre(t("ask.word", "word" to plain, "sentence" to sentence)) }
            hear?.let { MenuRow("play", t("word.from")) { close(); it() } }
            aloud?.let { MenuRow("mic", t("word.aloud")) { close(); it() } }
            edit?.let { MenuRow("write", t("page.correct")) { close(); it() } }
        }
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
            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) { Text(x.getString("title"), Type.name); if (about.isNotEmpty()) Text(about, Type.compact, palette.second, lines = 1) }
        }
    }
}
private var found: Sheet? = null
fun hideFound() { found?.let { Overlay.close(it) }; found = null }
fun showFound(all: List<JSONObject>) { hideFound(); found = Overlay.show(t("found.title")) { close -> FoundRows(all, close) } }
