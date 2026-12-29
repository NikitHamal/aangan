package np.aangan.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import np.aangan.core.t
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun Text(text: String, style: TextStyle = Type.body, color: Color = palette.ink, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE) =
    BasicText(text, modifier, style.copy(color = color), maxLines = lines, overflow = TextOverflow.Ellipsis)

@Composable fun Title(text: String, modifier: Modifier = Modifier) = Text(text, if (wide()) Type.wideTitle else Type.title, modifier = modifier.semantics { heading() })
@Composable fun Head(text: String, modifier: Modifier = Modifier) = Text(text, Type.head, modifier = modifier.semantics { heading() })
@Composable fun Lead(text: String, modifier: Modifier = Modifier) = Text(text, Type.body, palette.second, modifier.widthIn(max = 640.dp))

/** The space there is for the app, measured once at its root. */
val LocalSpace = compositionLocalOf { Size(390f, 800f) }
@Composable fun wide() = LocalSpace.current.width >= 700
@Composable fun gutter() = (LocalSpace.current.width * .025f).coerceIn(16f, 36f).dp

// Icons are lines on a 24 unit grid, from spec/icons.json, so that all three apps draw the same ones
object Icons {
    private lateinit var paths: Map<String, Path>
    fun load(context: Context) {
        val all = JSONObject(context.assets.open("icons.json").use { it.reader().readText() }).getJSONObject("icons")
        paths = all.keys().asSequence().associateWith { path(all.getJSONArray(it)) }
    }
    operator fun get(name: String) = paths.getValue(name)
    private fun path(parts: JSONArray) = Path().apply {
        for (i in 0 until parts.length()) {
            val p = parts.getJSONArray(i)
            val n = FloatArray(p.length() - 1) { p.getDouble(it + 1).toFloat() }
            when (p.getString(0)) {
                "L" -> { moveTo(n[0], n[1]); for (k in 2 until n.size step 2) lineTo(n[k], n[k + 1]) }
                "B" -> { moveTo(n[0], n[1]); for (k in 2 until n.size - 5 step 6) cubicTo(n[k], n[k + 1], n[k + 2], n[k + 3], n[k + 4], n[k + 5]) }
                "C" -> addOval(Rect(Offset(n[0], n[1]), n[2]))
                "R" -> addRoundRect(androidx.compose.ui.geometry.RoundRect(n[0], n[1], n[0] + n[2], n[1] + n[3], CornerRadius(n[4])))
                "A" -> arcTo(Rect(Offset(n[0], n[1]), n[2]), n[3], n[4] - n[3], true)
            }
        }
    }
}

@Composable
fun Icon(name: String, color: Color = palette.ink, size: Dp = 24.dp, modifier: Modifier = Modifier) = Canvas(modifier.size(size)) {
    scale(this.size.width / 24, Offset.Zero) { drawPath(Icons[name], color, style = Stroke(1.7f, cap = StrokeCap.Round, join = StrokeJoin.Round)) }
}

/** Presses in a little under the finger. */
@Composable
fun Modifier.press(enabled: Boolean = true, role: Role = Role.Button, label: String? = null, onClick: () -> Unit): Modifier {
    val source = remember { MutableInteractionSource() }
    val down by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (down) .97f else 1f, tween(if (down) 80 else 250, easing = Ease))
    return graphicsLayer { scaleX = scale; scaleY = scale }.clickable(source, null, enabled, label, role, onClick)
}

enum class Look { plain, gold, quiet, danger, voice, bare }

@Composable
fun Button(text: String, modifier: Modifier = Modifier, look: Look = Look.plain, icon: String? = null, enabled: Boolean = true, side: Dp = if (look == Look.quiet) 12.dp else 20.dp, onClick: () -> Unit) {
    val p = palette
    val (fill, ink) = when (look) { Look.plain -> p.surface2 to p.ink; Look.gold -> Action to Color.White; Look.quiet -> Color.Transparent to p.second; Look.danger -> p.accent to p.ground; Look.voice -> p.voice.fill to p.voice.ink; Look.bare -> p.ground to p.ink }
    val shape = RoundedCornerShape(if (look == Look.voice) 24.dp else 12.dp)
    Row(
        modifier.press(enabled, onClick = onClick).graphicsLayer { alpha = if (enabled) 1f else .45f }.clip(shape).background(fill).then(if (look == Look.gold) Modifier.border(1.5.dp, Gold, shape) else Modifier).heightIn(min = 48.dp).padding(horizontal = side, vertical = 10.dp),
        Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), Alignment.CenterVertically,
    ) { icon?.let { Icon(it, ink) }; Text(text, Type.name, ink) }
}

