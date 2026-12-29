package np.aangan

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.core.*
import np.aangan.screens.*
import np.aangan.ui.*
import java.io.File

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        State.load(this); Net.load(this); Icons.load(this)
        Books.loadSaved(); Tools.loadSaved()
    }
    override fun onTrimMemory(level: Int) { super.onTrimMemory(level); if (level >= TRIM_MEMORY_UI_HIDDEN) { Tools.rest(); Pictures.clear() } }
}

sealed class Route(val tab: String? = null) {
    data object Start : Route()
    data object Read : Route("read")
    data object Practise : Route("practise")
    data object Studio : Route("studio")
    data object Settings : Route("settings")
    data class Reader(val id: String) : Route()
    data class Quiz(val id: String, val end: Boolean = false) : Route()
    data object PickBook : Route()
    data object Photo : Route()
    data class Begin(val book: String, val lang: String? = null) : Route()
    data class Edit(val layer: String) : Route()
}
val TABS = listOf(Route.Read, Route.Practise, Route.Studio, Route.Settings)

/** Where the reader is. Tabs replace each other; everything else is laid on top and taken off again. */
object Nav {
    val stack = mutableStateListOf<Route>()
    val now get() = stack.last()
    fun go(r: Route) { if (r.tab != null) { stack.clear(); if (r != Route.Read) stack += Route.Read; stack += r } else stack += r }
    fun swap(r: Route) { stack[stack.lastIndex] = r }
    fun back() { if (stack.size > 1) stack.removeAt(stack.lastIndex) }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        if (Nav.stack.isEmpty()) Nav.stack += if (State.ready) Route.Read else Route.Start
        setContent {
            AanganTheme {
                val dark = palette.dark
                LaunchedEffect(dark) {
                    val clear = android.graphics.Color.TRANSPARENT
                    val bars = if (dark) SystemBarStyle.dark(clear) else SystemBarStyle.light(clear, 0x66000000)
                    enableEdgeToEdge(bars, bars)
                }
                val reading = Nav.now is Route.Reader
                LaunchedEffect(reading) { if (reading) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
                LaunchedEffect(State.server) { Books.refresh() }
                Shell()
            }
        }
        if (saved == null) receive(intent)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); receive(intent) }

    @Suppress("DEPRECATION")
    private fun receive(intent: Intent?) {
        val uri: Uri = when (intent?.action) { Intent.ACTION_VIEW -> intent.data; Intent.ACTION_SEND -> intent.getParcelableExtra(Intent.EXTRA_STREAM); else -> null } ?: return
        lifecycleScope.launch { openShared(this@MainActivity, uri) }
    }
}

suspend fun openShared(context: android.content.Context, uri: Uri) {
    try {
        val id = withContext(Dispatchers.IO) {
            val f = File(context.cacheDir, "shared.zip")
            context.contentResolver.openInputStream(uri)!!.use { i -> f.outputStream().use { i.copyTo(it) } }
            f
        }.let { f -> try { Books.openShared(f) } finally { f.delete() } }
        Overlay.say(t("studio.opened"))
        Books.book(id)?.let { runCatching { Books.get(it) } }
        if (State.ready) Nav.go(Route.Studio)
    } catch (_: Exception) { Overlay.say(t("studio.badfile")) }
}

@Composable
fun Shell() = BoxWithConstraints(Modifier.fillMaxSize().background(palette.ground)) {
    CompositionLocalProvider(LocalSpace provides Size(maxWidth.value, maxHeight.value)) {
        val wide = wide()
        val tab = Nav.now.tab
        BackHandler(Overlay.sheet != null || Nav.stack.size > 1) { if (Overlay.sheet != null) Overlay.close() else Nav.back() }
        AnimatedContent(Nav.now, Modifier.fillMaxSize(), transitionSpec = {
            val rise = if (targetState.tab == null) 28 else 10
            ContentTransform(fadeIn(open(420)) + slideInVertically(open(420)) { (rise * density()).toInt() }, fadeOut(tween(120)) + slideOutVertically(tween(120)) { 0 }, sizeTransform = SizeTransform(clip = false))
        }, contentKey = { it }) { route ->
            val sides = WindowInsets.safeDrawing
            Box(Modifier.fillMaxSize().padding(start = if (route.tab != null && wide) 104.dp else 0.dp).windowInsetsPadding(if (route is Route.Start || route.tab == null) sides else sides.only(WindowInsetsSides.Horizontal))) {
                when (route) {
                    Route.Start -> StartScreen(); Route.Read -> LibraryScreen(); Route.Practise -> PractisePick(); Route.Studio -> StudioHome(); Route.Settings -> SettingsScreen()
                    is Route.Reader -> ReaderScreen(route.id); is Route.Quiz -> QuizScreen(route.id, route.end)
                    Route.PickBook -> PickBook(); Route.Photo -> PhotoScreen(); is Route.Begin -> BeginLayer(route.book, route.lang); is Route.Edit -> EditLayer(route.layer)
                }
            }
        }
        if (tab != null) {
            if (wide) Column(Modifier.fillMaxHeight().width(104.dp).background(palette.ground).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Start + WindowInsetsSides.Vertical)).selectableGroup(), Arrangement.spacedBy(16.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { for (r in TABS) Tab(r, tab) }
            else Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(palette.ground)) {
                Box(Modifier.fillMaxWidth().height(1.dp).background(palette.line))
                Row(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)).padding(8.dp).selectableGroup(), Arrangement.SpaceAround) { for (r in TABS) Tab(r, tab, Modifier.weight(1f)) }
            }
        }
        OverlayHost(if (tab != null && !wide) 80.dp else 0.dp)
    }
}

private fun density() = android.content.res.Resources.getSystem().displayMetrics.density

@Composable
private fun Tab(r: Route, now: String, modifier: Modifier = Modifier) {
    val on = r.tab == now
    Column(modifier.selectable(on, remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null, role = Role.Tab) { if (!on) Nav.go(r) }, Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) {
        Chosen(on, palette.recognition, Modifier.size(64.dp, 36.dp)) { Icon(r.tab!!, it) }
        Text(t("nav." + r.tab), if (on) Type.compact.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium) else Type.compact, if (on) palette.ink else palette.second, lines = 1)
    }
}

@Composable
private fun Chosen(on: Boolean, tone: Tone, modifier: Modifier, content: @Composable (androidx.compose.ui.graphics.Color) -> Unit) {
    val corner by androidx.compose.animation.core.animateDpAsState(if (on) 18.dp else 10.dp, open(350))
    val back by androidx.compose.animation.animateColorAsState(if (on) tone.fill else palette.ground, tween(160))
    Box(modifier.clip(RoundedCornerShape(corner)).background(back), Alignment.Center) { content(if (on) tone.ink else palette.second) }
}
