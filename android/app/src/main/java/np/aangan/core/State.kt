package np.aangan.core

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONObject
import kotlin.math.roundToInt
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

data class Progress(val page: Int = 0, val done: Boolean = false, val rounds: Int = 0, val best: Int = 0, val at: Long = 0)

/** What this device remembers: choices, reading progress and nothing about who is reading. */
object State {
    private lateinit var prefs: SharedPreferences
    private lateinit var texts: Map<String, Map<String, String>>
    private val books = mutableStateMapOf<String, Progress>()

    private class Saved<T : Any>(first: T) : ReadWriteProperty<Any?, T> {
        private var now by mutableStateOf(first)
        private var loaded = false
        @Suppress("UNCHECKED_CAST")
        override fun getValue(thisRef: Any?, property: KProperty<*>): T {
            if (!loaded) { loaded = true; prefs.all[property.name]?.let { now = it as T } }
            return now
        }
        override fun setValue(thisRef: Any?, property: KProperty<*>, value: T) {
            loaded = true
            now = value
            prefs.edit().run { when (value) { is String -> putString(property.name, value); is Int -> putInt(property.name, value); is Boolean -> putBoolean(property.name, value) }; apply() }
        }
    }

    var app by Saved("ne")
    var home by Saved("thl")
    var school by Saved("ne")
    var level by Saved(0)
    var theme by Saved("auto")
    var bridge by Saved(2)
    var server by Saved("")
    var ready by Saved(false)

    fun load(context: Context) {
        prefs = context.getSharedPreferences("aangan", Context.MODE_PRIVATE)
        val all = JSONObject(context.assets.open("strings.json").use { it.reader().readText() })
        texts = all.keys().asSequence().associateWith { l -> all.getJSONObject(l).let { o -> o.keys().asSequence().associateWith(o::getString) } }
        for ((k, v) in prefs.all) if (k.startsWith("book.")) (v as String).split(' ').let { p -> books[k.drop(5)] = Progress(p[0].toInt(), p[1] == "1", p[2].toInt(), p[3].toInt(), p[4].toLong()) }
    }

    fun progress(id: String) = books[id] ?: Progress()
    fun note(id: String, change: (Progress) -> Progress) {
        val p = change(progress(id)).copy(at = System.currentTimeMillis())
        books[id] = p
        prefs.edit().putString("book.$id", "${p.page} ${if (p.done) 1 else 0} ${p.rounds} ${p.best} ${p.at}").apply()
    }

    fun pickHome(lang: String) { home = lang; school = if (lang == "ne") "en" else "ne" }

    /** The text for a key in the app's language. Unknown keys come back as they are, such as the name of an added language. */
    fun text(key: String) = texts[app]?.get(key) ?: key
}

private fun digits(s: String) = if (State.app != "ne") s else String(CharArray(s.length) { if (s[it] in '0'..'9') '०' + (s[it] - '0') else s[it] })

/** Text with its {blanks} filled. Numbers are written in the app's language. */
fun t(key: String, vararg fill: Pair<String, Any>): String {
    var s = State.text(key)
    for ((k, v) in fill) s = s.replace("{$k}", if (v is Number) number(v) else v.toString())
    return s
}
fun number(n: Number) = digits(if (n is Double && n == Math.rint(n)) n.toInt().toString() else n.toString())
fun sizeText(n: Long) = if (n < 1_000_000) t("kb", "n" to maxOf(1, (n / 1e3).roundToInt())) else t("mb", "n" to (n / 1e5).roundToInt() / 10.0)
