package np.aangan.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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

private suspend fun call(fresh: Boolean) { if (Teacher.call == null) { if (!Ask.allow(android.Manifest.permission.RECORD_AUDIO)) { Overlay.say(t("mic.denied")); return }; if (fresh) Teacher.fresh(); if (!Teacher.startCall()) return }; Nav.go(Route.Call) }

/** Habre's own screen: setting up the key, then a call, a new chat, three things to start with and the chats so far. */
@Composable
fun TeacherScreen() { if (Teacher.ready) Home() else Meet() }

@Composable
private fun Meet() = Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(pagePadding()), horizontalAlignment = Alignment.CenterHorizontally) {
    val wide = wide() && LocalSpace.current.width > LocalSpace.current.height
    val words: @Composable (Modifier) -> Unit = { m -> Column(m, Arrangement.spacedBy(13.dp)) {
        Balanced(t("teacher.setup"), if (wide) Type.wideTitle else Type.title)
        Balanced(t("teacher.setup.text"), Type.body, palette.second)
        Button(t("teacher.setup.start"), Modifier.padding(vertical = 4.dp), Look.gold) { setup() }
        Balanced(t("teacher.adults"), Type.compact, palette.second)
    } }
    val desk = Modifier.widthIn(max = 1100.dp).fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(palette.indigo.fill)
    if (wide) Row(desk.heightIn(min = minOf(520f, LocalSpace.current.height * .8f).dp).padding(44.dp, 24.dp), Arrangement.spacedBy(32.dp), Alignment.CenterVertically) { words(Modifier.weight(1.2f)); Box(Modifier.weight(1f), Alignment.Center) { Avatar(minOf(300f, LocalSpace.current.height * .55f).dp, { "happy" }) } }
    else Column(desk.padding(22.dp, 24.dp), Arrangement.spacedBy(20.dp)) { Avatar(if (LocalSpace.current.height < 680) 130.dp else 190.dp, { "happy" }); words(Modifier) }
}

@Composable
private fun Home() {
    val scope = rememberCoroutineScope()
    val wide = wide()
    val inside = LocalSpace.current.width.dp - gutter() * 2 - if (wide) 96.dp else 0.dp
    fun chat(text: String = "") { if (Teacher.call != null) { if (text.isNotEmpty()) Teacher.write(text); Nav.go(Route.Call); return }; Teacher.fresh(); Nav.go(Route.Chat); if (text.isNotEmpty()) Teacher.ask(text) }
    val chats = Teacher.chats
    LazyColumn(Modifier.fillMaxSize(), contentPadding = pagePadding()) {
        item("title") { Row(Modifier.fillMaxWidth().padding(bottom = 14.dp), verticalAlignment = Alignment.CenterVertically) { Title(t("nav.teacher"), Modifier.weight(1f)); IconButton("settings", t("teacher.options"), Modifier.offset(8.dp)) { options() } } }
        item("talk") {
            val talk: @Composable (Modifier, androidx.compose.ui.unit.Dp) -> Unit = { m, w -> Box(m.clip(RoundedCornerShape(26.dp)).background(palette.indigo.fill)) {
                Avatar(minOf(w * .44f, 176.dp), { "idle" }, Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 12.dp))
                Balanced(t("teacher.hello"), Type.lead.copy(fontSize = if (wide) 24.sp else 19.5.sp, lineHeight = if (wide) 33.sp else 27.5.sp), modifier = Modifier.padding(18.dp, 17.dp).width(w * .56f))
                Row(Modifier.align(Alignment.BottomStart).padding(16.dp), Arrangement.spacedBy(10.dp)) { Disc("phone", label = t(if (Teacher.call != null) "call.back" else "teacher.call")) { scope.launch { call(true) } }; Disc("chat", label = t("teacher.new"), main = false) { chat() } }
            } }
            val starts: @Composable RowScope.(androidx.compose.ui.unit.Dp) -> Unit = { w ->
                listOf("c-water" to palette.rose, "growing-" + State.app to palette.leaf, "c-parts" to palette.blue).forEachIndexed { i, (picture, tone) -> Way(picture, t("teacher.do${i + 1}"), tone, w, Modifier.weight(1f), named = true) { chat(t("teacher.ask${i + 1}")) } }
            }
            if (inside >= 860.dp) Row(Modifier.height(232.dp), Arrangement.spacedBy(10.dp)) { val w = (inside - 30.dp) / 5.1f; talk(Modifier.weight(2.1f).fillMaxHeight(), w * 2.1f); starts(w) }
            else Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { talk(Modifier.fillMaxWidth().height(194.dp), inside); Row(Modifier.height(if (wide) 170.dp else 134.dp), Arrangement.spacedBy(8.dp)) { starts((inside - 16.dp) / 3) } }
        }
        if (chats.isNotEmpty()) {
            item("chats") { Head(t("teacher.chats"), Modifier.padding(top = 28.dp, bottom = 12.dp)) }
            items(chats.chunked(if (inside >= 640.dp) 2 else 1), { it[0].id }) { row -> Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), Arrangement.spacedBy(8.dp)) {
                for (c in row) ChatRow(c, Modifier.weight(1f))
                if (row.size == 1 && inside >= 640.dp) Spacer(Modifier.weight(1f))
            } }
        }
    }
}

