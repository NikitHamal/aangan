package np.aangan

import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.IntentCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import np.aangan.core.*
import np.aangan.screens.*
import np.aangan.ui.*

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        State.load(this); Net.load(this); Icons.load(this)
        Tools.loadSaved(); Words.load()
        MainScope().launch { Docs.load() }
        Tools.warm("mind")
        // The pictures of the first screen are ready before it asks for them
        val dark = State.theme == "dark" || State.theme == "auto" && resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK == android.content.res.Configuration.UI_MODE_NIGHT_YES
        val px = resources.displayMetrics.let { minOf(it.widthPixels, it.heightPixels) }
        kotlin.concurrent.thread(priority = Thread.MAX_PRIORITY) { if (!State.ready) Plates.get("yard-tall", px, dark) else { Plates.get("b-scan", px * 6 / 10, dark); for (n in listOf("b-file", "b-link", "b-write", "c-water", "c-place", "c-parts")) Plates.get(n, px * 24 / 100, dark) } }
        Hand.load(this); Teacher.say = { Overlay.say(it) }
        MainScope().launch { Teacher.load(this@App) }
        Jobs.changed = { WorkService.follow(this) }
        Jobs.ended = { key, name -> if (seen == 0) WorkService.tell(this, t(key, "name" to name)) else Overlay.say(t(key, "name" to name)) }
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityStarted(a: android.app.Activity) { if (seen++ == 0) Teacher.hidden(false) }
            override fun onActivityStopped(a: android.app.Activity) { if (--seen == 0 && !a.isChangingConfigurations) Teacher.hidden(true) }
            override fun onActivityDestroyed(a: android.app.Activity) { if (a.isFinishing) Teacher.hangUp() }
            override fun onActivityCreated(a: android.app.Activity, saved: Bundle?) = Unit
            override fun onActivityResumed(a: android.app.Activity) = Unit
            override fun onActivityPaused(a: android.app.Activity) = Unit
            override fun onActivitySaveInstanceState(a: android.app.Activity, out: Bundle) = Unit
        })
    }
    private var seen = 0
    val shown get() = seen > 0
    override fun onTrimMemory(level: Int) { super.onTrimMemory(level); if (level >= TRIM_MEMORY_UI_HIDDEN) { Tools.rest(); Pictures.clear() } }
}

sealed class Route(val tab: String? = null) {
    data object Start : Route()
    data object Pages : Route("pages")
    data object Words : Route("words")
    data object Teacher : Route("teacher")
    data object Chat : Route()
    data object Call : Route()
    data object Settings : Route("settings")
    data class Read(val id: String, val page: Int? = null) : Route()
    data class Scan(val into: String? = null) : Route()
    data object Write : Route()
    data object Practise : Route()
}
val TABS get() = listOfNotNull(Route.Pages, Route.Words, if (Teacher.offered) Route.Teacher else null, Route.Settings)

/** Where the reader is. Tabs replace each other; everything else is laid on top and taken off again. */
object Nav {
    val stack = mutableStateListOf<Route>()
    val now get() = stack.last()
    fun go(r: Route) { Overlay.clear(); if (r.tab != null) { stack.clear(); if (r != Route.Pages) stack += Route.Pages; stack += r } else stack += r }
    fun swap(r: Route) { Overlay.clear(); stack[stack.lastIndex] = r }
    /** Takes what is on top away, down to a screen that is already below, or puts that screen in its place. */
    fun leave(to: Route) { Overlay.clear(); val at = stack.lastIndexOf(to); if (at >= 0) while (stack.lastIndex > at) stack.removeAt(stack.lastIndex) else go(to) }
    fun back() { if (stack.size > 1) stack.removeAt(stack.lastIndex) }
}

