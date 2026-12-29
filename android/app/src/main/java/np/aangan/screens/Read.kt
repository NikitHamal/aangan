package np.aangan.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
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
import kotlinx.coroutines.flow.first
import np.aangan.ui.*
import org.json.JSONArray
import org.json.JSONObject

/** A sentence, where it begins in its paragraph, and where each of its words begins. */
class Sent(val text: String, val lang: String, val words: List<String>, val starts: List<Int>, val block: Int)
class Block(val para: Para, val text: String, val lang: String, val sents: List<Sent>, val head: Boolean)
private enum class Mark { now, paused, pausedSent, ask, good, soft }
private enum class Stage { opening, reading, need, failed, ready }
private class Result(val sentence: Int, val good: Int, val total: Int)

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
private class Reader(val context: Context, override val doc: Doc, start: Int, val scope: CoroutineScope) : OpenPage {
    override var n by mutableIntStateOf(start)
    var stage by mutableStateOf(Stage.opening)
    var line by mutableStateOf(0 to 0)
    var blocks by mutableStateOf(emptyList<Block>())
    var seen by mutableIntStateOf(0)          // goes up when the picture of this page is there
    var photo by mutableStateOf(false)        // phones show the picture or the text
    var playState by mutableStateOf("idle")
    val hearing get() = playState == "playing"
    var speaking by mutableStateOf(false)
    var loud by mutableFloatStateOf(0f)
    var result by mutableStateOf<Result?>(null)
    var coming by mutableIntStateOf(-1)       // the paragraph that is being translated
    var part by mutableStateOf("")
    var pointed by mutableIntStateOf(-1)      // the paragraph that the teacher points at
    val marks = mutableStateMapOf<Pair<Int, Int>, Mark>()
    val page get() = doc.pages[n]
    val sents get() = blocks.flatMap { it.sents }
    private var work: Job? = null
    private var change: Job? = null
    private var sound: Job? = null
    private var pbJson = JSONObject().put("status", "idle").put("cursor", JSONObject.NULL).put("bounded", false)
    private var cursorPage = 0
    private var cursorSentence = 0
    private var cursorWord = 0
    private var bounded = false
    private var remain = Int.MAX_VALUE
    private var cachedPage = -1
    private var cachedSentence = -1
    private var cachedSlow = false
    private var cachedSpeech: Speech? = null

    private fun applyPlayback(next: JSONObject) {
        pbJson = next
        playState = next.optString("status", "idle")
        bounded = next.optBoolean("bounded", false)
        val c = next.optJSONObject("cursor")
        if (c != null) {
            cursorPage = c.optInt("pageIndex", 0)
            cursorSentence = c.optInt("sentenceIndex", 0)
            cursorWord = c.optInt("wordIndex", 0)
        } else {
            cursorPage = 0; cursorSentence = 0; cursorWord = 0
        }
    }
    private suspend fun stepPlayback(event: JSONObject) {
        applyPlayback(Tools.ask("playback", pbJson, event) as JSONObject)
    }
    private fun clearPlaybackMarks() {
        marks.entries.filter { it.value == Mark.now || it.value == Mark.paused || it.value == Mark.pausedSent }.forEach { marks.remove(it.key) }
    }
    private fun markPaused(sentenceIndex: Int, wordIndex: Int) {
        clearPlaybackMarks()
        val s = sents.getOrNull(sentenceIndex) ?: return
        val w = wordIndex.coerceIn(0, maxOf(0, s.words.lastIndex))
        for (k in s.words.indices) marks[sentenceIndex to k] = if (k == w) Mark.paused else Mark.pausedSent
    }

    private suspend fun loadPage(auto: Boolean): Boolean {
        Hand.page = this
        result = null; pointed = -1; blocks = emptyList(); marks.clear(); change?.cancel()
        stage = Stage.opening; line = 0 to 0
        doc.page = n; doc.open = System.currentTimeMillis()
        val mine = n
        return try {
            if (!page.read) {
                if (doc.from != "pdf" && !(if (auto) Tools.has("eye") else need("eye"))) { stage = Stage.need; return false }
                val begin = suspend { stage = Stage.opening; Bring.read(doc, mine, { stage = Stage.reading; seen++ }) { a, b -> line = a to b } }
                if (!begin() && (auto || !(need("eye") && begin()))) { stage = Stage.need; return false }
            } else Docs.save(doc)
            draw()
            true
        } catch (e: CancellationException) { throw e } catch (e: Exception) { android.util.Log.w("aangan", e); stage = Stage.failed; false } catch (e: OutOfMemoryError) { stage = Stage.failed; false }
    }

