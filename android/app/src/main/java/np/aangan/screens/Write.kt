package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.aangan.*
import np.aangan.core.*
import np.aangan.ui.*

/** A sheet to write on, with Roman letters for Nepali and with the voice. */
@Composable
fun WriteScreen() {
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    val wordCount = remember(body) { body.trim().let { if (it.isEmpty()) 0 else it.split(Regex("\\s+")).size } }
    val side = gutter()
    Column(Modifier.fillMaxSize().imePadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.widthIn(max = 840.dp).fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = side - 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
            IconButton("back", t("back")) { Nav.back() }
            Text(t("bring.text"), Type.name, modifier = Modifier.weight(1f), lines = 1)
            Button(t("bring.read"), Modifier.padding(end = 10.dp), Look.gold, enabled = !opens && body.isNotBlank()) { if (body.isNotBlank()) scope.launch { opening { Bring.text(title.trim(), body) } } }
        }
        Column(Modifier.weight(1f).widthIn(max = 840.dp).fillMaxWidth().padding(start = side, end = side, bottom = 12.dp).clip(RoundedCornerShape(26.dp)).background(palette.leaf.fill).padding(16.dp, 14.dp, 16.dp, 8.dp), Arrangement.spacedBy(14.dp)) {
            val name = t("write.title")
            BasicTextField(title, { title = it.take(80) }, Modifier.fillMaxWidth().semantics { contentDescription = name }, textStyle = Type.lead.copy(color = palette.ink), singleLine = true, cursorBrush = SolidColor(palette.accent)) { inner ->
                val line = palette.leaf.deep
                Box(Modifier.drawBehind { drawRect(line, Offset(0f, size.height - 1.dp.toPx()), Size(size.width, 1.dp.toPx())) }.heightIn(min = 44.dp).padding(horizontal = 2.dp), Alignment.CenterStart) { if (title.isEmpty()) Text(name, Type.lead, palette.second, lines = 1); inner() }
            }
            Writing("", t("write.placeholder"), Modifier.weight(1f), Room.page, after = { Text(t("write.words", "n" to wordCount), Type.compact, palette.second, Modifier.padding(end = 4.dp), 1) }) { body = it }
        }
    }
}
