package np.aangan.core

import android.content.ContentResolver
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder

/** kind is bad, empty or nolink, and names the message for the reader. */
class BringError(val kind: String, cause: Throwable? = null) : Exception(kind, cause)
class Shot(val picture: ByteArray, val w: Int, val h: Int)

/** The ways in: photos, a PDF, a link, or text. Each makes a document. Reading print waits until a page is opened. */
object Bring {
    private const val MOST = 1700

    /** The sheet of paper in a picture, laid flat. Without corners the picture is only made smaller. */
    fun flatten(from: Bitmap, corners: FloatArray?, most: Int = MOST): Bitmap {
        val (w, h) = Native.paperSize(from.width, from.height, corners, most)
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { Native.paperFlatten(from, corners, it) }
    }
    fun corners(picture: Bitmap) = Native.paperCorners(picture)
    fun shot(flat: Bitmap) = Shot(ByteArrayOutputStream().also { flat.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray(), flat.width, flat.height)

    /** Opens a picture at a size that old devices have memory for, turned the right way up. */
    fun open(read: (BitmapFactory.Options) -> Bitmap?, turn: Int): Bitmap {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        read(o)
        if (o.outWidth <= 0) throw IOException("picture")
        o.inJustDecodeBounds = false
        o.inSampleSize = 1
        while (maxOf(o.outWidth, o.outHeight) / o.inSampleSize > 3600) o.inSampleSize *= 2
        o.inPreferredConfig = Bitmap.Config.ARGB_8888
        val map = read(o) ?: throw IOException("picture")
        return if (turn % 360 == 0) map else Bitmap.createBitmap(map, 0, 0, map.width, map.height, Matrix().apply { postRotate(turn.toFloat()) }, true)
    }
    private fun turned(f: File) = when (runCatching { android.media.ExifInterface(f.path).getAttributeInt("Orientation", 1) }.getOrDefault(1)) { 3 -> 180; 6 -> 90; 8 -> 270; else -> 0 }
    private fun photo(f: File): Shot {
        val map = open({ BitmapFactory.decodeFile(f.path, it) }, turned(f))
        return shot(flatten(map, corners(map)))
    }
    /** Only external content:// URIs may be read; file://, android.resource:// and our own authorities are rejected. */
    fun allowed(context: Context, uri: Uri): Boolean {
        if (!uri.scheme.equals(ContentResolver.SCHEME_CONTENT, ignoreCase = true)) return false
        val authority = uri.authority?.substringAfterLast('@')?.substringBefore(':')?.takeIf { it.isNotBlank() } ?: return false
        val self = context.packageName
        return !authority.equals(self, ignoreCase = true) && !authority.startsWith("$self.", ignoreCase = true)
    }
    /** A photo as it is, the right way up. */
    fun look(context: Context, uri: Uri): Bitmap = copy(context, uri, "look").let { f -> try { open({ BitmapFactory.decodeFile(f.path, it) }, turned(f)) } finally { f.delete() } }
    private fun copy(context: Context, uri: Uri, name: String): File {
        if (!allowed(context, uri)) throw BringError("bad")
        return File(context.cacheDir, name).also { f -> (context.contentResolver.openInputStream(uri) ?: throw IOException("file")).use { i -> f.outputStream().use { i.copyTo(it) } } }
    }

    suspend fun shots(shots: List<Shot>) = Docs.add("", "scan", shots.map { Page(it.w, it.h) }, pictures = shots.map { it.picture })

    /** Files from the picker or from another app. Several photos become one document. */
    suspend fun files(context: Context, uris: List<Uri>): Doc? = try {
        for (uri in uris) if (!allowed(context, uri)) throw BringError("bad")
        val kinds = uris.associateWith { context.contentResolver.getType(it) ?: "" }
        if (uris.isNotEmpty() && kinds.values.all { it.startsWith("image/") }) shots(withContext(Dispatchers.Default) { uris.map { uri -> copy(context, uri, "photo").let { f -> try { photo(f) } finally { f.delete() } } } })
        else uris.map { one(context, it, kinds.getValue(it)) }.lastOrNull()
    } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: BringError) { throw e } catch (e: Exception) { throw BringError("bad", e) } catch (e: OutOfMemoryError) { throw BringError("bad", e) }

