package np.aangan.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class Word(val word: String, val means: String, val sentence: String, val lang: String, val step: Int = 0, val due: Long = 0, val at: Long = 0)

/** Words a reader saved, and when to ask for them again. Right answers push a word further away; a miss brings it back tomorrow. */
object Words {
    private val file get() = File(Net.files, "words.json")
    private var all by mutableStateOf(emptyList<Word>())
    val list get() = all.sortedByDescending { it.at }
    fun has(word: String) = all.any { it.word == word }
    private fun Word.json() = JSONObject().put("word", word).put("means", means).put("sentence", sentence).put("lang", lang).put("step", step).put("due", due).put("at", at)
    private fun wordOf(o: JSONObject) = Word(o.getString("word"), o.optString("means"), o.optString("sentence"), o.optString("lang"), o.optInt("step"), o.optLong("due"), o.optLong("at"))
    suspend fun due(): List<Word> = if (all.isEmpty()) emptyList() else (Tools.ask("dueWords", JSONArray(all.map { it.json() }), System.currentTimeMillis()) as JSONArray).objects().map(::wordOf)

    fun load() { all = runCatching { JSONArray(file.readText()).objects().map(::wordOf) }.getOrDefault(emptyList()) }
    private fun set(now: List<Word>) {
        all = now
        val half = File(file.path + ".part")
        half.writeText(JSONArray(now.map { it.json() }).toString())
        half.renameTo(file)
    }
    fun add(w: Word) { if (!has(w.word)) set(all + w.copy(at = System.currentTimeMillis())) }
    fun remove(word: String) = set(all.filter { it.word != word })
    suspend fun answer(word: String, right: Boolean) {
        val cur = all.firstOrNull { it.word == word } ?: return
        val next = Tools.ask("nextReview", cur.step, right, System.currentTimeMillis()) as JSONObject
        val step = next.getInt("step")
        val due = next.getLong("due")
        set(all.map { w -> if (w.word != word) w else w.copy(step = step, due = due) })
    }
}
