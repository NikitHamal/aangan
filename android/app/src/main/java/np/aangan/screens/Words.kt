package np.aangan.screens

import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONArray

/** Words: look one up, keep it, and meet it again when it is due. Every word that is kept is a plant, and grows when it is remembered. */
@Composable
fun WordsScreen() {
    val scope = rememberCoroutineScope()
    var asked by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<Meaning>?>(null) }
    val has = Tools.has("dict")
    LaunchedEffect(asked, has) { found = if (asked.isBlank() || !has) null else runCatching { meanings(Tools.ask("find", asked, 30) as JSONArray) }.getOrNull() }
    val card = { word: String, sentence: String -> wordCard(word, word, sentence) }
    val wide = wide()
    val inside = minOf(LocalSpace.current.width.dp - gutter() * 2 - if (wide) 96.dp else 0.dp, 940.dp)
    val across = maxOf(2, (inside / 172.dp).toInt())
    LazyColumn(Modifier.fillMaxSize(), contentPadding = pagePadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        val row = Modifier.widthIn(max = 940.dp).fillMaxWidth()
        item("title") { Title(t("nav.words"), row.padding(bottom = 18.dp)) }
        item("field") { Writing("", t("words.search"), row.padding(bottom = 14.dp), kind = Room.line) { asked = it } }
        if (asked.isNotBlank()) {
            if (!has) item("get") { Box(row) { Button(t("dict.get"), icon = "download") { scope.launch { need("dict") } } } }
            found?.let { list ->
                if (list.isEmpty()) item("none") { Lead(t("dict.none"), row.padding(horizontal = 6.dp)) }
                itemsIndexed(list) { i, m ->
                    val r = 20.dp; val shape = RoundedCornerShape(if (i == 0) r else 8.dp, if (i == 0) r else 8.dp, if (i == list.lastIndex) r else 8.dp, if (i == list.lastIndex) r else 8.dp)
                    Column(row.padding(bottom = 4.dp).press { card(m.word, "") }.clip(shape).background(palette.surface).heightIn(min = 64.dp).padding(18.dp, 11.dp), Arrangement.Center) { Text(m.word, Type.name.copy(fontSize = 16.sp, lineHeight = 25.sp)); Text(m.means.take(4).joinToString("; ").ifEmpty { if (m.machine) t("dict.machine") else "" }, Type.compact, palette.second, lines = 2) }
                }
            }
        } else {
            val due = Words.due().size
            if (due > 0) item("due") {
                val name = t("words.due", "n" to due)
                Row(row.padding(bottom = 4.dp).press { Nav.go(Route.Practise) }.semantics { contentDescription = name }.fold(palette.leaf, 26.dp, 26.dp).heightIn(min = 128.dp).padding(start = 18.dp, end = 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    Column(Modifier.padding(vertical = 16.dp).widthIn(min = 92.dp), Arrangement.spacedBy(12.dp)) { Text(t("words.practise", "n" to due), Type.lead.copy(fontSize = 19.sp, lineHeight = 26.sp), lines = 1); Disc("play") }
                    Box(Modifier.weight(1f), Alignment.CenterEnd) { Plate("growing-" + State.app, minOf(inside * .56f, 330.dp)) }
                }
            }
            item("mine") { Head(t("words.mine"), row.padding(top = 22.dp, bottom = 12.dp)) }
            if (Words.list.isEmpty()) item("empty") { Column(row.clip(RoundedCornerShape(26.dp)).background(palette.leaf.fill).padding(24.dp, 18.dp, 24.dp, 24.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) { Plate("t-dict-s", 176.dp); Balanced(t("words.none"), Type.body.copy(textAlign = TextAlign.Center)) } }
            items(Words.list.chunked(across), { it[0].word }) { group -> Row(row.padding(bottom = 8.dp).height(IntrinsicSize.Min), Arrangement.spacedBy(8.dp)) {
                for (w in group) Pot(w, Modifier.weight(1f)) { card(w.word, w.sentence) }
                repeat(across - group.size) { Spacer(Modifier.weight(1f)) }
            } }
        }
    }
}

@Composable
private fun Pot(w: Word, modifier: Modifier, onClick: () -> Unit) = Column(modifier.fillMaxHeight().press(onClick = onClick).clip(RoundedCornerShape(20.dp)).background(palette.surface).padding(16.dp, 14.dp)) {
    Sprout(w.step, Modifier.align(Alignment.End))
    Text(w.word, Type.name.copy(fontSize = 17.sp, lineHeight = 27.sp), lines = 1)
    Text(w.means, Type.compact, palette.second, lines = 2)
}

@Composable
fun PractiseScreen() {
    val scope = rememberCoroutineScope()
    val round = remember { Words.due() }
    var at by remember { mutableIntStateOf(0) }
    val answers = remember { mutableStateListOf<Color>() }
    val leave = { Nav.go(Route.Words) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = gutter() - 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) { IconButton("close", t("close"), onClick = leave); Box(Modifier.padding(end = 10.dp)) { Dots(round.size, at, answers) } }
        MotionContent(at, Modifier.weight(1f).fillMaxWidth(), transitionSpec = { ContentTransform(fadeIn(open(350)) + slideInHorizontally(open(350)) { it / 10 }, fadeOut(tween(100))) }) { n ->
            BoxWithConstraints(Modifier.fillMaxSize()) { Box(Modifier.fillMaxWidth().heightIn(min = maxHeight).verticalScroll(rememberScrollState()).padding(gutter(), 16.dp).padding(bottom = 24.dp), Alignment.Center) {
                val w = round.getOrNull(n)
                val deep = palette.leaf.deep; val pale = palette.surface2
                // The cards that are left lie under this one
                Column(Modifier.widthIn(max = 480.dp).fillMaxWidth().then(if (w == null) Modifier else Modifier.drawBehind {
                    val r = androidx.compose.ui.geometry.CornerRadius(26.dp.toPx())
                    for ((step, colour) in listOf(2 to pale, 1 to deep)) { val x = step * 6.dp.toPx(); drawRoundRect(colour, Offset(x, x * 2), Size(size.width - 2 * x, size.height - x * .4f), r) }
                }).clip(RoundedCornerShape(26.dp)).background(palette.leaf.fill).heightIn(min = 300.dp).padding(24.dp), Arrangement.spacedBy(18.dp, Alignment.CenterVertically), if (w == null) Alignment.CenterHorizontally else Alignment.Start) {
                    if (w == null) { Plate("growing-" + State.app, 230.dp); Balanced(t("words.over"), Type.title.copy(textAlign = TextAlign.Center)); Button(t("done"), look = Look.gold, onClick = leave) }
                    else {
                        var shown by remember { mutableStateOf(false) }
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) { Text(w.word, Type.title.copy(fontSize = 38.sp, lineHeight = 54.sp), modifier = Modifier.weight(1f, false)); IconButton("speaker", t("reader.listen"), Modifier.clip(CircleShape).background(palette.ground), size = 48.dp) { scope.launch { sayIt(w.word) } } }
                        if (!shown) Button(t("words.show"), look = Look.gold) { shown = true }
                        else {
                            val answer = { right: Boolean -> if (at == n) { Words.answer(w.word, right); answers += if (right) HomeGreen else SchoolAmber; at++ } }
                            Balanced(w.means, Type.body.copy(fontSize = 17.sp, lineHeight = 26.sp), modifier = Modifier.arrive(0))
                            if (w.sentence.isNotEmpty()) Lead(w.sentence, Modifier.arrive(1))
                            Row(Modifier.arrive(2), Arrangement.spacedBy(8.dp)) { Button(t("words.no"), look = Look.bare) { answer(false) }; Button(t("words.yes"), look = Look.gold) { answer(true) } }
                        }
                    }
                }
            } }
        }
    }
}
