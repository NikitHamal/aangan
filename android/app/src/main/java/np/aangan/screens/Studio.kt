package np.aangan.screens

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.openShared
import np.aangan.ui.*
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val LANGS = listOf("thl", "thr", "dty", "bho", "mai", "mgp")

private class Offer(val id: String, val book: String, val lang: String, val by: String, val size: Long, val sha256: String, val file: String)

/** Studio: people add their language to a book, page by page, in writing or in their own voice. */
@Composable
fun StudioHome() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let { uri -> scope.launch { openShared(context, uri) } } }
    var offers by remember { mutableStateOf(emptyList<Offer>()) }
    LaunchedEffect(State.server) { if (State.server.isNotEmpty()) runCatching { offers = org.json.JSONObject(Net.text("api/layers")).getJSONArray("layers").objects().map { Offer(it.getString("id"), it.getString("book"), it.getString("lang"), it.getString("by"), it.getLong("size"), it.getString("sha256"), it.getString("file")) } } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(pagePadding()), Arrangement.spacedBy(20.dp)) {
        Title(t("studio.title")); Lead(t("studio.text"))
        val ways = listOf(Triple("read", "studio.new", palette.translit) to { Nav.go(Route.PickBook) }, Triple("camera", "studio.photo", palette.recognition) to { Nav.go(Route.Photo) }, Triple("open", "studio.open", palette.indigo) to { pick.launch("*/*") })
        val one: @Composable (Int, Modifier) -> Unit = { i, m -> val (w, go) = ways[i]; Column(m.arrive(i * 2).press(onClick = go).clip(RoundedCornerShape(26.dp)).background(w.third.fill).padding(20.dp), Arrangement.SpaceBetween) { Icon(w.first, w.third.ink, 32.dp); Text(t(w.second), Type.name, w.third.ink) } }
        if (wide()) Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { for (i in 0..2) one(i, Modifier.weight(1f).height(150.dp)) } else for (i in 0..2) one(i, Modifier.fillMaxWidth().height(108.dp))
        val work = Books.layers.filter { Books.book(it.book) != null }
        if (work.isNotEmpty()) Head(t("studio.mine"), Modifier.padding(top = 16.dp))
        for (l in work) { val b = Books.book(l.book)!!; Item(b, b.name, t(l.lang) + " · " + t("studio.progress", "n" to l.done, "total" to b.pages), "next") { Nav.go(Route.Edit(l.id)) } }
        val fresh = offers.filter { o -> Books.layers.none { it.id == o.id } }
        if (fresh.isNotEmpty()) Head(t("studio.shared"), Modifier.padding(top = 16.dp))
        for (o in fresh) { val b = Books.book(o.book); Item(b, b?.name ?: o.book, t(o.lang) + " · " + o.by + " · " + sizeText(o.size), "download") { scope.launch {
            val f = File(context.cacheDir, "offer.zip")
            try { Net.download(listOf(o.file), o.size, o.sha256, f); withContext(Dispatchers.Main) { Books.openShared(f) } } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Overlay.say(t("error.net")) } finally { f.delete() }
        } } }
    }
}

@Composable
private fun Item(b: Book?, name: String, under: String, icon: String, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().press(onClick = onClick).padding(vertical = 4.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
    b?.let { Cover(it, Modifier.size(88.dp, 66.dp), 14.dp) }
    Column(Modifier.weight(1f)) { Text(name, Type.name, lines = 2); Text(under, Type.small, palette.second) }
    Icon(icon)
}

@Composable
private fun BackTitle(text: String) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) { IconButton("back", t("back"), onClick = Nav::back); Title(text, Modifier.weight(1f)) }

