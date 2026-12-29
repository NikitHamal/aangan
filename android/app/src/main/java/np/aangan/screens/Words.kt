package np.aangan.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONArray

/** Words: look one up, keep it, and meet it again when it is due. */
@Composable
fun WordsScreen() {
    val scope = rememberCoroutineScope()
    var asked by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<Meaning>?>(null) }
    val has = Tools.has("dict")
    LaunchedEffect(asked, has) { found = if (asked.isBlank() || !has) null else runCatching { meanings(Tools.ask("find", asked, 30) as JSONArray) }.getOrNull() }
    val card = { word: String, sentence: String -> wordCard(word, word, sentence) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = pagePadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        val row = Modifier.widthIn(max = 760.dp).fillMaxWidth()
        item("title") { Title(t("nav.words"), row.padding(bottom = 24.dp)) }
        item("field") { Writing("", t("words.search"), row.padding(bottom = 16.dp), line = true) { asked = it } }
        if (asked.isNotBlank()) {
            if (!has) item("get") { Box(row) { Button(t("dict.get"), icon = "download") { scope.launch { need("dict") } } } }
            found?.let { list ->
                if (list.isEmpty()) item("none") { Lead(t("dict.none"), row) }
                items(list) { m -> Row(row.press { card(m.word, "") }.heightIn(min = 60.dp).padding(vertical = 8.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) { WordLine(m.word, m.means.take(4).joinToString("; "), Modifier.weight(1f)); if (m.machine) Text(t("dict.machine"), Type.compact, palette.third) } }
            }
        } else {
            val all = Words.list
            val due = Words.due().size
            if (all.isNotEmpty()) item("due") {
                Column(row.padding(bottom = 24.dp), Arrangement.spacedBy(12.dp)) {
                    if (due > 0) {
                        Column(Modifier.fillMaxWidth().press { Nav.go(Route.Practise(PracticeMode.Scheduled)) }.heightIn(min = 104.dp).clip(RoundedCornerShape(26.dp)).background(palette.translit.fill).padding(20.dp), Arrangement.SpaceBetween) { Icon("again", palette.translit.ink); Spacer(Modifier.height(10.dp)); Text(t("words.due", "n" to due), Type.name.copy(fontSize = 22.sp, lineHeight = 31.sp), palette.translit.ink) }
                        Button(t("words.all"), icon = "again") { Nav.go(Route.Practise(PracticeMode.Cram)) }
                    } else {
                        Column(Modifier.fillMaxWidth().press { Nav.go(Route.Practise(PracticeMode.Cram)) }.heightIn(min = 104.dp).clip(RoundedCornerShape(26.dp)).background(palette.translit.fill).padding(20.dp), Arrangement.SpaceBetween) { Icon("again", palette.translit.ink); Spacer(Modifier.height(10.dp)); Text(t("words.all"), Type.name.copy(fontSize = 22.sp, lineHeight = 31.sp), palette.translit.ink) }
                    }
                }
            }
            item("mine") { Head(t("words.mine"), row.padding(bottom = 12.dp)) }
            if (all.isEmpty()) item("empty") { Lead(t("words.none"), row) }
            items(all, { it.word }) { w ->
                Row(row.animateItem(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton("speaker", t("reader.listen")) { scope.launch { sayIt(w.word) } }
                    WordLine(w.word, w.means, Modifier.weight(1f).press { card(w.word, w.sentence) }.heightIn(min = 60.dp).padding(12.dp, 8.dp))
                    IconButton("trash", t("word.remove"), tint = palette.second) { Words.remove(w.word) }
                }
            }
        }
    }
}
@Composable private fun WordLine(word: String, under: String, modifier: Modifier) = Column(modifier, Arrangement.Center) { Text(word, Type.name.copy(fontSize = 19.sp, lineHeight = 28.sp)); Text(under, Type.small, palette.second, lines = 2) }

private data class PracticeCard(val word: Word, val slot: Int)

@Composable
fun PractiseScreen(mode: PracticeMode = PracticeMode.Scheduled) {
    val scope = rememberCoroutineScope()
    val isCram = mode == PracticeMode.Cram
    val initial = remember(mode) { if (isCram) Words.cram() else Words.due() }
    val queue = remember(mode) { mutableStateListOf<PracticeCard>().apply { initial.forEachIndexed { i, w -> add(PracticeCard(w, i)) } } }
    val repeats = remember(mode) { IntArray(initial.size) }
    var at by remember(mode) { mutableIntStateOf(0) }
    val answers = remember(mode) { mutableStateListOf<Color?>().apply { repeat(initial.size) { add(null) } } }
    val leave = { Nav.go(Route.Words) }
    Column(Modifier.fillMaxSize()) {
        val activeSlot = queue.getOrNull(at)?.slot ?: -1
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = gutter() - 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { IconButton("close", t("close"), onClick = leave); Box(Modifier.padding(end = 10.dp)) { Dots(initial.size, activeSlot, answers) } }
        AnimatedContent(at, Modifier.weight(1f).fillMaxWidth(), transitionSpec = { ContentTransform(fadeIn(open(350)) + slideInHorizontally(open(350)) { it / 10 }, fadeOut(tween(100))) }) { n ->
            Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(gutter(), 24.dp), Alignment.Center) {
                Column(Modifier.widthIn(max = 640.dp).fillMaxWidth(), Arrangement.spacedBy(24.dp)) {
                    val item = queue.getOrNull(n)
                    if (item == null) { Title(t(if (isCram) "words.over.all" else "words.over")); Button(t("done"), look = Look.gold, onClick = leave) }
                    else {
                        val w = item.word
                        var shown by remember { mutableStateOf(false) }
                        Row(horizontalArrangement = Arrangement.spacedBy(18.dp), verticalAlignment = Alignment.CenterVertically) { Text(w.word, Type.title.copy(fontSize = if (wide()) 68.sp else 48.sp, lineHeight = if (wide()) 84.sp else 62.sp), modifier = Modifier.weight(1f, false)); IconButton("speaker", t("reader.listen"), size = 56.dp, look = Look.plain) { scope.launch { sayIt(w.word) } } }
                        if (!shown) Button(t("words.show"), look = Look.gold) { shown = true }
                        else {
                            val answer = { right: Boolean ->
                                if (at == n) {
                                    Words.answer(w.word, right, isCram)
                                    answers[item.slot] = if (right) HomeGreen else SchoolAmber
                                    if (!right && repeats[item.slot] < 2) { repeats[item.slot]++; queue += item }
                                    at++
                                }
                            }
                            Text(w.means, Type.body.copy(fontSize = 22.sp, lineHeight = 33.sp), modifier = Modifier.arrive(0))
                            if (w.sentence.isNotEmpty()) Lead(w.sentence, Modifier.arrive(1))
                            Row(Modifier.arrive(2), Arrangement.spacedBy(10.dp)) { Button(t("words.no")) { answer(false) }; Button(t("words.yes"), look = Look.gold) { answer(true) } }
                        }
                    }
                }
            }
        }
    }
}
