package np.aangan.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.runtime.snapshots.SnapshotStateMap
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.Ask
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import np.aangan.ui.*
import org.json.JSONArray

/** A sentence, where it begins in its paragraph, and where each of its words begins. */
class Sent(val text: String, val lang: String, val words: List<String>, val starts: List<Int>, val block: Int)
class Block(val para: Para, val text: String, val lang: String, val sents: List<Sent>, val head: Boolean)
internal enum class Mark { now, ask, good, soft }
internal enum class Stage { opening, reading, need, failed, ready }
internal class Result(val sentence: Int, val good: Int, val total: Int)

private suspend fun blocks(paras: List<Para>): List<Block> = paras.mapIndexed { i, para ->
    var text = ""
    val sents = (Tools.ask("read", para.text) as JSONArray).objects().map { o ->
        val words = o.strings("words")
        val starts = words.map { w -> if (text.isNotEmpty()) text += ' '; val at = text.length; text += w; at }
        Sent(o.getString("text"), o.getString("lang"), words, starts, i)
    }
    Block(para, text, Tools.ask("langOf", para.text) as String, sents, i < 2 && para.text.length < 34 && para.text.last() !in "।?.")
}

/** A page: what is on it, what is being heard, and what is being said. */
internal class Reader(val context: Context, override val doc: Doc, start: Int, val scope: CoroutineScope) : OpenPage {
    override var n by mutableIntStateOf(start)
    var stage by mutableStateOf(Stage.opening)
    var line by mutableStateOf(0 to 0)
    private var _blocks by mutableStateOf(emptyList<Block>())
    var blocks: List<Block>
        get() = _blocks
        set(value) {
            val flat = value.flatMap { it.sents }
            sents = flat
            blockOf = IntArray(flat.size) { flat[it].block }
            var at = 0
            firstSent = IntArray(value.size) { i -> at.also { at += value[i].sents.size } }
            paraMarks = List(value.size) { mutableStateMapOf() }
            markedBlocks.clear()
            activeBlock = null
            _blocks = value
        }
    var seen by mutableIntStateOf(0)          // goes up when the picture of this page is there
    var photo by mutableStateOf(false)        // phones show the picture or the text
    var hearing by mutableStateOf(false)
    var speaking by mutableStateOf(false)
    var loud by mutableFloatStateOf(0f)
    var result by mutableStateOf<Result?>(null)
    var coming by mutableIntStateOf(-1)       // the paragraph that is being translated
    var part by mutableStateOf("")
    var pointed by mutableIntStateOf(-1)      // the paragraph that the teacher points at
    var sents: List<Sent> = emptyList()
        private set
    private var blockOf = IntArray(0)
    private var firstSent = IntArray(0)
    private var paraMarks: List<SnapshotStateMap<Pair<Int, Int>, Mark>> = emptyList()
    private val emptyMarks = mutableStateMapOf<Pair<Int, Int>, Mark>()
    private val markedBlocks = mutableSetOf<Int>()
    var activeBlock by mutableStateOf<Int?>(null)
        private set
    val page get() = doc.pages[n]
    private var work: Job? = null
    private var change: Job? = null
    private var sound: Job? = null

    fun marksOf(block: Int): SnapshotStateMap<Pair<Int, Int>, Mark> = paraMarks.getOrElse(block) { emptyMarks }
    fun markAt(k: Pair<Int, Int>): Mark? = blockOf.getOrNull(k.first)?.let { paraMarks.getOrNull(it)?.get(k) }
    fun mark(k: Pair<Int, Int>, m: Mark) {
        val b = blockOf.getOrNull(k.first) ?: return
        val map = paraMarks.getOrNull(b) ?: return
        map[k] = m
        markedBlocks.add(b)
        if (m == Mark.now || m == Mark.ask) activeBlock = b
    }
    fun unmark(k: Pair<Int, Int>) {
        val b = blockOf.getOrNull(k.first) ?: return
        val map = paraMarks.getOrNull(b) ?: return
        if (map.remove(k) != null) {
            if (map.isEmpty()) markedBlocks.remove(b)
            syncActiveBlock()
        }
    }
    private fun clearNowEntries() {
        val it = markedBlocks.iterator()
        while (it.hasNext()) {
            val b = it.next()
            val map = paraMarks.getOrNull(b) ?: continue
            val keys = map.entries.filter { e -> e.value == Mark.now }.map { e -> e.key }
            for (k in keys) map.remove(k)
            if (map.isEmpty()) it.remove()
        }
    }
    private fun clearMarks() {
        for (b in markedBlocks) paraMarks.getOrNull(b)?.clear()
        markedBlocks.clear()
        activeBlock = null
    }
    private fun syncActiveBlock() {
        var found: Int? = null
        for (b in markedBlocks) {
            val map = paraMarks.getOrNull(b) ?: continue
            if (map.values.any { it == Mark.now || it == Mark.ask }) { found = b; break }
        }
        activeBlock = found
    }