@Composable
fun PickBook() {
    val books = remember { Books.all.sortedByDescending { Books.isHere(it.id) } }
    LazyVerticalGrid(cells(), Modifier.fillMaxSize(), contentPadding = PaddingValues(gutter(), 12.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        full("top") { BackTitle(t("studio.new")) }
        items(books, { it.id }) { b -> BookCard(b, direct = true) { Nav.go(Route.Begin(it.id)) } }
    }
}

@Composable
fun BeginLayer(bookId: String, asked: String?) {
    val b = Books.book(bookId) ?: return LaunchedEffect(Unit) { Nav.back() }
    var lang by remember { mutableStateOf(asked ?: LANGS.firstOrNull { it !in b.langs } ?: LANGS[0]) }
    var other by remember { mutableStateOf("") }
    var by by remember { mutableStateOf("") }
    var consent by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(gutter(), 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 760.dp).fillMaxWidth(), Arrangement.spacedBy(24.dp)) {
            BackTitle(b.name)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { Text(t("studio.language"), Type.name); ChipFlow(LANGS.map { it to t(it) } + ("other" to t("studio.other")), lang) { lang = it } }
            if (lang == "other") Field(t("studio.langname"), other) { other = it.take(40) }
            Field(t("studio.speaker"), by) { by = it.take(60) }
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(palette.surface).toggleable(consent, role = Role.Checkbox) { consent = it }.padding(16.dp), Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(26.dp).clip(RoundedCornerShape(8.dp)).background(if (consent) palette.translit.ink else palette.surface3), Alignment.Center) { if (consent) Icon("check", palette.ground, 18.dp) }
                Text(t("studio.consent"), modifier = Modifier.weight(1f))
            }
            Button(t("studio.begin"), look = Look.gold, enabled = consent && by.isNotBlank() && (lang != "other" || other.isNotBlank())) {
                val now = System.currentTimeMillis()
                val layer = Layer("l" + now.toString(36) + (1..4).map { "abcdefghijkmnpqrstuvwxyz23456789".random() }.joinToString(""), bookId, if (lang == "other") other.trim() else lang, by.trim(), SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date(now)), emptyMap())
                Books.saveLayer(layer); Nav.swap(Route.Edit(layer.id))
            }
        }
    }
}

private val ROMAN = Regex("[A-Za-z']+$")
private val ENDED = Regex("([A-Za-z']+)([\\s.,!?।]+)$")

