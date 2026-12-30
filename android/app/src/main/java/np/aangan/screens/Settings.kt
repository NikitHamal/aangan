package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.aangan.Ask
import np.aangan.core.*
import np.aangan.ui.*

/** A choice, with its name over it, as wide as its place. */
@Composable
private fun <T> Setting(name: String, options: List<Pair<T, String>>, chosen: T, modifier: Modifier, onPick: (T) -> Unit) = Column(modifier, Arrangement.spacedBy(7.dp)) { Text(name, Type.label, lines = 1); Segments(options, chosen, Modifier.fillMaxWidth(), even = true, onPick = onPick) }

/** Settings: languages, look and downloads. */
@Composable
fun SettingsScreen() {
    val scope = rememberCoroutineScope()
    val tools = remember { Tools.list().filter { it.size > 0 && Tools.offered(it.id) } }
    val two = wide()
    val onOff = listOf(true to t("set.on"), false to t("set.off"))
    val all: List<@Composable (Modifier) -> Unit> = listOf(
        { m -> Setting(t("set.app"), listOf("en" to "English", "ne" to "नेपाली"), State.app, m) { State.app = it } },
        { m -> Setting(t("set.theme"), listOf("auto", "light", "dark").map { it to t("set.$it") }, State.theme, m) { State.theme = it } },
        { m -> Setting(t("set.speed"), listOf(false to t("set.normal"), true to t("set.slow")), State.slow, m) { State.slow = it } },
        { m -> Setting(t("set.voice.model"), listOf("voice" to t("set.voice.lite"), "voice-hq" to t("set.voice.hq")), State.voiceModel, m) { State.voiceModel = it } },
        { m -> Setting(t("set.notify"), onOff, State.notify, m) { State.notify = it; if (it) scope.launch { Ask.notify() } } },
        { m -> Setting(t("set.online"), onOff, State.online, m) { State.online = it } },
    )
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(pagePadding()), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 940.dp).fillMaxWidth(), Arrangement.spacedBy(20.dp)) {
            Title(t("nav.settings"))
            for (row in all.chunked(if (two) 2 else 1)) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(20.dp)) { for (x in row) x(Modifier.weight(1f)) }
            Head(t("set.tools"), Modifier.padding(top = 10.dp))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (row in tools.chunked(if (two) 2 else 1)) Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), Arrangement.spacedBy(8.dp)) { for (tool in row) ToolRow(tool, Modifier.weight(1f).fillMaxHeight()) { scope.launch { fetchTool(tool.id) } }; if (row.size < 2 && two) Spacer(Modifier.weight(1f)) }
            }
            Balanced(t("set.voice.note"), Type.compact, palette.third)
            Section(t("set.storage")) { Balanced(t("set.storage.text", "n" to Docs.list.size), Type.small, palette.second) }
            Section(t("set.about")) {
                Balanced(t("set.about.text"), Type.small, palette.second, tidy = true)
                val context = androidx.compose.ui.platform.LocalContext.current
                Text("Aangan " + remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName }, Type.compact, palette.third)
            }
        }
    }
}
@Composable
private fun Section(name: String, content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(palette.surface).padding(18.dp, 15.dp), Arrangement.spacedBy(6.dp)) { Text(name, Type.name); content() }

private val FACE = mapOf("voice" to "speaker", "voice-hq" to "speaker", "ear" to "mic", "eye" to "camera", "keys" to "write", "dict" to "words", "pdf" to "file")

@Composable
private fun ToolRow(tool: Tools.Tool, modifier: Modifier, get: () -> Unit) {
    val here = Tools.has(tool.id)
    val part = Tools.coming[tool.id]
    val tone = when (tool.id) { "voice", "voice-hq", "ear" -> palette.pink; "eye", "pdf" -> palette.amber; else -> palette.leaf }
    Column(modifier.clip(RoundedCornerShape(20.dp)).background(tone.fill).drawBehind { part?.let { drawRect(tone.deep, size = Size(size.width * it, size.height)) } }.padding(16.dp), Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(tone.deep), Alignment.Center) { Icon(FACE[tool.id] ?: "download", size = 22.dp) }
            Column(Modifier.weight(1f)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Balanced(t("tool.${tool.id}"), Type.name, modifier = Modifier.weight(1f, false)); if (here) Icon("check", palette.translit.ink, 20.dp) }
                Balanced(t("tool.${tool.id}.text"), Type.compact, palette.second)
                Credit(tool)
            }
        }
        if (here) Button(t("tool.remove"), Modifier.offset((-12).dp), Look.quiet) { Tools.remove(tool.id) }
        else Button(if (part != null) t("downloading", "p" to (part * 100).toInt()) else t("tool.get", "size" to sizeText(tool.size)), look = Look.bare, icon = if (part == null) "download" else null, enabled = part == null, onClick = get)
    }
}
