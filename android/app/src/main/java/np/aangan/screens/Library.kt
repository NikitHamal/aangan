package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import java.io.File
import kotlin.math.roundToInt

private val grey = Paint().apply { colorFilter = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) }); alpha = .35f }

/** A cover. While its book comes, the picture is grey and fills with colour from below. */
@Composable
fun Cover(b: Book, modifier: Modifier = Modifier, corner: Dp = 18.dp) {
    val part = Books.coming[b.id]
    val shown by androidx.compose.animation.core.animateFloatAsState(part ?: 1f, open(400))
    val shape = Modifier.clip(RoundedCornerShape(corner)).background(palette.surface2)
    if (b.own) return Box(modifier.then(shape), Alignment.Center) { Icon("read", palette.third, 40.dp) }
    val filling = part != null
    Picture("cover/${b.id}", modifier.then(shape).drawWithContent {
        if (!filling) drawContent() else {
            drawIntoCanvas { c -> c.saveLayer(androidx.compose.ui.geometry.Rect(androidx.compose.ui.geometry.Offset.Zero, size), grey); drawContent(); c.restore() }
            clipRect(top = size.height * (1 - shown)) { this@drawWithContent.drawContent() }
        }
    }, 600) {
        val f = File(Net.files, b.cover)
        if (!f.exists()) Net.download(listOf("content/" + b.cover), 0, null, f)
        f.readBytes()
    }
}

/** Downloads a book, or says why it did not come. */
suspend fun fetch(b: Book): Boolean = try { Books.get(b); true } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { Overlay.say(t("error." + ((e as? DownloadError)?.kind ?: "net"))); false }

@Composable
fun BookCard(b: Book, modifier: Modifier = Modifier, small: Boolean = false, direct: Boolean = false, onOpen: (Book) -> Unit) {
    val scope = rememberCoroutineScope()
    val here = Books.isHere(b.id)
    val p = State.progress(b.id)
    val part = Books.coming[b.id]
    Column(modifier.press { if (direct) scope.launch { if (fetch(b)) onOpen(b) } else onOpen(b) }, Arrangement.spacedBy(2.dp)) {
        Cover(b, Modifier.fillMaxWidth().aspectRatio(4 / 3f))
        Spacer(Modifier.height(8.dp))
        Text(b.name, if (small) Type.label else Type.name, lines = 3)
        if (!small && b.under.isNotEmpty()) Text(b.under, Type.small, palette.second, lines = 2)
        Text(if (part != null) t("downloading", "p" to (part * 100).roundToInt()) else if (!here) sizeText(b.size) else if (p.page > 0 && !p.done) t("reader.page", "n" to p.page + 1, "total" to b.pages) else t("book.pages", "n" to b.pages), Type.compact, if (here) palette.translit.ink else palette.third)
    }
}

fun showBook(b: Book) { Overlay.sheet = Sheet(b.name) { close -> About(b, close) } }

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun About(b: Book, close: () -> Unit) {
    val here = Books.isHere(b.id)
    val scope = rememberCoroutineScope()
    val part = Books.coming[b.id]
    var credits by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    var source by remember { mutableStateOf("" to "") }
    LaunchedEffect(here) {
        if (here && !b.own) runCatching { Books.open(b.id).use { o ->
            val c = o.credits
            val who = c.optJSONObject("translators")?.let { m -> m.keys().asSequence().map { l -> l to m.strings(l) }.filter { it.second.isNotEmpty() }.joinToString("; ") { (l, n) -> t(l) + ": " + n.joinToString(", ") } } ?: ""
            credits = listOf("book.by" to c.strings("authors").joinToString(", "), "book.art" to c.strings("illustrators").joinToString(", "), "book.translated" to who).filter { it.second.isNotEmpty() }
            source = o.licence to o.source
        } }
    }
    val body: @Composable () -> Unit = {
        if (b.under.isNotEmpty()) Lead(b.under)
        Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
            val rows = listOf("book.theme" to (Books.themes.firstOrNull { it.id == b.theme }?.name ?: ""), "book.level" to if (b.level > 0) t("class.${b.level}") else "", "book.langs" to Books.langsOf(b).joinToString(", ") { t(it) }).filter { it.second.isNotEmpty() } + credits
            for ((k, v) in rows) Row { Text(t(k), Type.small, palette.third, Modifier.width(120.dp)); Text(v, Type.small, modifier = Modifier.weight(1f)) }
            if (source.second.isNotEmpty()) { val uri = LocalUriHandler.current; Row(verticalAlignment = Alignment.CenterVertically) { Text(source.first, Type.small, palette.third, Modifier.width(120.dp)); Text(t("book.source"), Type.small.copy(textDecoration = TextDecoration.Underline), modifier = Modifier.weight(1f).press { runCatching { uri.openUri(source.second) } }.padding(vertical = 6.dp)) } }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(if (part != null) t("downloading", "p" to (part * 100).roundToInt()) else if (here) t("book.open") else t("book.get", "size" to sizeText(b.size)), look = Look.gold, enabled = part == null) { scope.launch { if (fetch(b)) { close(); Nav.go(Route.Reader(b.id)) } } }
            if (here) { Button(t("book.practise")) { close(); Nav.go(Route.Quiz(b.id)) }; Button(t("book.remove"), look = Look.quiet) { Books.remove(b.id); close() } }
        }
    }
    if (wide()) Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) { Cover(b, Modifier.size(230.dp), 22.dp); Column(Modifier.weight(1f), Arrangement.spacedBy(20.dp)) { body() } }
    else { Cover(b, Modifier.fillMaxWidth().aspectRatio(16 / 9f)); body() }
}

