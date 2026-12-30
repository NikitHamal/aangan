package np.aangan.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Nepali and English, both ways: on the device with IndicTrans2, or through MyMemory when the reader allows the network. */
object Translate {
    class Limit : IOException("limit")
    private val known = HashMap<String, String>()
    fun target(lang: String) = if (lang == "ne") "en" else "ne"
    fun tool(from: String) = "$from-${target(from)}"
    /** device, net, or null when the reader has to choose first. */
    fun way(from: String) = if (Tools.has(tool(from))) "device" else if (State.online) "net" else null

    private suspend fun online(text: String, from: String): String {
        val url = Tools.ask("onlineUrl", text, from) as String
        val (code, body) = withContext(Dispatchers.IO) {
            val c = URL(url).openConnection() as HttpURLConnection
            try {
                c.connectTimeout = 10000; c.readTimeout = 20000
                val code = c.responseCode
                code to (if (code in 200..299) c.inputStream else c.errorStream)?.reader()?.readText().orEmpty()
            } finally { c.disconnect() }
        }
        val got = Tools.ask("onlineRead", code, body) as JSONObject
        val err = got.optString("error")
        if (err == "limit") throw Limit()
        if (err.isNotEmpty()) throw IOException(err)
        return got.getString("text")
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
            if (key !in known) known[key] = Tools.ask("digits", if (by == "device") Tools.translate(tool(from), s) else (Tools.ask("fits", s) as JSONArray).strings().map { online(it, from) }.joinToString(" "), target(from)) as String
            out += (Tools.ask("digits", lead, target(from)) as String) + known[key]
            onPart(out.joinToString(" "))
        }
        return out.joinToString(" ")
    }
}