    fun open(): Unit {
        Hand.page = this
        stop(); result = null; pointed = -1; blocks = emptyList(); clearMarks(); change?.cancel(); work?.cancel()
        stage = Stage.opening; line = 0 to 0
        doc.page = n; doc.open = System.currentTimeMillis()
        val mine = n
        work = scope.launch {
            try {
                if (!page.read) {
                    if (doc.from != "pdf" && !need("eye")) { stage = Stage.need; return@launch }
                    val begin = suspend { stage = Stage.opening; Bring.read(doc, mine, { stage = Stage.reading; seen++ }) { a, b -> line = a to b } }
                    if (!begin() && !(need("eye") && begin())) { stage = Stage.need; return@launch }
                } else Docs.save(doc)
                draw()
            } catch (e: CancellationException) { throw e } catch (e: Exception) { android.util.Log.w("aangan", e); stage = Stage.failed } catch (e: OutOfMemoryError) { stage = Stage.failed }
        }
    }
    suspend fun draw() { blocks = blocks(page.paras); stage = Stage.ready; seen++; translate() }
    fun turn(way: Int) { if (n + way in doc.pages.indices) { n += way; open() } }

    // Hearing. The next sentence is made while this one is heard.
    override fun stop() { sound?.cancel(); sound = null; hearing = false; clearNowEntries(); syncActiveBlock() }
    fun hear(from: Int = 0, count: Int = Int.MAX_VALUE) {
        stop(); pointed = -1; whole = false
        sound = scope.launch {
            if (!need(Tools.activeVoice())) return@launch
            clean(); hearing = true
            try { coroutineScope {
                val line = sents.let { it.subList(0, minOf(it.size.toLong(), from.toLong() + count).toInt()) }
                suspend fun make(i: Int) = line.getOrNull(i)?.let { try { Tools.say(it.text, it.lang, if (State.slow) .8f else 1f) } catch (e: CancellationException) { throw e } catch (_: IllegalStateException) { null } }
                var ready = async { make(from) }
                for (i in from until line.size) {
                    val speech = ready.await()
                    ready = async { make(i + 1) }
                    only(i, 0)
                    if (speech != null) Sound.play(speech.pcm, 24000, speech.marks) { only(i, minOf(it, line[i].words.lastIndex)) }
                }
                whole = true
            } } finally { if (sound === coroutineContext[Job]) stop() }
        }
    }
    private var whole = false
    private fun first(paragraph: Int) = firstSent.getOrElse(paragraph) { sents.size }
    override suspend fun ready() { snapshotFlow { stage }.first { it != Stage.opening && it != Stage.reading } }
    override suspend fun hear(paragraph: Int, only: Boolean): Boolean { hear(first(paragraph), if (only) blocks[paragraph].sents.size else Int.MAX_VALUE); sound?.join(); return whole }
    override suspend fun both(on: Boolean) { State.both = on; translate(true); change?.join() }
    override fun redraw() { scope.launch { draw() } }
    override fun show(paragraph: Int, words: String): Boolean {
        stop(); clean(); photo = false; pointed = -1
        val b = blocks.getOrNull(paragraph) ?: return false
        val from = first(paragraph)
        fun bare(s: String) = s.filter { it.isLetterOrDigit() || Character.getType(it).toByte() in listOf(Character.NON_SPACING_MARK, Character.COMBINING_SPACING_MARK) }.lowercase()
        val want = words.split(Regex("\\s+")).map(::bare).filter { it.isNotEmpty() }
        val all = b.sents.flatMapIndexed { i, s -> s.words.indices.map { from + i to it } }
        val have = b.sents.flatMap { s -> s.words.map(::bare) }
        val at = if (want.isEmpty()) -1 else have.indices.firstOrNull { k -> want.indices.all { have.getOrNull(k + it) == want[it] } } ?: -1
        if (at < 0) { pointed = paragraph; return want.isEmpty() }
        for (k in want.indices) mark(all[at + k], Mark.now)
        return true
    }
    internal fun only(s: Int, w: Int) {
        val k = s to w
        val b = blockOf.getOrNull(s)
        if (b != null && markedBlocks.size == 1 && b in markedBlocks) {
            val map = paraMarks.getOrNull(b)
            if (map != null && map.size == 1 && map[k] == Mark.now) return
        }
        clearNowEntries()
        if (b != null) {
            val map = paraMarks.getOrNull(b)
            if (map != null) {
                map[k] = Mark.now
                markedBlocks.add(b)
            }
        }
        syncActiveBlock()
    }
    internal fun selectParagraph(paragraph: Int) {
        stop(); clean()
        val b = blocks.getOrNull(paragraph) ?: return
        if (b.sents.isNotEmpty()) mark(first(paragraph) to 0, Mark.now)
    }
    fun speak(text: String) { stop(); sound = scope.launch { sayIt(text) } }
    fun clean() { clearMarks(); result = null; pointed = -1 }

