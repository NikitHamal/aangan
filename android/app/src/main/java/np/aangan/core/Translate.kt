package np.aangan.core

import androidx.core.text.HtmlCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Nepali and English, both ways: on the device with IndicTrans2, or through MyMemory when the reader allows the network. */
object Translate {
    class Limit : IOException("limit")
    private val known = HashMap<String, String>()
    fun target(lang: String) = if (lang == "ne") "en" else "ne"
    fun tool(from: String) = "$from-${target(from)}"
    /** device, net, or null when the reader has to choose first. */
    fun way(from: String) = if (Tools.has(tool(from))) "device" else if (State.online) "net" else null

    private suspend fun online(text: String, from: String): String = withContext(Dispatchers.IO) {
        val c = URL("https://api.mymemory.translated.net/get?langpair=$from%7C${target(from)}&q=${URLEncoder.encode(text, "UTF-8")}").openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10000; c.readTimeout = 20000
            if (c.responseCode == 429) throw Limit()
            if (c.responseCode != 200) throw IOException("${c.responseCode}")
            val o = JSONObject(c.inputStream.reader().readText())
            if (o.optInt("responseStatus") == 429) throw Limit()
            val s = o.optJSONObject("responseData")?.optString("translatedText").orEmpty()
            if (o.optInt("responseStatus") != 200 || s.isEmpty()) throw IOException("answer")
            decodeHtml(s)
        } finally { c.disconnect() }
    }
    internal fun decodeHtml(s: String): String = HtmlCompat.fromHtml(s, HtmlCompat.FROM_HTML_MODE_LEGACY).toString()
    // The service takes 500 bytes at a time
    private fun fits(text: String): List<String> {
        val out = mutableListOf<String>()
        var line = ""
        for (w in text.split(' ')) { val more = if (line.isEmpty()) w else "$line $w"; if (more.toByteArray().size > 480 && line.isNotEmpty()) { out += line; line = w } else line = more }
        return if (line.isEmpty()) out else out + line
    }

    /** Translates a paragraph, sentence by sentence. onPart gets what there is so far. */
    suspend fun paragraph(text: String, from: String, onPart: (String) -> Unit = {}): String {
        val by = way(from) ?: throw IOException("choose")
        val out = mutableListOf<String>()
        val parts = Tools.ask("phrases", text) as JSONArray
        for (i in 0 until parts.length()) {
            val lead = parts.getJSONArray(i).getString(0)
            val s = Tools.ask("plain", parts.getJSONArray(i).getString(1), from) as String
            if (s.isEmpty()) { out += lead; continue }
            val key = by + from + s
            if (key !in known) known[key] = Tools.ask("digits", if (by == "device") Tools.translate(tool(from), s) else fits(s).map { online(it, from) }.joinToString(" "), target(from)) as String
            out += (Tools.ask("digits", lead, target(from)) as String) + known[key]
            onPart(out.joinToString(" "))
        }
        return out.joinToString(" ")
    }
}
