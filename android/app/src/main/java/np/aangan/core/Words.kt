package np.aangan.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class Word(val word: String, val means: String, val sentence: String, val lang: String, val step: Int = 0, val due: Long = 0, val at: Long = 0)

enum class PracticeMode { Scheduled, Cram }

/** Words a reader saved, and when to ask for them again. Right answers push a word further away; a miss brings it back tomorrow. */
object Words {
    private const val DAY = 86_400_000L
    private val steps = longArrayOf(0, 1, 3, 7, 16, 35)
    private val file get() = File(Net.files, "words.json")
    private var all by mutableStateOf(emptyList<Word>())
    val list get() = all.sortedByDescending { it.at }
    fun has(word: String) = all.any { it.word == word }
    fun due() = System.currentTimeMillis().let { now -> all.filter { it.due <= now }.sortedWith(compareBy({ it.due }, { it.at })).take(12) }
    fun cram() = all.sortedWith(compareBy({ it.due }, { it.at })).take(12)

    fun load() { all = runCatching { JSONArray(file.readText()).objects().map { Word(it.getString("word"), it.optString("means"), it.optString("sentence"), it.optString("lang"), it.optInt("step"), it.optLong("due"), it.optLong("at")) } }.getOrDefault(emptyList()) }
    private fun set(now: List<Word>) {
        all = now
        val half = File(file.path + ".part")
        half.writeText(JSONArray(now.map { JSONObject().put("word", it.word).put("means", it.means).put("sentence", it.sentence).put("lang", it.lang).put("step", it.step).put("due", it.due).put("at", it.at) }).toString())
        half.renameTo(file)
    }
    fun add(w: Word) { if (!has(w.word)) set(all + w.copy(at = System.currentTimeMillis())) }
    fun remove(word: String) = set(all.filter { it.word != word })
    fun answer(word: String, right: Boolean, cram: Boolean = false) {
        val now = System.currentTimeMillis()
        val target = all.find { it.word == word } ?: return
        if (cram && target.due > now) return
        set(all.map { w ->
            if (w.word != word) w else (if (right) minOf(steps.size - 1, w.step + 1) else 0).let { s -> w.copy(step = s, due = now + if (right) steps[s] * DAY - DAY / 4 else 0) }
        })
    }
}
