package np.aangan.core

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class DownloadError(val kind: String, cause: Throwable? = null) : IOException(kind, cause)

/** Downloads and files. A file is written beside its place, checked, and only then moved there. */
object Net {
    private lateinit var sites: List<String>
    private var site = 0
    lateinit var files: File private set

    fun load(context: Context) {
        files = context.filesDir
        val list = JSONObject(context.assets.open("site.json").use { it.reader().readText() }).getJSONArray("sites")
        sites = List(list.length()) { list.getString(it) }
    }

    /** The school server when one is set, else the site that answered last, else the others. */
    private fun bases() = if (State.server.isNotEmpty()) listOf(State.server) else List(sites.size) { sites[(site + it) % sites.size] }

    private fun connect(address: String): HttpURLConnection = (URL(address).openConnection() as HttpURLConnection).apply {
        connectTimeout = 8000; readTimeout = 20000
        setRequestProperty("User-Agent", "Aangan")
    }

    private inline fun <T> ask(path: String, use: (HttpURLConnection) -> T): T {
        var last: IOException? = null
        for (base in bases()) try {
            val c = connect(base + path)
            try {
                if (c.responseCode != 200) throw IOException("${c.responseCode}")
                val answer = use(c)
                sites.indexOf(base).let { if (it >= 0) site = it }
                return answer
            } finally { c.disconnect() }
        } catch (e: IOException) { if (e is DownloadError && e.kind == "file") throw e; last = e }
        throw DownloadError("net", last)
    }

    suspend fun text(path: String, server: String? = null): String = withContext(Dispatchers.IO) {
        if (server == null) return@withContext ask(path) { it.inputStream.reader().readText() }
        val c = connect("${server.trimEnd('/')}/$path")
        try { if (c.responseCode != 200) throw IOException("${c.responseCode}"); c.inputStream.reader().readText() } finally { c.disconnect() }
    }

    /** Fetches the parts of a file into one file and checks its size and SHA-256. */
    suspend fun download(parts: List<String>, size: Long, sha256: String?, to: File, gate: suspend () -> Unit = {}, onBytes: (Long) -> Unit = {}) = withContext(Dispatchers.IO) {
        to.parentFile!!.mkdirs()
        val half = File(to.path + ".part")
        try {
            val sum = MessageDigest.getInstance("SHA-256")
            var at = 0L
            half.outputStream().use { out ->
                for (part in parts) {
                    val from = at
                    var tries = 0
                    while (true) try {
                        ask(part) { c ->
                            val buffer = ByteArray(64 * 1024)
                            var skip = at - from  // after a broken connection the part comes again, and what is here already is passed over
                            c.inputStream.use { input ->
                                while (true) {
                                    gate()
                                    val n = input.read(buffer)
                                    if (n < 0) break
                                    coroutineContext.ensureActive()
                                    val old = minOf(skip, n.toLong()).toInt()
                                    skip -= old
                                    if (n == old) continue
                                    at += n - old; tries = 0
                                    if (size in 1..<at) throw DownloadError("file")
                                    sum.update(buffer, old, n - old); out.write(buffer, old, n - old); onBytes(at)
                                }
                            }
                        }
                        break
                    } catch (e: DownloadError) { if (e.kind == "file" || at == from || ++tries > 3) throw e; delay(700L * tries) }
                }
            }
            if (size > 0 && at != size || sha256 != null && sum.digest().joinToString("") { "%02x".format(it) } != sha256) throw DownloadError("file")
            to.delete()
            if (!half.renameTo(to)) throw IOException("rename")
        } finally { half.delete() }
    }
}
