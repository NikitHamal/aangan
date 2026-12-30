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
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import np.aangan.R
import np.aangan.core.State

/** The values of web/css/tokens.css. docs/design.md explains them. */
@Immutable
class Tone(val fill: Color, val ink: Color, val tide: Color)

@Immutable
class Sheen(val fill: Color, val deep: Color)

@Immutable
class Palette(
    /** The grounds of the pictures: a pale fill, and a deeper one for the corner that is turned down. */
    val amber: Sheen, val rose: Sheen, val blue: Sheen, val leaf: Sheen, val pink: Sheen, val wood: Color, val wall1: Color, val book: Color, val sun: Color, val sheet: Color,
    val dark: Boolean, val ground: Color, val surface: Color, val surface2: Color, val surface3: Color, val ink: Color, val second: Color, val third: Color, val line: Color,
    val accent: Color, val scrim: Color, val wall: Color, val translit: Tone, val voice: Tone, val recognition: Tone, val indigo: Tone,
)

private val Light = Palette(
    Sheen(Color(0xFFFCF0D5), Color(0xFFF7DC9C)), Sheen(Color(0xFFFCE6E6), Color(0xFFF8C4C8)), Sheen(Color(0xFFE8EDFA), Color(0xFFC6D3F6)), Sheen(Color(0xFFE4F0E3), Color(0xFFBFDFC1)), Sheen(Color(0xFFFBE5EA), Color(0xFFF5C3D0)),
    Color(0xFFC98B4A), Color(0xFFD01F42), Color(0xFF1F3C9F), Color(0xFFE4993A), Color.White,
    false, Color.White, Color(0xFFF6F6F8), Color(0xFFEDEDF1), Color(0xFFDEDFE5), Color(0xFF16120E), Color(0xFF484951), Color(0xFF676873), Color(0xFFDEDFE5), Color(0xFFC4391D), Color(0x6B16120E), Color.White,
    Tone(Color(0xFFE4F0E3), Color(0xFF2C6741), Color(0xFFBFDFC1)), Tone(Color(0xFFFBE5E6), Color(0xFFA3384E), Color(0xFFF5C3D0)), Tone(Color(0xFFFCF0D5), Color(0xFF9A5E08), Color(0xFFF7DC9C)), Tone(Color(0xFFDDE5F8), Color(0xFF1C3276), Color(0xFFC3D1F3)),
)
private val Night = Palette(
    Sheen(Color(0xFF2A2111), Color(0xFF4F3B14)), Sheen(Color(0xFF2A1519), Color(0xFF57202B)), Sheen(Color(0xFF141A2E), Color(0xFF24335F)), Sheen(Color(0xFF142218), Color(0xFF234A30)), Sheen(Color(0xFF2B181F), Color(0xFF56273A)),
    Color(0xFF6D4A26), Color(0xFFF43F63), Color(0xFF4D74EA), Color(0xFFF4B04B), Color(0xFF1C1D24),
    true, Color(0xFF0B0C10), Color(0xFF17181E), Color(0xFF212229), Color(0xFF30323B), Color(0xFFF4EFE7), Color(0xFFC6C7CD), Color(0xFFA6A8B4), Color(0xFF32343E), Color(0xFFF07454), Color(0x99000000), Color(0xFFFBF8F3),
    Tone(Color(0xFF162419), Color(0xFF9AD2A8), Color(0xFF234A30)), Tone(Color(0xFF2D1A20), Color(0xFFF3A8B8), Color(0xFF56273A)), Tone(Color(0xFF2C2311), Color(0xFFF1C267), Color(0xFF4F3B14)), Tone(Color(0xFF1E2C4E), Color(0xFFB4CBFF), Color(0xFF2B4070)),
)
/** Habre's board is a blackboard, by day too. */
val Slate = Palette(
    Night.amber, Night.rose, Night.blue, Night.leaf, Night.pink, Color(0xFFC98B4A), Night.wall1, Night.book, Night.sun, Night.sheet,
    true, Color(0xFF1C3A30), Color(0xFF1C3A30), Color(0x24FFFFFF), Color(0x33FFFFFF), Color(0xFFF4F1E8), Color(0xFFCDD8CF), Color(0xFFA9BAB0), Color(0x3DFFFFFF), Night.accent, Night.scrim, Night.wall, Night.translit, Night.voice, Night.recognition, Night.indigo,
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
        TextStyle(fontFamily = Sans, fontSize = size.sp, lineHeight = (size * line).sp, fontWeight = weight, letterSpacing = track.em, lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None), lineBreak = LineBreak.Paragraph)
    val title = style(26.0, 1.3, FontWeight.Light, -.03)
    val wideTitle = style(32.0, 1.28, FontWeight.Light, -.035)
    val head = style(19.0, 1.4, FontWeight.Light, -.025)
    val lead = style(20.0, 1.36, FontWeight.Light, -.025)
    val body = style(15.0, 1.6)
    val name = style(15.0, 1.45, FontWeight.Medium)
    val small = style(14.0, 1.5)
    val label = style(14.0, 1.45, FontWeight.Medium)
    val compact = style(12.5, 1.5, track = 0.0)
}

@Composable
fun AanganTheme(content: @Composable () -> Unit) {
    val dark = State.theme == "dark" || State.theme == "auto" && isSystemInDarkTheme()
    val reduced = AanganMotion.rememberReducedMotion()
    CompositionLocalProvider(LocalPalette provides if (dark) Night else Light, LocalReducedMotion provides reduced, content = content)
}