/** A text box that can turn Roman letters into Devanagari as each word ends. */
@Composable
fun Writing(start: String, label: String, modifier: Modifier = Modifier, onChange: (String) -> Unit) {
    var value by remember { mutableStateOf(TextFieldValue(start)) }
    var roman by remember { mutableStateOf(false) }
    var choices by remember { mutableStateOf(emptyList<String>()) }
    val scope = rememberCoroutineScope()
    fun put(from: Int, was: String, now: String) {
        if (!value.text.startsWith(was, from)) return
        val text = value.text.replaceRange(from, from + was.length, now)
        val caret = value.selection.end + now.length - was.length
        value = TextFieldValue(text, TextRange(caret.coerceIn(0, text.length))); choices = emptyList(); onChange(text)
    }
    fun typed(v: TextFieldValue) {
        val changed = v.text != value.text
        value = v
        if (!changed) return
        onChange(v.text)
        if (!roman) return
        val head = v.text.substring(0, v.selection.start)
        val ended = ENDED.find(head)
        val word = ROMAN.find(head)?.value
        if (ended != null) scope.launch { val was = ended.groupValues[1]; runCatching { Tools.convert(was) }.getOrNull()?.let { put(ended.range.first, was, it) } }
        else if (word != null) scope.launch { val list = runCatching { Tools.choices(word) }.getOrDefault(emptyList()); if (value.text == v.text) choices = list }
        else choices = emptyList()
    }
    Column(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        val source = remember { MutableInteractionSource() }
        // Suggestions of the keyboard would fight with the conversion
        BasicTextField(value, ::typed, Modifier.fillMaxWidth().semantics { contentDescription = label }, textStyle = Type.body.copy(fontSize = 20.sp, lineHeight = 32.sp, color = palette.ink), cursorBrush = SolidColor(palette.accent), interactionSource = source, keyboardOptions = if (roman) KeyboardOptions(autoCorrectEnabled = false, keyboardType = androidx.compose.ui.text.input.KeyboardType.Password) else KeyboardOptions.Default) { Boxed(source, false) { it() } }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
            @OptIn(ExperimentalLayoutApi::class)
            FlowRow(Modifier.weight(1f), Arrangement.spacedBy(6.dp), Arrangement.spacedBy(6.dp)) { for (w in choices) Box(Modifier.press { ROMAN.find(value.text.substring(0, value.selection.start))?.let { put(it.range.first, it.value, "$w ") } }.clip(RoundedCornerShape(12.dp)).background(palette.translit.fill).heightIn(min = 44.dp).padding(14.dp, 8.dp), Alignment.Center) { Text(w, Type.body, palette.translit.ink) } }
            Chosen(roman, { scope.launch { if (roman || need("keys")) { roman = !roman; choices = emptyList(); if (roman) Tools.warm("keys") } } }, palette.translit.fill, palette.translit.ink, palette.surface2, Modifier.heightIn(min = 44.dp), 16.dp) { Text(t("studio.roman"), Type.label, it) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EditLayer(id: String) {
    var layer by remember { mutableStateOf(Books.layers.firstOrNull { it.id == id }) }
    val now = layer ?: return LaunchedEffect(Unit) { Nav.back() }
    val info = Books.book(now.book) ?: return LaunchedEffect(Unit) { Nav.back() }
    if (!Books.isHere(now.book)) { LaunchedEffect(Unit) { if (!fetch(info)) Nav.back() }; return }
    val book = rememberBook(now.book) ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val microphone = rememberMicrophone()
    val last = book.pages.lastIndex
    var page by remember { mutableIntStateOf(0) }
    var recording by remember { mutableStateOf(false) }
    var loud by remember { mutableFloatStateOf(0f) }
    var changed by remember { mutableStateOf(false) }
    val lang = t(now.lang)

    fun flush() { if (changed) { changed = false; layer?.let(Books::saveLayer) } }
    fun put(change: (Work) -> Work) { layer = layer!!.let { l -> l.with(page, change(l.pages[page] ?: Work()).copy(checked = false, checkedBy = "")) }; changed = true }
    LaunchedEffect(layer) { if (changed) { kotlinx.coroutines.delay(500); flush() } }
    DisposableEffect(Unit) { onDispose { recording = false; flush() } }
    fun turn(by: Int) { if (page + by in 0..last) { recording = false; flush(); page += by } }
    fun shareFile() = File(context.cacheDir, "share/" + info.name.replace(Regex("[\\\\/:*?\"<>|\\s]+"), "-") + "-" + now.lang + ".aangan")

    fun record() {
        if (recording) { recording = false; return }
        scope.launch {
            if (!microphone()) return@launch
            val at = page
            recording = true
            val wave = Sound.record(false, 60, { recording && page == at }) { loud = it }
            recording = false; loud = 0f
            if (wave == null) Overlay.say(t("mic.denied"))
            else if (wave.size > 4000 && page == at) { Books.saveSound(layer!!, at, Sound.toWav(wave)); put { it.copy(audio = true) }; flush() }
        }
    }

    val work = now.pages[page] ?: Work()
    val across = LocalSpace.current.let { it.width > it.height && it.width >= 700 }
    Column(Modifier.fillMaxSize().imePadding()) {
        FullHeader("${info.name} · $lang", if (wide()) t("reader.page", "n" to page + 1, "total" to book.pages.size) else "", now.done.toFloat() / book.pages.size) {
            IconButton("share", t("studio.save")) { flush(); scope.launch { runCatching {
                val f = shareFile(); withContext(Dispatchers.IO) { f.parentFile!!.deleteRecursively(); Books.shareLayer(layer!!, f) }
                val uri = FileProvider.getUriForFile(context, context.packageName + ".files", f)
                context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("application/zip").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = android.content.ClipData.newRawUri(null, uri) }, t("studio.save")))
            } } }
            if (State.server.isNotEmpty()) IconButton("send", t("studio.send")) { flush(); scope.launch { try { val f = shareFile(); withContext(Dispatchers.IO) { Books.shareLayer(layer!!, f) }; Net.send("api/layers", f); Overlay.say(t("studio.sent")) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; Overlay.say(t("set.server.bad")) } } }
            IconButton("trash", t("studio.delete")) { Overlay.sheet = Sheet(t("studio.delete")) { close -> Lead("${info.name} · $lang"); Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Button(t("studio.delete"), look = Look.danger) { changed = false; close(); Nav.back(); Books.removeLayer(id) }; Button(t("cancel"), onClick = close) } } }
        }
        val picture: @Composable (Modifier) -> Unit = { m -> key(page) { Picture("${book.id}/$page", m.clip(RoundedCornerShape(22.dp)).background(palette.surface), 1400, false) { book.picture(page) } } }
        val desk: @Composable () -> Unit = {
            val given = book.pages[page].text
            for ((l, x) in given) if (l != now.lang) Column { Text(t(l), Type.compact, palette.third); Text(x) }
            if (now.lang in given) Column { Text(lang, Type.compact, palette.third); Text(given.getValue(now.lang), Type.body.copy(fontSize = 20.sp)) }
            else key(page) { Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { Text(t("studio.write", "lang" to lang), Type.compact, palette.third); Writing(work.text, t("studio.write", "lang" to lang)) { x -> put { it.copy(text = x.trim()) } } } }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                if (work.text.isNotEmpty() || work.audio) {
                    Text(if (work.checked) t("studio.checked", "name" to work.checkedBy) else t("studio.draft"), Type.small, if (work.checked) palette.translit.ink else palette.third)
                    if (!work.checked) Button(t("studio.check"), icon = "check") { Overlay.sheet = Sheet(t("studio.check")) { close ->
                        var who by remember { mutableStateOf("") }
                        Field(t("studio.checker"), who) { who = it.take(60) }
                        Button(t("save"), look = Look.gold, enabled = who.isNotBlank()) {
                            if (who.trim().equals(now.by, true)) Overlay.say(t("studio.same"))
                            else { layer = layer!!.let { l -> l.with(page, l.pages.getValue(page).copy(checked = true, checkedBy = who.trim())) }; changed = true; flush(); close() }
                        }
                    } }
                }
            }
        }
        if (across) Row(Modifier.weight(1f).padding(gutter(), 14.dp), Arrangement.spacedBy(24.dp)) { picture(Modifier.weight(1f).fillMaxHeight()); Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), Arrangement.spacedBy(18.dp)) { desk() } }
        else Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(gutter(), 14.dp), Arrangement.spacedBy(18.dp)) { picture(Modifier.fillMaxWidth().height((LocalSpace.current.height * .28f).dp)); desk() }
        Row(Modifier.fillMaxWidth().padding(gutter(), 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            if (page > 0) IconButton("back", t("back"), size = 56.dp, look = Look.plain) { turn(-1) } else Spacer(Modifier.size(56.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                VoiceButton(t(if (recording) "studio.stop" else if (work.audio) "studio.rerecord" else "studio.record"), recording, loud) { record() }
                if (work.audio && !recording) IconButton("play", t("studio.play"), size = 48.dp, look = Look.plain) { scope.launch { runCatching { Sound.playWav(Books.readSound(now, page)) } } }
            }
            if (page < last) IconButton("next", t("next"), size = 56.dp, look = Look.plain) { turn(1) } else Spacer(Modifier.size(56.dp))
        }
    }
}