@Composable
private fun ChatRow(c: Chat, modifier: Modifier) = Row(modifier.press { if (Teacher.call != null) Nav.go(Route.Call) else { Teacher.openChat(c.id); Nav.go(Route.Chat) } }.clip(RoundedCornerShape(20.dp)).background(palette.surface).heightIn(min = 68.dp).padding(12.dp, 11.dp, 16.dp, 11.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
    Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(palette.indigo.fill), Alignment.Center) { Icon(if (c.spoken) "phone" else "chat", palette.indigo.ink, 20.dp) }
    Column(Modifier.weight(1f)) { Text(c.title, Type.name, lines = 1); if (c.last.isNotEmpty()) Text(c.last, Type.compact, palette.second, lines = 1) }
}

private fun dropChat() = Overlay.show(t("teacher.chat.delete")) { close ->
    Lead(Teacher.titleOf())
    Answers { Button(t("delete"), look = Look.danger) { close(); Teacher.clear(); Nav.leave(Route.Teacher) }; Button(t("cancel"), onClick = close) }
}

private fun setup() = Overlay.show(t("teacher.setup.start")) { close ->
    val uri = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf("") }
    var adult by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var wrong by remember { mutableStateOf("") }
    Step(1, t("teacher.step1")) { Button(t("teacher.step1.open"), icon = "link") { runCatching { uri.openUri(KEYS) } } }
    Step(2, t("teacher.step2")) { @OptIn(ExperimentalLayoutApi::class) FlowRow(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) { Mock("plus", "Create API key"); Icon("next", palette.second, 16.dp); Mock("copy", "Copy") } }
    Step(3, t("teacher.step3")) {
        Field(null, key, name = t("teacher.key"), hint = t("teacher.key"), hide = true, options = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Password)) { key = it; wrong = "" }
        if (wrong.isNotEmpty()) Text(t("teacher.error.$wrong"), Type.small, palette.accent)
        Row(Modifier.toggleable(adult, role = Role.Checkbox) { adult = it }.padding(vertical = 6.dp), Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(26.dp).clip(RoundedCornerShape(8.dp)).background(if (adult) palette.ink else palette.surface3), Alignment.Center) { if (adult) Icon("check", palette.ground, 18.dp) }
            Box(Modifier.weight(1f)) { Balanced(t("teacher.adult"), Type.small, tidy = true) }
        }
        Balanced(t("teacher.privacy"), Type.compact, palette.third, tidy = true)
        Button(t(if (busy) "teacher.checking" else "teacher.save"), look = Look.gold, enabled = adult && key.isNotBlank() && !busy) { scope.launch { busy = true; wrong = Teacher.saveKey(key); busy = false; if (wrong.isEmpty()) { close(); Overlay.say(t("teacher.ready")) } } }
    }
}
@Composable
private fun Step(n: Int, text: String, content: @Composable ColumnScope.() -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
    Box(Modifier.size(34.dp).clip(CircleShape).background(palette.recognition.fill), Alignment.Center) { Text(number(n), Type.label, palette.recognition.ink) }
    Column(Modifier.weight(1f).padding(top = 5.dp), Arrangement.spacedBy(12.dp)) { Balanced(text); content() }
}
@Composable
private fun Mock(icon: String, text: String) = Row(Modifier.clip(RoundedCornerShape(20.dp)).background(palette.indigo.fill).padding(11.dp, 7.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Icon(icon, palette.indigo.ink, 17.dp); Text(text, Type.small, palette.indigo.ink, lines = 1) }

private fun options() = Overlay.show(t("teacher.options"), onClose = { Teacher.stopPreview(); Teacher.clearPreviewError() }) { close ->
    val uri = LocalUriHandler.current
    LaunchedEffect(Unit) { Teacher.count() }
    val used = Teacher.used
    val activeVoice = Teacher.voices.find { it.id == State.voice } ?: Teacher.voices.firstOrNull()
    val activeModel = Teacher.models.find { it.id == State.model } ?: Teacher.models.firstOrNull()
    @Composable fun row(name: String, content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) { Text(name, Type.label); content() }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        row(t("teacher.voice")) { Segments(Teacher.voices.map { it.id to t(it.label) }, State.voice) { State.voice = it; Teacher.stopPreview(); Teacher.clearPreviewError() } }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            activeVoice?.let { Box(Modifier.weight(1f)) { Balanced("${t(it.about)} ${t("teacher.voice.next")}", Type.compact, palette.third) } }
            val status = Teacher.previewStatus
            val busy = status != "idle"
            val listenLabel = t(when (status) { "playing" -> "teacher.voice.stop"; "loading" -> "teacher.voice.loading"; else -> "teacher.voice.listen" })
            IconButton(if (busy) "stop" else "speaker", listenLabel, Modifier.clip(CircleShape).background(palette.voice.fill), tint = palette.voice.ink) { if (busy) Teacher.stopPreview() else Teacher.previewVoice(State.voice) }
        }
        if (Teacher.previewError.isNotEmpty()) Text(t("teacher.error.${Teacher.previewError}"), Type.small, palette.accent)
    }
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        row(t("teacher.model")) { Segments(Teacher.models.map { it.id to t(it.label) }, State.model, Modifier.fillMaxWidth(), even = true) { State.model = it } }
        activeModel?.let { Balanced("${t(it.about)} ${t("teacher.model.next")}", Type.compact, palette.third) }
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(t("teacher.used"), Type.name)
        val all = used.optJSONObject("models")
        if (all == null || all.length() == 0) Text(t("teacher.used.none"), color = palette.second)
        else for (id in all.keys()) {
            val m = all.getJSONObject(id)
            val s = m.optInt("seconds")
            Text(Teacher.models.find { it.id == id }?.let { t(it.label) } ?: t("teacher.call"), Type.small, palette.second)
            Text((if (s > 0) t("teacher.used.call", "n" to maxOf(1, (s + 30) / 60)) else t("teacher.used.chat", "n" to m.optInt("requests"))) + " · " + t("teacher.used.tokens", "n" to m.optLong("tokens")))
            if (m.optBoolean("full")) Text(t("teacher.used.full"), Type.name, palette.accent)
        }
        val at = Calendar.getInstance().apply { timeInMillis = used.optLong("next") }
        Balanced(t("teacher.used.next", "time" to Teacher.clock(at[Calendar.HOUR_OF_DAY] * 60 + at[Calendar.MINUTE])), Type.compact, palette.third)
        Button(t("teacher.limits"), icon = "link") { runCatching { uri.openUri(LIMITS) } }
    }
    @OptIn(ExperimentalLayoutApi::class)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(t("teacher.key.remove"), look = Look.quiet) { Teacher.forget(); close(); Overlay.say(t("teacher.key.removed")) }
    }
}

