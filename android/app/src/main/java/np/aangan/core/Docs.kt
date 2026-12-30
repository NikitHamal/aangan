package np.aangan.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** A paragraph: its text, where it stands on the picture (left, top, width, height), and its translation. */
class Para(val text: String, val box: List<Float>? = null, tr: String? = null) { var tr by mutableStateOf(tr) }
class Page(var w: Int = 0, var h: Int = 0, read: Boolean = false, paras: List<Para> = emptyList(), note: String = "") {
    var read by mutableStateOf(read)
    var paras by mutableStateOf(paras)
    var note by mutableStateOf(note)
    val text get() = paras.joinToString("\n") { it.text }
}
/** from is scan, pdf, link or text. */
class Doc(val id: String, title: String, val from: String, val source: String?, val at: Long, var open: Long, var page: Int, /** Which of the sample pages it is, or empty. */ val demo: String, pages: List<Page>) {
    var title by mutableStateOf(title)
    val pages = mutableStateListOf<Page>().apply { addAll(pages) }
    val name get() = title.ifEmpty { SimpleDateFormat("d MMM", Locale.ENGLISH).format(Date(at)) }
}

/** What a reader brought in. files/doc/<id>/ holds doc.json, p0.jpg and so on, and file.pdf, in the same form as the web app keeps them. */
object Docs {
    private val all = mutableStateListOf<Doc>()
    private val turn = Mutex()
    private val root get() = File(Net.files, "doc")
    val list get() = all.sortedByDescending { maxOf(it.open, it.at) }
    fun find(id: String) = all.find { it.id == id }
    fun picture(doc: Doc, n: Int) = File(root, "${doc.id}/p$n.jpg")
    fun file(doc: Doc) = File(root, "${doc.id}/file.pdf")

    suspend fun load() {
        val found = withContext(Dispatchers.IO) { root.listFiles().orEmpty().mapNotNull { f -> runCatching { read(JSONObject(File(f, "doc.json").readText())) }.getOrNull() } }
        for (d in found) if (find(d.id) == null) all += d
    }
    private fun read(o: JSONObject) = Doc(o.getString("id"), o.optString("title"), o.getString("from"), o.optString("source").ifEmpty { null }, o.getLong("at"), o.optLong("open"), o.optInt("page"), o.optString("demo").ifEmpty { if (o.optBoolean("sample")) "water-cycle" else "" }, o.getJSONArray("pages").objects().map { p ->
        Page(p.optInt("w"), p.optInt("h"), p.optString("state") == "read", p.optJSONArray("paras")?.objects()?.map(::para).orEmpty(), p.optString("note"))
    })
    fun para(o: JSONObject) = Para(o.getString("t"), o.optJSONArray("b")?.let { b -> List(4) { b.getDouble(it).toFloat() } }, o.optString("tr").ifEmpty { null })
    private fun write(d: Doc) = JSONObject().put("id", d.id).put("title", d.title).put("from", d.from).put("source", d.source).put("at", d.at).put("open", d.open).put("page", d.page).put("demo", d.demo.ifEmpty { null }).put("pages", JSONArray(d.pages.map { p ->
        JSONObject().put("state", if (p.read) "read" else "new").put("w", p.w).put("h", p.h).put("note", p.note).put("paras", JSONArray(p.paras.map { JSONObject().put("t", it.text).put("b", it.box?.let { b -> JSONArray(b.map(Float::toDouble)) }).put("tr", it.tr) }))
    }))

    suspend fun save(doc: Doc) {
        val text = write(doc).toString()
        turn.withLock { withContext(Dispatchers.IO) {
            val to = File(root, "${doc.id}/doc.json")
            if (!to.parentFile!!.exists() && find(doc.id) == null) return@withContext
            to.parentFile!!.mkdirs()
            val half = File(to.path + ".part")
            half.writeText(text)
            half.renameTo(to)
        } }
    }
    suspend fun add(title: String, from: String, pages: List<Page>, source: String? = null, pictures: List<ByteArray> = emptyList(), file: File? = null, demo: String = ""): Doc {
        val now = System.currentTimeMillis()
        val doc = Doc(now.toString(36) + (100..999).random(), title, from, source, now, 0, 0, demo, pages)
        withContext(Dispatchers.IO) {
            File(root, doc.id).mkdirs()
            pictures.forEachIndexed { i, b -> picture(doc, i).writeBytes(b) }
            file?.copyTo(file(doc))
        }
        all += doc
        save(doc)
        return doc
    }
    suspend fun addPages(doc: Doc, pages: List<Page>, pictures: List<ByteArray>) {
        val from = doc.pages.size
        withContext(Dispatchers.IO) { pictures.forEachIndexed { i, b -> picture(doc, from + i).writeBytes(b) } }
        doc.pages += pages
        save(doc)
    }
    suspend fun remove(doc: Doc) {
        all.remove(doc)
        turn.withLock { withContext(Dispatchers.IO) { File(root, doc.id).deleteRecursively() } }
    }
}

/** The sample pages that come with the app, with their translations. */
object Samples {
    class Sample(val id: String, private val names: Map<String, String>, private val about: Map<String, String>, internal val raw: JSONObject) {
        val name get() = names.getValue(State.app)
        val grade get() = about.getValue(State.app).substringBefore(" · ")
        val subject get() = about.getValue(State.app).substringAfter(" · ")
    }
    val list: List<Sample> by lazy { runCatching { JSONObject(Net.asset("samples.json").use { it.reader().readText() }).getJSONArray("pages").objects().map { o ->
        val s = o.getJSONObject("subject")
        Sample(o.getString("id"), mapOf("ne" to o.getString("title"), "en" to o.getString("titleEn")), mapOf("ne" to s.getString("ne"), "en" to s.getString("en")), o)
    } }.getOrDefault(emptyList()) }
    suspend fun open(id: String): Doc {
        Docs.list.find { it.demo == id }?.let { return it }
        val o = list.first { it.id == id }.raw
        val picture = o.optString("image").ifEmpty { null }?.let { withContext(Dispatchers.IO) { Net.asset(it.substringAfterLast('/')).use { s -> s.readBytes() } } }
        val paras = o.getJSONArray("paras").objects().map { p -> Docs.para(p).also { it.tr = p.optString("en").ifEmpty { null } } }
        return Docs.add(o.getString("title"), if (picture != null) "scan" else "text", listOf(Page(o.optInt("w"), o.optInt("h"), true, paras)), pictures = listOfNotNull(picture), demo = id)
    }
}
