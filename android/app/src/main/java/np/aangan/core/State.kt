package np.aangan.core

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONObject
import kotlin.math.roundToInt
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

/** The choices of the reader. */
object State {
    private lateinit var prefs: SharedPreferences
    private lateinit var texts: Map<String, Map<String, String>>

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
            prefs.edit().run { when (value) { is String -> putString(property.name, value); is Int -> putInt(property.name, value); is Float -> putFloat(property.name, value); is Boolean -> putBoolean(property.name, value) }; apply() }
        }
    }

    var app by Saved("ne")
    var theme by Saved("auto")
    var both by Saved(false)
    var online by Saved(false)
    var rate by Saved(1f)
    var notify by Saved(true)
    var voice by Saved("Leda")
    var model by Saved("gemini-helium")
    var ready by Saved(false)

    fun load(context: Context) {
        prefs = context.getSharedPreferences("aangan", Context.MODE_PRIVATE)
        if (!prefs.contains("rate") && prefs.getBoolean("slow", false)) {
            prefs.edit().putFloat("rate", 0.8f).remove("slow").apply()
        }
        val all = JSONObject(context.assets.open("strings.json").use { it.reader().readText() })
        texts = all.keys().asSequence().associateWith { l -> all.getJSONObject(l).let { o -> o.keys().asSequence().associateWith(o::getString) } }
    }

    /** The text for a key in the app's language. Unknown keys come back as they are. */
    fun text(key: String, one: Boolean = false) = texts[app]?.let { if (one) it["$key.one"] ?: it[key] else it[key] } ?: key
}

private fun digits(s: String) = if (State.app != "ne") s else String(CharArray(s.length) { if (s[it] in '0'..'9') '०' + (s[it] - '0') else s[it] })

/** Text with its {blanks} filled. Numbers are written in the app's language. */
fun t(key: String, vararg fill: Pair<String, Any>): String {
    var s = State.text(key, fill.any { it.first == "n" && it.second == 1 })
    for ((k, v) in fill) s = s.replace("{$k}", if (v is Number) number(v) else v.toString())
    return s
}
fun number(n: Number) = digits(when {
    n is Double && n == Math.rint(n) -> n.toInt().toString()
    n is Float && n.toDouble() == Math.rint(n.toDouble()) -> n.toInt().toString()
    else -> n.toString()
})
val RATES = listOf(0.75f, 1f, 1.25f, 1.5f)
fun nextRate(r: Float) = RATES.firstOrNull { it > r + 0.001f } ?: RATES.first()
fun rateText(r: Float) = "${number(r)}×"
fun sizeText(n: Long) = if (n < 1_000_000) t("kb", "n" to maxOf(1, (n / 1e3).roundToInt())) else t("mb", "n" to (n / 1e5).roundToInt() / 10.0)