/** What only the system can answer: a permission, a file, a place to save. */
object Ask {
    private var answer: CompletableDeferred<Any?>? = null
    private var permission: ActivityResultLauncher<String>? = null
    private var files: ActivityResultLauncher<Array<String>>? = null
    private var places = emptyMap<String, ActivityResultLauncher<String>>()
    private lateinit var allowed: (String) -> Boolean
    fun join(a: ComponentActivity) {
        allowed = { Build.VERSION.SDK_INT < 23 || a.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
        permission = a.registerForActivityResult(ActivityResultContracts.RequestPermission()) { answer?.complete(it) }
        files = a.registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { answer?.complete(it) }
        places = listOf("text/plain", "image/png", "application/octet-stream").associateWith { kind -> a.registerForActivityResult(ActivityResultContracts.CreateDocument(kind)) { answer?.complete(it) } }
    }
    /** Whether the reader is choosing a file, a photo or a place just now. */
    var choosing = false; private set
    private suspend fun wait(start: () -> Unit): Any? { answer?.complete(null); val a = CompletableDeferred<Any?>(); answer = a; try { start() } catch (_: android.content.ActivityNotFoundException) { return null }; return a.await() }
    private suspend fun pick(vararg kinds: String): Any? { choosing = true; try { return wait { files?.launch(arrayOf(*kinds)) } } finally { choosing = false } }
    suspend fun allow(name: String) = allowed(name) || wait { permission?.launch(name) } == true
    @Suppress("UNCHECKED_CAST")
    suspend fun files(): List<Uri> = pick("application/pdf", "image/*", "text/plain", "text/markdown") as? List<Uri> ?: emptyList()
    /** Android 13 and later ask before an app may show notifications. */
    suspend fun notify() = Build.VERSION.SDK_INT < 33 || allow("android.permission.POST_NOTIFICATIONS")
    suspend fun picture(): Uri? = (pick("image/*") as? List<*>)?.firstOrNull() as? Uri
    suspend fun saveAs(name: String, kind: String) = wait { places[kind]?.launch(name) } as? Uri
}

class MainActivity : ComponentActivity() {
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        Ask.join(this)
        if (Nav.stack.isEmpty()) Nav.stack += if (State.ready) Route.Pages else Route.Start
        setContent {
            AanganTheme {
                val dark = palette.dark || Nav.now is Route.Scan
                LaunchedEffect(dark) {
                    val clear = android.graphics.Color.TRANSPARENT
                    val bars = if (dark) SystemBarStyle.dark(clear) else SystemBarStyle.light(clear, 0x66000000)
                    enableEdgeToEdge(bars, bars)
                }
                val awake = Nav.now is Route.Read || Nav.now is Route.Scan || Teacher.call != null
                LaunchedEffect(awake) { if (awake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
                Shell()
            }
        }
        if (saved == null) receive(intent)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); receive(intent) }

    /** Something shared from another app: a file, photos, a link from a browser, or selected text. */
    private fun receive(intent: Intent?) {
        val files = when (intent?.action) {
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            else -> emptyList()
        }.filter { Bring.allowed(this, it) }
        val text = (intent?.getCharSequenceExtra(Intent.EXTRA_TEXT) ?: if (Build.VERSION.SDK_INT >= 23) intent?.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT) else null)?.toString()?.trim().orEmpty()
        if (files.isEmpty() && text.isEmpty()) return
        State.ready = true
        if (Nav.now == Route.Start) Nav.go(Route.Pages)
        lifecycleScope.launch { opening { if (files.isNotEmpty()) Bring.files(this@MainActivity, files) else Regex("https?://\\S+").find(text).let { link -> if (link != null && text.length - link.value.length < 200) Bring.link(this@MainActivity, link.value) else Bring.text("", text) } } }
    }
}

/** True while a file, a photo or an article is being opened. */
var opens by mutableStateOf(false)
    private set
suspend fun opening(work: suspend () -> Doc?): Boolean {
    opens = true
    try { val doc = work() ?: return false; Nav.go(Route.Read(doc.id)); return true } catch (e: CancellationException) { throw e } catch (e: Exception) { Overlay.say(t("bring." + ((e as? BringError)?.kind ?: "bad"))); return false } finally { opens = false }
}

