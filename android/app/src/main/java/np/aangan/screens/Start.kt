package np.aangan.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.State
import np.aangan.core.t
import np.aangan.ui.*

/** The first start, on one screen: the yard that gives the app its name, what it does, the language, and in. Nothing is asked for or downloaded here; that waits until it is needed. */
@Composable
fun StartScreen() {
    val space = LocalSpace.current
    if (space.width > space.height && space.width >= 560) Row(Modifier.fillMaxSize().padding(16.dp), Arrangement.spacedBy(16.dp)) {
        Yard(Modifier.weight(1.15f).fillMaxHeight(), false)
        Box(Modifier.weight(1f).fillMaxHeight(), Alignment.Center) { Welcome(titled = true, modifier = Modifier.verticalScroll(rememberScrollState()).padding(horizontal = gutter(), vertical = 8.dp).widthIn(max = 400.dp)) }
    } else Column(Modifier.fillMaxSize().padding(10.dp, 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Yard(Modifier.weight(1f).fillMaxWidth(), true)
        Welcome(Modifier.widthIn(max = 460.dp).padding(start = 10.dp, end = 10.dp, top = if (space.height < 640) 14.dp else 20.dp, bottom = 10.dp))
    }
}

/** The picture comes up from the ground, and then the sun of the logo rises. */
@Composable
private fun Yard(modifier: Modifier, titled: Boolean) {
    val reduced = LocalReducedMotion.current
    val come = remember { Animatable(if (reduced) 1f else 0f) }
    val sun = remember { Animatable(if (reduced) 1f else 0f) }
    LaunchedEffect(reduced) { come.snapOrAnimateTo(1f, reduced, tween(900, easing = Ease)) }
    LaunchedEffect(reduced) { if (!reduced) delay(450); sun.snapOrAnimateTo(1f, reduced, tween(900, easing = Ease)) }
    BoxWithConstraints(modifier.clip(RoundedCornerShape(28.dp)).background(palette.blue.fill)) {
        val tall = maxHeight > 520.dp
        val wide = minOf(maxWidth, (maxHeight - if (titled) 92.dp else 40.dp) * (720 / 688f))
        Plate("yard-tall", wide, Modifier.align(Alignment.BottomCenter).graphicsLayer { val v = come.value; alpha = v; translationY = (1 - v) * 56.dp.toPx() })
        Column(Modifier.padding(18.dp, 16.dp).fillMaxWidth(), Arrangement.spacedBy(if (tall) 22.dp else 8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp), verticalAlignment = Alignment.CenterVertically) { Logo(32.dp, rise = { sun.value }); Text(t("app"), Type.name.copy(fontSize = 19.sp, lineHeight = 28.sp)) }
            if (titled) Balanced(t("hello.title"), Type.title.copy(fontSize = if (tall) 38.sp else 28.sp, lineHeight = if (tall) 50.sp else 38.sp), modifier = Modifier.widthIn(max = 420.dp).semantics { heading() }.arrive(3))
        }
    }
}

@Composable
private fun Welcome(modifier: Modifier, titled: Boolean = false) = Column(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
    if (titled) Balanced(t("hello.title"), Type.title.copy(fontSize = 29.sp, lineHeight = 39.sp), modifier = Modifier.arrive(3))
    Balanced(t("hello.text"), Type.body, palette.second, Modifier.arrive(5))
    Spacer(Modifier.height(if (LocalSpace.current.height < 640) 2.dp else 8.dp))
    Segments(listOf("en" to "English", "ne" to "नेपाली"), State.app, Modifier.fillMaxWidth().arrive(7), even = true, fill = palette.blue.deep, ink = palette.ink) { State.app = it }
    Button(t("hello.start"), Modifier.fillMaxWidth().heightIn(min = 52.dp).arrive(9), Look.gold) { State.ready = true; Nav.go(Route.Pages) }
}