    fun open(): Unit {
        Hand.page = this
        stop(); work?.cancel()
        work = scope.launch { loadPage(auto = false) }
    }
    suspend fun draw() { blocks = blocks(page.paras); stage = Stage.ready; seen++; translate() }
    fun turn(way: Int) { if (n + way in doc.pages.indices) { n += way; open() } }

    // Hearing. The next sentence is made while this one is heard.
    override fun stop() {
        sound?.cancel(); sound = null
        cachedSpeech = null; remain = Int.MAX_VALUE
        applyPlayback(JSONObject().put("status", "idle").put("cursor", JSONObject.NULL).put("bounded", false))
        clearPlaybackMarks()
    }
    fun pause() {
        if (playState != "playing") return
        sound?.cancel(); sound = null
        val c = JSONObject().put("pageIndex", cursorPage).put("sentenceIndex", cursorSentence).put("wordIndex", cursorWord)
        applyPlayback(JSONObject().put("status", "paused").put("cursor", c).put("bounded", bounded))
        if (cursorPage == n) markPaused(cursorSentence, cursorWord) else clearPlaybackMarks()
    }
    fun toggle() {
        if (playState == "playing") { pause(); return }
        if (playState == "paused" && cursorPage == n) {
            if (blocks.isNotEmpty()) hear(cursorSentence, if (bounded) remain else Int.MAX_VALUE, cursorWord)
            else if (!page.read) open()
            return
        }
        if (blocks.isNotEmpty()) hear(0)
    }
    fun hear(from: Int = 0, count: Int = Int.MAX_VALUE, startWord: Int = 0) {
        sound?.cancel(); sound = null; pointed = -1; whole = false
        val isBounded = count != Int.MAX_VALUE
        sound = scope.launch {
            if (!need("voice")) return@launch
            clean()
            var sentenceAt = from
            var wordAt = startWord
            remain = count
            stepPlayback(JSONObject().put("type", "start").put("pageIndex", n).put("sentenceIndex", sentenceAt).put("wordIndex", wordAt).put("bounded", isBounded))
            var keepPaused = false
            try { coroutineScope {
                while (true) {
                    val line = sents.let { it.subList(0, minOf(it.size.toLong(), sentenceAt.toLong() + remain).toInt()) }
                    val slow = State.slow
                    suspend fun make(i: Int): Speech? = line.getOrNull(i)?.let {
                        if (cachedSpeech != null && cachedPage == n && cachedSentence == i && cachedSlow == slow) cachedSpeech
                        else try { Tools.say(it.text, it.lang, if (slow) .8f else 1f) } catch (e: CancellationException) { throw e } catch (_: IllegalStateException) { null }
                    }
                    if (sentenceAt < line.size) {
                        var ready = async { make(sentenceAt) }
                        for (i in sentenceAt until line.size) {
                            val w0 = if (i == sentenceAt) wordAt else 0
                            if (remain != Int.MAX_VALUE) remain = line.size - i
                            cursorPage = n; cursorSentence = i; cursorWord = w0
                            val speech = ready.await()
                            cachedPage = n; cachedSentence = i; cachedSlow = slow; cachedSpeech = speech
                            ready = async { make(i + 1) }
                            val clamped = w0.coerceIn(0, maxOf(0, line[i].words.lastIndex))
                            only(i, clamped)
                            if (speech != null) Sound.play(speech.pcm, 24000, speech.marks, clamped) { w ->
                                val k = w.coerceIn(0, maxOf(0, line[i].words.lastIndex))
                                cursorPage = n; cursorSentence = i; cursorWord = k
                                only(i, k)
                            }
                        }
                    }
                    cachedSpeech = null
                    stepPlayback(JSONObject().put("type", "pageEnded").put("pageIndex", n).put("pageCount", doc.pages.size))
                    if (playState != "playing") { whole = true; break }
                    n = cursorPage
                    work?.cancel()
                    val ok = loadPage(auto = true)
                    if (!ok) {
                        stepPlayback(JSONObject().put("type", "ocrBlocked").put("pageIndex", n))
                        clearPlaybackMarks()
                        keepPaused = true
                        break
                    }
                    sentenceAt = 0; wordAt = 0; remain = Int.MAX_VALUE
                }
            } } finally { if (sound === coroutineContext[Job]) { if (keepPaused) sound = null else stop() } }
        }
    }
    private var whole = false
    private fun first(paragraph: Int) = blocks.take(paragraph).sumOf { it.sents.size }
    override suspend fun ready() { snapshotFlow { stage }.first { it != Stage.opening && it != Stage.reading } }
    override suspend fun hear(paragraph: Int, only: Boolean): Boolean { hear(first(paragraph), if (only) blocks[paragraph].sents.size else Int.MAX_VALUE); sound?.join(); return whole }
    override suspend fun both(on: Boolean) { State.both = on; translate(); change?.join() }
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
        for (k in want.indices) marks[all[at + k]] = Mark.now
        return true
    }
    private fun only(s: Int, w: Int) { clearPlaybackMarks(); marks[s to w] = Mark.now }
    fun speak(text: String) { stop(); sound = scope.launch { sayIt(text) } }
    fun clean() { marks.clear(); result = null; pointed = -1 }

    // Reading back
    fun aloud(at: Int) {
        if (speaking) return
        val s = sents.getOrNull(at) ?: return
        scope.launch {
            if (!need("ear")) return@launch
            stop(); clean(); Tools.warm("ear")
            if (!Ask.allow(android.Manifest.permission.RECORD_AUDIO)) { Overlay.say(t("mic.denied")); return@launch }
            s.words.indices.forEach { marks[at to it] = Mark.ask }
            speaking = true
            val wave = try { Sound.record(pause = true, most = 22, going = { speaking }) { loud = it } } finally { speaking = false; loud = 0f }
            if (wave == null) { clean(); Overlay.say(t("mic.denied")); return@launch }
            val heard = try { Tools.follow(wave, s.words.joinToString(" ").replace('\u00a0', ' ')) } catch (_: IllegalStateException) { null }
            marks.clear()
            if (heard == null || heard.text.isEmpty()) { result = Result(at, -1, s.words.size); return@launch }
            var k = 0
            val good = s.words.map { w -> val c = w.split('\u00a0').size; ((k until k + c).maxOfOrNull { heard.words.getOrElse(it) { 0 } } ?: 0).also { k += c } >= 60 }
            result = Result(at, good.count { it }, good.size)
            good.forEachIndexed { i, ok -> marks[at to i] = if (ok) Mark.good else Mark.soft; delay(60) }
        }
    }

    fun translate() {
        change?.cancel(); coming = -1
        if (!State.both || blocks.isEmpty()) return
        val p = page
        change = scope.launch {
            try {
                if (p.paras.any { it.tr == null } && !canTranslate(Tools.ask("langOf", p.text) as String)) { State.both = false; return@launch }
                blocks.forEachIndexed { i, b -> if (b.para.tr == null && Translate.way(b.lang) != null) { part = ""; coming = i; b.para.tr = Translate.paragraph(b.para.text, b.lang) { part = it } } }
            } catch (e: CancellationException) { throw e } catch (_: Translate.Limit) { Overlay.say(t("tr.limit.day")) } catch (e: Exception) { Overlay.say(t("error.net")) } finally { if (change === coroutineContext[Job]) coming = -1 }
            Docs.save(doc)
        }
    }

    fun correct(b: Block) = Overlay.show(t("page.correct")) { close ->
        var value by remember { mutableStateOf(b.para.text) }
        Writing(value, t("page.correct")) { value = it }
        Button(t("save"), look = Look.gold) { scope.launch {
            stop()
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
        Column {
            if (Teacher.offered) MenuRow("teacher", t("page.ask")) { close(); askHabre(t("ask.page", "name" to doc.name)) }
            if (doc.pages.size > 1 && doc.pages.any { !it.read }) MenuRow("text", t("page.readall")) { close(); long(false) }
            if (doc.pages.size > 1) MenuRow("translate", t("page.translateall")) { close(); long(true) }
            MenuRow("write", t("page.rename")) { close(); Overlay.show(t("page.rename")) { done -> var name by remember { mutableStateOf(doc.title) }; Field(null, name, name = t("page.rename")) { name = it.take(80) }; Button(t("save"), look = Look.gold) { doc.title = name.trim(); scope.launch { Docs.save(doc) }; done() } } }
            if (doc.from == "scan") MenuRow("camera", t("page.more")) { Nav.go(Route.Scan(doc.id)) }
            MenuRow("copy", t("page.copy")) { (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText(doc.name, out())); close(); Overlay.say(t("page.copied")) }
            MenuRow("share", t("page.export")) { close(); scope.launch { Ask.saveAs(doc.name.replace(Regex("[\\\\/:*?\"<>|\\s]+"), "-") + ".txt", "text/plain")?.let { to -> withContext(Dispatchers.IO) { runCatching { context.contentResolver.openOutputStream(to)!!.use { it.write(out().toByteArray()) } } } } } }
            doc.source?.let { MenuRow("link", t("page.source")) { close(); runCatching { uri.openUri(it) } } }
            MenuRow("trash", t("page.delete"), palette.accent) { close(); Overlay.show(t("page.delete")) { done -> Lead(doc.name); Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Button(t("delete"), look = Look.danger) { stop(); Nav.go(Route.Pages); kotlinx.coroutines.MainScope().launch { Docs.remove(doc) } }; Button(t("cancel"), onClick = done) } } }
        }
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
    DisposableEffect(r) { onDispose { r.stop(); r.speaking = false; if (Hand.page === r) Hand.page = null } }
    val wide = wide() && LocalSpace.current.width > LocalSpace.current.height
    val pictured = doc.from == "scan" || doc.from == "pdf"
    val busy = r.stage == Stage.opening || r.stage == Stage.reading
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = gutter() - 10.dp, end = gutter() - 10.dp), Arrangement.spacedBy(if (wide) 12.dp else 2.dp), Alignment.CenterVertically) {
            IconButton("close", t("close")) { Nav.back() }
            Text(doc.name, Type.name, modifier = Modifier.weight(1f), lines = 1)
            if (pictured && !wide) IconButton(if (r.photo) "text" else "image", t("page.swap")) { r.photo = !r.photo }
            if (doc.pages.size > 1) {
                val small = LocalSpace.current.width < 360
                IconButton("back", t("page.before"), size = if (small) 36.dp else 44.dp, tint = if (r.n == 0) palette.surface3 else palette.ink) { r.turn(-1) }
                Text(t("page.of", "n" to r.n + 1, "total" to doc.pages.size), if (small) Type.compact else Type.small, palette.third)
                IconButton("next", t("page.after"), size = if (small) 36.dp else 44.dp, tint = if (r.n == doc.pages.lastIndex) palette.surface3 else palette.ink) { r.turn(1) }
            }
            IconButton("more", t("page.menu")) { r.more() }
        }
        if (wide) Row(Modifier.weight(1f)) { if (pictured) Photo(r, Modifier.weight(1f).fillMaxHeight()); Written(r, Modifier.weight(1.1f).fillMaxHeight()) }
        else {
            if (pictured && (r.photo || busy)) Photo(r, Modifier.weight(if (busy && !r.photo) 1.3f else 1f).fillMaxWidth())
            if (!pictured || !r.photo) Written(r, Modifier.weight(1f).fillMaxWidth())
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.line))
        Row(Modifier.align(Alignment.CenterHorizontally).widthIn(max = 520.dp).fillMaxWidth().padding(8.dp, 6.dp), Arrangement.SpaceAround) {
            val m = Modifier.weight(1f)
            Act("translate", t("page.translate"), m, if (State.both) palette.indigo else null) { State.both = !State.both; r.translate() }
            Act("mic", t("reader.aloud"), m) { if (r.blocks.isNotEmpty()) r.aloud(0) }
            val (iconName, labelKey, active) = when (r.playState) {
                "playing" -> Triple("pause", "reader.pause", true)
                "paused" -> Triple("play", "reader.resume", false)
                else -> Triple("speaker", "page.listen", false)
            }
            Act(iconName, t(labelKey), m, gold = true, round = active) { r.toggle() }
            Act("write", t("page.note"), m) { r.note() }
        }
    }
}

