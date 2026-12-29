package np.aangan.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

fun JSONObject.strings(key: String): List<String> = optJSONArray(key)?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList()
fun JSONObject.map(key: String): Map<String, String> = optJSONObject(key)?.let { o -> o.keys().asSequence().associateWith { o.getString(it) } } ?: emptyMap()
fun JSONArray.objects(): List<JSONObject> = List(length()) { getJSONObject(it) }

class Theme(val id: Int, private val names: Map<String, String>) { val name get() = names[State.app] ?: names["ne"]!! }

class Book(val id: String, val title: Map<String, String>, val level: Int, val theme: Int, val langs: List<String>, val licence: String, val pages: Int, val cover: String, val file: String, val size: Long, val sha256: String, val own: Boolean = false) {
    fun titleIn(lang: String) = title[lang] ?: langs.firstOrNull { it == "thl" || it == "thr" }?.let(title::get) ?: title["ne"] ?: title.values.first()
    val name get() = titleIn(State.home)
    val under get() = (title[State.school] ?: title["ne"] ?: "").let { if (it == name) "" else it }

    companion object {
        fun of(o: JSONObject) = Book(o.getString("id"), o.map("title"), o.optInt("level"), o.optInt("theme"), o.strings("langs"), o.optString("licence"), o.getInt("pages"), o.optString("cover"), o.optString("file"), o.optLong("size"), o.optString("sha256"), o.optBoolean("own"))
    }
}

class Page(val image: String, val w: Int, val h: Int, val text: Map<String, String>)

/** A downloaded book, open for reading. */
class OpenBook(private val zip: ZipFile, info: JSONObject) : AutoCloseable {
    val id: String = info.getString("id")
    val licence: String = info.optString("licence")
    val source: String = info.optString("source")
    val pages = info.getJSONArray("pages").objects().map { Page(it.optString("image"), it.optInt("w"), it.optInt("h"), it.map("text")) }
    val credits: JSONObject = info.optJSONObject("credits") ?: JSONObject()
    fun picture(n: Int): ByteArray? = synchronized(zip) { pages.getOrNull(n)?.image?.takeIf { it.isNotEmpty() }?.let(zip::getEntry)?.let { zip.getInputStream(it).use { s -> s.readBytes() } } }
    fun text(n: Int, lang: String) = pages[n].text[lang]?.takeIf { it.isNotEmpty() } ?: Books.layersOf(id).filter { it.lang == lang && !it.pages[n]?.text.isNullOrEmpty() }.let { all -> (all.firstOrNull { it.pages[n]!!.checked } ?: all.firstOrNull())?.pages?.get(n)?.text } ?: ""
    override fun close() = synchronized(zip) { zip.close() }
}

data class Work(val text: String = "", val audio: Boolean = false, val checked: Boolean = false, val checkedBy: String = "")

/** A language that someone added to a book: texts and recordings, page by page. */
class Layer(val id: String, val book: String, val lang: String, val by: String, val made: String, val pages: Map<Int, Work>) {
    val done get() = pages.values.count { it.text.isNotEmpty() || it.audio }
    fun with(n: Int, w: Work) = Layer(id, book, lang, by, made, pages + (n to w))
    fun json(): JSONObject = JSONObject().put("format", 1).put("kind", "layer").put("id", id).put("book", book).put("lang", lang).put("by", by).put("consent", true).put("made", made)
        .put("pages", JSONObject().also { all -> for ((n, w) in pages) all.put("$n", JSONObject().put("text", w.text).put("audio", w.audio).put("state", if (w.checked) "checked" else "draft").put("checkedBy", w.checkedBy)) })

    companion object {
        fun of(o: JSONObject) = Layer(o.getString("id"), o.getString("book"), o.getString("lang"), o.optString("by"), o.optString("made"), o.getJSONObject("pages").let { p ->
            p.keys().asSequence().associate { k -> val w = p.getJSONObject(k); k.toInt() to Work(w.optString("text"), w.optBoolean("audio"), w.optString("state") == "checked", w.optString("checkedBy")) }
        })
    }
}

