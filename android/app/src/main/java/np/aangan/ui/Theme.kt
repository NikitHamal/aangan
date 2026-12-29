package np.aangan.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import np.aangan.R
import np.aangan.core.State

/** The values of web/css/tokens.css. docs/design.md explains them. */
@Immutable
class Tone(val fill: Color, val ink: Color, val tide: Color)

@Immutable
class Palette(
    val dark: Boolean, val ground: Color, val surface: Color, val surface2: Color, val surface3: Color, val ink: Color, val second: Color, val third: Color, val line: Color,
    val accent: Color, val scrim: Color, val wall: Color, val translit: Tone, val voice: Tone, val recognition: Tone, val indigo: Tone,
)

private val Light = Palette(
    false, Color.White, Color(0xFFF6F6F8), Color(0xFFEDEDF1), Color(0xFFDEDFE5), Color(0xFF16120E), Color(0xFF484951), Color(0xFF676873), Color(0xFFDEDFE5), Color(0xFFC4391D), Color(0x6B16120E), Color.White,
    Tone(Color(0xFFE4F0E3), Color(0xFF2C6741), Color(0xFFBFDFC1)), Tone(Color(0xFFFBE5E6), Color(0xFFA3384E), Color(0xFFF5C3D0)), Tone(Color(0xFFFCF0D5), Color(0xFF9A5E08), Color(0xFFF7DC9C)), Tone(Color(0xFFDDE5F8), Color(0xFF1C3276), Color(0xFFC3D1F3)),
)
private val Night = Palette(
    true, Color(0xFF0B0C10), Color(0xFF17181E), Color(0xFF212229), Color(0xFF30323B), Color(0xFFF4EFE7), Color(0xFFC6C7CD), Color(0xFFA6A8B4), Color(0xFF32343E), Color(0xFFF07454), Color(0x99000000), Color(0xFFFBF8F3),
    Tone(Color(0xFF162419), Color(0xFF9AD2A8), Color(0xFF234A30)), Tone(Color(0xFF2D1A20), Color(0xFFF3A8B8), Color(0xFF56273A)), Tone(Color(0xFF2C2311), Color(0xFFF1C267), Color(0xFF4F3B14)), Tone(Color(0xFF1E2C4E), Color(0xFFB4CBFF), Color(0xFF2B4070)),
)
val Action = Color(0xFF171411)
val Gold = Color(0xFFC08B33)
/** Over print that is being read. Old devices draw blended colours wrongly, so it is only see-through. */
val Lit = Color(0x4DE6A52E)
val HomeGreen = Color(0xFF4FA96A)
val SchoolAmber = Color(0xFFE6A52E)

val LocalPalette = staticCompositionLocalOf { Light }
val palette: Palette @Composable get() = LocalPalette.current

val Sans = FontFamily(Font(R.font.aangan_light, FontWeight.Light), Font(R.font.aangan_regular, FontWeight.Normal), Font(R.font.aangan_medium, FontWeight.Medium))

val Ease = CubicBezierEasing(.2f, .8f, .2f, 1f)
fun <T> open(ms: Int = 450) = tween<T>(ms, easing = Ease)

object Type {
    private fun style(size: Double, line: Double, weight: FontWeight = FontWeight.Normal, track: Double = -.01) =
        TextStyle(fontFamily = Sans, fontSize = size.sp, lineHeight = (size * line).sp, fontWeight = weight, letterSpacing = track.em, lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None))
    val title = style(34.0, 1.25, FontWeight.Light, -.03)
    val wideTitle = style(46.0, 1.22, FontWeight.Light, -.035)
    val head = style(26.0, 1.28, FontWeight.Light, -.025)
    val asked = style(24.0, 1.45, FontWeight.Light)
    val body = style(17.0, 1.55)
    val name = style(17.0, 1.4, FontWeight.Medium)
    val small = style(15.0, 1.45)
    val label = style(15.0, 1.4, FontWeight.Medium)
    val compact = style(13.0, 1.5)
}

@Composable
fun AanganTheme(content: @Composable () -> Unit) {
    val dark = State.theme == "dark" || State.theme == "auto" && isSystemInDarkTheme()
    val reduced = AanganMotion.rememberReducedMotion()
    CompositionLocalProvider(LocalPalette provides if (dark) Night else Light, LocalReducedMotion provides reduced, content = content)
}