@Composable
private fun Act(icon: String, name: String, modifier: Modifier, tone: Tone? = null, gold: Boolean = false, round: Boolean = tone != null, onClick: () -> Unit) = Column(modifier.press(onClick = onClick).padding(vertical = 4.dp), Arrangement.spacedBy(3.dp), Alignment.CenterHorizontally) {
    val corner by animateDpAsState(if (round) 20.dp else 12.dp, open(350))
    val shape = RoundedCornerShape(corner)
    Box(Modifier.size(60.dp, 40.dp).clip(shape).background(if (gold) Action else tone?.fill ?: Color.Transparent).then(if (gold) Modifier.border(1.5.dp, Gold, shape) else Modifier), Alignment.Center) { Icon(icon, if (gold) Color.White else tone?.ink ?: palette.second) }
    Text(name, Type.compact, palette.second, lines = 1)
}

/** The picture, with the paragraph that is being heard lit on it. */
@Composable
private fun Photo(r: Reader, modifier: Modifier) = BoxWithConstraints(modifier.padding(gutter(), 8.dp), Alignment.TopCenter) {
    val p = r.page
    val file = Docs.picture(r.doc, r.n)
    val lit = r.marks.entries.firstOrNull { it.value == Mark.now || it.value == Mark.ask || it.value == Mark.paused }?.key?.first?.let { r.sents.getOrNull(it)?.block }
    val sweep = if (r.stage == Stage.reading) rememberInfiniteTransition(label = "sweep").animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = Ease), RepeatMode.Reverse), label = "sweep") else null
    val ratio = if (p.w > 0 && p.h > 0) p.w / p.h.toFloat() else .72f
    val red = palette.accent
    key(r.n, r.seen) {
        Box(Modifier.width(minOf(maxWidth, maxHeight * ratio)).aspectRatio(ratio).clip(RoundedCornerShape(14.dp)).background(palette.surface).drawWithContent {
            drawContent()
            val k = size.width / maxOf(1, p.w)
            lit?.let { r.blocks.getOrNull(it)?.para?.box }?.let { b -> drawRoundRect(Lit, Offset(b[0] * k, b[1] * k), Size(b[2] * k, b[3] * k), CornerRadius(6.dp.toPx())) }
            sweep?.let { drawRect(red, Offset(0f, it.value * (size.height - 4.dp.toPx())), Size(size.width, 4.dp.toPx())) }
        }.pointerInput(r.blocks) { detectTapGestures { at ->
            val k = size.width / maxOf(1, p.w).toFloat()
            val i = r.blocks.indexOfFirst { b -> b.para.box?.let { at.x / k in it[0]..it[0] + it[2] && at.y / k in it[1]..it[1] + it[3] } == true }
            if (i >= 0) { r.stop(); r.clean(); r.marks[r.sents.indexOfFirst { it.block == i } to 0] = Mark.now; r.photo = false }
        } }.semantics { contentDescription = t("page.photo", "n" to r.n + 1) }) { Picture(file.path, Modifier.fillMaxSize(), 1700) { if (file.exists()) file.readBytes() else null } }
    }
}