/** The photo, upright and at most 1800 pixels long. */
private fun readPhoto(context: Context, uri: Uri): Bitmap? {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, o) }
    o.inJustDecodeBounds = false; o.inSampleSize = 1
    while (maxOf(o.outWidth, o.outHeight) / (o.inSampleSize * 2) >= 1800) o.inSampleSize *= 2
    val raw = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, o) } ?: return null
    val turn = if (android.os.Build.VERSION.SDK_INT >= 24) runCatching { context.contentResolver.openInputStream(uri)!!.use { when (android.media.ExifInterface(it).getAttributeInt("Orientation", 1)) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f } } }.getOrDefault(0f) else 0f
    val k = minOf(1f, 1800f / maxOf(raw.width, raw.height))
    return if (k == 1f && turn == 0f) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postScale(k, k); postRotate(turn) }, true)
}

/** A photo of a textbook page becomes a lesson that a teacher can then write in the home language. */
@Composable
fun PhotoScreen() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val shot = remember { File(context.cacheDir, "share/page.jpg") }
    var photo by remember { mutableStateOf<Bitmap?>(null) }
    var lines by remember { mutableStateOf<List<PrintLine>?>(null) }
    var title by remember { mutableStateOf("") }
    var text by remember { mutableStateOf("") }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode != Activity.RESULT_OK) return@rememberLauncherForActivityResult
        val uri = r.data?.data ?: if (shot.length() > 0) Uri.fromFile(shot) else return@rememberLauncherForActivityResult
        scope.launch {
            if (!need("eye")) return@launch
            lines = null
            val bitmap = withContext(Dispatchers.IO) { runCatching { readPhoto(context, uri) }.getOrNull() }
            photo = bitmap
            if (bitmap == null) return@launch Overlay.say(t("studio.photo.none"))
            val px = IntArray(bitmap.width * bitmap.height)
            withContext(Dispatchers.Default) { bitmap.getPixels(px, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height) }
            val found = try { Tools.readPage(px, bitmap.width, bitmap.height) } catch (e: IllegalStateException) { if (e is kotlinx.coroutines.CancellationException) throw e; emptyList() }
            title = found.firstOrNull()?.text?.take(80) ?: ""; text = found.joinToString("\n") { it.text }; lines = found
        }
    }
    fun choose() {
        shot.parentFile!!.mkdirs(); shot.delete()
        val camera = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, FileProvider.getUriForFile(context, context.packageName + ".files", shot)).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        runCatching { pick.launch(Intent.createChooser(Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE), t("studio.photo.pick")).putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))) }
    }
    Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(gutter(), 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 760.dp).fillMaxWidth(), Arrangement.spacedBy(22.dp)) {
            BackTitle(t("studio.photo"))
            photo?.let { b ->
                val image = remember(b) { b.asImageBitmap() }
                val reading = lines == null
                val sweep by rememberInfiniteTransition().animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = Ease), RepeatMode.Reverse))
                val mark = palette.recognition.tide
                val line = palette.accent
                Image(image, null, Modifier.fillMaxWidth().aspectRatio(b.width.toFloat() / b.height).clip(RoundedCornerShape(22.dp)).drawWithContent {
                    drawContent()
                    if (reading) drawRect(line, Offset(0f, (size.height - 4.dp.toPx()) * sweep), Size(size.width, 4.dp.toPx()))
                    else for (l in lines!!) drawRoundRect(mark, Offset(l.x * size.width, l.y * size.height), Size(l.w * size.width, l.h * size.height), CornerRadius(4.dp.toPx()), alpha = .5f, blendMode = BlendMode.Multiply)
                }, contentScale = ContentScale.Fit)
                if (reading) Lead(t("studio.photo.reading"))
            }
            val found = lines
            if (photo == null || found?.isEmpty() == true) { Lead(t(if (photo == null) "tool.eye.text" else "studio.photo.none")); Button(t("studio.photo.pick"), look = Look.gold, icon = "camera", onClick = ::choose) }
            else if (found != null) {
                Field(t("studio.photo.title"), title) { title = it.take(80) }
                key(found) { Writing(text, t("studio.photo")) { text = it } }
                Button(t("studio.photo.save"), look = Look.gold) { scope.launch {
                    val b = photo!!
                    val jpeg = withContext(Dispatchers.Default) { ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray() }
                    Nav.swap(Route.Begin(Books.addOwn(title.trim().ifEmpty { t("studio.photo") }, jpeg, b.width, b.height, text)))
                } }
            }
        }
    }
}
