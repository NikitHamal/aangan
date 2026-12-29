package np.aangan.core

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import np.aangan.Nav
import np.aangan.Route
import np.aangan.opening
import np.aangan.ui.Button
import np.aangan.ui.Lead
import np.aangan.ui.Look
import np.aangan.ui.Overlay
import np.aangan.ui.canTranslate
import np.aangan.ui.hideFound
import np.aangan.ui.need
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** The page that is open, as the teacher may use it. */
interface OpenPage {
    val doc: Doc
    val n: Int
    suspend fun ready()
    fun show(paragraph: Int, words: String): Boolean
    suspend fun hear(paragraph: Int, only: Boolean): Boolean
    suspend fun both(on: Boolean)
    fun stop()
    fun redraw()
}

/** What the teacher does in the app when it uses a tool. The names and their meaning stand in core/js/teacher.js. Deleting and downloading always ask the reader. */
object Hand {
    class Result(val result: Any, val image: String = "")
    private class Sorry(message: String) : Exception(message)
    var page: OpenPage? = null
        set(value) { field = value; if (value != null) last = value.doc.id to value.n }
    private var last: Pair<String, Int>? = null
    private lateinit var app: android.content.Context
    fun load(context: android.content.Context) { app = context }

    private val tools = listOf("eye", "voice", "ear", "keys", "ne-en", "en-ne", "dict")
    private fun screen() = when (val r = Nav.stack.lastOrNull()) { is Route.Read -> "page"; is Route.Scan -> "scan"; Route.Practise -> "practice"; Route.Start -> "start"; Route.Call -> "call"; else -> r?.tab ?: "pages" }
    private fun now0(): Pair<Doc, Int>? = page?.let { it.doc to it.n } ?: last?.let { (id, n) -> Docs.find(id)?.let { d -> d to minOf(n, d.pages.lastIndex) } }
    private fun cut(s: String, n: Int) = if (s.length > n) s.take(n) + "…" else s
    private fun obj(vararg all: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in all) if (v != null) put(k, v) }
    private fun numbered(p: Page, most: Int = 9000): JSONArray {
        var left = most
        return JSONArray().apply { p.paras.forEachIndexed { i, x -> if (left > 0) { val s = cut(x.text, left); left -= s.length; put(obj("paragraph" to i + 1, "text" to s, "translation" to x.tr?.let { cut(it, 600) })) } } }
    }
    private fun about(d: Doc, n: Int) = obj("id" to d.id, "title" to d.name, "kind" to when (d.from) { "pdf" -> "PDF"; "link" -> "web article"; else -> d.from }, "page" to n + 1, "pages" to d.pages.size)

    /** One line for the start of a conversation. */
    fun now(): String {
        val p = now0()
        return SimpleDateFormat("EEE MMM dd yyyy, H:mm", Locale.ENGLISH).format(Date()) + ". The reader is on the screen \"${screen()}\"." + (if (p != null) " ${if (page != null) "Open" else "Last opened"}: \"${p.first.name}\", page ${p.second + 1} of ${p.first.pages.size}, id ${p.first.id}." else " No page was opened yet.") + " ${Docs.list.size} documents, ${Words.list.size} saved words."
    }
    private fun which(o: JSONObject): Pair<Doc, Int> {
        val id = o.optString("id")
        val here = now0()
        val doc = (if (id.isNotEmpty()) Docs.find(id) else here?.first) ?: throw Sorry(if (id.isNotEmpty()) "No document has this id. Use list_pages." else "No page is open. Use list_pages and open_page.")
        val n = if (o.optInt("page") > 0) o.getInt("page") - 1 else if (here?.first === doc) here.second else doc.page
        if (n !in doc.pages.indices) throw Sorry("It has ${doc.pages.size} pages.")
        return doc to n
    }
    /** Shows a page and waits until its text is there. */
    private suspend fun onScreen(o: JSONObject = JSONObject()): OpenPage {
        val (doc, n) = which(o)
        if (page.let { it == null || it.doc !== doc || it.n != n }) {
            Nav.go(Route.Pages); Nav.go(Route.Read(doc.id, n))
            withTimeoutOrNull(4000) { while (page.let { it == null || it.doc !== doc || it.n != n }) delay(40) }
        }
        val p = page?.takeIf { it.doc === doc } ?: throw Sorry("The page did not open.")
        withTimeoutOrNull(25000) { p.ready() } ?: throw Sorry("The page is still being read. Try again in a moment.")
        if (!doc.pages[p.n].read) throw Sorry("The page is open but not read yet. It needs the page reader (get_tool eye).")
        return p
    }
    private fun para(p: OpenPage, o: JSONObject, name: String = "paragraph"): Int { val all = p.doc.pages[p.n].paras; val i = o.optInt(name, 1) - 1; if (i !in all.indices) throw Sorry("The page has ${all.size} paragraphs."); return i }
    private fun running() = JSONArray(Jobs.list.map { obj("work" to it.kind, "of" to it.name(), "done" to if (it.kind == "download") "${(it.done * 100).toInt()}%" else "${it.done.toInt()} of ${it.total.toInt()}", "state" to it.state.name) })
    private suspend fun shrink(bytes: ByteArray, most: Int) = withContext(Dispatchers.Default) {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
        o.inJustDecodeBounds = false; o.inSampleSize = 1
        while (maxOf(o.outWidth, o.outHeight) / (o.inSampleSize * 2) >= most) o.inSampleSize *= 2
        jpeg(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o) ?: throw Sorry("The picture could not be opened."), most)
    }
    /** A picture as base64 JPEG, small enough to send. */
    fun jpeg(b: Bitmap, most: Int = 768): String {
        val k = minOf(1f, most / maxOf(b.width, b.height).toFloat())
        val small = if (k < 1f) Bitmap.createScaledBitmap(b, (b.width * k).toInt().coerceAtLeast(1), (b.height * k).toInt().coerceAtLeast(1), true) else b
        return Base64.encodeToString(ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 76, it) }.toByteArray(), Base64.NO_WRAP)
    }

    /** Makes sure that one of our own models is here, or says honestly why not. */
    private suspend fun own(id: String) {
        if (Tools.has(id)) return
        try { Tools.list() } catch (_: java.io.IOException) { throw Sorry("It could not be downloaded: the site that Aangan downloads from does not answer. Tell the reader that, and help without it.") }
        if (!need(id)) throw Sorry("It is not downloaded yet: the reader closed the question, or the download did not finish. Without it this cannot be done.")
    }
    /** Puts a question with one button to the reader. */
    private suspend fun ask(title: String, label: String, icon: String): Boolean {
        val yes = CompletableDeferred<Boolean>()
        Overlay.show(title, { yes.complete(false) }) { close -> androidx.compose.foundation.layout.Row(horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(androidx.compose.ui.unit.Dp(10f))) { Button(label, look = Look.gold, icon = icon) { yes.complete(true); close() }; Button(t("cancel"), onClick = close) } }
        return yes.await()
    }
    /** What was found last, so that one can be opened by its number. */
    private var offered = emptyList<JSONObject>()
    private fun offer(r: JSONObject, hands: Hands) = r.also { it.optJSONArray("results")?.let { a -> offered = a.objects(); hands.found(offered) } }
    private suspend fun paras(text: String) = (Tools.ask("typed", text) as JSONArray).objects().map { it.getString("t") }

    /** Uses a tool. Always answers, also when something went wrong. */
    suspend fun act(name: String, o: JSONObject, hands: Hands): Result = try { use(name, o, hands).let { it as? Result ?: Result(it) } } catch (e: CancellationException) { throw e } catch (e: Sorry) { Result(obj("error" to e.message)) } catch (e: Exception) { android.util.Log.w("aangan", e); Result(obj("error" to "It did not work.")) }

    private suspend fun use(name: String, o: JSONObject, hands: Hands): Any = when (name) {
        "look" -> {
            val p = now0()
            obj("screen" to screen(), (if (page != null) "open_page" else "last_page") to p?.let { (d, n) -> about(d, n).put("read", d.pages[n].read).put("paragraphs", numbered(d.pages[n], 3500)).put("note", d.pages[n].note) },
                "work" to running(), "downloaded" to JSONArray(tools.filter(Tools::has)), "not_downloaded" to JSONArray(tools.filterNot(Tools::has)), "words_due" to Words.due().size,
                "settings" to obj("language" to State.app, "theme" to State.theme, "slow_voice" to State.slow, "online_translation" to State.online))
        }
        "go" -> { Nav.go(when (o.getString("screen")) { "words" -> Route.Words; "practice" -> Route.Practise; "scan" -> Route.Scan(); "settings" -> Route.Settings; "teacher" -> Route.Teacher; else -> Route.Pages }); "Opened." }
        "list_pages" -> {
            val want = o.optString("search").lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
            val all = Docs.list.filter { d -> if (want.isEmpty()) true else (d.name + " " + d.pages.joinToString(" ") { it.text }).lowercase().let { s -> want.all { it in s } } }
            obj("documents" to JSONArray(all.take(30).map { about(it, it.page).put("starts", cut(it.pages.firstOrNull()?.text.orEmpty(), 90)) }), "total" to all.size)
        }
        "open_page" -> onScreen(o).let { about(it.doc, it.n).put("paragraphs", numbered(it.doc.pages[it.n], 5000)) }
        "read_page" -> {
            val (d, n) = which(o)
            if (!Bring.read(d, n)) throw Sorry("This page is not read yet. It needs the page reader (get_tool eye).")
            about(d, n).put("paragraphs", numbered(d.pages[n])).put("note", d.pages[n].note)
        }
        "see_page" -> { val (d, n) = which(o); val f = Docs.picture(d, n); if (!f.exists()) throw Sorry("This page has text only."); Result("The picture follows.", shrink(withContext(Dispatchers.IO) { f.readBytes() }, 1024)) }
        "show" -> { val p = onScreen(); if (p.show(para(p, o), o.optString("words"))) "Marked." else "Marked the paragraph. Those words are not in it." }
        "read_aloud" -> if (o.optBoolean("stop")) { page?.stop(); "Stopped." } else {
            val p = onScreen(); val from = para(p, o, "from")
            own("voice"); if (hands.hold { p.hear(from, o.optBoolean("only")) }) "Done." else "It was stopped."
        }
        "translate_page" -> { val p = onScreen(); val on = o.optBoolean("on"); p.both(on); if (on) obj("translations" to JSONArray(p.doc.pages[p.n].paras.map { it.tr.orEmpty() })) else "Hidden." }
        "new_page" -> { val d = Bring.text(o.getString("title"), o.getString("text")); Nav.go(Route.Pages); Nav.go(Route.Read(d.id)); about(d, 0) }
        "find_online" -> offer(Tools.ask("found", o, Bring.gather(app, Tools.ask("places", o) as JSONArray)) as JSONObject, hands)
        "open_link" -> {
            val n = o.optInt("result")
            val to = (if (n > 0) offered.getOrNull(n - 1)?.getString("address") else o.optString("address")).orEmpty().ifEmpty { throw Sorry(if (n > 0) "There are ${offered.size} results. Use find_online first." else "Give an address or the number of a result.") }
            var d: Doc? = null; var front: JSONObject? = null; var why = ""
            if (!opening { try { Bring.link(app, to) { front = it }.also { d = it } } catch (e: BringError) { why = e.kind; throw e } } && front == null) throw Sorry(if (why == "empty") "The page came, but there is no article on it that can be read." else "This address did not answer.")
            front?.let { offer(it, hands).put("note", "This page only leads to articles. These are its headlines; open one of them.") } ?: run { hideFound(); about(d!!, 0).put("paragraphs", numbered(d!!.pages[0], 4000)) }
        }
        "scan" -> {
            own("eye")
            val seen = hands.picture()
            val d = if (seen != null) withContext(Dispatchers.Default) { Bring.shot(Bring.flatten(seen, Bring.corners(seen))) }.let { Bring.shots(listOf(it)) }
                else { val uri = if (ask(t("ask.photo"), t("ask.choose"), "image")) np.aangan.Ask.picture() else null; if (uri == null) return "The reader chose no photo."; try { Bring.files(app, listOf(uri))!! } catch (_: BringError) { throw Sorry("This file could not be read.") } }
            Bring.read(d, 0)
            if (d.pages[0].paras.isEmpty()) { Docs.remove(d); throw Sorry("No print could be read in the picture. Ask them to come closer, hold still and use more light.") }
            // While the camera is on the call stays on the screen, or the camera would close
            val stay = seen != null && hands.live
            if (stay) last = d.id to 0 else { Nav.go(Route.Pages); Nav.go(Route.Read(d.id)) }
            about(d, 0).put("paragraphs", numbered(d.pages[0])).also { if (stay) it.put("note", "It is kept as a page. open_page shows it.") }
        }
        "add_file" -> {
            val files = if (ask(t("ask.file"), t("ask.choose"), "file")) np.aangan.Ask.files() else emptyList()
            var d: Doc? = null
            if (files.isEmpty()) "The reader chose nothing." else if (!opening { Bring.files(app, files).also { d = it } }) throw Sorry("This file could not be read.")
            else about(d!!, 0).also { if (d!!.pages[0].read) it.put("paragraphs", numbered(d!!.pages[0], 4000)) else it.put("note", "It is open. read_page gives its text.") }
        }
        "say" -> {
            own("voice")
            val all = paras(cut(o.getString("text"), 3000)).flatMap { (Tools.ask("read", it) as JSONArray).objects() }
            if (all.isEmpty()) throw Sorry("There was nothing to say.")
            val rate = if (o.optBoolean("slow") || State.slow) .8f else 1f
            // The next sentence is made while this one is heard
            hands.hold { coroutineScope {
                fun make(i: Int) = all.getOrNull(i)?.let { s -> async { Tools.say(s.getString("text"), s.getString("lang"), rate) } }
                var next = make(0)
                for (i in all.indices) { val now = next!!.await(); next = make(i + 1); Sound.play(now.pcm, 24000) }
            } }
            "Said."
        }
        "listen" -> {
            own("ear"); Tools.warm("ear")
            val wave = hands.listen() as? FloatArray ?: throw Sorry("The microphone is off or not allowed. Ask the reader to turn it on.")
            val words = (Tools.ask("words", o.optString("expected")) as JSONArray).strings()
            val r = if (wave.size > 5000) Tools.follow(wave, words.joinToString(" ").replace('\u00a0', ' ')) else null
            if (r == null || r.text.isEmpty()) "Nothing could be heard." else obj("heard" to r.text).also { x -> if (words.isNotEmpty()) (Tools.ask("matched", JSONArray(words), JSONArray(r.words.toList())) as JSONObject).let { m -> x.put("clear", m.get("clear")).put("not_clear", m.get("not_clear")) } }
        }
        "translate_text" -> {
            val text = o.getString("text")
            val from = Tools.ask("langOf", text) as String
            if (Translate.way(from) == null) {
                try { Tools.list() } catch (_: java.io.IOException) { throw Sorry("The translator could not be downloaded: the site that Aangan downloads from does not answer. Translate it yourself and say so.") }
                if (!canTranslate(from)) throw Sorry("The reader chose no way to translate. Translate it yourself and say so.")
            }
            obj("translation" to paras(cut(text, 4000)).map { Translate.paragraph(it, Tools.ask("langOf", it) as String) }.joinToString("\n\n"))
        }
        "to_nepali" -> { own("keys"); obj("nepali" to cut(o.getString("text"), 2000).split('\n').map { if (it.isBlank()) "" else Tools.convert(it) }.joinToString("\n")) }
        "camera" -> if (!o.optBoolean("on")) { hands.camera(false); "The camera is off." }
            else if (!ask(t("ask.camera"), t("ask.camera.on"), "camera")) "The reader kept the camera off."
            else if (!np.aangan.Ask.allow(android.Manifest.permission.CAMERA)) "The camera is not allowed."
            else { if (Nav.now != Route.Call) Nav.go(Route.Call); if (hands.camera(true)) "The camera is on. A picture comes to you every second." else "The camera could not be opened." }
        "note" -> { val (d, n) = which(o); val p = d.pages[n]; p.note = if (o.optBoolean("add") && p.note.isNotEmpty()) p.note + "\n" + o.getString("text") else o.getString("text"); Docs.save(d); "Written." }
        "correct" -> { val p = onScreen(); val i = para(p, o); val pg = p.doc.pages[p.n]; val fresh = (Tools.ask("typed", o.getString("text")) as JSONArray).objects().mapIndexed { k, x -> Para(x.getString("t"), if (k == 0) pg.paras[i].box else null) }; pg.paras = pg.paras.take(i) + fresh + pg.paras.drop(i + 1); Docs.save(p.doc); p.redraw(); "Corrected." }
        "look_up" -> {
            if (!Tools.has("dict")) throw Sorry("The dictionary is not downloaded (get_tool dict). Explain it yourself.")
            (Tools.ask("look", o.getString("word")) as? JSONObject)?.let { r -> obj("word" to r.getString("word"), "meanings" to JSONArray(r.getJSONArray("rows").objects().take(6).map { x -> obj("word" to x.getString("word"), "part" to x.optString("part"), "means" to JSONArray(x.strings("means").take(5))) })) } ?: "Not in the dictionary."
        }
        "save_word" -> { val w = o.getString("word"); Words.add(Word(w, o.optString("meaning"), o.optString("sentence"), Tools.ask("langOf", w) as String)); "Saved." }
        "forget_word" -> { val w = o.getString("word"); if (!Words.has(w)) throw Sorry("It is not among the saved words."); Words.remove(w); "Removed." }
        "list_words" -> obj("words" to JSONArray(Words.list.take(80).map { obj("word" to it.word, "meaning" to it.means) }), "due" to JSONArray(Words.due().map { it.word }))
        "work" -> when (val what = o.getString("do")) {
            "read_all", "translate_all" -> {
                val (d, _) = which(o)
                val w = whole(d, what == "translate_all")
                if (w == null) "The reader did not download what this needs." else if (w) "Started. It goes on in the background." else "Nothing was left to do."
            }
            else -> if (Jobs.list.isEmpty()) "Nothing is running." else { Jobs.list.toList().forEach { when (what) { "pause" -> it.pause(); "continue" -> it.resume(); "cancel" -> it.cancel() } }; running() }
        }
        "get_tool" -> { val id = o.getString("tool"); if (id !in tools) throw Sorry("There is no such tool."); own(id); "Downloaded." }
        "set" -> {
            val v = o.getString("value").lowercase(); val on = v in listOf("on", "true", "yes")
            when (o.getString("setting")) {
                "language" -> if (v in listOf("ne", "en")) State.app = v else throw Sorry("Only ne or en.")
                "theme" -> if (v in listOf("auto", "light", "dark")) State.theme = v else throw Sorry("Only auto, light or dark.")
                "slow_voice" -> State.slow = on; "online_translation" -> State.online = on
                else -> throw Sorry("There is no such setting.")
            }
            "Changed."
        }
        "rename_page" -> { val (d, _) = which(o); d.title = cut(o.getString("title"), 80); Docs.save(d); "Renamed." }
        "delete_page" -> {
            val (d, _) = which(o)
            val yes = CompletableDeferred<Boolean>()
            Overlay.show(t("page.delete"), { yes.complete(false) }) { close -> Lead(d.name); androidx.compose.foundation.layout.Row(horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(androidx.compose.ui.unit.Dp(10f))) { Button(t("delete"), look = Look.danger) { yes.complete(true); close() }; Button(t("cancel"), onClick = close) } }
            if (!yes.await()) "The reader kept it." else { if (page?.doc === d) Nav.go(Route.Pages); if (last?.first == d.id) last = null; Docs.remove(d); "Deleted." }
        }
        "board", "draw" -> hands.board(name, o)
        "end_call" -> { hands.end(); "Say goodbye." }
        else -> throw Sorry("There is no such tool.")
    }
    /** Starts reading or translating a whole document, after asking for what it needs. True when it started, false when nothing was left, null when the reader did not want the download. */
    suspend fun whole(d: Doc, translate: Boolean): Boolean? {
        if (d.pages.any { !it.read } && !need("eye", true)) return null
        if (State.notify) np.aangan.Ask.notify()
        if (!translate) return Jobs.readAll(d) != null
        if (!canTranslate(Tools.ask("langOf", d.pages.firstOrNull { it.paras.isNotEmpty() }?.text.orEmpty().ifEmpty { d.name }) as String, true)) return null
        return Jobs.translateAll(d) != null
    }
}