/** The room a page leaves for the bars around it. */
@Composable
fun pagePadding(side: Dp = gutter()): PaddingValues {
    val bars = WindowInsets.safeDrawing.asPaddingValues()
    return PaddingValues(side, bars.calculateTopPadding() + if (wide()) 36.dp else 16.dp, side, bars.calculateBottomPadding() + if (wide()) 40.dp else 112.dp)
}
fun LazyGridScope.full(key: Any, content: @Composable () -> Unit) = item(key, { GridItemSpan(maxLineSpan) }, "full") { content() }
@Composable fun cells() = if (LocalSpace.current.width < 360) GridCells.Fixed(1) else if (wide()) GridCells.Adaptive(188.dp) else GridCells.Fixed(2)

private var themeNow by mutableIntStateOf(0)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LibraryScreen() {
    var level by remember { mutableIntStateOf(State.level) }
    val all = Books.all
    val fits = all.filter { b -> (level == 0 || b.level == level || b.own) && (themeNow == 0 || b.theme == themeNow) }
    val (mine, others) = fits.partition { b -> b.own || State.home in Books.langsOf(b) }
    val last = if (themeNow != 0) null else all.filter { Books.isHere(it.id) && State.progress(it.id).let { p -> p.at > 0 && !p.done } }.maxByOrNull { State.progress(it.id).at }
    val side = gutter()
    LazyVerticalGrid(cells(), Modifier.fillMaxSize(), contentPadding = pagePadding(), horizontalArrangement = Arrangement.spacedBy(if (wide()) 20.dp else 14.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        full("top") { FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Arrangement.spacedBy(16.dp), itemVerticalAlignment = Alignment.CenterVertically) { Title(t("nav.read")); Segments((0..4).map { it to t(if (it == 0) "class.any" else "class.$it") }, level) { level = it } } }
        full("themes") { Chips(listOf(0 to t("theme.any")) + Books.themes.map { it.id to it.name }, themeNow, Modifier.layoutBeyond(side)) { themeNow = it } }
        if (last != null) full("last") {
            Row(Modifier.widthIn(max = 560.dp).fillMaxWidth().press { Nav.go(Route.Reader(last.id)) }.clip(RoundedCornerShape(26.dp)).background(palette.surface).padding(12.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
                Cover(last, Modifier.size(108.dp, 81.dp), 16.dp)
                Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) { Text(t("read.continue"), Type.compact, palette.second); Text(last.name, Type.name, lines = 2); Meter((State.progress(last.id).page + 1f) / last.pages) }
                Icon("next")
            }
        }
        items(mine, { it.id }, contentType = { "book" }) { BookCard(it, Modifier.animateItem(), onOpen = ::showBook) }
        for (l in listOf("thl", "thr")) if (l != State.home) {
            val shelf = others.filter { l in it.langs && !(l == "thr" && "thl" in it.langs) }
            if (shelf.isNotEmpty()) { full("in-$l") { Head(t("read.others", "lang" to t(l)), Modifier.padding(top = 20.dp)) }; items(shelf, { it.id }, contentType = { "book" }) { BookCard(it, Modifier.animateItem(), onOpen = ::showBook) } }
        }
        if (fits.isEmpty()) full("none") { Lead(t(if (all.isEmpty()) "error.catalog" else "read.none"), Modifier.padding(vertical = 40.dp)) }
    }
}

/** Lets a row run to the edges of the screen inside a padded page. */
fun Modifier.layoutBeyond(side: Dp) = layout { m, c ->
    val s = side.roundToPx()
    val p = m.measure(c.copy(minWidth = c.maxWidth + 2 * s, maxWidth = c.maxWidth + 2 * s))
    layout(c.maxWidth, p.height) { p.place(-s, 0) }
}
