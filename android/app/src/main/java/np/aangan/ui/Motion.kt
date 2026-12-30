package np.aangan.ui

import android.content.Context
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.AnimationVector
import androidx.compose.animation.core.InfiniteRepeatableSpec
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridItemScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp

/** True when the device has animations turned off (Settings.Global.ANIMATOR_DURATION_SCALE == 0f). */
val LocalReducedMotion = compositionLocalOf { false }

/** Centralized reduced-motion observation and helpers, compatible with Android 5 (minSdk 21). */
object AanganMotion {
    fun readReducedMotion(context: Context): Boolean =
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

    @Composable
    fun rememberReducedMotion(): Boolean {
        val context = LocalContext.current
        var reduced by remember(context) { mutableStateOf(readReducedMotion(context)) }
        DisposableEffect(context) {
            val resolver = context.contentResolver
            val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
                override fun onChange(selfChange: Boolean) {
                    reduced = readReducedMotion(context)
                }
            }
            val uri = Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE)
            if (uri != null) resolver.registerContentObserver(uri, false, observer)
            reduced = readReducedMotion(context)
            onDispose { resolver.unregisterContentObserver(observer) }
        }
        return reduced
    }
}

@Composable
fun motionDpAsState(
    targetValue: Dp,
    animationSpec: AnimationSpec<Dp> = spring(),
    label: String = "motionDpAsState",
    finishedListener: ((Dp) -> Unit)? = null,
): State<Dp> =
    if (LocalReducedMotion.current) rememberUpdatedState(targetValue)
    else animateDpAsState(targetValue, animationSpec, label, finishedListener)

@Composable
fun motionFloatAsState(
    targetValue: Float,
    animationSpec: AnimationSpec<Float> = spring(),
    visibilityThreshold: Float = 0.01f,
    label: String = "motionFloatAsState",
    finishedListener: ((Float) -> Unit)? = null,
): State<Float> =
    if (LocalReducedMotion.current) rememberUpdatedState(targetValue)
    else animateFloatAsState(targetValue, animationSpec, visibilityThreshold, label, finishedListener)

@Composable
fun motionColorAsState(
    targetValue: Color,
    animationSpec: AnimationSpec<Color> = spring(),
    label: String = "motionColorAsState",
    finishedListener: ((Color) -> Unit)? = null,
): State<Color> =
    if (LocalReducedMotion.current) rememberUpdatedState(targetValue)
    else animateColorAsState(targetValue, animationSpec, label, finishedListener)

@Composable
fun motionInfiniteFloat(
    initialValue: Float,
    targetValue: Float,
    animationSpec: InfiniteRepeatableSpec<Float>,
    restingValue: Float = initialValue,
    label: String = "motionInfiniteFloat",
): State<Float> {
    if (LocalReducedMotion.current) return rememberUpdatedState(restingValue)
    return rememberInfiniteTransition(label = label).animateFloat(
        initialValue = initialValue,
        targetValue = targetValue,
        animationSpec = animationSpec,
        label = label,
    )
}

@Composable
fun MotionVisibility(
    visible: Boolean,
    modifier: Modifier = Modifier,
    enter: EnterTransition = fadeIn(),
    exit: ExitTransition = fadeOut(),
    label: String = "MotionVisibility",
    content: @Composable () -> Unit,
) {
    if (LocalReducedMotion.current) {
        if (visible) {
            if (modifier == Modifier) content() else Box(modifier) { content() }
        }
    } else {
        AnimatedVisibility(visible, modifier, enter, exit, label) { content() }
    }
}

@Composable
fun <S> MotionContent(
    targetState: S,
    modifier: Modifier = Modifier,
    transitionSpec: AnimatedContentTransitionScope<S>.() -> ContentTransform,
    contentAlignment: Alignment = Alignment.TopStart,
    label: String = "MotionContent",
    contentKey: (targetState: S) -> Any? = { it },
    content: @Composable (targetState: S) -> Unit,
) {
    if (LocalReducedMotion.current) {
        Box(modifier, contentAlignment = contentAlignment) {
            key(contentKey(targetState)) { content(targetState) }
        }
    } else {
        AnimatedContent(
            targetState = targetState,
            modifier = modifier,
            transitionSpec = transitionSpec,
            contentAlignment = contentAlignment,
            label = label,
            contentKey = contentKey,
        ) { state -> content(state) }
    }
}

suspend fun <T, V : AnimationVector> Animatable<T, V>.snapOrAnimateTo(
    targetValue: T,
    reduced: Boolean,
    animationSpec: AnimationSpec<T> = spring(),
    block: (Animatable<T, V>.() -> Unit)? = null,
) {
    if (reduced) {
        snapTo(targetValue)
        block?.invoke(this)
    } else {
        animateTo(targetValue, animationSpec, block = block)
    }
}

suspend fun LazyListState.motionScrollToItem(
    index: Int,
    reduced: Boolean,
    scrollOffset: Int = 0,
) {
    if (reduced) scrollToItem(index, scrollOffset)
    else animateScrollToItem(index, scrollOffset)
}

@Composable
fun LazyItemScope.calmAnimateItem(modifier: Modifier = Modifier): Modifier =
    if (LocalReducedMotion.current) modifier else modifier.animateItem()

@Composable
fun LazyGridItemScope.calmAnimateItem(modifier: Modifier = Modifier): Modifier =
    if (LocalReducedMotion.current) modifier else modifier.animateItem()
