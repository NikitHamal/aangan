package np.aangan

import np.aangan.core.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** The same rules give the same lessons here as on the web and on Windows. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class LessonTest {
    private val root = File(System.getProperty("root")!!)
    private val spec = JSONObject(root.resolve("spec/lesson-fixtures.json").readText())
    private fun JSONArray.arrays() = List(length()) { getJSONArray(it) }
    private fun JSONArray.texts() = List(length()) { get(it).toString() }

    @Test fun sentencesAndWords() {
        for (c in spec.getJSONArray("sentences").arrays()) assertEquals(c.getJSONArray(1).texts(), sentences(c.getString(0)))
        for (c in spec.getJSONArray("words").arrays()) assertEquals(c.getJSONArray(1).texts(), words(c.getString(0)))
        for (c in spec.getJSONArray("bridge").arrays()) assertEquals(c.getInt(3), nextBridge(c.getInt(0), c.getInt(1), c.getInt(2)))
    }

    @Test fun questions() {
        var n = 0
        for (b in spec.getJSONArray("books").objects()) {
            val pages = b.getJSONArray("pages").objects().map { p -> p.map("text").let { (it[b.getString("home")] ?: "") to (it[b.getString("school")] ?: "") } }
            for (round in b.getJSONArray("rounds").objects()) {
            val got = practice(pages, round.getLong("seed").toInt())
            val want = round.getJSONArray("questions").objects()
            assertEquals(b.getString("id"), want.size, got.size)
            for ((w, g) in want.zip(got)) {
                assertEquals(w.getString("kind"), g.kind.name); assertEquals(w.getInt("page"), g.page); assertEquals(w.getString("text"), g.text)
                assertEquals(w.getJSONArray("options").texts(), g.options); if (w.has("answer")) assertEquals(w.getInt("answer"), g.answer) else assertEquals(w.getJSONArray("words").texts(), g.words)
                n++
            }
            }
        }
        println("questions the same: $n")
        assert(n > 20)
    }
}