    // Reading back
    fun aloud(at: Int) {
        if (speaking) return
        val s = sents.getOrNull(at) ?: return
        scope.launch {
            if (!need("ear")) return@launch
            stop(); clean(); Tools.warm("ear")
            if (!Ask.allow(android.Manifest.permission.RECORD_AUDIO)) { Overlay.say(t("mic.denied")); return@launch }
            s.words.indices.forEach { mark(at to it, Mark.ask) }
            speaking = true
            val wave = try { Sound.record(pause = true, most = 22, going = { speaking }) { loud = it } } finally { speaking = false; loud = 0f }
            if (wave == null) { clean(); Overlay.say(t("mic.denied")); return@launch }
            val heard = try { Tools.follow(wave, s.words.joinToString(" ").replace('\u00a0', ' ')) } catch (_: IllegalStateException) { null }
            clearMarks()
            if (heard == null || heard.text.isEmpty()) { result = Result(at, -1, s.words.size); return@launch }
            var k = 0
            val good = s.words.map { w -> val c = w.split('\u00a0').size; ((k until k + c).maxOfOrNull { heard.words.getOrElse(it) { 0 } } ?: 0).also { k += c } >= 60 }
            result = Result(at, good.count { it }, good.size)
            good.forEachIndexed { i, ok -> mark(at to i, if (ok) Mark.good else Mark.soft); delay(60) }
        }
    }

    /** Asks about the internet only when the reader pressed Translate, never because a page was opened. */
    fun translate(ask: Boolean = false) {
        change?.cancel(); coming = -1
        if (!State.both || blocks.isEmpty()) return
        val p = page
        change = scope.launch {
            try {
                if (p.paras.any { it.tr == null } && Tools.ask("langOf", p.text).let { it as String }.let { if (ask) !canTranslate(it) else Translate.way(it) == null }) { State.both = false; return@launch }
                blocks.forEachIndexed { i, b -> if (b.para.tr == null && Translate.way(b.lang) != null) { part = ""; coming = i; b.para.tr = Translate.paragraph(b.para.text, b.lang) { part = it } } }
            } catch (e: CancellationException) { throw e } catch (_: Translate.Limit) { Overlay.say(t("tr.limit.day")) } catch (e: Exception) { Overlay.say(t("error.net")) } finally { if (change === coroutineContext[Job]) coming = -1 }
            Docs.save(doc)
        }
    }

