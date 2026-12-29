package np.aangan.ui

import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.delay
import np.aangan.core.Teacher
import np.aangan.core.Tools

private class Piece(val fill: String, val line: String, val width: Float, val path: Path)
private var faces = 0

/** One frame as core/js/mind.js writes it: fill|line|width|ten times each number, and ; between shapes. */
private fun pieces(s: String): List<Piece> {
    var at = 1  // the quote of the JSON text
    fun word(end: Char): String { val to = s.indexOf(end, at); return s.substring(at, to).also { at = to + 1 } }
    var last = ' '
    fun number(): Float { var v = 0; val minus = s[at] == '-'; if (minus) at++; while (s[at] in '0'..'9') v = v * 10 + (s[at++] - '0'); last = s[at++]; return (if (minus) -v else v) / 10f }
    val out = ArrayList<Piece>(80)
    while (at < s.length - 1) {
        val fill = word('|'); val line = word('|'); val width = word('|').toInt() / 10f
        val p = Path().apply { moveTo(number(), number()) }
        while (last == ' ') p.cubicTo(number(), number(), number(), number(), number(), number())
        out += Piece(fill, line, width, p)
    }
    return out
}

/** Reduced motion, as the system has it. */
@Composable
fun calm(): Boolean { val c = LocalContext.current; return remember { Settings.Global.getFloat(c.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f } }

/** Habre. The shapes come from core/js/avatar.js; the colours of the ground come from the theme. */
@Composable
fun Avatar(size: Dp, mood: () -> String = { Teacher.mood }, modifier: Modifier = Modifier) {
    val p = palette
    val still = calm()
    val n = remember { ++faces }
    var now by remember { mutableStateOf(emptyList<Piece>()) }
    val tones = remember(p) { mapOf("rest" to p.surface2, "rest-far" to p.surface, "listen" to p.voice.tide, "listen-far" to p.voice.fill, "think" to p.indigo.tide, "think-far" to p.indigo.fill, "speak" to p.recognition.tide, "speak-far" to p.recognition.fill, "happy" to p.translit.tide, "happy-far" to p.translit.fill, "mark" to p.second) }
    LaunchedEffect(still, n) {
        var last = 0L
        var was = ""
        while (true) {
            val at = withFrameNanos { it }
            val m = mood()
            if (still && was == m) { delay(120); continue }
            if (at - last < 30_000_000) continue
            val c = Teacher.call
            val talks = m == "speaking" || m == "happy"
            val given = "[$n,${minOf(.05f, (at - last) / 1e9f)},{\"mood\":\"$m\",\"loud\":${c?.let { if (talks) it.voice else it.mic } ?: 0f},\"bright\":${c?.bright ?: .5f},\"still\":$still}]"
            last = at; was = m
            runCatching { now = pieces(Tools.own("face", "face", given)) }.onFailure { if (it is kotlinx.coroutines.CancellationException) throw it }
        }
    }
    Canvas(modifier.size(size)) {
        scale(this.size.minDimension / 200f, Offset.Zero) {
            for (x in now) {
                fun ink(s: String) = tones[s] ?: Color(android.graphics.Color.parseColor(s))
                if (x.fill.isNotEmpty()) drawPath(x.path, ink(x.fill))
                if (x.line.isNotEmpty()) drawPath(x.path, ink(x.line), style = Stroke(x.width, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
        }
    }
}