@Composable
fun IconButton(icon: String, label: String, modifier: Modifier = Modifier, size: Dp = 44.dp, look: Look? = null, tint: Color? = null, onClick: () -> Unit) {
    val shape = RoundedCornerShape(size / 2)
    Box(
        modifier.press(onClick = onClick).size(size).clip(shape).background(when (look) { Look.gold -> Action; Look.plain -> palette.surface2; else -> Color.Transparent }).then(if (look == Look.gold) Modifier.border(1.5.dp, Gold, shape) else Modifier).semantics { contentDescription = label },
        Alignment.Center,
    ) { Icon(icon, tint ?: if (look == Look.gold) Color.White else palette.ink) }
}

/** One choice out of a few. The chosen one is filled and rounder. */
@Composable
fun <T> Segments(options: List<Pair<T, String>>, chosen: T, modifier: Modifier = Modifier, onPick: (T) -> Unit) = Row(
    modifier.clip(RoundedCornerShape(16.dp)).background(palette.surface).horizontalScroll(rememberScrollState()).padding(4.dp).selectableGroup(), Arrangement.spacedBy(4.dp),
) { for ((value, name) in options) Chosen(value == chosen, { onPick(value) }, palette.ink, palette.ground, Color.Transparent, Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp)) { ink -> Text(name, if (value == chosen) Type.label else Type.small, ink, lines = 1) } }

@Composable
fun <T> Chips(options: List<Pair<T, String>>, chosen: T, modifier: Modifier = Modifier, onPick: (T) -> Unit) = Row(modifier.horizontalScroll(rememberScrollState()).padding(horizontal = gutter()).selectableGroup(), Arrangement.spacedBy(8.dp)) { ChipItems(options, chosen, onPick) }

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun <T> ChipFlow(options: List<Pair<T, String>>, chosen: T, onPick: (T) -> Unit) = FlowRow(Modifier.selectableGroup(), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) { ChipItems(options, chosen, onPick) }

@Composable
private fun <T> ChipItems(options: List<Pair<T, String>>, chosen: T, onPick: (T) -> Unit) {
    for ((value, name) in options) Chosen(value == chosen, { onPick(value) }, palette.recognition.fill, palette.recognition.ink, palette.surface, Modifier.heightIn(min = 44.dp), 16.dp) { ink -> Text(name, if (value == chosen) Type.label else Type.small, ink, lines = 1) }
}

@Composable
fun Chosen(on: Boolean, onPick: () -> Unit, fill: Color, ink: Color, rest: Color, modifier: Modifier = Modifier, side: Dp = 14.dp, label: String? = null, content: @Composable (Color) -> Unit) {
    val corner by animateDpAsState(if (on) 28.dp else 8.dp, open(350))
    val back by animateColorAsState(if (on) fill else rest, tween(160))
    val front by animateColorAsState(if (on) ink else if (rest == Color.Transparent) palette.second else palette.ink, tween(160))
    Box(modifier.clip(RoundedCornerShape(corner)).background(back).selectable(on, role = Role.RadioButton, onClick = onPick).then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier).padding(horizontal = side), Alignment.Center) { content(front) }
}

@Composable
fun Meter(part: Float, modifier: Modifier = Modifier, height: Dp = 4.dp, corner: Dp = height) {
    val at by animateFloatAsState(part, open(400))
    val p = palette
    Canvas(modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(corner))) { drawRect(p.surface3); drawRect(p.translit.ink, size = Size(size.width * at, size.height)) }
}