    fun correct(b: Block) = Overlay.show(t("page.correct")) { close ->
        var value by remember { mutableStateOf(b.para.text) }
        Writing(value, t("page.correct")) { value = it }
        Button(t("save"), look = Look.gold) { scope.launch {
            val fresh = (Tools.ask("typed", value) as JSONArray).objects().mapIndexed { i, o -> Para(o.getString("t"), if (i == 0) b.para.box else null) }
            page.paras = page.paras.flatMap { if (it === b.para) fresh else listOf(it) }
            Docs.save(doc); close(); draw()
        } }
    }
    fun note() { val p = page; Overlay.show(t("page.note"), { scope.launch { Docs.save(doc) } }) { Writing(p.note, t("page.note")) { p.note = if (it.isBlank()) "" else it } } }
    fun out() = doc.pages.joinToString("\n\n\n") { p -> p.paras.joinToString("\n\n") { it.text + if (State.both && it.tr != null) "\n" + it.tr else "" } + if (p.note.isEmpty()) "" else "\n\n[${p.note}]" }
    private fun long(translate: Boolean) { scope.launch { if (Hand.whole(doc, translate) == false) Overlay.say(t("job.nothing")) } }
    fun more() = Overlay.show(doc.name) { close ->
        val uri = LocalUriHandler.current
        Tiles(listOfNotNull(
            if (Teacher.offered) Deed("teacher", t("page.ask")) { close(); askHabre(t("ask.page", "name" to doc.name)) } else null,
            if (doc.pages.size > 1 && doc.pages.any { !it.read }) Deed("text", t("page.readall")) { close(); long(false) } else null,
            if (doc.pages.size > 1) Deed("translate", t("page.translateall")) { close(); scope.launch { if (canTranslate(Tools.ask("langOf", page.text) as String)) long(true) } } else null,
            Deed("write", t("page.rename")) { close(); Overlay.show(t("page.rename")) { done -> var name by remember { mutableStateOf(doc.title) }; Field(null, name, name = t("page.rename")) { name = it.take(80) }; Button(t("save"), look = Look.gold) { doc.title = name.trim(); scope.launch { Docs.save(doc) }; done() } } },
            if (doc.from == "scan") Deed("camera", t("page.more")) { Nav.go(Route.Scan(doc.id)) } else null,
            Deed("copy", t("page.copy")) { (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText(doc.name, out())); close(); Overlay.say(t("page.copied")) },
            Deed("share", t("page.export")) { close(); scope.launch { Ask.saveAs(doc.name.replace(Regex("[\\\\/:*?\"<>|\\s]+"), "-") + ".txt", "text/plain")?.let { to -> withContext(Dispatchers.IO) { runCatching { context.contentResolver.openOutputStream(to)!!.use { it.write(out().toByteArray()) } } } } } },
            doc.source?.let { Deed("link", t("page.source")) { close(); runCatching { uri.openUri(it) } } },
            Deed("trash", t("page.delete"), danger = true) { close(); Overlay.show(t("page.delete")) { done -> Lead(doc.name); Answers { Button(t("delete"), look = Look.danger) { stop(); Nav.go(Route.Pages); kotlinx.coroutines.MainScope().launch { Docs.remove(doc) } }; Button(t("cancel"), onClick = done) } } },
        ))
    }
}

/** Read a page, hear it, see it in the other language, look up its words, and read it back. */
@Composable
fun ReadScreen(id: String, at: Int?) {
    val doc = remember(id) { Docs.find(id) }
    if (doc == null) { LaunchedEffect(Unit) { Nav.go(Route.Pages) }; return }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val r = remember(doc) { Reader(context, doc, (at ?: doc.page).coerceIn(doc.pages.indices), scope) }
    LaunchedEffect(r) { r.open() }
    DisposableEffect(r) { onDispose { r.speaking = false; if (Hand.page === r) Hand.page = null } }
    val wide = wide() && LocalSpace.current.width > LocalSpace.current.height
    val small = LocalSpace.current.width < 360
    val pictured = doc.from == "scan" || doc.from == "pdf"
    val cover = COVER[doc.demo].takeIf { !pictured && wide }
    val busy = r.stage == Stage.opening || r.stage == Stage.reading
    val hasText = r.stage == Stage.ready && r.blocks.isNotEmpty()
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = if (small) 4.dp else gutter() - 10.dp), Arrangement.spacedBy(if (wide) 12.dp else if (small) 0.dp else 2.dp), Alignment.CenterVertically) {
            IconButton("close", t("close")) { Nav.back() }
            Text(doc.name, Type.name, modifier = Modifier.weight(1f), lines = 1)
            if (pictured && !wide) IconButton(if (r.photo) "text" else "image", t("page.swap")) { r.photo = !r.photo }
            if (doc.pages.size > 1) {
                IconButton("back", t("page.before"), tint = if (r.n == 0) palette.surface3 else palette.ink) { r.turn(-1) }
                Text(if (small) "${number(r.n + 1)}/${number(doc.pages.size)}" else t("page.of", "n" to r.n + 1, "total" to doc.pages.size), if (small) Type.compact else Type.small, palette.third, lines = 1)
                IconButton("next", t("page.after"), tint = if (r.n == doc.pages.lastIndex) palette.surface3 else palette.ink) { r.turn(1) }
            }
            IconButton("more", t("page.menu")) { r.more() }
        }
        if (wide) Row(Modifier.weight(1f)) { if (pictured) Photo(r, Modifier.weight(.86f).fillMaxHeight())
            if (cover != null) BoxWithConstraints(Modifier.weight(.66f).fillMaxHeight().padding(start = gutter(), bottom = 12.dp).clip(RoundedCornerShape(26.dp)).background(palette.leaf.fill), Alignment.Center) { Plate(cover, maxWidth * .8f) }
            Written(r, Modifier.weight(1f).fillMaxHeight()) }
        else {
            if (pictured && (r.photo || busy)) Photo(r, Modifier.weight(if (busy && !r.photo) 1.3f else 1f).fillMaxWidth())
            if (!pictured || !r.photo) Written(r, Modifier.weight(1f).fillMaxWidth())
        }
        // Signs only: their names are for screen readers
        Row(Modifier.align(Alignment.CenterHorizontally).padding(top = 6.dp, bottom = 12.dp).clip(CircleShape).background(palette.surface).padding(6.dp), Arrangement.spacedBy(if (small) 4.dp else 6.dp)) {
            Act("translate", t("page.translate"), on = hasText && State.both, enabled = hasText) { State.both = !State.both; r.translate(true) }
            Act("mic", t("reader.aloud"), enabled = hasText) { if (r.blocks.isNotEmpty()) r.aloud(0) }
            Act(if (r.hearing) "stop" else "speaker", t(if (r.hearing) "reader.stop" else "page.listen"), gold = true, enabled = hasText) { if (r.hearing) r.stop() else if (r.blocks.isNotEmpty()) r.hear() }
            Act("write", t("page.note")) { r.note() }
        }
    }
}

