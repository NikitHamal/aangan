package np.aangan.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Long work that goes on while the reader does something else: kind is read, translate or download. */
class Work(val kind: String, val of: String, val name: () -> String, total: Float) {
    enum class Is { waiting, running, paused }
    var state by mutableStateOf(Is.waiting); internal set
    var done by mutableFloatStateOf(0f)
    val total = total
    private val open = MutableStateFlow(true)
    private var was = Is.waiting
    internal lateinit var end: Deferred<Unit>
    fun pause() { if (state != Is.paused) { was = state; state = Is.paused; open.value = false; Jobs.changed() } }
    fun resume() { if (state == Is.paused) { state = was; open.value = true; Jobs.changed() } }
    fun cancel() = end.cancel()
    /** Waits here while the work is paused. */
    suspend fun gate() { open.first { it } }
    internal fun begin() { if (state == Is.paused) was = Is.running else state = Is.running }
    val part get() = done / total
}

/** Reading and translating wait for each other, because they share the processor. Downloads run beside them. */
object Jobs {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val turn = Mutex()
    val list = mutableStateListOf<Work>()
    /** The notification follows the work: [np.aangan.WorkService]. */
    var changed: () -> Unit = {}
    /** Tells how a piece of work ended: the key of the text, and the name. */
    var ended: (String, String) -> Unit = { _, _ -> }
    fun find(kind: String, of: String) = list.find { it.kind == kind && it.of == of }

    private fun add(w: Work, work: suspend (Work) -> Unit): Work {
        w.end = scope.async(start = CoroutineStart.LAZY) {
            try {
                val run = suspend { w.gate(); w.begin(); changed(); work(w); w.gate() }
                if (w.kind == "download") run() else turn.withLock { run() }
                list -= w
                if (w.kind != "download") ended("job.done.${w.kind}", w.name())
            } catch (e: Throwable) {
                list -= w
                if (e !is CancellationException) { android.util.Log.w("aangan", e); if (w.kind != "download") ended("job.failed", w.name()) }
                throw e
            } finally { changed() }
        }
        list += w; w.end.start(); changed()
        return w
    }
    /** Downloads a tool. Asking twice gives the same download. */
    suspend fun download(id: String) {
        if (Tools.has(id)) return
        val w = find("download", id) ?: add(Work("download", id, { t("tool.$id") }, 1f)) { w -> Tools.get(id, w::gate) { w.done = it } }
        try { w.end.await() } catch (e: CancellationException) { kotlin.coroutines.coroutineContext.let { if (it[kotlinx.coroutines.Job]?.isActive == false) throw e } }
    }
    /** Queues a tool download in the background without blocking the caller. */
    fun enqueueDownload(id: String, onError: (Exception) -> Unit = {}) {
        if (Tools.has(id)) return
        scope.launch { try { download(id) } catch (e: CancellationException) { throw e } catch (e: Exception) { onError(e) } }
    }
    /** Reads every page of a document that is not read yet. */
    fun readAll(doc: Doc): Work? {
        val left = doc.pages.filter { !it.read }
        return if (left.isEmpty()) null else find("read", doc.id) ?: add(Work("read", doc.id, { doc.name }, left.size.toFloat())) { w ->
            left.forEachIndexed { k, p ->
                w.gate()
                if (Docs.find(doc.id) == null) return@add
                if (!Bring.read(doc, doc.pages.indexOf(p)) { at, all -> if (all > 0) w.done = k + at / all.toFloat() }) throw IllegalStateException("no page reader")
                w.done = k + 1f
            }
        }
    }
    /** Translates every page of a document, reading it first where that is needed. */
    fun translateAll(doc: Doc): Work? =
        if (doc.pages.all { p -> p.read && p.paras.all { it.tr != null } }) null else find("translate", doc.id) ?: add(Work("translate", doc.id, { doc.name }, doc.pages.size.toFloat())) { w ->
            for (k in doc.pages.indices) {
                w.gate()
                if (Docs.find(doc.id) == null) return@add
                if (!Bring.read(doc, k)) throw IllegalStateException("no page reader")
                val todo = doc.pages[k].paras.filter { it.tr == null }
                todo.forEachIndexed { i, x -> w.gate(); val from = Tools.ask("langOf", x.text) as String; if (Translate.way(from) != null) x.tr = Translate.paragraph(x.text, from); w.done = k + (i + 1f) / todo.size }
                w.done = k + 1f
                Docs.save(doc)
            }
        }
}
