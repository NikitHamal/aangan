package np.aangan.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*

object Dock { var high by mutableStateOf(0.dp); internal set }

/** Sends a question to Habre, in the call when there is one. */
fun askHabre(text: String) { if (Teacher.call != null) { Teacher.write(text); return }; Nav.go(Route.Teacher); Teacher.ask(text) }

/** What goes on while the reader is somewhere else: long work, and a call or an answer from Habre. */
@Composable
fun DockHost(modifier: Modifier, above: Dp) {
    val call = Teacher.call
    val talk = call != null && Nav.now != Route.Call || Teacher.answer != null && Nav.now != Route.Teacher && call == null
    val density = LocalDensity.current
    val jobs = if (Nav.now is Route.Scan) emptyList() else Jobs.list
    if (jobs.isEmpty() && !talk) { SideEffect { Dock.high = 0.dp }; return }
    Column(modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)).padding(bottom = above + 12.dp).padding(horizontal = gutter()).widthIn(max = 400.dp).fillMaxWidth().onSizeChanged { Dock.high = with(density) { it.height.toDp() } + 12.dp }, Arrangement.spacedBy(8.dp)) {
        for (j in jobs) key(j) { Arrive { JobRow(j) } }
        if (talk) Arrive { TalkRow(call) }
    }
}
@Composable
private fun Arrive(content: @Composable () -> Unit) { val here = remember { MutableTransitionState(false).apply { targetState = true } }; AnimatedVisibility(here, enter = fadeIn(open(420)) + slideInVertically(open(420)) { it / 2 }) { content() } }

@Composable
private fun JobRow(j: Work) {
    val failed = j.state == Work.Is.failed
    val paused = j.state == Work.Is.paused
    val ink = palette.translit.ink
    val shape = RoundedCornerShape(22.dp)
    Row(Modifier.fillMaxWidth().clip(shape).background(palette.ground).border(1.dp, palette.line, shape).drawBehind { if (!failed) { val h = 4.dp.toPx(); drawRect(ink, Offset(0f, size.height - h), Size(size.width * j.part, h)) } }.heightIn(min = 60.dp).padding(start = 16.dp, end = 6.dp, top = 6.dp, bottom = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
        Icon(when (j.kind) { "read" -> "text"; "translate" -> "translate"; else -> "download" }, if (failed) palette.accent else palette.ink)
        Column(Modifier.weight(1f)) {
            Text(j.name(), Type.label, lines = 1)
            Text(when { failed -> j.reason.ifEmpty { t("job.stopped") }; paused -> t("job.paused"); j.state == Work.Is.waiting -> t("job.waiting"); j.kind == "download" -> t("downloading", "p" to (j.done * 100).toInt()); else -> t("job.${j.kind}") + " · " + t("job.of", "n" to minOf(j.total.toInt(), j.done.toInt() + 1), "total" to j.total.toInt()) }, Type.compact, if (failed) palette.accent else palette.second, lines = if (failed) 2 else 1)
        }
        if (failed) {
            IconButton("again", t("again")) { j.retry() }
            IconButton("close", t("close")) { j.dismiss() }
        } else {
            IconButton(if (paused) "play" else "pause", t(if (paused) "job.continue" else "job.pause")) { if (paused) j.resume() else j.pause() }
            IconButton("close", t("job.cancel")) { j.cancel() }
        }
    }
}

@Composable
private fun TalkRow(call: Teacher.Call?) {
    val shape = RoundedCornerShape(36.dp)
    val a = Teacher.answer
    val doing = call?.busy ?: if (a?.state == "working") a.doing else ""
    val said = call?.lines?.lastOrNull()?.takeIf { it.who == "teacher" }?.text ?: a?.reply?.text ?: ""
    val state = Teacher.mood
    Row(Modifier.fillMaxWidth().clip(shape).background(palette.ground).border(1.dp, palette.line, shape).padding(6.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
        Row(Modifier.weight(1f).press(label = t(if (call != null) "call.back" else "nav.teacher")) { if (call != null) Nav.go(Route.Call) else Nav.go(Route.Teacher) }, Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            Avatar(56.dp)
            Text(if (doing.isNotEmpty()) t("did.$doing") else if (said.isNotEmpty()) said.takeLast(110) else t("state." + when (state) { "happy" -> "speaking"; "idle" -> "listening"; else -> state }), Type.small.copy(lineHeight = 21.sp), modifier = Modifier.weight(1f), lines = 2)
        }
        if (call != null) {
            IconButton(if (call.muted) "mic-off" else "mic", t(if (call.muted) "call.unmute" else "call.mute"), if (call.muted) Modifier.clip(CircleShape).background(palette.voice.fill) else Modifier, tint = if (call.muted) palette.voice.ink else null) { Teacher.mute(!call.muted) }
            IconButton("phone-end", t("call.end"), Modifier.clip(CircleShape).background(palette.accent), tint = palette.ground) { Teacher.hangUp() }
        } else IconButton("stop", t("teacher.stop")) { a?.stop() }
    }
}