@Composable
private fun Act(icon: String, name: String, on: Boolean = false, gold: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) =
    Box(Modifier.press(enabled, onClick = onClick).semantics { contentDescription = name; if (icon == "translate") toggleableState = if (on) ToggleableState.On else ToggleableState.Off }.graphicsLayer { alpha = if (enabled) 1f else .45f }.size(if (gold) 84.dp else 56.dp, 52.dp).clip(CircleShape).background(if (gold) Action else if (on) palette.indigo.tide else Color.Transparent).then(if (gold) Modifier.border(1.dp, Gold, CircleShape) else Modifier), Alignment.Center) { Icon(icon, if (gold) Color.White else palette.ink) }

/** The picture, with the paragraph that is being heard lit on it. */
@Composable
internal fun Photo(r: Reader, modifier: Modifier, onCompose: (() -> Unit)? = null, onDraw: (() -> Unit)? = null) = BoxWithConstraints(modifier.padding(start = gutter(), end = if (wide()) 0.dp else gutter(), bottom = 10.dp).clip(RoundedCornerShape(26.dp)).background(palette.amber.fill).padding(if (wide()) 24.dp else 14.dp), Alignment.Center) {
    onCompose?.invoke()
    val p = r.page
    val file = Docs.picture(r.doc, r.n)
    val sweep = if (r.stage == Stage.reading && !LocalReducedMotion.current) motionInfiniteFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = Ease), RepeatMode.Reverse), label = "sweep") else null
    val ratio = if (p.w > 0 && p.h > 0) p.w / p.h.toFloat() else .72f
    val red = palette.accent
    key(r.n, r.seen) {
        Box(Modifier.width(minOf(maxWidth, maxHeight * ratio)).aspectRatio(ratio).fold(Color.White, palette.amber.deep, 10.dp, 24.dp).drawWithContent {
            onDraw?.invoke()
            drawContent()
            val k = size.width / maxOf(1, p.w)
            r.activeBlock?.let { r.blocks.getOrNull(it)?.para?.box }?.let { b -> drawRoundRect(Lit, Offset(b[0] * k, b[1] * k), Size(b[2] * k, b[3] * k), CornerRadius(6.dp.toPx())) }
            sweep?.let { drawRect(red, Offset(0f, it.value * (size.height - 4.dp.toPx())), Size(size.width, 4.dp.toPx())) }
        }.pointerInput(r.blocks) { detectTapGestures { at ->
            val k = size.width / maxOf(1, p.w).toFloat()
            val i = r.blocks.indexOfFirst { b -> b.para.box?.let { at.x / k in it[0]..it[0] + it[2] && at.y / k in it[1]..it[1] + it[3] } == true }
            if (i >= 0) { r.selectParagraph(i); r.photo = false }
        } }.semantics { contentDescription = t("page.photo", "n" to r.n + 1) }) { Picture(file.path, Modifier.fillMaxSize(), 1700) { if (file.exists()) file.readBytes() else null } }
    }
}

