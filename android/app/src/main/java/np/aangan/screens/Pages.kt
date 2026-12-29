package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import np.aangan.*
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONArray
import org.json.JSONObject

/** Home: bring something in, or go on with what is here. */
@Composable
fun PagesScreen() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val docs = Docs.list
    val wide = wide()
    var query by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf("all") }
    var sort by remember { mutableStateOf("recent") }
    var resetKey by remember { mutableIntStateOf(0) }
    var filtered by remember { mutableStateOf<List<Doc>?>(null) }
    val signature = docs.map { d -> listOf(d.id, d.title, d.from, d.source, d.at, d.open, d.pages.map { it.text }) }
    LaunchedEffect(signature, query, filter, sort) {
        if (docs.isEmpty()) { filtered = emptyList(); return@LaunchedEffect }
        val payload = JSONArray(docs.map { d ->
            JSONObject()
                .put("id", d.id)
                .put("name", d.name)
                .put("title", d.title)
                .put("from", d.from)
                .put("source", d.source ?: "")
                .put("at", d.at)
                .put("open", d.open)
                .put("text", d.pages.joinToString("\n") { it.text })
        })
        val opts = JSONObject().put("query", query).put("from", filter).put("sort", sort).put("idsOnly", true)
        val ids = runCatching { (Tools.ask("filterDocs", payload, opts) as JSONArray).strings() }.getOrNull()
        val byId = docs.associateBy { it.id }
        filtered = ids?.mapNotNull { byId[it] } ?: docs
    }
    val visible = filtered ?: docs
    val reset = { query = ""; filter = "all"; sort = "recent"; resetKey++ }
    LazyVerticalGrid(if (wide) GridCells.Adaptive(164.dp) else GridCells.Fixed(2), Modifier.fillMaxSize(), contentPadding = pagePadding(), horizontalArrangement = Arrangement.spacedBy(18.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
        item("title", { GridItemSpan(maxLineSpan) }) { Title(t("nav.pages")) }
        item("bring", { GridItemSpan(maxLineSpan) }) {
            val scan: @Composable (Modifier) -> Unit = { m -> Door("camera", t("bring.scan"), Action, Color.White, m.border(1.5.dp, Gold, RoundedCornerShape(26.dp)), big = true) { Nav.go(Route.Scan()) } }
            val others: @Composable RowScope.(Modifier) -> Unit = { m ->
                Door("file", t("bring.file"), palette.recognition.fill, palette.recognition.ink, m.weight(1f)) { scope.launch { val files = Ask.files(); if (files.isNotEmpty()) opening { Bring.files(context, files) } } }
                Door("link", t("bring.link"), palette.indigo.fill, palette.indigo.ink, m.weight(1f)) { askLink() }
                Door("write", t("bring.text"), palette.translit.fill, palette.translit.ink, m.weight(1f)) { askText() }
            }
            if (wide) Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(12.dp)) { scan(Modifier.weight(1.4f).heightIn(min = 148.dp).fillMaxHeight()); others(Modifier.heightIn(min = 148.dp).fillMaxHeight()) }
            else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { scan(Modifier.fillMaxWidth().heightIn(min = 120.dp)); Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(if (LocalSpace.current.width < 360) 8.dp else 12.dp)) { others(Modifier.heightIn(min = 112.dp).fillMaxHeight()) } }
        }
        if (docs.isNotEmpty()) {
            item("library", { GridItemSpan(maxLineSpan) }) {
                val filters = listOf("all" to t("pages.filter.all"), "scan" to t("pages.filter.scan"), "pdf" to t("pages.filter.pdf"), "link" to t("pages.filter.link"))
                val sorts = listOf("recent" to t("pages.sort.recent"), "az" to t("pages.sort.az"))
                Column(Modifier.fillMaxWidth().then(if (Overlay.sheet != null) Modifier.clearAndSetSemantics {} else Modifier), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    key(resetKey) { Writing("", t("pages.search"), line = true) { query = it } }
                    if (wide) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
                        Chips(filters, filter, Modifier.weight(1f), pad = 0.dp) { filter = it }
                        Segments(sorts, sort) { sort = it }
                    } else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Chips(filters, filter, Modifier.fillMaxWidth(), pad = 0.dp) { filter = it }
                        Segments(sorts, sort) { sort = it }
                    }
                }
            }
            if (visible.isEmpty()) item("empty", { GridItemSpan(maxLineSpan) }) {
                Column(Modifier.padding(vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Lead(t("pages.none"))
                    Button(t("pages.reset"), onClick = reset)
                }
            } else itemsIndexed(visible, { _, d -> d.id }) { i, d -> DocCard(d, Modifier.animateItem().arrive(i)) { Nav.go(Route.Read(d.id)) } }
        }
    }
}

@Composable
private fun Door(icon: String, name: String, fill: Color, ink: Color, modifier: Modifier, big: Boolean = false, onClick: () -> Unit) =
    Column(Modifier.press(!opens, onClick = onClick).then(modifier).clip(RoundedCornerShape(26.dp)).background(fill).busy(big && opens).padding(if (wide()) 20.dp else if (big) 18.dp else 14.dp), Arrangement.SpaceBetween) {
        Icon(icon, ink, 32.dp); Spacer(Modifier.height(12.dp)); Text(name, if (big) Type.name.copy(fontSize = 22.sp, lineHeight = 31.sp) else if (wide()) Type.name else Type.label, ink)
    }

@Composable
private fun DocCard(d: Doc, modifier: Modifier, onClick: () -> Unit) = Column(modifier.press(onClick = onClick), Arrangement.spacedBy(10.dp)) {
    val face = Docs.picture(d, 0)
    Box(Modifier.fillMaxWidth().aspectRatio(.8f).clip(RoundedCornerShape(18.dp)).background(palette.surface), Alignment.Center) {
        Icon(when (d.from) { "pdf" -> "file"; "link" -> "link"; "text" -> "write"; else -> "camera" }, palette.third, 36.dp)
        if (d.from == "scan" || d.from == "pdf") Picture(face.path, Modifier.fillMaxSize(), 420, top = true) { if (face.exists()) face.readBytes() else null }
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) { Text(d.name, Type.name, lines = 2); Text(t("book.pages", "n" to d.pages.size), Type.compact, palette.third) }
}

private fun askLink() = Overlay.show(t("bring.link")) { close ->
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var address by remember { mutableStateOf("") }
    Field(null, address, options = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false), name = t("bring.link"), hint = "https://") { address = it }
    Button(t("bring.read"), Modifier.busy(opens), Look.gold, enabled = !opens) { if (address.isNotBlank()) scope.launch { if (opening { Bring.link(context, address) }) close() } }
}

private fun askText() = Overlay.show(t("bring.text")) { close ->
    val scope = rememberCoroutineScope()
    var body by remember { mutableStateOf("") }
    Writing("", t("bring.text")) { body = it }
    Button(t("bring.read"), look = Look.gold, enabled = !opens) { if (body.isNotBlank()) scope.launch { if (opening { Bring.text("", body) }) close() } }
}
