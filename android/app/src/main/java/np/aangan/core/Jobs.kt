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
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Long work that goes on while the reader does something else: kind is read, translate or download. */
class Work(val kind: String, val of: String, val name: () -> String, total: Float) {
    enum class Is { waiting, running, paused, failed }
    var state by mutableStateOf(Is.waiting); internal set
    var done by mutableFloatStateOf(0f)
    var total by mutableFloatStateOf(total); internal set
    var reasonKey by mutableStateOf(""); internal set
    val reason get() = if (reasonKey.isEmpty()) "" else t(reasonKey)
    internal val open = MutableStateFlow(true)
    private var was = Is.waiting
    internal lateinit var end: Deferred<Unit>
    internal var rerun: (() -> Unit)? = null
    fun pause() { if (state == Is.waiting || state == Is.running) { was = state; state = Is.paused; open.value = false; Jobs.changed() } }
    fun resume() { if (state == Is.paused) { state = was; open.value = true; Jobs.changed() } }
    fun retry() { if (state == Is.failed) rerun?.invoke() }
    fun dismiss() { if (state == Is.failed) { Jobs.list -= this; Jobs.changed() } }
    fun cancel() { if (state == Is.failed) dismiss() else end.cancel() }
    /** Waits here while the work is paused. */
    suspend fun gate() { open.first { it } }
    internal fun begin() { if (state == Is.paused) was = Is.running else state = Is.running }
    val part get() = if (total > 0f) done / total else 0f
}

/** Reading and translating wait for each other, because they share the processor. Downloads run beside them. */
object Jobs {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val turn = Mutex()
    val list = mutableStateListOf<Work>()
    /** Active (non-failed) work for foreground service and wake lock tracking. */
    val active get() = list.filter { it.state != Work.Is.failed }
    /** The notification follows the work: [np.aangan.WorkService]. */
    var changed: () -> Unit = {}
    /** Tells how a piece of work ended: the key of the text, and the name. */
    var ended: (String, String) -> Unit = { _, _ -> }
    fun find(kind: String, of: String) = list.find { it.kind == kind && it.of == of && it.state != Work.Is.failed }

    internal fun reasonOf(e: Throwable): String = when {
        e is DownloadError && e.kind == "file" -> "error.file"
        e is DownloadError -> "error.net"
        e is Translate.Limit -> "tr.limit.day"
        e is java.io.FileNotFoundException -> "error.file"
        e is java.io.IOException -> "error.net"
        e is IllegalStateException && e.message == "no page reader" -> "job.no.reader"
        else -> "job.stopped"
    }

    private fun add(w: Work, work: suspend (Work) -> Unit): Work {
        list.removeAll { it.kind == w.kind && it.of == w.of && it.state == Work.Is.failed }
        fun launch() {
            w.state = Work.Is.waiting; w.reasonKey = ""; w.done = 0f; w.open.value = true
            w.end = scope.async(start = CoroutineStart.LAZY) {
                try {
                    val run = suspend { w.gate(); w.begin(); changed(); work(w); w.gate() }
                    if (w.kind == "download") run() else turn.withLock { run() }
                    list -= w
                    if (w.kind != "download") ended("job.done.${w.kind}", w.name())
                } catch (e: Throwable) {
                    if (e is CancellationException) {
                        list -= w
                    } else {
                        android.util.Log.w("aangan", e)
                        w.reasonKey = reasonOf(e)
                        w.state = Work.Is.failed
                        if (w.kind != "download") ended("job.failed", w.name())
                    }
                    throw e
                } finally { changed() }
            }
            w.end.start(); changed()
        }
        w.rerun = { launch() }
        list += w; launch()
        return w
    }
    /** Downloads a tool. Asking twice gives the same download. */
    suspend fun download(id: String) {
        if (Tools.has(id)) return
        val w = find("download", id) ?: add(Work("download", id, { t("tool.$id") }, 1f)) { w -> Tools.get(id, w::gate) { w.done = it } }
        try { w.end.await() } catch (e: CancellationException) { kotlin.coroutines.coroutineContext.let { if (it[kotlinx.coroutines.Job]?.isActive == false) throw e } }
    }
    /** Reads every page of a document that is not read yet. */
    fun readAll(doc: Doc): Work? {
        val first = doc.pages.filter { !it.read }
        return if (first.isEmpty()) null else find("read", doc.id) ?: add(Work("read", doc.id, { doc.name }, first.size.toFloat())) { w ->
            val left = doc.pages.filter { !it.read }
            w.total = maxOf(1, left.size).toFloat(); w.done = 0f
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