@Composable
fun Field(label: String?, value: String, modifier: Modifier = Modifier, single: Boolean = true, style: TextStyle = Type.body, options: KeyboardOptions = KeyboardOptions.Default, name: String? = label, hint: String = "", hide: Boolean = false, onChange: (String) -> Unit) = Column(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
    label?.let { Text(it, Type.name) }
    val source = remember { MutableInteractionSource() }
    BasicTextField(value, onChange, Modifier.fillMaxWidth().then(if (name != null) Modifier.semantics { contentDescription = name } else Modifier), textStyle = style.copy(color = palette.ink), singleLine = single, keyboardOptions = options, visualTransformation = if (hide) androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None, cursorBrush = SolidColor(palette.accent), interactionSource = source) { inner -> Boxed(source, single) { if (value.isEmpty()) Text(hint, style, palette.third); inner() } }
}

@Composable
fun Boxed(source: MutableInteractionSource, single: Boolean, least: Dp = if (single) 52.dp else 112.dp, content: @Composable () -> Unit) {
    var focus by remember { mutableStateOf(false) }
    LaunchedEffect(source) { source.interactions.collect { if (it is androidx.compose.foundation.interaction.FocusInteraction) focus = it is androidx.compose.foundation.interaction.FocusInteraction.Focus } }
    Box(Modifier.fillMaxWidth().border(1.5.dp, if (focus) palette.ink else palette.line, RoundedCornerShape(12.dp)).heightIn(min = least).padding(16.dp, 12.dp), if (single) Alignment.CenterStart else Alignment.TopStart) { content() }
}

// Messages and sheets, shown above whatever screen is open
class Sheet(val title: String, val onClose: () -> Unit, val content: @Composable (close: () -> Unit) -> Unit)
class Note(val text: String, val action: String? = null, val onAction: (() -> Unit)? = null)
object Overlay {
    var note by mutableStateOf<Note?>(null)
    /** A sheet may ask for something in a sheet of its own. When that closes, the one below is there again. */
    private val sheets = mutableStateListOf<Sheet>()
    val sheet get() = sheets.lastOrNull()
    fun show(title: String, onClose: () -> Unit = {}, content: @Composable (close: () -> Unit) -> Unit) = Sheet(title, onClose, content).also { sheets += it }
    @OptIn(ExperimentalLayoutApi::class)
    fun confirm(title: String, body: String, yes: String, onYes: () -> Unit) = show(title) { close ->
        Lead(body)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(yes, look = Look.danger) { close(); onYes() }
            Button(t("cancel"), onClick = close)
        }
    }
    fun say(text: String, action: String? = null, onAction: (() -> Unit)? = null) { note = Note(text, action, onAction) }
    fun close(which: Sheet? = sheet) { if (which != null && sheets.remove(which)) which.onClose() }
    fun clear() { while (sheet != null) close() }
}

