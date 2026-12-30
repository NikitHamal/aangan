package np.aangan.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.aangan.*
import np.aangan.core.*
import np.aangan.ui.*

/** Dedicated full-screen note-taking and writing workspace with Roman-to-Nepali transliteration and voice dictation. */
@Composable
fun WriteScreen() {
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    val wordCount = remember(body) { body.trim().let { if (it.isEmpty()) 0 else it.split(Regex("\\s+")).size } }

    Column(Modifier.fillMaxSize().background(palette.ground)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            Arrangement.spacedBy(10.dp),
            Alignment.CenterVertically,
        ) {
            IconButton("back", t("back")) { Nav.back() }
            Text(t("bring.text"), Type.name, palette.ink, Modifier.weight(1f), lines = 1)
            Button(
                t("bring.read"),
                look = Look.gold,
                enabled = !opens && body.isNotBlank(),
            ) {
                if (body.isNotBlank()) scope.launch { opening { Bring.text(title.trim(), body) } }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.line))

        Column(
            Modifier.weight(1f).fillMaxWidth().widthIn(max = 768.dp).align(Alignment.CenterHorizontally).padding(horizontal = gutter(), vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Field(null, title, name = t("write.title"), hint = t("write.title")) { title = it }
            Writing("", t("write.placeholder"), Modifier.weight(1f), full = true) { body = it }
        }

        Box(Modifier.fillMaxWidth().height(1.dp).background(palette.line))
        Row(
            Modifier.fillMaxWidth().padding(horizontal = gutter(), vertical = 10.dp),
            Arrangement.SpaceBetween,
            Alignment.CenterVertically,
        ) {
            Text(t("write.hint"), Type.compact, palette.third, Modifier.weight(1f), lines = 1)
            Text(t("write.words", "n" to wordCount), Type.compact, palette.third, lines = 1)
        }
    }
}
