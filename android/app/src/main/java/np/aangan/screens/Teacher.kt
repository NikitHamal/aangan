package np.aangan.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.Ask
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONArray
import java.util.Calendar

private const val KEYS = "https://aistudio.google.com/apikey"
private const val LIMITS = "https://aistudio.google.com/usage"

/** The teacher: setting up the key, and then the conversation. */
@Composable
fun TeacherScreen() { if (Teacher.ready) Chat() else Meet() }

@Composable
private fun QueuedBar(labelKey: String, text: String, modifier: Modifier = Modifier, onCancel: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier.fillMaxWidth().clip(shape).background(palette.surface).border(1.dp, palette.line, shape).padding(start = 14.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(t(labelKey), Type.compact, palette.second, lines = 1)
            Text(text, Type.small, palette.ink, lines = 1)
        }
        IconButton("close", t("cancel"), onClick = onCancel)
    }
}

@Composable
private fun Meet() = Column(Modifier.fillMaxSize().then(Modifier).padding(pagePadding()), Arrangement.Center, Alignment.CenterHorizontally) {
    // Small screens scroll, large ones hold it in the middle
    LazyColumn(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(18.dp)) { item {
        Column(Modifier.widthIn(max = 640.dp), Arrangement.spacedBy(18.dp), Alignment.CenterHorizontally) {
            Avatar(if (LocalSpace.current.height < 680) 150.dp else 220.dp, { "happy" })
            Text(t("teacher.setup"), (if (wide()) Type.wideTitle else Type.title).copy(textAlign = TextAlign.Center))
            Text(t("teacher.setup.text"), Type.body.copy(textAlign = TextAlign.Center), palette.second)
            if (Teacher.pending.isNotEmpty()) QueuedBar("teacher.saved", Teacher.pending) { Teacher.clearQueue() }
            Button(t("teacher.setup.start"), look = Look.gold) { setup() }
            Text(t("teacher.adults"), Type.compact.copy(textAlign = TextAlign.Center), palette.third)
        }
    } }
}

private fun setup() = Overlay.show(t("teacher.setup.start")) { close ->
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf("") }
    var adult by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var wrong by remember { mutableStateOf("") }
    Step(1, t("teacher.step1")) { Button(t("teacher.step1.open"), icon = "link") { runCatching { uri.openUri(KEYS) } } }
    Step(2, t("teacher.step2")) { Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Mock("plus", "Create API key"); Icon("next", palette.second, 18.dp); Mock("copy", "Copy") } }
    Step(3, t("teacher.step3")) {
        Field(null, key, name = t("teacher.key"), hint = t("teacher.key"), hide = true, options = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Password)) { key = it; wrong = "" }
        if (wrong.isNotEmpty()) Text(t("teacher.error.$wrong"), Type.small, palette.accent)
        Row(Modifier.toggleable(adult, role = Role.Checkbox) { adult = it }.padding(vertical = 6.dp), Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(26.dp).clip(RoundedCornerShape(8.dp)).background(if (adult) palette.ink else palette.surface3), Alignment.Center) { if (adult) Icon("check", palette.ground, 18.dp) }
            Text(t("teacher.adult"), Type.small, modifier = Modifier.weight(1f))
        }
        Text(t("teacher.privacy"), Type.compact, palette.third)
        Button(t(if (busy) "teacher.checking" else "teacher.save"), look = Look.gold, enabled = adult && key.isNotBlank() && !busy) { scope.launch { busy = true; wrong = Teacher.saveKey(key); busy = false; if (wrong.isEmpty()) { close(); Overlay.say(t("teacher.ready")) } } }
    }
}
@Composable
private fun Step(n: Int, text: String, content: @Composable ColumnScope.() -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
    Box(Modifier.size(40.dp).clip(CircleShape).background(palette.recognition.fill), Alignment.Center) { Text(number(n), Type.name, palette.recognition.ink) }
    Column(Modifier.weight(1f).padding(top = 7.dp), Arrangement.spacedBy(12.dp)) { Text(text); content() }
}
@Composable
private fun Mock(icon: String, text: String) = Row(Modifier.clip(RoundedCornerShape(20.dp)).background(palette.indigo.fill).padding(14.dp, 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Icon(icon, palette.indigo.ink, 18.dp); Text(text, Type.small, palette.indigo.ink) }

private fun options() = Overlay.show(t("teacher.options")) { close ->
    val uri = LocalUriHandler.current
    LaunchedEffect(Unit) { Teacher.count() }
    val used = Teacher.used
    @Composable fun row(name: String, content: @Composable () -> Unit) = @OptIn(ExperimentalLayoutApi::class) FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) { Text(name, Type.name, modifier = Modifier.padding(end = 20.dp)); content() }
    row(t("teacher.voice")) { Segments(Teacher.voices.map { it to it }, State.voice) { State.voice = it } }
    row(t("teacher.model")) { Segments(Teacher.models.map { it.id to it.name.substringAfterLast(' ') }, State.model) { State.model = it } }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(t("teacher.used"), Type.name)
        val all = used.optJSONObject("models")
        if (all == null || all.length() == 0) Text(t("teacher.used.none"), color = palette.second)
        else for (id in all.keys()) {
            val m = all.getJSONObject(id)
            val s = m.optInt("seconds")
            Text(Teacher.models.find { it.id == id }?.name ?: t("teacher.call"), Type.small, palette.second)
            Text((if (s > 0) t("teacher.used.call", "n" to maxOf(1, (s + 30) / 60)) else t("teacher.used.chat", "n" to m.optInt("requests"))) + " · " + t("teacher.used.tokens", "n" to m.optLong("tokens")))
            if (m.optBoolean("full")) Text(t("teacher.used.full"), Type.name, palette.accent)
        }
        val at = Calendar.getInstance().apply { timeInMillis = used.optLong("next") }
        Text(t("teacher.used.next", "time" to Teacher.clock(at[Calendar.HOUR_OF_DAY] * 60 + at[Calendar.MINUTE])), Type.compact, palette.third)
        MenuRow("link", t("teacher.limits")) { runCatching { uri.openUri(LIMITS) } }
    }
    @OptIn(ExperimentalLayoutApi::class)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(t("teacher.new")) { Teacher.clear(); close() }
        Button(t("teacher.key.remove"), look = Look.quiet) { Teacher.forget(); close(); Overlay.say(t("teacher.key.removed")) }
    }
}

