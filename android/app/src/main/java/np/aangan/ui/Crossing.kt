package np.aangan.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import np.aangan.core.t
import np.aangan.core.words

enum class Mark { now, ask, good, soft }

/** The words of one page that are lit, by line and place. */
class Marks {
    val home = mutableStateMapOf<Int, Mark>()
    val school = mutableStateMapOf<Int, Mark>()
    fun of(isHome: Boolean) = if (isHome) home else school
    fun clear() { home.clear(); school.clear() }
    fun only(isHome: Boolean, i: Int, m: Mark) { val x = of(isHome); x.clear(); if (i >= 0) x[i] = m }
}

private class Place(val y: Float, val size: Float)
private class Places { var step = 0; var old = mapOf<String, Place>(); var now = mapOf<String, Place>() }

/** Two lines, one page: the home language and the school language, sized by the bridge step. Lines without text are left out. */
@Composable
fun Crossing(home: String, school: String, homeLang: String, schoolLang: String, step: Int, modifier: Modifier = Modifier, marks: Marks = remember { Marks() }, playing: Boolean? = null, onHear: ((home: Boolean) -> Unit)? = null, onWord: ((home: Boolean, Int) -> Unit)? = null) {
    var peek by remember(home, step) { mutableStateOf(false) }
    val at = if (home.isEmpty()) 4 else if (school.isEmpty()) 1 else step
    val order = when { at == 1 -> listOf("home"); at == 2 -> listOf("home", "school"); at == 3 -> listOf("school", "home"); peek -> listOf("school", "home"); else -> listOf("school") }
    val big = if (at <= 2) "home" else "school"
    val large = (LocalSpace.current.width * .011f + 17.6f).coerceIn(22f, 32f)
    val places = remember { Places() }
    val go = remember(at) { Animatable(if (places.step == 0) 1f else 0f) }
    LaunchedEffect(at) { go.animateTo(1f, open(520)) }
    Layout({
        for (id in order) key(id) { Line(id == "home", if (id == "home") home else school, if (id == "home") homeLang else schoolLang, if (id == big) large else 17f, marks.of(id == "home"), playing == (id == "home"), Modifier.layoutId(id), onHear, onWord) }
        if (at == 4 && home.isNotEmpty() && !peek) Text(t("reader.peek", "lang" to t(homeLang)), Type.small.copy(textDecoration = TextDecoration.Underline), palette.second, Modifier.layoutId("peek").press { peek = true }.heightIn(min = 44.dp).padding(vertical = 10.dp))
    }, modifier) { measurables, constraints ->
        val gap = 18.dp.roundToPx()
        val items = measurables.map { it.layoutId as String to it.measure(constraints.copy(minWidth = 0, minHeight = 0)) }
        var y = 0
        val now = LinkedHashMap<String, Place>()
        for ((id, p) in items) { now[id] = Place(y.toFloat(), if (id == big) large else 17f); y += p.height + gap }
        if (places.step != at) { places.old = places.now; places.step = at }
        places.now = now
        layout(constraints.maxWidth, maxOf(0, y - gap)) {
            for ((id, p) in items) {
                val here = now.getValue(id)
                val old = places.old[id]
                // The line starts where it stood, at the size it had, and settles into its new place
                p.placeWithLayer(0, here.y.toInt()) {
                    val k = 1 - go.value
                    if (old != null) { translationY = (old.y - here.y) * k; val s = 1 + (old.size / here.size - 1) * k; scaleX = s; scaleY = s; transformOrigin = TransformOrigin(0f, 0f) }
                    else { alpha = go.value; translationY = 14.dp.toPx() * k }
                }
            }
        }
    }
}

@Composable
private fun Line(isHome: Boolean, text: String, lang: String, size: Float, marks: Map<Int, Mark>, playing: Boolean, modifier: Modifier, onHear: ((Boolean) -> Unit)?, onWord: ((Boolean, Int) -> Unit)?) {
    val p = palette
    val tone = if (isHome) p.translit else p.recognition
    Row(modifier, Arrangement.spacedBy(10.dp)) {
        onHear?.let { hear -> IconButton(if (playing) "stop" else "speaker", t("reader.listen") + ", " + t(lang), Modifier.padding(top = 2.dp).clip(CircleShape).background(if (playing) tone.tide else p.surface), tint = tone.ink) { hear(isHome) } }
        Column(Modifier.weight(1f)) {
            Text(t(lang), Type.compact, tone.ink)
            WordText(text, Type.body.copy(fontSize = Type.body.fontSize * (size / 17f), lineHeight = if (size > 17) 1.5.em else 1.65.em, color = if (size > 17) p.ink else p.second), marks, onWord?.let { f -> { i -> f(isHome, i) } })
        }
    }
}

/** Text whose words can be lit and touched. */
@Composable
fun WordText(text: String, style: TextStyle, marks: Map<Int, Mark>, onWord: ((Int) -> Unit)? = null) {
    val list = remember(text) { words(text) }
    val shown = remember(text) { list.joinToString(" ") }
    val starts = remember(text) { var at = 0; IntArray(list.size) { i -> at.also { at += list[i].length + 1 } } }
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val p = palette
    BasicText(shown, Modifier.pointerInput(shown, onWord != null) {
        if (onWord != null) detectTapGestures { at -> layout?.let { l -> val o = l.getOffsetForPosition(at); val i = starts.indexOfLast { it <= o }; if (i >= 0) onWord(i) } }
    }.drawBehind {
        val l = layout ?: return@drawBehind
        for ((i, m) in marks) {
            val from = starts.getOrNull(i) ?: continue
            val to = from + list[i].length
            if (to > l.layoutInput.text.length) continue
            val color = when (m) { Mark.now -> p.voice.tide; Mark.ask -> p.surface2; Mark.good -> p.translit.tide; Mark.soft -> p.recognition.tide }
            for (line in l.getLineForOffset(from)..l.getLineForOffset(to - 1)) {
                val a = l.getHorizontalPosition(maxOf(from, l.getLineStart(line)), true)
                val end = minOf(to, l.getLineEnd(line, true))
                val b = if (end >= l.getLineEnd(line, true)) l.getLineRight(line) else l.getHorizontalPosition(end, true)
                val pad = l.layoutInput.style.fontSize.toPx() * .12f
                drawRoundRect(color, Offset(a - pad, l.getLineTop(line) + pad), Size(b - a + 2 * pad, l.getLineBottom(line) - l.getLineTop(line) - 2 * pad), CornerRadius(pad * 2.5f))
            }
        }
    }, style, onTextLayout = { layout = it })
}