@Composable
private fun Written(r: Reader, modifier: Modifier) = Column(modifier) {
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
                    r.blocks.forEachIndexed { i, b -> val at = from; key(r.n, i) { Paragraph(r, b, i, at) }; from += b.sents.size }
                }
            }
            if (r.page.note.isNotEmpty() && r.stage == Stage.ready) Row(Modifier.padding(top = 18.dp).press { r.note() }.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(palette.recognition.fill).padding(16.dp), Arrangement.spacedBy(12.dp)) { Icon("write", palette.recognition.ink); Text(r.page.note, color = palette.recognition.ink) }
        }
    }
    if (r.speaking || r.result != null) Column(Modifier.fillMaxWidth().background(palette.ground)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.line))
        Column(Modifier.fillMaxWidth().padding(side, 12.dp), Arrangement.spacedBy(10.dp)) {
            if (r.speaking) Row(Modifier.press { r.speaking = false }.clip(RoundedCornerShape(24.dp)).background(palette.voice.ink).heightIn(min = 48.dp).padding(20.dp, 10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Icon("stop", palette.ground, modifier = Modifier.graphicsLayer { val s = 1 + r.loud * .6f; scaleX = s; scaleY = s }); Text(t("page.finish"), Type.name, palette.ground) }
            r.result?.let { x ->
                Text(if (x.good < 0) t("ear.none") else if (x.good == x.total) t("ear.all") else t("ear.result", "n" to x.good, "total" to x.total))
                @OptIn(ExperimentalLayoutApi::class)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(t("again"), icon = "again") { r.aloud(x.sentence) }
                    if (x.good >= 0 && x.sentence < r.sents.lastIndex) Button(t("reader.nextsentence"), icon = "mic") { r.aloud(x.sentence + 1) }
                    IconButton("close", t("close")) { r.clean() }
                }
            }
        }
    }
}