@Composable
fun Shell() = BoxWithConstraints(Modifier.fillMaxSize().background(palette.ground)) {
    CompositionLocalProvider(LocalSpace provides Size(maxWidth.value, maxHeight.value)) {
        val wide = wide()
        val tab = Nav.now.tab
        BackHandler(Overlay.sheet != null || Nav.stack.size > 1) { if (Overlay.sheet != null) Overlay.close() else Nav.back() }
        MotionContent(Nav.now, Modifier.fillMaxSize(), transitionSpec = {
            val rise = if (targetState.tab == null) 28 else 10
            ContentTransform(fadeIn(open(420)) + slideInVertically(open(420)) { (rise * density()).toInt() }, fadeOut(tween(120)), sizeTransform = SizeTransform(clip = false))
        }, contentKey = { it }) { route ->
            val sides = WindowInsets.safeDrawing
            Box(Modifier.fillMaxSize().padding(start = if (route.tab != null && wide) 96.dp else 0.dp).then(if (route is Route.Scan) Modifier else Modifier.windowInsetsPadding(if (route.tab == null) sides else sides.only(WindowInsetsSides.Horizontal)))) {
                when (route) {
                    Route.Start -> StartScreen(); Route.Pages -> PagesScreen(); Route.Words -> WordsScreen(); Route.Settings -> SettingsScreen()
                    is Route.Read -> ReadScreen(route.id, route.page); is Route.Scan -> ScanScreen(route.into); Route.Write -> WriteScreen(); Route.Practise -> PractiseScreen(); Route.Teacher -> TeacherScreen(); Route.Chat -> ChatScreen(); Route.Call -> CallScreen()
                }
            }
        }
        if (tab != null) {
            if (wide) Column(Modifier.fillMaxHeight().width(96.dp).background(palette.ground).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Start + WindowInsetsSides.Vertical)).padding(top = if (LocalSpace.current.height < 480) 16.dp else 28.dp).selectableGroup(), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) { Logo(36.dp, Modifier.padding(bottom = if (LocalSpace.current.height < 560) 6.dp else 40.dp)); for (r in TABS) Tab(r, tab) }
            else if (WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current) == 0) Row(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(palette.surface).pointerInput(Unit) { detectTapGestures {} }.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)).padding(8.dp, 10.dp).selectableGroup(), Arrangement.SpaceAround) { for (r in TABS) Tab(r, tab, Modifier.weight(1f)) }
        }
        DockHost(Modifier.align(Alignment.BottomEnd), if (tab != null) (if (wide) 0.dp else 64.dp) else 76.dp)
        OverlayHost((if (tab != null && !wide) 64.dp else 0.dp) + Dock.high + if (Nav.now == Route.Chat || Nav.now is Route.Read) 72.dp else 0.dp)
    }
}

private fun density() = android.content.res.Resources.getSystem().displayMetrics.density

/** On a phone a well-known sign stands alone, and its name is for screen readers. Beside the page there is room for the name. */
@Composable
private fun Tab(r: Route, now: String, modifier: Modifier = Modifier) {
    val on = r.tab == now
    val name = t("nav." + r.tab)
    val back by motionColorAsState(if (on) palette.ink else Color.Transparent, tween(160))
    val across by motionDpAsState(if (on) 64.dp else 48.dp, open(350))
    val bare = !wide() || LocalSpace.current.height < 480
    Column(modifier.selectable(on, remember { MutableInteractionSource() }, null, role = Role.Tab) { if (!on) Nav.go(r) }.then(if (bare) Modifier.semantics { contentDescription = name } else Modifier), Arrangement.spacedBy(3.dp), Alignment.CenterHorizontally) {
        Box(Modifier.size(across, if (bare) 44.dp else 38.dp).clip(CircleShape).background(back), Alignment.Center) { Icon(r.tab!!, if (on) palette.ground else palette.ink) }
        if (!bare) Text(name, if (on) Type.compact.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium) else Type.compact, if (on) palette.ink else palette.second, lines = 1)
    }
}