@Composable
private fun Chat() {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val list = rememberLazyListState()
    var text by remember { mutableStateOf("") }
    var photo by remember { mutableStateOf("") }
    var turn by remember { mutableIntStateOf(0) }
    val all = Teacher.thread
    val answer = Teacher.answer
    val bars = WindowInsets.safeDrawing.asPaddingValues()
    val typing = WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current) > 0
    LaunchedEffect(all.size, answer?.reply?.text?.length?.div(40), answer?.reply?.board, answer == null) { if (all.isNotEmpty()) list.animateScrollToItem(all.size, 0) }
    suspend fun call() { if (!Ask.allow(android.Manifest.permission.RECORD_AUDIO)) { Overlay.say(t("mic.denied")); return }; if (Teacher.startCall()) Nav.go(Route.Call) }
    Column(Modifier.fillMaxSize().padding(horizontal = gutter()).padding(top = bars.calculateTopPadding() + if (wide()) 28.dp else 12.dp, bottom = bars.calculateBottomPadding() + Dock.high + if (wide() || typing) 8.dp else 80.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.widthIn(max = 760.dp).fillMaxWidth().padding(bottom = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Title(t("teacher.name"), Modifier.weight(1f))
            if (Teacher.call == null) Button(t("teacher.call"), look = Look.voice, icon = "phone") { scope.launch { call() } }
            IconButton("settings", t("teacher.options")) { options() }
        }
        if (all.isEmpty()) LazyColumn(Modifier.weight(1f).widthIn(max = 640.dp).fillMaxWidth(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) { item {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Avatar(if (typing || LocalSpace.current.height < 680) 110.dp else 190.dp, { "idle" })
                Text(t("teacher.hello"), Type.head.copy(textAlign = TextAlign.Center))
                Text(t("teacher.hello.text"), Type.body.copy(textAlign = TextAlign.Center), palette.second)
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) { for (n in 1..3) Box(Modifier.press { Teacher.ask(t("teacher.ask$n")) }.clip(RoundedCornerShape(12.dp)).background(palette.surface).heightIn(min = 44.dp).padding(16.dp, 10.dp), Alignment.Center) { Text(t("teacher.ask$n"), Type.small) } }
            }
        } } else LazyColumn(Modifier.weight(1f).widthIn(max = 760.dp).fillMaxWidth(), list, PaddingValues(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            items(all.toList(), { System.identityHashCode(it) }) { Said(it, answer?.takeIf { a -> a.reply === it }) { m -> Teacher.payloadOf(m)?.let { (raw, p) -> text = raw; photo = p; turn++ } } }
            item("end") { if (answer != null) Avatar(72.dp) else Spacer(Modifier.height(1.dp)) }
        }
        if (Teacher.call != null) Box(Modifier.padding(vertical = 12.dp)) { Button(t("call.back"), look = Look.voice, icon = "phone") { Nav.go(Route.Call) } }
        else Column(Modifier.widthIn(max = 760.dp).fillMaxWidth().padding(top = 8.dp), Arrangement.spacedBy(8.dp)) {
            if (Teacher.pending.isNotEmpty()) QueuedBar("teacher.queued", Teacher.pending) { Teacher.clearQueue() }
            if (photo.isNotEmpty()) Shown(photo) { photo = "" }
            val send = { if (answer != null) answer.stop() else if (text.isNotBlank() || photo.isNotEmpty()) { val words = text; val p = photo; text = ""; photo = ""; turn++; Teacher.ask(words, p) } }
            key(turn) { Writing(text, t("teacher.write"), low = true, before = {
                IconButton("camera", t("teacher.photo")) { scope.launch { Ask.picture()?.let { uri -> try { photo = withContext(Dispatchers.IO) { Hand.jpeg(Bring.look(context, uri), 1600) } } catch (_: Exception) { Overlay.say(t("bring.bad")) } } } }
            }, after = {
                IconButton(if (answer != null) "stop" else "send", t(if (answer != null) "teacher.stop" else "teacher.send"), Modifier.graphicsLayer { alpha = if (answer != null || text.isNotBlank() || photo.isNotEmpty()) 1f else .45f }, look = Look.gold) { send() }
            }) { text = it } }
        }
    }
}
@Composable
private fun Shown(photo: String, drop: () -> Unit) {
    val image = remember(photo) { Pictures.decode(Base64.decode(photo, Base64.DEFAULT), 300) }
    Box { image?.let { Image(it, t("teacher.photo.added"), Modifier.height(96.dp).clip(RoundedCornerShape(14.dp)), contentScale = ContentScale.FillHeight) }; IconButton("close", t("delete"), Modifier.align(Alignment.TopEnd).clip(CircleShape).background(palette.ground), size = 44.dp, onClick = drop) }
}