    private suspend fun one(context: Context, uri: Uri, kind: String): Doc {
        val name = runCatching { context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: ""
        val f = withContext(Dispatchers.IO) { copy(context, uri, "file") }
        try {
            val head = withContext(Dispatchers.IO) { f.inputStream().use { s -> ByteArray(5).also { s.read(it) } } }
            return if (String(head) == "%PDF-") pdf(f, name)
            else if (kind.startsWith("image/") || head[0] == 0xFF.toByte() && head[1] == 0xD8.toByte() || String(head, 1, 3) == "PNG") shots(listOf(withContext(Dispatchers.Default) { photo(f) }))
            else {
                if (f.length() > 4_000_000) throw BringError("bad")
                val body = withContext(Dispatchers.IO) { f.readBytes() }
                if (body.take(4000).any { it == 0.toByte() }) throw BringError("bad")
                text(name.replace(Regex("\\.\\w+$"), ""), String(body).removePrefix("\uFEFF"))
            }
        } finally { f.delete() }
    }

    suspend fun text(title: String, body: String): Doc {
        val paras = Tools.ask("typed", body) as JSONArray
        if (paras.length() == 0) throw BringError("bad")
        return Docs.add(title.ifEmpty { Tools.ask("short", paras.getJSONObject(0).getString("t")) as String }, "text", pagesOf(paras))
    }
    private suspend fun pagesOf(paras: JSONArray) = (Tools.ask("chunks", paras) as JSONArray).let { c -> List(c.length()) { Page(read = true, paras = c.getJSONArray(it).objects().map(Docs::para)) } }

    private suspend fun pdf(f: File, name: String): Doc {
        val count = withContext(Dispatchers.IO) { PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)).use { it.pageCount } }
        val title = name.replace(Regex("\\.pdf$", RegexOption.IGNORE_CASE), "").replace('_', ' ')
        return Docs.add(Tools.ask("short", title) as String, "pdf", List(count) { Page() }, file = f)
    }
    private fun draw(f: File, n: Int) = PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)).use { book -> book.openPage(n).use { p ->
        val k = MOST / maxOf(p.width, p.height).toFloat()
        Bitmap.createBitmap((p.width * k).toInt().coerceAtLeast(1), (p.height * k).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888).also { it.eraseColor(Color.WHITE); p.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
    } }

    /** Gives a page its picture and its text. False when the page reader is needed and is not here. */
    suspend fun read(doc: Doc, n: Int, onPicture: () -> Unit = {}, onLine: (Int, Int) -> Unit = { _, _ -> }): Boolean {
        val page = doc.pages[n]
        if (page.read) return true
        val picture = Docs.picture(doc, n)
        val map = withContext(Dispatchers.IO) {
            if (doc.from == "pdf") draw(Docs.file(doc), n).also { if (!picture.exists()) picture.writeBytes(shot(it).picture) }
            else open({ BitmapFactory.decodeFile(picture.path, it) }, 0)
        }
        page.w = map.width; page.h = map.height
        onPicture()
        if (!Tools.has("eye")) return false
        val paras = Tools.ask("paragraphs", Tools.readPage(map, onLine)) as JSONArray
        page.paras = paras.objects().map(Docs::para)
        page.read = true
        if (doc.title.isBlank() && paras.length() > 0) (Tools.ask("titleOf", paras) as String).takeIf { it.isNotBlank() }?.let { doc.title = it }
        Docs.save(doc)
        return true
    }

    /** The text at each of these places, or an empty one where nothing answered in time: core/js/online.js says which. */
    suspend fun gather(context: Context, places: JSONArray): JSONArray = coroutineScope { JSONArray(places.objects().mapIndexed { i, p -> async(Dispatchers.IO) {
        val f = File(context.cacheDir, "found$i")
        var from = p.getString("url")
        var text = ""
        for (url in listOf(from, p.optString("or"))) if (url.isNotEmpty() && text.isEmpty()) try { val kind = fetch(url, f, 7000); from = url; text = decode(f.readBytes(), kind).take(200_000) } catch (e: IOException) { android.util.Log.w("aangan", "$url: $e") } finally { f.delete() }
        JSONObject().put("name", p.getString("name")).put("url", from).put("text", text)
    } }.awaitAll()) }
    private fun decode(b: ByteArray, kind: String): String {
        val name = Regex("charset=[\"']?([\\w-]+)", RegexOption.IGNORE_CASE).let { r -> r.find(kind) ?: r.find(String(b, 0, minOf(b.size, 3000), Charsets.ISO_8859_1)) }?.groupValues?.get(1)
        return String(b, runCatching { charset(name!!) }.getOrDefault(Charsets.UTF_8))
    }

    suspend fun link(context: Context, address: String): Doc = link(context, address, null)!!
    /** An article, without the site around it. With onFront, a page that only leads to articles gives its headlines to that, and makes no document. */
    suspend fun link(context: Context, address: String, onFront: ((JSONObject) -> Unit)?): Doc? {
        val url = address.trim().let { if (it.startsWith("http://", true) || it.startsWith("https://", true)) it else "https://$it" }
        val f = File(context.cacheDir, "article")
        try {
            val kind = try { withContext(Dispatchers.IO) { fetch(url, f) } } catch (e: IOException) { throw BringError("nolink", e) } catch (e: ClassCastException) { throw BringError("nolink", e) }
            val head = withContext(Dispatchers.IO) { f.inputStream().use { s -> ByteArray(5).also { s.read(it) } } }
            if (String(head) == "%PDF-") return try { pdf(f, runCatching { URLDecoder.decode(url.substringBefore('?').substringBefore('#').substringAfterLast('/'), "UTF-8") }.getOrDefault("")) } catch (e: IOException) { throw BringError("bad", e) }
            val body = withContext(Dispatchers.IO) { decode(f.readBytes(), kind) }
            if (onFront != null) (Tools.ask("front", body, url) as? JSONObject)?.let { onFront(it); return null }
            val found = Tools.ask("article", body) as? JSONObject ?: throw BringError("empty")
            return Docs.add(Tools.ask("short", found.getString("title")) as String, "link", pagesOf(JSONArray(found.strings("paras").map { JSONObject().put("t", it) })), url)
        } finally { f.delete() }
    }
    private fun fetch(first: String, to: File, wait: Int = 20000): String {
        var url = URL(first)
        repeat(6) {
            val c = url.openConnection() as HttpURLConnection
            try {
                c.connectTimeout = minOf(wait, 10000); c.readTimeout = wait; c.instanceFollowRedirects = false
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (compatible; AanganReader)")
                c.setRequestProperty("Accept", "text/html,application/pdf;q=0.9,*/*;q=0.5")
                val code = c.responseCode
                if (code in 300..399) { url = URL(url, c.getHeaderField("Location") ?: throw IOException("redirect")); return@repeat }
                if (code != 200) throw IOException("$code")
                to.outputStream().use { o -> c.inputStream.use { i -> val b = ByteArray(65536); var all = 0L; while (true) { val n = i.read(b); if (n < 0) break; all += n; if (all > 40_000_000) throw IOException("size"); o.write(b, 0, n) } } }
                return c.contentType ?: ""
            } finally { c.disconnect() }
        }
        throw IOException("redirects")
    }
}
