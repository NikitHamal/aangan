package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import np.aangan.*
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONArray
import org.json.JSONObject

/** The picture on the cover of each sample page. */
internal val COVER = mapOf("water-cycle" to "c-water", "sudurpashchim" to "c-place", "fractions" to "c-parts")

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
    val reset: () -> Unit = { query = ""; filter = "all"; sort = "recent"; resetKey++ }
    var looking by remember { mutableStateOf(false) }
    val side = gutter()
    val inside = LocalSpace.current.width.dp - side * 2 - if (wide) 96.dp else 0.dp
    val across = if (wide) maxOf(3, (inside / 160.dp).toInt()) else 2
    val all: LazyGridItemSpanScope.() -> GridItemSpan = { GridItemSpan(maxLineSpan) }
    LazyVerticalGrid(GridCells.Fixed(across), Modifier.fillMaxSize(), contentPadding = pagePadding()) {
        item("title", all) { Row(Modifier.padding(bottom = 18.dp), Arrangement.spacedBy(11.dp), Alignment.CenterVertically) { if (!wide) Logo(32.dp); Title(t("nav.pages")) } }
        item("bring", all) {
            val scan: @Composable (Modifier, Dp) -> Unit = { m, w -> ScanCard(m, w) { Nav.go(Route.Scan()) } }
            val others: @Composable RowScope.(Dp) -> Unit = { w ->
                Way("b-file", t("bring.file"), palette.rose, w, Modifier.weight(1f)) { scope.launch { val files = Ask.files(); if (files.isNotEmpty()) opening { Bring.files(context, files) } } }
                Way("b-link", t("bring.link"), palette.blue, w, Modifier.weight(1f)) { askLink() }
                Way("b-write", t("bring.text"), palette.leaf, w, Modifier.weight(1f)) { Nav.go(Route.Write) }
            }
            if (inside >= 860.dp) Row(Modifier.height(232.dp), Arrangement.spacedBy(10.dp)) { val w = (inside - 30.dp) / 5.1f; scan(Modifier.weight(2.1f).fillMaxHeight(), w * 2.1f); others(w) }
            else Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { scan(Modifier.fillMaxWidth().height(if (wide) 260.dp else 226.dp), inside); Row(Modifier.height(if (wide) 170.dp else 108.dp), Arrangement.spacedBy(8.dp)) { others((inside - 16.dp) / 3) } }
        }
        if (Samples.list.isNotEmpty()) item("samples", all) {
            Column(Modifier.padding(top = 30.dp), Arrangement.spacedBy(14.dp)) {
                Head(t("demo.try"))
                Shelf(inside) { id -> scope.launch { val d = Samples.open(id); State.both = true; Nav.go(Route.Read(d.id)) } }
            }
        }
        if (docs.isNotEmpty()) {
            item("library", all) {
                Column(Modifier.fillMaxWidth().padding(top = 26.dp, bottom = 14.dp).then(if (Overlay.sheet != null) Modifier.clearAndSetSemantics {} else Modifier), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Looking through the shelf waits behind one sign, so that a short shelf stays quiet
                    Row(verticalAlignment = Alignment.CenterVertically) { Head(t("pages.mine"), Modifier.weight(1f)); IconButton("search", t("pages.search"), Modifier.offset(8.dp), look = if (looking) Look.plain else null) { looking = !looking; if (!looking) reset() } }
                    if (looking) {
                        val filters = listOf("all" to t("pages.filter.all"), "scan" to t("pages.filter.scan"), "pdf" to t("pages.filter.pdf"), "link" to t("pages.filter.link"))
                        val sorts = listOf("recent" to t("pages.sort.recent"), "az" to t("pages.sort.az"))
                        key(resetKey) { Writing("", t("pages.search"), kind = Room.line) { query = it } }
                        if (wide) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) { Chips(filters, filter, Modifier.weight(1f), pad = 0.dp) { filter = it }; Segments(sorts, sort) { sort = it } }
                        else { Segments(filters, filter, Modifier.fillMaxWidth(), even = true) { filter = it }; Segments(sorts, sort, Modifier.fillMaxWidth(), even = true) { sort = it } }
                    }
                }
            }
            if (visible.isEmpty()) item("empty", all) {
                Column(Modifier.padding(vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) { Lead(t("pages.none")); Button(t("pages.reset"), onClick = reset) }
            } else {
                itemsIndexed(visible, { _, d -> d.id }) { i, d -> DocCard(d, calmAnimateItem().arrive(i)) { Nav.go(Route.Read(d.id)) } }
                // The shelf goes on to the wall, also where nothing stands on it
                items((across - visible.size % across) % across, { "gap$it" }) { DocCard(null, Modifier) {} }
            }
        }
    }
}

/** The camera: what the app is for, on the largest card. The whole card is the button. */
@Composable
private fun ScanCard(modifier: Modifier, width: Dp, onClick: () -> Unit) {
    val name = t("bring.scan")
    Box(modifier.press(!opens, onClick = onClick).semantics { contentDescription = name }.clip(RoundedCornerShape(26.dp)).background(palette.amber.fill).busy(opens)) {
        Plate("b-scan", minOf(width * .66f, 400.dp), Modifier.align(Alignment.BottomEnd).offset(5.dp, 8.dp))
        Box(Modifier.padding(18.dp, 17.dp).clearAndSetSemantics {}) { Balanced(t("hello.text"), Type.lead.copy(fontSize = if (wide()) 24.sp else 19.5.sp, lineHeight = if (wide()) 33.sp else 27.5.sp), modifier = Modifier.widthIn(max = 420.dp)) }
        Disc("camera", Modifier.align(Alignment.BottomStart).padding(16.dp))
    }
}