private class Run(val kind: String, val n: String, val runs: List<Pair<String, Boolean>>)
@Composable
private fun Said(m: Message, now: Teacher.Answer?, onEdit: (Message) -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    if (m.who == "me") Row(Modifier.fillMaxWidth(), Arrangement.End) { Row(Modifier.padding(start = 48.dp).clip(RoundedCornerShape(22.dp)).background(palette.surface).padding(18.dp, 12.dp), Arrangement.spacedBy(10.dp)) { if (m.photo) Icon("image", palette.second); Text(m.text) } }
    else Column(Modifier.widthIn(max = 672.dp).fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        var blocks by remember { mutableStateOf(emptyList<Run>()) }
        LaunchedEffect(m.text) { blocks = (Tools.ask("marks", m.text) as JSONArray).objects().map { b -> Run(b.getString("kind"), b.optString("n"), b.getJSONArray("runs").objects().map { it.getString("t") to it.optBoolean("b") }) } }
        for (b in blocks) {
            val text = buildAnnotatedString { for ((s, bold) in b.runs) if (bold) withStyle(SpanStyle(fontWeight = FontWeight.Medium)) { append(s) } else append(s) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (b.kind == "li") Text(if (b.n.isEmpty()) "–" else number(b.n.toInt()) + ".", color = palette.third)
                androidx.compose.foundation.text.BasicText(text, Modifier.weight(1f, false), Type.body.copy(lineHeight = 29.sp, color = palette.ink))
            }
        }
        if (m.error.isNotEmpty()) {
            Text(t("teacher.error.${m.error}"), color = palette.accent)
            if (now == null && Teacher.canRetry(m.error)) {
                val locked = Teacher.answer != null || Teacher.call != null
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val shape = RoundedCornerShape(12.dp)
                    Row(
                        Modifier.press(!locked) { Teacher.retry(m) }.graphicsLayer { alpha = if (locked) .45f else 1f }.clip(shape).background(palette.surface).border(1.dp, palette.line, shape).heightIn(min = 44.dp).padding(horizontal = 14.dp, vertical = 8.dp),
                        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
                    ) { Icon("again", palette.ink, 18.dp); Text(t("again"), Type.label, palette.ink) }
                    Row(
                        Modifier.press { onEdit(m) }.clip(shape).heightIn(min = 44.dp).padding(horizontal = 12.dp, vertical = 8.dp),
                        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
                    ) { Icon("write", palette.second, 18.dp); Text(t("teacher.edit"), Type.label, palette.second) }
                }
            }
        }
        m.board?.let { BoardView(it, Modifier.fillMaxWidth()) }
        if (m.found.isNotEmpty()) FoundRows(m.found) { }
        if (now?.state == "working") Text(t("did.${now.doing}"), Type.compact, palette.third)
        if (now == null && m.text.isNotEmpty()) {
            val plain = m.text.replace("**", "")
            Row(Modifier.offset((-10).dp)) {
                IconButton("speaker", t("reader.listen"), tint = palette.third) { scope.launch { sayIt(plain) } }
                IconButton("copy", t("page.copy"), tint = palette.third) { (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Habre", m.text)); Overlay.say(t("page.copied")) }
                IconButton("plus", t("page.keep"), tint = palette.third) { scope.launch { val d = Bring.text("", plain); Nav.go(Route.Pages); Nav.go(Route.Read(d.id)) } }
            }
        }
    }
}
