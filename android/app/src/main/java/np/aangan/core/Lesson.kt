package np.aangan.core

// The learning rules, with no screen and no storage: web/js/lesson.js in Kotlin. spec/lesson-fixtures.json checks
// that every platform gives the same answers. See docs/lesson.md.

/** mulberry32: the same small random sequence on every platform. */
fun random(seed: Int): (Int) -> Int {
    var a = seed
    return { n ->
        a += 0x6D2B79F5
        var t = a
        t = (t xor (t ushr 15)) * (t or 1)
        t = t xor (t + (t xor (t ushr 7)) * (t or 61))
        (((t xor (t ushr 14)).toLong() and 0xFFFFFFFFL) * n ushr 32).toInt()
    }
}

fun <T> shuffle(list: List<T>, pick: (Int) -> Int): List<T> {
    val out = list.toMutableList()
    for (i in out.size - 1 downTo 1) {
        val j = pick(i + 1)
        val x = out[i]; out[i] = out[j]; out[j] = x
    }
    return out
}

private fun letter(c: Char) = c in '\u0900'..'\u0963' || c in '\u0966'..'\u097F' || c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9'
private const val END = "।!?.\n"
private const val CLOSE = "\"'”’»)"
// The white space JavaScript's \s knows, so that both split at the same places
private fun space(c: Char) = c in '\t'..'\r' || c == ' ' || c == '\u00A0' || c == '\u1680' || c in '\u2000'..'\u200A' || c == '\u2028' || c == '\u2029' || c == '\u202F' || c == '\u205F' || c == '\u3000' || c == '\uFEFF'

private fun tokens(text: String): List<String> {
    val out = ArrayList<String>()
    var from = -1
    for (i in text.indices) if (space(text[i])) { if (from >= 0) out += text.substring(from, i); from = -1 } else if (from < 0) from = i
    if (from >= 0) out += text.substring(from)
    return out
}

/** Splits a page into sentences. A closing quote stays with its sentence. */
fun sentences(text: String): List<String> {
    val out = ArrayList<String>()
    var from = 0
    var i = 0
    while (i < text.length) {
        if (text[i] in END) {
            var to = i + 1
            while (to < text.length && (text[to] in END || text[to] in CLOSE || (text[to] == ' ' && to + 1 < text.length && (text[to + 1] in END || text[to + 1] in CLOSE) && text[to + 1] !in "\"'“"))) to++
            out += text.substring(from, to)
            from = to
            i = to - 1
        }
        i++
    }
    out += text.substring(from)
    return out.map { tokens(it).joinToString(" ") }.filter { it.any(::letter) }
}

/** Words as a child would point at them: loose punctuation belongs to the word before it. */
fun words(text: String): List<String> {
    val out = ArrayList<String>()
    var lead = ""
    for (t in tokens(text)) {
        if (t.any(::letter)) { out += if (lead.isEmpty()) t else "$lead $t"; lead = "" }
        else if (out.isNotEmpty()) out[out.size - 1] += " $t"
        else lead = if (lead.isEmpty()) t else "$lead $t"
    }
    return out
}

private fun size(s: String) = s.codePointCount(0, s.length)

enum class Kind { picture, meaning, order }

/** options are page numbers for a picture question and texts otherwise. words is the right order of an order question. */
class Question(val kind: Kind, val page: Int, val text: String, val options: List<String>, val answer: Int, val words: List<String> = emptyList())

private class Line(val page: Int, val home: String, val school: String = "", val words: List<String> = emptyList())

/** Six questions made from the book itself: match the picture, find the meaning, put the words in order. */
fun practice(pages: List<Pair<String, String>>, seed: Int): List<Question> {
    val pick = random(seed)
    val pictures = ArrayList<Line>()
    val meanings = ArrayList<Line>()
    val orders = ArrayList<Line>()
    pages.forEachIndexed { n, (h, s) ->
        if (h.isEmpty() || s.isEmpty()) return@forEachIndexed
        if (size(h) <= 140) pictures += Line(n, h)
        val a = sentences(h)
        val b = sentences(s)
        if (a.size != b.size) return@forEachIndexed
        a.forEachIndexed { i, line ->
            val w = words(b[i])
            if (words(line).size >= 2 && w.size >= 2 && size(line) <= 70 && size(b[i]) <= 70) meanings += Line(n, line, b[i])
            if (w.size in 3..7 && w.toSet().size == w.size) orders += Line(n, line, words = w)
        }
    }
    val ps = shuffle(pictures, pick)
    val ms = shuffle(meanings, pick)
    val os = shuffle(orders, pick)
    val out = ArrayList<Question>()
    for (round in 0..1) {
        ps.getOrNull(round)?.takeIf { pages.size >= 3 }?.let { p ->
            val others = shuffle(pages.indices.filter { it != p.page }, pick).take(2)
            val options = shuffle(listOf(p.page) + others, pick)
            out += Question(Kind.picture, p.page, p.home, options.map { it.toString() }, options.indexOf(p.page))
        }
        ms.getOrNull(round)?.let { m ->
            val others = ArrayList<String>()
            for (o in shuffle(meanings, pick)) if (others.size < 2 && o.school != m.school && o.home != m.home && o.school !in others) others += o.school
            if (others.size == 2) {
                val options = shuffle(listOf(m.school) + others, pick)
                out += Question(Kind.meaning, m.page, m.home, options, options.indexOf(m.school))
            }
        }
        os.getOrNull(round)?.let { o ->
            var options = shuffle(o.words, pick)
            if (options == o.words) options = options.drop(1) + options.first()
            out += Question(Kind.order, o.page, o.home, options, -1, o.words)
        }
    }
    return out
}

/** Bridge steps: 1 home language, 2 home first, 3 school language first, 4 school language. */
fun nextBridge(step: Int, right: Int, total: Int): Int = when {
    total == 0 -> step
    right * 6 >= total * 5 -> minOf(4, step + 1)
    right * 6 <= total * 2 -> maxOf(1, step - 1)
    else -> step
}

/** The seed of a practice round: the same book gives new questions each time, and the same ones on every device. */
fun seedOf(bookId: String, round: Int): Int {
    var h = -2128831035
    for (c in bookId) h = (h xor c.code) * 16777619
    return h + round
}