@Composable
internal fun Written(r: Reader, modifier: Modifier, onParagraphCompose: ((Int) -> Unit)? = null, onParagraphDraw: ((Int) -> Unit)? = null) = Column(modifier) {
    val side = (LocalSpace.current.width * .034f).coerceIn(16f, 56f).dp
    val scroll = remember(r.n) { ScrollState(0) }
    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(side, 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 672.dp).fillMaxWidth().padding(bottom = 28.dp + Dock.high)) {
            when (r.stage) {
                Stage.opening -> Lead(t("page.opening"))
                Stage.reading -> { Lead(if (r.line.second > 0) t("page.reading", "n" to r.line.first, "total" to r.line.second) else t("page.opening")); Spacer(Modifier.height(14.dp)); Meter(if (r.line.second > 0) r.line.first / r.line.second.toFloat() else 0f, height = 6.dp) }
                Stage.need -> { Lead(t("page.need")); Spacer(Modifier.height(16.dp)); Button(t("page.read"), look = Look.gold) { r.open() } }
                Stage.failed -> { Lead(t("page.failed")); Spacer(Modifier.height(16.dp)); Button(t("again"), icon = "again") { r.open() } }
                Stage.ready -> {
                    if (r.blocks.isEmpty()) Lead(t("page.empty"))
                    var from = 0
                    r.blocks.forEachIndexed { i, b -> val at = from; key(r.n, i) { Paragraph(r, b, i, at, onParagraphCompose?.let { fn -> { fn(i) } }, onParagraphDraw?.let { fn -> { fn(i) } }) }; from += b.sents.size }
                }
            }
            if (r.page.note.isNotEmpty() && r.stage == Stage.ready) Row(Modifier.padding(top = 18.dp).press { r.note() }.fillMaxWidth().fold(palette.amber, 14.dp, 20.dp).padding(start = 16.dp, top = 14.dp, end = 28.dp, bottom = 14.dp), Arrangement.spacedBy(12.dp)) { Icon("write", palette.recognition.ink, 20.dp); Text(r.page.note, Type.small) }
        }
    }
    if (r.speaking || r.result != null) Box(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
        Column(Modifier.align(Alignment.Center).widthIn(max = 672.dp).fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(palette.pink.fill).padding(17.dp, 13.dp), Arrangement.spacedBy(10.dp)) {
            if (r.speaking) Row(Modifier.press { r.speaking = false }.clip(CircleShape).background(palette.voice.ink).heightIn(min = 46.dp).padding(20.dp, 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Icon("stop", palette.ground, modifier = Modifier.graphicsLayer { val s = 1 + r.loud * .6f; scaleX = s; scaleY = s }); Text(t("page.finish"), Type.name, palette.ground) }
            r.result?.let { x ->
                Balanced(if (x.good < 0) t("ear.none") else if (x.good == x.total) t("ear.all") else t("ear.result", "n" to x.good, "total" to x.total))
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(t("again"), look = Look.bare, icon = "again") { r.aloud(x.sentence) }
                    if (x.good >= 0 && x.sentence < r.sents.lastIndex) Button(t("reader.nextsentence"), look = Look.bare, icon = "mic") { r.aloud(x.sentence + 1) }
                    IconButton("close", t("close")) { r.clean() }
                }
            }
        }
    }
}