@Composable
private fun Paragraph(r: Reader, b: Block, index: Int, from: Int) = Column(Modifier.fillMaxWidth().padding(vertical = 10.dp).then(if (r.pointed == index) Modifier.clip(RoundedCornerShape(14.dp)).background(palette.recognition.fill).padding(12.dp, 4.dp) else Modifier)) {
    val wide = wide()
    val style = if (b.head) Type.title.copy(fontSize = if (wide) 34.sp else 27.sp, lineHeight = if (wide) 48.sp else 38.sp) else Type.body.copy(fontSize = if (wide) 22.sp else 19.5.sp, lineHeight = if (wide) 38.sp else 34.sp)
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val view = remember { BringIntoViewRequester() }
    val pal = palette
    val mine = r.marks.filter { it.key.first in from until from + b.sents.size }
    fun range(k: Pair<Int, Int>): IntRange { val s = b.sents[k.first - from]; return s.starts[k.second] until s.starts[k.second] + s.words[k.second].length }
    fun boxes(l: TextLayoutResult, k: Pair<Int, Int>): List<Rect> {
        val at = range(k)
        val end = at.last + 1
        if (end > l.layoutInput.text.length) return emptyList()
        return (l.getLineForOffset(at.first)..l.getLineForOffset(at.last)).map { n ->
            val left = if (l.getLineStart(n) >= at.first) l.getLineLeft(n) else l.getHorizontalPosition(at.first, true)
            val right = if (l.getLineEnd(n, true) <= end) l.getLineRight(n) else l.getHorizontalPosition(end, true)
            Rect(left, l.getLineTop(n), right, l.getLineBottom(n))
        }
    }
    val now = mine.entries.firstOrNull { it.value == Mark.now || it.value == Mark.ask || it.value == Mark.paused }?.key
    LaunchedEffect(r.pointed == index) { if (r.pointed == index) view.bringIntoView() }
    LaunchedEffect(now) { val l = layout; if (now != null && l != null) boxes(l, now).firstOrNull()?.let { view.bringIntoView(it.inflate(it.height * 2)) } }
    BasicText(b.text, Modifier.fillMaxWidth().bringIntoViewRequester(view).drawBehind {
        val l = layout ?: return@drawBehind
        val air = 4.dp.toPx()
        for ((k, m) in mine) for (box in boxes(l, k)) {
            val h = minOf(box.height, style.fontSize.toPx() * 1.5f)
            drawRoundRect(when (m) { Mark.now -> pal.voice.tide; Mark.paused -> pal.voice.fill; Mark.pausedSent -> pal.surface2; Mark.ask -> pal.surface2; Mark.good -> pal.translit.tide; Mark.soft -> pal.recognition.tide }, Offset(box.left - air, box.center.y - h / 2), Size(box.width + air * 2, h), CornerRadius(7.dp.toPx()))
        }
    }.pointerInput(b) { detectTapGestures { at ->
        val offset = layout?.getOffsetForPosition(at) ?: return@detectTapGestures
        for ((i, s) in b.sents.withIndex()) for (w in s.words.indices) if (offset >= s.starts[w] && offset <= s.starts[w] + s.words[w].length) { r.scope.launch {
            val k = from + i to w
            r.stop(); r.clean(); r.marks[k] = Mark.now
            wordCard(s.words[w], Tools.ask("clean", s.words[w]) as String, s.text, { if (r.marks[k] == Mark.now && !r.hearing) r.marks.remove(k) }, { r.hear(from + i) }, { r.aloud(from + i) }, { r.correct(b) })
        }; return@detectTapGestures }
    } }.semantics { role = Role.Button }, style = style.copy(color = palette.ink), onTextLayout = { layout = it })
    if (State.both) {
        val tr = b.para.tr ?: if (r.coming == index) r.part else null
        if (tr != null) Row(Modifier.padding(top = 4.dp)) {
            IconButton("speaker", t("reader.listen"), Modifier.offset((-10).dp, (-6).dp), tint = palette.indigo.ink) { r.speak(tr) }
            if (tr.isEmpty()) { val a by rememberInfiniteTransition(label = "wait").animateFloat(.3f, 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "wait"); Box(Modifier.padding(top = 8.dp).size(56.dp, 12.dp).graphicsLayer { alpha = a }.clip(RoundedCornerShape(6.dp)).background(palette.indigo.fill)) }
            else Text(tr, color = palette.second, modifier = Modifier.weight(1f))
        }
    }
}