/** Another way to bring something: a sheet of paper with a picture. On a phone the picture says it, and the name is for screen readers. */
@Composable
internal fun Way(picture: String, name: String, tone: Sheen, width: Dp, modifier: Modifier, named: Boolean = wide(), onClick: () -> Unit) = Column(modifier.fillMaxHeight().press(!opens, onClick = onClick).then(if (named) Modifier else Modifier.semantics { contentDescription = name }).fold(tone).padding(10.dp), Arrangement.Center, Alignment.CenterHorizontally) {
    Box(if (named) Modifier.weight(1f) else Modifier, Alignment.Center) { Plate(picture, minOf(width - 26.dp, 170.dp)) }
    if (named) Balanced(name, Type.label.copy(textAlign = TextAlign.Center, fontSize = if (wide()) 14.sp else 12.5.sp, lineHeight = if (wide()) 20.sp else 18.sp), modifier = Modifier.padding(top = 6.dp), lines = 2)
}

/** The sample pages, as three textbooks on a shelf. */
@Composable
private fun Shelf(inside: Dp, onOpen: (String) -> Unit) = Column {
    val wide = inside >= 860.dp
    val tones = listOf(palette.blue, palette.leaf, palette.amber)
    val each = (inside - 12.dp) / 3
    Row(Modifier.fillMaxWidth().padding(horizontal = if (wide) 14.dp else 0.dp), Arrangement.spacedBy(6.dp)) {
        Samples.list.forEachIndexed { i, s ->
            val tone = tones[i % 3]
            val cover = RoundedCornerShape(4.dp, 13.dp, 2.dp, 2.dp)
            Row(Modifier.weight(1f).height(if (inside >= 600.dp) 168.dp else 132.dp).press { onOpen(s.id) }.semantics { contentDescription = s.name }.clip(cover).background(tone.fill), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(if (wide) 14.dp else 8.dp).fillMaxHeight().background(tone.deep))
                if (wide) Column(Modifier.weight(1f).padding(start = 16.dp).clearAndSetSemantics {}, Arrangement.spacedBy(3.dp)) { Balanced(s.name, Type.head.copy(fontSize = 17.sp, lineHeight = 23.sp)); Balanced(s.grade + " · " + s.subject, Type.compact, palette.second) }
                Box(if (wide) Modifier.padding(end = 8.dp) else Modifier.weight(1f), Alignment.Center) { Plate(COVER.getValue(s.id), if (wide) minOf(each * .46f, 170.dp) else minOf(each - 18.dp, 176.dp)) }
            }
        }
    }
    Plank(Modifier.clip(RoundedCornerShape(3.dp)))
    if (!wide) Row(Modifier.padding(top = 7.dp), Arrangement.spacedBy(6.dp)) { for (s in Samples.list) Box(Modifier.weight(1f), Alignment.TopCenter) { Balanced(s.subject, Type.compact.copy(textAlign = TextAlign.Center)) } }
}

/** A document, standing on its piece of the shelf. */
@Composable
private fun DocCard(d: Doc?, modifier: Modifier, onClick: () -> Unit) = Column(modifier.fillMaxWidth()) {
    val top = RoundedCornerShape(9.dp, 9.dp, 0.dp, 0.dp)
    Box(Modifier.fillMaxWidth().padding(horizontal = 10.dp).aspectRatio(.86f).then(if (d != null) Modifier.press(label = t("menu.open"), onClick = onClick).semantics { contentDescription = d.name }.clip(top).fold(palette.line, palette.amber.deep, 9.dp, 25.dp).padding(1.dp, 1.dp, 1.dp).fold(palette.sheet, palette.amber.deep, 8.dp, 24.dp) else Modifier)) {
        if (d == null) return@Box
        val face = Docs.picture(d, 0)
        val lines = remember(d.id) { d.pages.firstOrNull()?.paras.orEmpty().take(5).joinToString(" ") { it.text }.take(260) }
        if (d.from == "scan" || d.from == "pdf") Picture(face.path, Modifier.fillMaxSize(), 420, top = true) { if (face.exists()) face.readBytes() else null }
        else if (d.demo in COVER) BoxWithConstraints(Modifier.fillMaxSize(), Alignment.Center) { Plate(COVER.getValue(d.demo), maxWidth - 16.dp) }
        else if (lines.isNotEmpty()) Text(lines, Type.compact.copy(fontSize = 10.5.sp, lineHeight = 18.sp), palette.second, Modifier.padding(14.dp, 26.dp, 14.dp, 6.dp).clearAndSetSemantics {}, lines = 8)
        else Icon(when (d.from) { "pdf" -> "file"; "link" -> "link"; "text" -> "write"; else -> "camera" }, palette.third, 32.dp, Modifier.align(Alignment.Center))
    }
    Plank()
    Column(Modifier.heightIn(min = 84.dp).padding(12.dp, 9.dp, 8.dp, 16.dp).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(1.dp)) { if (d != null) { Balanced(d.name, Type.label, lines = 2); Text(t("book.pages", "n" to d.pages.size), Type.compact, palette.third) } }
}

private fun askLink() = Overlay.show(t("bring.link")) { close ->
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var address by remember { mutableStateOf("") }
    Field(null, address, options = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false), name = t("bring.link"), hint = "https://") { address = it }
    Button(t("bring.read"), Modifier.busy(opens), Look.gold, enabled = !opens) { if (address.isNotBlank()) scope.launch { if (opening { Bring.link(context, address) }) close() } }
}