@Composable
internal fun Paragraph(r: Reader, b: Block, index: Int, from: Int, onCompose: (() -> Unit)? = null, onDraw: (() -> Unit)? = null) = Column(Modifier.fillMaxWidth().padding(vertical = 10.dp).then(if (r.pointed == index) Modifier.clip(RoundedCornerShape(14.dp)).background(palette.recognition.fill).padding(12.dp, 4.dp) else Modifier)) {
    onCompose?.invoke()
    val wide = wide()
    val style = if (b.head) Type.title.copy(fontSize = if (wide) 28.sp else 23.sp, lineHeight = if (wide) 40.sp else 34.sp) else Type.body.copy(fontSize = if (wide) 18.5.sp else 17.sp, lineHeight = if (wide) 32.sp else 29.sp)
    val layout = remember { mutableStateOf<TextLayoutResult?>(null) }
    val view = remember { BringIntoViewRequester() }
    val pal = palette
    val marks = r.marksOf(index)
    fun range(k: Pair<Int, Int>): IntRange {
        val s = b.sents.getOrNull(k.first - from) ?: return IntRange.EMPTY
        val start = s.starts.getOrNull(k.second) ?: return IntRange.EMPTY
        val word = s.words.getOrNull(k.second) ?: return IntRange.EMPTY
        return start until start + word.length
    }
    fun boxes(l: TextLayoutResult, k: Pair<Int, Int>): List<Rect> {
        val at = range(k)
        if (at.isEmpty()) return emptyList()
        val end = at.last + 1
        if (end > l.layoutInput.text.length) return emptyList()
        return (l.getLineForOffset(at.first)..l.getLineForOffset(at.last)).map { n ->
            val left = if (l.getLineStart(n) >= at.first) l.getLineLeft(n) else l.getHorizontalPosition(at.first, true)
            val right = if (l.getLineEnd(n, true) <= end) l.getLineRight(n) else l.getHorizontalPosition(end, true)
            Rect(left, l.getLineTop(n), right, l.getLineBottom(n))
        }
    }
    LaunchedEffect(r.pointed == index) { if (r.pointed == index) view.bringIntoView() }
    LaunchedEffect(marks, b) {
        snapshotFlow {
            val now = marks.entries.firstOrNull { it.value == Mark.now || it.value == Mark.ask }?.key
            val l = layout.value
            if (now != null && l != null) now to l else null
        }.collectLatest { pair ->
            val (now, l) = pair ?: return@collectLatest
            boxes(l, now).firstOrNull()?.let { view.bringIntoView(it.inflate(it.height * 2)) }
        }
    }
    BasicText(b.text, Modifier.fillMaxWidth().bringIntoViewRequester(view).drawBehind {
        onDraw?.invoke()
        val l = layout.value ?: return@drawBehind
        val air = 4.dp.toPx()
        for ((k, m) in marks) for (box in boxes(l, k)) {
            val h = minOf(box.height, style.fontSize.toPx() * 1.5f)
            drawRoundRect(when (m) { Mark.now -> pal.voice.tide; Mark.ask -> pal.surface2; Mark.good -> pal.translit.tide; Mark.soft -> pal.recognition.tide }, Offset(box.left - air, box.center.y - h / 2), Size(box.width + air * 2, h), CornerRadius(7.dp.toPx()))
        }
    }.pointerInput(b) { detectTapGestures { at ->
        val offset = layout.value?.getOffsetForPosition(at) ?: return@detectTapGestures
        for ((i, s) in b.sents.withIndex()) for (w in s.words.indices) if (offset >= s.starts[w] && offset <= s.starts[w] + s.words[w].length) { r.scope.launch {
            val k = from + i to w
            r.stop(); r.clean(); r.mark(k, Mark.now)
            wordCard(s.words[w], Tools.ask("clean", s.words[w]) as String, s.text, { if (r.markAt(k) == Mark.now && !r.hearing) r.unmark(k) }, { r.hear(from + i) }, { r.aloud(from + i) }, { r.correct(b) })
        }; return@detectTapGestures }
    } }.semantics { role = Role.Button }, style = style.copy(color = palette.ink), onTextLayout = { layout.value = it })
    if (State.both) {
        val tr = b.para.tr ?: if (r.coming == index) r.part else null
        // A translation starts where its paragraph starts, and its sound stands at the end of the line
        if (tr != null) Row(Modifier.padding(top = 5.dp)) {
            if (tr.isEmpty()) { val a by motionInfiniteFloat(.3f, 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), restingValue = .65f, label = "wait"); Box(Modifier.padding(top = 8.dp, bottom = 4.dp).size(56.dp, 12.dp).graphicsLayer { alpha = a }.clip(RoundedCornerShape(6.dp)).background(palette.indigo.fill)) }
            else {
                Box(Modifier.weight(1f)) { Balanced(tr, if (b.head) Type.body else Type.small.copy(lineHeight = 22.5.sp), palette.second, tidy = true) }
                Box(Modifier.height(24.dp).wrapContentHeight(unbounded = true)) { IconButton("speaker", t("reader.listen"), Modifier.offset(10.dp), tint = palette.third) { r.speak(tr) } }
            }
        }
    }
}
