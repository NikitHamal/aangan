package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.aangan.Ask
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONObject

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun <T> Setting(name: String, options: List<Pair<T, String>>, chosen: T, onPick: (T) -> Unit) = FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) { Text(name, Type.name, modifier = Modifier.padding(end = 24.dp)); Segments(options, chosen, onPick = onPick) }

/** Settings: languages, look, downloads and the school server. */
@Composable
fun SettingsScreen() {
    val scope = rememberCoroutineScope()
    var tools by remember { mutableStateOf(emptyList<Tools.Tool>()) }
    LaunchedEffect(State.server) { runCatching { tools = Tools.list() } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(pagePadding()), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 760.dp).fillMaxWidth(), Arrangement.spacedBy(20.dp)) {
            Title(t("nav.settings"))
            Setting(t("set.app"), listOf("ne" to "नेपाली", "en" to "English"), State.app) { State.app = it }
            Setting(t("set.theme"), listOf("auto", "light", "dark").map { it to t("set.$it") }, State.theme) { State.theme = it }
            Setting(t("set.speed"), listOf(false to t("set.normal"), true to t("set.slow")), State.slow) { State.slow = it }
            Setting(t("set.notify"), listOf(true to t("set.on"), false to t("set.off")), State.notify) { State.notify = it; if (it) scope.launch { Ask.notify() } }
            Setting(t("set.online"), listOf(true to t("set.on"), false to t("set.off")), State.online) { State.online = it }
            Head(t("set.tools"), Modifier.padding(top = 20.dp))
            for (tool in tools) ToolRow(tool) { scope.launch { fetchTool(tool.id) } }
            Text(t("set.voice.note"), Type.compact, palette.third)
            Head(t("set.storage"), Modifier.padding(top = 20.dp))
            Lead(t("set.storage.text", "n" to Docs.list.size))
            Head(t("set.server"), Modifier.padding(top = 20.dp))
            Lead(t("set.server.text"))
            var address by remember { mutableStateOf(State.server) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Field(null, address, Modifier.weight(1f), name = t("set.server"), hint = "http://192.168.1.10:8000", options = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false)) { address = it }
                Button(t("save")) { scope.launch {
                    val url = address.trim().trimEnd('/').let { if (it.isEmpty() || "://" in it) it else "http://$it" }
                    if (url.isEmpty()) { State.server = ""; return@launch }
                    try { JSONObject(Net.text("models/models.json", url)); State.server = "$url/"; address = url; Overlay.say(t("set.server.ok")) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Overlay.say(t("set.server.bad")) }
                } }
            }
            Head(t("set.about"), Modifier.padding(top = 20.dp))
            Lead(t("set.about.text"))
            val context = androidx.compose.ui.platform.LocalContext.current
            Text("Aangan " + remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName }, Type.compact, palette.third)
        }
    }
}

@Composable
private fun ToolRow(tool: Tools.Tool, get: () -> Unit) {
    val here = Tools.has(tool.id)
    val part = Tools.coming[tool.id]
    val fill = palette.translit.fill
    val words: @Composable (Modifier) -> Unit = { m -> Column(m) { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Text(t("tool.${tool.id}"), Type.name); if (here) Icon("check", palette.translit.ink, 20.dp) }; Text(t("tool.${tool.id}.text"), Type.small, palette.second); Credit(tool) } }
    val act: @Composable () -> Unit = { if (here) Button(t("tool.remove"), look = Look.quiet) { Tools.remove(tool.id) } else Button(if (part != null) t("downloading", "p" to (part * 100).toInt()) else t("tool.get", "size" to sizeText(tool.size)), look = Look.bare, enabled = part == null, onClick = get) }
    val frame = Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(palette.surface).drawBehind { part?.let { drawRect(fill, size = Size(size.width * it, size.height)) } }.padding(20.dp, 16.dp)
    if (wide()) Row(frame, Arrangement.spacedBy(20.dp), Alignment.CenterVertically) { words(Modifier.weight(1f)); act() } else Column(frame, Arrangement.spacedBy(8.dp)) { words(Modifier); act() }
}
