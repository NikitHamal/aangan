# Design

Aangan uses the Consica Labs system. `web/css/tokens.css` is the source of colours, sizes and motion. `android/.../ui/Theme.kt` and `windows/src/ui/kit.rs` repeat the values.

## Rules

- Flat. No shadows, blur, gradients or badges.
- Four tool colours: indigo, voice (green), recognition (rose), transliteration (blue). Gold marks the one main action on a screen, never two.
- Chosen things are filled and rounder. Colour is never the only sign.
- One typeface, Aangan Sans: Poppins, with Nepali digits from Noto Sans Devanagari. The home language is large on steps 1 and 2, the school language on steps 3 and 4.
- Controls are at least 44 pixels high.
- Pictures are shown as the artist drew them.
- Sentence case. A button says what it does. No sentence that only decorates.
- Interface strings live in `spec/strings.json`, in Nepali and English. Add both.

## Layout

Below 700 pixels wide there is a bar with four items at the bottom. From 700 there is a rail on the left, and the reader puts text beside the picture. Everything must work at 340 by 600.

## Motion

Pages move the way the finger does. Sheets rise from the edge they belong to. The painted scene at the start pans as the introduction moves on. Motion never delays a tap, and with reduced motion set on the device everything only fades.
