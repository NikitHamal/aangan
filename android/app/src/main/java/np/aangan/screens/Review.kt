package np.aangan.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import np.aangan.Ask
import np.aangan.Nav
import np.aangan.Route
import np.aangan.core.*
import np.aangan.ui.*
import kotlin.math.hypot

/**
 * Opens the pre-save review sheet for a list of pending scans or imported photos.
 * Supports 4-corner crop dragging, 90-degree clockwise rotation, page reorder, retake, and confirmed delete.
 */
fun openReviewSheet(
    items: SnapshotStateList<PendingPage>,
    startIndex: Int,
    isImport: Boolean,
    onRetake: (slot: Int, close: () -> Unit) -> Unit,
    onDone: (close: () -> Unit) -> Unit,
) {
    Overlay.show(t("scan.review")) { close ->
        val scope = rememberCoroutineScope()
        var at by remember { mutableIntStateOf(startIndex.coerceIn(0, maxOf(0, items.lastIndex))) }
        var confirmDelete by remember { mutableStateOf(false) }
        var busy by remember { mutableStateOf(false) }
        if (items.isEmpty()) {
            LaunchedEffect(Unit) { close() }
            return@show
        }
        val safeAt = at.coerceIn(0, items.lastIndex)
        if (safeAt != at) at = safeAt
        val item = items[safeAt]
        var quad by remember(safeAt, item) { mutableStateOf(item.quad.copyOf()) }
        var turns by remember(safeAt, item) { mutableIntStateOf(item.turns) }
        var dirty by remember(safeAt, item) { mutableStateOf(item.dirty) }

        fun writeBack() {
            if (safeAt in items.indices) {
                items[safeAt] = PendingPage(item.raw, item.rawW, item.rawH, quad.copyOf(), turns, dirty, item.shot, item.thumb)
            }
        }

        // Decode only the currently-reviewed page's bounded pre-flatten bitmap, and recycle it immediately when done
        var previewBitmap by remember(safeAt, item.raw, turns) { mutableStateOf<Bitmap?>(null) }
        LaunchedEffect(safeAt, item.raw, turns) {
            val bmp = withContext(Dispatchers.Default) {
                val decoded = BitmapFactory.decodeByteArray(item.raw, 0, item.raw.size) ?: return@withContext null
                val oriented = Bring.rotateBitmap(decoded, turns)
                if (oriented !== decoded) decoded.recycle()
                oriented
            }
            previewBitmap = bmp
        }
        DisposableEffect(previewBitmap) {
            val current = previewBitmap
            onDispose { current?.recycle() }
        }

        val ow = if (turns % 2 == 1) item.rawH else item.rawW
        val oh = if (turns % 2 == 1) item.rawW else item.rawH
        val ratio = maxOf(1, ow).toFloat() / maxOf(1, oh).toFloat()

        if (items.size > 1) {
            Row(Modifier.fillMaxWidth(), Arrangement.Center, Alignment.CenterVertically) {
                IconButton("back", t("page.before"), tint = if (safeAt == 0) palette.surface3 else palette.ink) {
                    if (safeAt > 0 && !busy) { writeBack(); confirmDelete = false; at = safeAt - 1 }
                }
                Text(t("page.of", "n" to safeAt + 1, "total" to items.size), Type.small, palette.third, Modifier.padding(horizontal = 8.dp))
                IconButton("next", t("page.after"), tint = if (safeAt == items.lastIndex) palette.surface3 else palette.ink) {
                    if (safeAt < items.lastIndex && !busy) { writeBack(); confirmDelete = false; at = safeAt + 1 }
                }
            }
        }

        val maxStageHeight = (LocalSpace.current.height * .36f).coerceIn(180f, 340f).dp
        BoxWithConstraints(
            Modifier.fillMaxWidth().height(maxStageHeight).clip(RoundedCornerShape(18.dp)).background(palette.surface).padding(22.dp),
            Alignment.Center,
        ) {
            val imgW = minOf(maxWidth, maxHeight * ratio)
            val imgH = imgW / ratio
            var activeCorner by remember { mutableIntStateOf(-1) }
            Box(
                Modifier.size(imgW, imgH).pointerInput(safeAt, item.raw, turns) {
                    detectDragGestures(
                        onDragStart = { start ->
                            val hitRadius = 28.dp.toPx()
                            var best = -1
                            var bestD = hitRadius
                            for (i in 0..3) {
                                val hx = quad[i * 2] * size.width
                                val hy = quad[i * 2 + 1] * size.height
                                val d = hypot(start.x - hx, start.y - hy)
                                if (d <= bestD) { bestD = d; best = i }
                            }
                            activeCorner = best
                        },
                        onDragEnd = { activeCorner = -1 },
                        onDragCancel = { activeCorner = -1 },
                        onDrag = { change, _ ->
                            val c = activeCorner
                            if (c in 0..3) {
                                change.consume()
                                val next = quad.copyOf()
                                next[c * 2] = (change.position.x / maxOf(1, size.width)).coerceIn(0f, 1f)
                                next[c * 2 + 1] = (change.position.y / maxOf(1, size.height)).coerceIn(0f, 1f)
                                quad = next
                                dirty = true
                            }
                        },
                    )
                }.semantics { contentDescription = t("scan.review.page", "n" to safeAt + 1) },
            ) {
                previewBitmap?.let { bmp ->
                    Image(bmp.asImageBitmap(), null, Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp)), contentScale = ContentScale.FillBounds)
                }
                val ground = palette.ground
                Canvas(Modifier.fillMaxSize()) {
                    val path = Path().apply {
                        moveTo(quad[0] * size.width, quad[1] * size.height)
                        for (i in 1..3) lineTo(quad[i * 2] * size.width, quad[i * 2 + 1] * size.height)
                        close()
                    }
                    drawPath(path, SchoolAmber, alpha = .14f)
                    drawPath(path, SchoolAmber, style = Stroke(2.5.dp.toPx(), join = StrokeJoin.Round))
                    val r = 9.dp.toPx()
                    for (i in 0..3) {
                        val pt = Offset(quad[i * 2] * size.width, quad[i * 2 + 1] * size.height)
                        drawCircle(ground, r, pt)
                        drawCircle(Gold, r, pt, style = Stroke(3.dp.toPx()))
                    }
                }
            }
        }

        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(t("scan.rotate"), icon = "again", enabled = !busy) {
                turns = (turns + 1) % 4
                quad = Bring.rotateQuad(quad, 1)
                dirty = true
                confirmDelete = false
            }
            if (items.size > 1) {
                Button(t("scan.earlier"), icon = "back", enabled = !busy && safeAt > 0) {
                    writeBack()
                    val moving = items[safeAt]
                    items[safeAt] = items[safeAt - 1]
                    items[safeAt - 1] = moving
                    at = safeAt - 1
                    confirmDelete = false
                }
                Button(t("scan.later"), icon = "next", enabled = !busy && safeAt < items.lastIndex) {
                    writeBack()
                    val moving = items[safeAt]
                    items[safeAt] = items[safeAt + 1]
                    items[safeAt + 1] = moving
                    at = safeAt + 1
                    confirmDelete = false
                }
            }
            Button(t("scan.retake"), icon = "camera", enabled = !busy) {
                writeBack()
                confirmDelete = false
                onRetake(safeAt, close)
            }
            Button(t("delete"), look = Look.quiet, icon = "trash", enabled = !busy) {
                confirmDelete = true
            }
        }

        if (confirmDelete) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(palette.surface).padding(14.dp), Arrangement.spacedBy(10.dp)) {
                Lead(t("scan.delete.ask", "n" to safeAt + 1))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(t("delete"), look = Look.danger) {
                        items.removeAt(safeAt)
                        confirmDelete = false
                        if (items.isEmpty()) close() else at = safeAt.coerceAtMost(items.lastIndex)
                    }
                    Button(t("cancel")) { confirmDelete = false }
                }
            }
        }

        Row(Modifier.fillMaxWidth(), Arrangement.End) {
            Button(if (isImport) t("scan.done", "n" to items.size) else t("done"), look = Look.gold, enabled = !busy) {
                busy = true
                writeBack()
                scope.launch {
                    try {
                        withContext(Dispatchers.Default) {
                            for (i in items.indices) if (items[i].dirty) items[i] = Bring.reflatten(items[i])
                        }
                        onDone(close)
                    } catch (e: CancellationException) { throw e } catch (_: Throwable) {
                        Overlay.say(t("bring.bad"))
                    } finally { busy = false }
                }
            }
        }
    }
}

