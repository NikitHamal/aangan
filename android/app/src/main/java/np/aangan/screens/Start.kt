package np.aangan.screens

import android.content.Context
import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import org.json.JSONObject

private fun sample(context: Context) = JSONObject(context.assets.open("sample.json").use { it.reader().readText() })
private suspend fun openSample(context: Context) {
    val o = sample(context)
    val doc = Docs.list.find { it.sample } ?: Docs.add(o.getString("title"), "scan", listOf(Page(o.getInt("w"), o.getInt("h"), true, o.getJSONArray("paras").objects().map(Docs::para))), pictures = listOf(context.assets.open("sample.jpg").use { it.readBytes() }), sample = true)
    State.ready = true
    Nav.go(Route.Pages); Nav.go(Route.Read(doc.id))
}

/** Getting started: one printed page, and what Aangan does with it. */
@Composable
fun StartScreen() {
    var at by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val missing = Tools.missingEssentials()
    BackHandler(at > 0) { at-- }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(gutter(), 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Text(t("app"), Type.head.copy(fontWeight = FontWeight.Medium))
            Segments(listOf("ne" to "नेपाली", "en" to "English"), State.app) { State.app = it }
        }
        Stage(at, Modifier.weight(1f).fillMaxWidth())
        AnimatedContent(at, Modifier.fillMaxWidth(), transitionSpec = { ContentTransform(fadeIn(tween(200, 120)), fadeOut(tween(120))) }) { step ->
            Column(Modifier.fillMaxWidth().padding(gutter(), 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Column(Modifier.widthIn(max = 840.dp).fillMaxWidth().heightIn(min = 144.dp), Arrangement.spacedBy(18.dp)) {
                    val name = listOf("hello", "two", "three", "four")[step]
                    Title(t("$name.title"), Modifier.arrive(0))
                    when (step) {
                        0, 1 -> Lead(t("$name.text"), Modifier.arrive(2))
                        2 -> if (missing.isNotEmpty()) {
                            Lead(t("three.text", "tools" to missing.joinToString(", ") { t("tool.${it.id}") }, "size" to sizeText(missing.sumOf { it.size })), Modifier.arrive(2))
                            Button(t("three.get"), Modifier.arrive(4), Look.gold, icon = "download") {
                                for (tool in missing) Jobs.enqueueDownload(tool.id) { Overlay.say(errorOf(it)) }
                                at = 3
                            }
                        } else {
                            Lead(t("three.ready"), Modifier.arrive(2))
                        }
                        else -> Button(t("four.sample"), Modifier.arrive(2), Look.gold) { scope.launch { openSample(context) } }
                    }
                }
            }
        }
        val hasMissing = at == 2 && missing.isNotEmpty()
        Row(Modifier.fillMaxWidth().padding(gutter(), 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(if (LocalSpace.current.width < 360) .4f else 1f)) { if (at > 0) IconButton("back", t("back"), size = 52.dp) { at-- } }
            Dots(4, at)
            Box(Modifier.weight(1f), Alignment.CenterEnd) { Button(t(when { at == 0 -> "hello.start"; at == 3 -> "four.own"; hasMissing -> "three.skip"; else -> "next" }), Modifier.widthIn(min = 112.dp), if (at == 3 || hasMissing) Look.plain else Look.gold, side = if (LocalSpace.current.width < 360) 8.dp else 14.dp) { if (at < 3) at++ else { State.ready = true; Nav.go(Route.Pages) } } }
        }
    }
}

/** The page is read from top to bottom, its first lines are spoken, and then they stand beside their English. */
@Composable
private fun Stage(at: Int, modifier: Modifier) {
    val context = LocalContext.current
    val page = remember { sample(context) }
    val picture = remember { runCatching { context.assets.open("sample.jpg").use { BitmapFactory.decodeStream(it).asImageBitmap() } }.getOrNull() }
    val w = page.getInt("w").toFloat()
    val h = page.getInt("h").toFloat()
    val lines = remember { page.getJSONArray("lines").let { a -> List(a.length()) { i -> a.getJSONArray(i).let { b -> FloatArray(4) { b.getDouble(it).toFloat() } } } } }
    val low = LocalSpace.current.height < 640
    val first = remember { page.getJSONArray("paras").getJSONObject(1) }
    fun part(s: String, end: Char) = if (low) s.substringBefore(end) + end else s   // the first sentence is enough for a low screen
    val words = remember { part(first.getString("t"), '।').split(' ') }
    val beam = remember { Animatable(0f) }
    var said by remember { mutableIntStateOf(-1) }
    LaunchedEffect(at) {
        said = -1
        if (at != 0) { beam.snapTo(1f); return@LaunchedEffect }
        beam.snapTo(0f)
        launch { beam.animateTo(1f, tween(2200, easing = LinearEasing)) }
        delay(1200)
        for (i in words.indices) { said = i; delay(220) }
        said = -1
    }
    val wide = wide()
    BoxWithConstraints(modifier.padding(gutter(), 8.dp), Alignment.Center) {
        val tall = minOf(maxHeight, 560.dp)
        val paper = if (wide) tall * (w / h) else minOf(if (at >= 2) maxWidth * .7f else maxWidth * .42f, tall * (w / h))
        Row(horizontalArrangement = Arrangement.spacedBy(if (wide) 48.dp else 14.dp), verticalAlignment = Alignment.CenterVertically) {
            val red = palette.accent
            Box(Modifier.width(paper).aspectRatio(w / h).clip(RoundedCornerShape(14.dp)).background(Color.White).border(1.dp, palette.line, RoundedCornerShape(14.dp)).drawWithContent {
                drawContent()
                val k = size.width / w
                for (b in lines) { val part = ((beam.value * (h + 160) - b[1]) / 160f).coerceIn(0f, 1f); if (part > 0) drawRoundRect(Lit, Offset(b[0] * k, b[1] * k), Size(b[2] * k * part, b[3] * k), CornerRadius(4.dp.toPx())) }
                if (beam.value < 1f) drawRect(red, Offset(0f, beam.value * size.height), Size(size.width, 4.dp.toPx()))
            }) { picture?.let { Image(it, null, Modifier.fillMaxSize()) } }
            if (at < 2) Column(Modifier.widthIn(max = 416.dp).weight(1f, false).verticalScroll(rememberScrollState()), Arrangement.spacedBy(14.dp)) {
                val style = Type.body.copy(fontSize = if (wide) 23.sp else if (low) 14.sp else 16.sp, lineHeight = if (wide) 39.sp else if (low) 23.sp else 27.sp, color = palette.ink)
                val lit = palette.voice.tide
                BasicText(buildAnnotatedString { words.forEachIndexed { i, x -> if (i == said) withStyle(SpanStyle(background = lit)) { append(x) } else append(x); append(' ') } }, style = style)
                AnimatedVisibility(at == 1, enter = fadeIn(open(600)) + expandVertically(open(600)), exit = fadeOut(tween(100))) { Text(part(first.getString("en"), '.'), if (wide) Type.body else if (low) Type.compact else Type.small, palette.indigo.ink, Modifier.clip(RoundedCornerShape(20.dp)).background(palette.indigo.fill).padding(if (wide) 18.dp else 13.dp, if (wide) 16.dp else 11.dp)) }
            }
        }
    }
}
