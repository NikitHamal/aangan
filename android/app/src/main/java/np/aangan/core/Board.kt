package np.aangan.core

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.Typeface
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.res.ResourcesCompat
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import np.aangan.R
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/** One finished stroke, filled shape or line of words. at and ms say when it is drawn after born. */
class Mark(o: JSONObject, val born: Long) {
    val of: String = o.getString("e")
    val kind: String = o.getString("k")
    val colour: String = o.optString("c")
    val tone = o.optBoolean("tone")
    val dash = o.optBoolean("dash")
    val mine = o.optBoolean("mine")
    val width = o.optDouble("w", 1.7).toFloat()
    val text: String = o.optString("text")
    val x = o.optDouble("x", .0).toFloat()
    val y = o.optDouble("y", .0).toFloat()
    val size = o.optDouble("size", 18.0).toFloat()
    val side = o.optDouble("al", .0).toFloat()
    val at = o.optLong("at")
    val ms = o.optLong("ms")
    var top = y - size; private set
    val path = Path().also { p ->
        val all = o.optJSONArray("d") ?: return@also
        for (n in 0 until all.length()) {
            val d = all.getJSONArray(n)
            fun v(i: Int) = d.getDouble(i).toFloat()
            p.moveTo(v(0), v(1)); top = if (n == 0) v(1) else minOf(top, v(1))
            for (i in 2 until d.length() - 5 step 6) p.cubicTo(v(i), v(i + 1), v(i + 2), v(i + 3), v(i + 4), v(i + 5))
        }
    }
}

/** The board of a call or of an answer: what is on it, and what the teacher and the reader do to it. core/js/board.js does the drawing. */
class Board(saved: JSONObject? = null, private val wide: Int = 340) {
    var raw: JSONObject? = saved; private set
    var marks by mutableStateOf(emptyList<Mark>()); private set
    /** The marks of the last change by the teacher, so that the screen can show them. */
    var fresh by mutableStateOf(emptyList<Mark>()); private set
    var high = 0f; private set
    var spoken = ""; private set
    var width = saved?.optInt("w", wide) ?: wide; private set
    val title: String get() = raw?.optString("title").orEmpty()
    private val turn = Mutex()

    private suspend fun ask(name: String, vararg given: Any?): Any = JSONTokener(Tools.own("talk", "board.$name", JSONArray(given.map { it ?: JSONObject.NULL }).toString())).nextValue()
    /** what is board, draw, ink, rub or undo. Changes come one after the other, whoever makes them. Gives what the teacher is told. */
    suspend fun change(what: String, given: JSONObject = JSONObject()): Any = turn.withLock {
        val r = ask("change", raw, what, given, wide) as JSONObject
        val gone = r.get("gone")
        val stay = if (gone is JSONArray) gone.strings().toSet().let { g -> if (g.isEmpty()) marks else marks.filter { it.of !in g } } else emptyList()
        take(r, stay, SystemClock.uptimeMillis())
        r.get("said")
    }
    /** Brings back the marks of a board that was kept. */
    suspend fun ready() = turn.withLock { if (raw != null && marks.isEmpty()) take(ask("paint", raw, wide) as JSONObject, emptyList(), 0) }
    private suspend fun take(r: JSONObject, stay: List<Mark>, now: Long) {
        val add = r.getJSONArray("add").objects().map { Mark(it, now) }
        val next = r.getJSONObject("board")
        spoken = ask("spoken", next) as String
        raw = next; width = next.getInt("w"); high = r.getDouble("h").toFloat(); marks = stay + add
        if (now > 0 && add.isNotEmpty() && !add[0].mine) fresh = add
    }
    /** The board as a file for Excalidraw. */
    suspend fun file(): String = turn.withLock { ask("excalidraw", raw) as String }
}

/** Paints marks on any canvas: the screen, or a picture. colour gives the colour of a name, pale or not. */
class Chalk(context: Context) {
    private val hand: Typeface = runCatching { ResourcesCompat.getFont(context, R.font.aangan_hand) }.getOrNull() ?: Typeface.DEFAULT
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val words = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply { typeface = hand }
    private val dash = DashPathEffect(floatArrayOf(5f, 6f), 0f)
    private val some = Path()
    private val measure = PathMeasure()

    /** Draws what is there at the time now. True if something is still being drawn. */
    fun draw(canvas: Canvas, marks: List<Mark>, now: Long, colour: (String, Boolean) -> Int): Boolean {
        var more = false
        for (m in marks) {
            val since = now - m.born - m.at
            val part = if (now < 0 || m.ms <= 0) 1f else (since.toFloat() / m.ms).coerceIn(0f, 1f)
            if (part < 1f) more = true
            if (part <= 0f) continue
            when (m.kind) {
                "words" -> {
                    words.color = colour(m.colour, false); words.textSize = m.size
                    val w = words.measureText(m.text); val x = m.x - w * m.side
                    if (part < 1f) { canvas.save(); canvas.clipRect(x - 6, m.y - m.size * 1.3f, x + (w + 8) * part, m.y + m.size * .8f) }
                    canvas.drawText(m.text, x, m.y, words)
                    if (part < 1f) canvas.restore()
                }
                "fill" -> { fill.color = colour(m.colour, m.tone); fill.alpha = (255 * part).toInt(); canvas.drawPath(m.path, fill) }
                else -> {
                    line.color = colour(m.colour, false); line.strokeWidth = m.width; line.pathEffect = if (m.dash) dash else null
                    if (part >= 1f) canvas.drawPath(m.path, line)
                    else if (m.dash) { line.alpha = (255 * part).toInt(); canvas.drawPath(m.path, line) }
                    else {  // the strokes of one thing are drawn at the same time
                        some.reset(); measure.setPath(m.path, false)
                        do measure.getSegment(0f, measure.length * (part * part * (3 - 2 * part)), some, true) while (measure.nextContour())
                        canvas.drawPath(some, line)
                    }
                }
            }
        }
        return more
    }
    /** The board as a picture on white, at most `most` pixels on a side. */
    fun photo(board: Board, most: Int): Bitmap {
        val pad = 24f; val top = if (board.title.isEmpty()) 0f else 44f
        val w = board.width + 2 * pad; val h = board.high + top + 2 * pad
        val k = minOf(3f, most / maxOf(w, h))
        val b = Bitmap.createBitmap((w * k).toInt().coerceAtLeast(1), (h * k).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        val c = Canvas(b); c.drawColor(-1); c.scale(k, k); c.translate(pad, pad + top)
        if (top > 0) { words.color = ON_WHITE.getValue("").first; words.textSize = 28f; val wide = words.measureText(board.title); if (wide > board.width) words.textSize = 28f * board.width / wide; c.drawText(board.title, 0f, -18f, words) }
        draw(c, board.marks, -1) { name, pale -> (ON_WHITE[name] ?: ON_WHITE.getValue("")).let { if (pale) it.second else it.first } }
        return b
    }
    private companion object {
        val ON_WHITE = mapOf("" to (0xFF16120E to 0xFFF6F6F8), "red" to (0xFFA3384E to 0xFFFBE5E6), "green" to (0xFF2C6741 to 0xFFE4F0E3), "blue" to (0xFF1C3276 to 0xFFDDE5F8), "gold" to (0xFF9A5E08 to 0xFFFCF0D5), "grey" to (0xFF676873 to 0xFFEDEDF1), "faint" to (0xFFDEDFE5 to 0xFFEDEDF1), "ground" to (0xFFFFFFFF to 0xFFFFFFFF)).mapValues { it.value.first.toInt() to it.value.second.toInt() }
    }
}
