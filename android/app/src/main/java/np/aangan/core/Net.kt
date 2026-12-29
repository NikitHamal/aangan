package np.aangan.core

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class DownloadError(val kind: String, cause: Throwable? = null) : IOException(kind, cause)

/** Downloads and files. A file is written beside its place, checked, and only then moved there. */
object Net {
    lateinit var files: File private set
    /** Set by the tests only: a server with all of web/, instead of the addresses in the list of tools. */
    var mirror = ""

    private lateinit var assets: android.content.res.AssetManager
    fun load(context: Context) { files = context.filesDir; assets = context.assets }
    /** A file that came inside the app. */
    fun asset(name: String): java.io.InputStream = assets.open(name)

    private fun connect(address: String): HttpURLConnection = (URL(address).openConnection() as HttpURLConnection).apply {
        connectTimeout = 8000; readTimeout = 20000
        setRequestProperty("User-Agent", "Aangan")
    }

    private inline fun <T> ask(address: String, use: (HttpURLConnection) -> T): T = try {
        val c = connect(address)
        try {
            if (c.responseCode != 200) throw IOException("${c.responseCode}")
            use(c)
        } finally { c.disconnect() }
    } catch (e: IOException) { if (e is DownloadError && e.kind == "file") throw e; throw DownloadError("net", e) }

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