/** Routes imported photo URIs through the pre-save review sheet before committing a document. */
fun openImportReview(context: Context, scope: CoroutineScope, uris: List<Uri>) {
    scope.launch {
        val prepared = try {
            Bring.prepareFiles(context, uris)
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            Overlay.say(t("bring." + ((e as? BringError)?.kind ?: "bad")))
            return@launch
        }
        if (prepared.isEmpty()) return@launch
        val pending = mutableStateListOf<PendingPage>().apply { addAll(prepared) }
        openReviewSheet(
            items = pending,
            startIndex = 0,
            isImport = true,
            onRetake = { slot, _ ->
                scope.launch {
                    val uri = Ask.picture() ?: return@launch
                    try {
                        val fresh = Bring.prepareFiles(context, listOf(uri)).firstOrNull()
                        if (fresh != null && slot in pending.indices) pending[slot] = fresh
                    } catch (e: CancellationException) { throw e } catch (_: Exception) { Overlay.say(t("bring.bad")) }
                }
            },
            onDone = { close ->
                scope.launch {
                    try {
                        val doc = Bring.shots(pending.map { it.shot })
                        close()
                        Nav.go(Route.Read(doc.id))
                    } catch (e: CancellationException) { throw e } catch (_: Exception) { Overlay.say(t("bring.bad")) }
                }
            },
        )
    }
}
