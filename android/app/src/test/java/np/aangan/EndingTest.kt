package np.aangan

import np.aangan.core.Ending
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class EndingTest {
    private data class Case(val name: String, val rate: Int, val chunk: Int, val expected: Int, val runs: List<Pair<Int, Float>>)

    private fun loadCases(): List<Case> {
        val root = File(System.getProperty("root") ?: "..")
        val lines = File(root, "tests/ending_parity.txt").readLines()
        val cases = mutableListOf<Case>()
        var name = ""
        var rate = 0
        var chunk = 0
        var expected = -1
        var runs = mutableListOf<Pair<Int, Float>>()
        for (raw in lines) {
            val line = raw.trim()
            if (line.isEmpty() || line.startsWith("#")) continue
            val parts = line.split(Regex("\\s+"))
            when (parts[0]) {
                "case" -> {
                    name = parts[1]
                    rate = parts[2].toInt()
                    chunk = parts[3].toInt()
                    expected = parts[4].toInt()
                    runs = mutableListOf()
                }
                "run" -> runs += parts[1].toInt() to parts[2].toFloat()
                "end" -> cases += Case(name, rate, chunk, expected, runs)
            }
        }
        return cases
    }

    @Test
    fun matchesSharedParityTraces() {
        val cases = loadCases()
        assertTrue("parity cases loaded", cases.isNotEmpty())
        for (c in cases) {
            val ending = Ending()
            val step = c.chunk.toFloat() / c.rate.toFloat()
            var idx = 0
            var stopped = -1
            for ((count, loud) in c.runs) {
                repeat(count) {
                    val over = ending.over(loud, step)
                    if (over && stopped < 0) stopped = idx
                    if (c.expected < 0) assertFalse("${c.name} stopped at $idx", over)
                    else if (idx < c.expected) assertFalse("${c.name} stopped early at $idx", over)
                    idx++
                }
            }
            assertEquals(c.name, c.expected, stopped)
        }
    }
}