/** The shelf: catalog, downloaded packs, and the layers that people add to them. */
object Books {
    var themes by mutableStateOf(listOf<Theme>()); private set
    private var catalog by mutableStateOf(listOf<Book>())
    private val own = mutableStateListOf<Book>()
    val all get() = own + catalog
    val here = mutableStateMapOf<String, Boolean>()
    /** Books on their way, with how much has come, 0 to 1. */
    val coming = mutableStateMapOf<String, Float>()
    val layers = mutableStateListOf<Layer>()

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val jobs = HashMap<String, Deferred<Unit>>()
    private val KEY = Regex("[A-Za-z0-9_-]{1,40}")
    private fun pack(id: String) = File(Net.files, "book/$id.aangan")
    private fun folder(id: String) = File(Net.files, "layer/$id")
    private fun sound(n: Int) = "p%02d.wav".format(java.util.Locale.ROOT, n + 1)

    private fun show(text: String) {
        val o = JSONObject(text)
        themes = o.getJSONArray("themes").objects().map { Theme(it.getInt("id"), mapOf("ne" to it.getString("ne"), "en" to it.getString("en"))) }
        catalog = o.getJSONArray("books").objects().map(Book::of)
    }

    /** What is already on the device. Quick, so that the first screen has its books. */
    fun loadSaved() {
        File(Net.files, "catalog.json").takeIf { it.exists() }?.let { runCatching { show(it.readText()) } }
        here.clear(); own.clear(); layers.clear()
        File(Net.files, "book").listFiles()?.forEach { f ->
            if (f.name.endsWith(".aangan")) here[f.name.dropLast(7)] = true
            if (f.name.endsWith(".json")) runCatching { own += Book.of(JSONObject(f.readText())) }
        }
        File(Net.files, "layer").listFiles()?.forEach { f -> runCatching { layers += Layer.of(JSONObject(File(f, "layer.json").readText())) } }
    }

    /** The newest catalog. False without a network. */
    suspend fun refresh(): Boolean = try {
        val text = Net.text("content/catalog.json")
        show(text)
        withContext(Dispatchers.IO) { File(Net.files, "catalog.json").writeText(text) }
        true
    } catch (_: Exception) { false }

    fun book(id: String) = all.firstOrNull { it.id == id }
    fun isHere(id: String) = here[id] == true
    fun layersOf(id: String) = layers.filter { it.book == id }
    fun langsOf(b: Book) = (b.langs + layersOf(b.id).map { it.lang }).distinct()

    /** Downloads a book once, however many places ask. The download goes on when the screen that asked is left. */
    suspend fun get(b: Book) {
        if (isHere(b.id)) return
        jobs.getOrPut(b.id) {
            scope.async {
                try {
                    coming[b.id] = 0f
                    var shown = 0f
                    Net.download(listOf("content/" + b.file), b.size, b.sha256, pack(b.id)) { n -> val p = n.toFloat() / b.size; if (p - shown > .01f || p == 1f) { shown = p; scope.async { if (b.id in coming) coming[b.id] = p } } }
                    here[b.id] = true
                } finally { coming.remove(b.id); jobs.remove(b.id) }
            }
        }.await()
    }

    suspend fun open(id: String): OpenBook = withContext(Dispatchers.IO) {
        val zip = ZipFile(pack(id))
        try { OpenBook(zip, JSONObject(zip.getInputStream(zip.getEntry("book.json")).use { it.reader().readText() })) } catch (e: Exception) { zip.close(); throw e }
    }

    fun remove(id: String) {
        pack(id).delete(); here.remove(id)
        if (own.removeAll { it.id == id }) File(Net.files, "book/$id.json").delete()
    }

    private fun writeZip(out: OutputStream, entries: List<Pair<String, ByteArray>>) = ZipOutputStream(out).use { z ->
        for ((name, data) in entries) {
            z.putNextEntry(ZipEntry(name).apply { method = ZipEntry.STORED; size = data.size.toLong(); compressedSize = size; crc = CRC32().apply { update(data) }.value; time = 315532800000L })
            z.write(data); z.closeEntry()
        }
    }