/** One conversation with Habre, on a screen of its own, without tabs. */
@Composable
fun ChatScreen() {
    if (!Teacher.ready) { LaunchedEffect(Unit) { Nav.leave(Route.Teacher) }; return }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val list = rememberLazyListState()
    var text by remember { mutableStateOf("") }
    var photo by remember { mutableStateOf("") }
    var turn by remember { mutableIntStateOf(0) }
    val all = Teacher.thread
    val answer = Teacher.answer
    val typing = WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current) > 0
    val reduced = LocalReducedMotion.current
    val side = gutter()
    LaunchedEffect(all.size, answer?.reply?.text?.length?.div(40), answer?.reply?.board, answer == null) { if (all.isNotEmpty()) list.motionScrollToItem(all.size, reduced, 0) }
    Column(Modifier.fillMaxSize().imePadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.widthIn(max = 780.dp).fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = side - 10.dp), Arrangement.spacedBy(2.dp), Alignment.CenterVertically) {
            IconButton("back", t("back")) { Nav.leave(Route.Teacher) }
            Text(t("teacher.name"), Type.name, modifier = Modifier.weight(1f).padding(start = 4.dp), lines = 1)
            if (Teacher.call == null) {
                if (all.isNotEmpty()) IconButton("trash", t("teacher.chat.delete")) { dropChat() }
                IconButton("phone", t("teacher.call"), Modifier.clip(CircleShape).background(palette.voice.fill), tint = palette.voice.ink) { scope.launch { call(false) } }
            }
        }
        if (all.isEmpty()) Column(Modifier.weight(1f).padding(horizontal = side), Arrangement.spacedBy(14.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
            Avatar(if (typing || LocalSpace.current.height < 560) 84.dp else 124.dp, { "idle" })
            Balanced(t("teacher.hello"), Type.head.copy(textAlign = TextAlign.Center))
        } else LazyColumn(Modifier.weight(1f).widthIn(max = 760.dp).fillMaxWidth(), list, PaddingValues(side, 10.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
            items(all.toList(), { System.identityHashCode(it) }) { Said(it, answer?.takeIf { a -> a.reply === it }) }
            item("end") { if (answer != null) Avatar(48.dp) else Spacer(Modifier.height(1.dp)) }
        }
        if (Teacher.call != null) Box(Modifier.padding(vertical = 14.dp)) { Button(t("call.back"), look = Look.voice, icon = "phone") { Nav.go(Route.Call) } }
        else Column(Modifier.widthIn(max = 760.dp).fillMaxWidth().padding(horizontal = side - 4.dp).padding(top = 6.dp, bottom = 10.dp), Arrangement.spacedBy(8.dp)) {
            if (photo.isNotEmpty()) Shown(photo) { photo = "" }
            val send = { if (answer != null) answer.stop() else if (text.isNotBlank() || photo.isNotEmpty()) { val words = text; val p = photo; text = ""; photo = ""; turn++; Teacher.ask(words, p) } }
            val some = answer != null || text.isNotBlank() || photo.isNotEmpty()
            key(turn) { Writing("", t("teacher.write"), kind = Room.pill, before = {
                IconButton("camera", t("teacher.photo")) { scope.launch { Ask.picture()?.let { uri -> try { photo = withContext(Dispatchers.IO) { Hand.jpeg(Bring.look(context, uri), 1600) } } catch (_: Exception) { Overlay.say(t("bring.bad")) } } } }
            }, after = if (!some) null else ({ IconButton(if (answer != null) "stop" else "send", t(if (answer != null) "teacher.stop" else "teacher.send"), look = Look.gold) { send() } })) { text = it } }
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
private fun Said(m: Message, now: Teacher.Answer?) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    if (m.who == "me") Row(Modifier.fillMaxWidth(), Arrangement.End) { Row(Modifier.padding(start = 48.dp).clip(RoundedCornerShape(18.dp, 18.dp, 5.dp, 18.dp)).background(palette.indigo.fill).padding(15.dp, 9.dp), Arrangement.spacedBy(10.dp)) { if (m.photo) Icon("image", palette.second); Text(m.text) } }
    else Column(Modifier.widthIn(max = 672.dp).fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
        var blocks by remember { mutableStateOf(emptyList<Run>()) }
        LaunchedEffect(m.text) { blocks = (Tools.ask("marks", m.text) as JSONArray).objects().map { b -> Run(b.getString("kind"), b.optString("n"), b.getJSONArray("runs").objects().map { it.getString("t") to it.optBoolean("b") }) } }
        for (b in blocks) {
            val text = buildAnnotatedString { for ((s, bold) in b.runs) if (bold) withStyle(SpanStyle(fontWeight = FontWeight.Medium)) { append(s) } else append(s) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (b.kind == "li") Text(if (b.n.isEmpty()) "–" else number(b.n.toInt()) + ".", color = palette.third)
                androidx.compose.foundation.text.BasicText(text, Modifier.weight(1f, false), Type.body.copy(lineHeight = 25.sp, color = palette.ink))
            }
        }
        if (m.error.isNotEmpty()) Text(t("teacher.error.${m.error}"), color = palette.accent)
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