@Composable
fun OverlayHost(bottom: Dp) = Box(Modifier.fillMaxSize()) {
    var shown by remember { mutableStateOf<Sheet?>(null) }
    val open = Overlay.sheet != null
    val at by animateFloatAsState(if (open) 1f else 0f, open(if (open) 450 else 220), finishedListener = { if (it == 0f) shown = null })
    if (open) shown = Overlay.sheet
    val scrim = palette.scrim
    shown?.let { sheet ->
        Box(Modifier.fillMaxSize().drawBehind { drawRect(scrim.copy(alpha = scrim.alpha * at)) }.pointerInput(Unit) { detectTapGestures { Overlay.close() } })
        val wide = wide()
        Column(
            Modifier.align(if (wide) Alignment.Center else Alignment.BottomCenter).graphicsLayer { alpha = if (wide) at else 1f; translationY = (1 - at) * (if (wide) 40.dp.toPx() else size.height) }
                .padding(top = 48.dp).widthIn(max = 680.dp).fillMaxWidth().clip(if (wide) RoundedCornerShape(26.dp) else RoundedCornerShape(26.dp, 26.dp)).background(palette.ground).pointerInput(Unit) { detectTapGestures {} }
                .verticalScroll(rememberScrollState()).then(if (wide) Modifier else Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))).padding(if (wide) 24.dp else 16.dp, 20.dp),
            Arrangement.spacedBy(20.dp),
        ) {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { Head(sheet.title, Modifier.weight(1f).padding(top = 4.dp)); IconButton("close", t("close")) { Overlay.close() } }
            key(sheet) { sheet.content { Overlay.close(sheet) } }
        }
    }
    Overlay.note?.let { n ->
        val rise = remember(n) { Animatable(0f) }
        LaunchedEffect(n) { rise.animateTo(1f, open(350)); delay(4600); if (Overlay.note === n) Overlay.note = null }
        val bar = Modifier.align(Alignment.BottomCenter).windowInsetsPadding(WindowInsets.safeDrawing).padding(16.dp).padding(bottom = bottom).graphicsLayer { alpha = rise.value; translationY = (1 - rise.value) * 60 }.widthIn(max = 540.dp).clip(RoundedCornerShape(18.dp)).background(palette.ink).semantics { liveRegion = LiveRegionMode.Polite }
        if (n.action == null) {
            Text(n.text, Type.body, palette.ground, bar.padding(20.dp, 14.dp))
        } else {
            var done by remember(n) { mutableStateOf(false) }
            Row(bar.fillMaxWidth().padding(start = 18.dp, top = 8.dp, end = 8.dp, bottom = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Text(n.text, Type.body, palette.ground, Modifier.weight(1f))
                Box(
                    Modifier.press {
                        if (!done) {
                            done = true
                            if (Overlay.note === n) Overlay.note = null
                            n.onAction?.invoke()
                        }
                    }.heightIn(min = 44.dp).clip(RoundedCornerShape(999.dp)).background(palette.ground).padding(horizontal = 20.dp),
                    Alignment.Center,
                ) { Text(n.action, Type.name, palette.ink, lines = 1) }
            }
        }
    }
}


/** Comes in a moment after the one before it. */
@Composable
fun Modifier.arrive(order: Int, key: Any? = Unit): Modifier {
    val a = remember(key) { Animatable(0f) }
    LaunchedEffect(key) { delay(minOf(order, 12) * 40L); a.animateTo(1f, open(500)) }
    return graphicsLayer { alpha = a.value; translationY = (1 - a.value) * 16.dp.toPx() }
}

// Pictures are decoded at the size they are shown, off the main thread, and kept while there is memory for them
object Pictures {
    private val cache = object : LruCache<String, ImageBitmap>((Runtime.getRuntime().maxMemory() / 6).toInt()) { override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4 }
    fun peek(key: String): ImageBitmap? = cache.get(key)
    fun clear() = cache.evictAll()
    fun decode(data: ByteArray, wide: Int): ImageBitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, o)
        o.inJustDecodeBounds = false
        o.inSampleSize = 1
        while (wide > 0 && o.outWidth / (o.inSampleSize * 2) >= wide) o.inSampleSize *= 2
        o.inPreferredConfig = Bitmap.Config.ARGB_8888
        return BitmapFactory.decodeByteArray(data, 0, data.size, o)?.asImageBitmap()
    }
    suspend fun get(key: String, wide: Int, read: suspend () -> ByteArray?): ImageBitmap? = cache.get(key) ?: withContext(Dispatchers.IO) { runCatching { read()?.let { decode(it, wide) } }.getOrNull() }?.also { cache.put(key, it) }
}

@Composable
fun Picture(key: String, modifier: Modifier = Modifier, wide: Int = 1200, crop: Boolean = true, top: Boolean = false, read: suspend () -> ByteArray?) {
    var image by remember(key) { mutableStateOf(Pictures.peek(key)) }
    val seen = remember(key) { Animatable(if (image == null) 0f else 1f) }
    LaunchedEffect(key) { if (image == null) { image = Pictures.get(key, wide, read); seen.animateTo(1f, tween(220)) } }
    image?.let { Image(it, null, modifier.graphicsLayer { alpha = seen.value }, alignment = if (top) Alignment.TopCenter else Alignment.Center, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit) } ?: Box(modifier)
}