    private fun saveOwn(info: JSONObject, entries: List<Pair<String, ByteArray>>) {
        val id = info.getString("id")
        val file = pack(id).apply { parentFile!!.mkdirs() }
        file.outputStream().use { writeZip(it, entries) }
        val row = JSONObject().put("id", id).put("title", info.getJSONObject("title")).put("level", info.optInt("level")).put("theme", info.optInt("theme")).put("langs", info.getJSONArray("langs"))
            .put("licence", info.optString("licence")).put("pages", info.getJSONArray("pages").length()).put("size", file.length()).put("own", true)
        File(Net.files, "book/$id.json").writeText(row.toString())
        own.removeAll { it.id == id }
        own.add(0, Book.of(row))
        here[id] = true
    }

    /** A lesson made on this device from a photo. */
    fun addOwn(title: String, picture: ByteArray, w: Int, h: Int, text: String): String {
        val id = "own-" + System.currentTimeMillis().toString(36)
        val page = JSONObject().put("image", "p01.jpg").put("w", w).put("h", h).put("text", JSONObject().put("ne", text))
        val info = JSONObject().put("format", 1).put("kind", "book").put("id", id).put("title", JSONObject().put("ne", title)).put("level", 0).put("theme", 0).put("langs", JSONArray().put("ne")).put("licence", "").put("source", "").put("credits", JSONObject()).put("pages", JSONArray().put(page))
        saveOwn(info, listOf("book.json" to info.toString().toByteArray(), "p01.jpg" to picture))
        return id
    }

    fun saveLayer(layer: Layer) {
        val f = File(folder(layer.id), "layer.json").apply { parentFile!!.mkdirs() }
        val half = File(f.path + ".part").apply { writeText(layer.json().toString()) }
        half.renameTo(f)
        val i = layers.indexOfFirst { it.id == layer.id }
        if (i < 0) layers += layer else layers[i] = layer
    }
    fun saveSound(layer: Layer, n: Int, wav: ByteArray) = File(folder(layer.id).apply { mkdirs() }, sound(n)).writeBytes(wav)
    fun readSound(layer: Layer, n: Int) = File(folder(layer.id), sound(n)).readBytes()
    fun soundOf(id: String, n: Int, lang: String) = layersOf(id).filter { it.lang == lang && it.pages[n]?.audio == true }.let { all -> all.firstOrNull { it.pages[n]!!.checked } ?: all.firstOrNull() }
    fun removeLayer(id: String) { folder(id).deleteRecursively(); layers.removeAll { it.id == id } }

    /** One file to send to another phone, a school computer or the school server. A lesson from a photo travels with its layer. */
    fun shareLayer(layer: Layer, to: File) {
        val entries = ArrayList<Pair<String, ByteArray>>()
        entries += "layer.json" to layer.json().toString().toByteArray()
        for ((n, w) in layer.pages) if (w.audio) entries += sound(n) to readSound(layer, n)
        if (book(layer.book)?.own == true) entries += "book.aangan" to pack(layer.book).readBytes()
        to.parentFile!!.mkdirs()
        to.outputStream().use { writeZip(it, entries) }
    }

    /** Adds a shared file. Returns the id of the book it belongs to. */
    fun openShared(file: File): String = ZipFile(file).use { z ->
        fun read(name: String): ByteArray? = z.getEntry(name)?.let { e -> if (e.size > 64L shl 20) throw IOException("too large"); z.getInputStream(e).use { it.readBytes() } }
        read("book.json")?.let { raw ->
            val info = JSONObject(String(raw))
            if (info.optString("kind") != "book" || !KEY.matches(info.getString("id"))) throw IOException("not a pack")
            saveOwn(info, z.entries().asSequence().map { it.name to read(it.name)!! }.toList())
            return info.getString("id")
        }
        val o = JSONObject(String(read("layer.json") ?: throw IOException("not a pack")))
        var layer = Layer.of(o)
        if (o.optString("kind") != "layer" || !KEY.matches(layer.id) || !KEY.matches(layer.book)) throw IOException("not a pack")
        if (!isHere(layer.book)) read("book.aangan")?.let { inner -> File.createTempFile("own", null, file.parentFile).let { f -> try { f.writeBytes(inner); openShared(f) } finally { f.delete() } } }
        for ((n, w) in layer.pages) if (w.audio) { val wav = read(sound(n)); if (wav != null) saveSound(layer, n, wav) else layer = layer.with(n, w.copy(audio = false)) }
        saveLayer(layer)
        layer.book
    }
}
