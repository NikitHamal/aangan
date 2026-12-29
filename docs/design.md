# Design

Aangan uses the Consica Labs system. `web/css/tokens.css` is the source of colours, sizes and motion. `android/.../ui/Theme.kt` and `windows/src/ui/kit.rs` repeat the values.

## Rules

- Flat. No shadows, blur, gradients or badges.
- Gold marks the one main action on a screen, never two. Four quiet colours mean something: yellow for reading pages, rose for voice, green for words and writing, indigo for the other language.
- Chosen things are filled and rounder. Colour is never the only sign.
- One typeface, Aangan Sans: Poppins, with Nepali digits from Noto Sans Devanagari. The text of a page is the largest thing on its screen.
- Only the board is written by hand: Aangan Hand is Kalam, cut down to the letters we need.
- Controls are at least 44 pixels high.
- Sentence case. A button says what it does. No sentence that only decorates.
- Interface strings live in `spec/strings.json`, in Nepali and English. Add both.
- On the device, in search and in the Start menu the name is always "Aangan". Inside the app it follows the chosen language.

## Layout

Below 700 pixels wide there is a bar with the main screens at the bottom. From 700 there is a rail on the left, and a page shows its picture beside its text. Everything must work at 340 by 600.

## Motion

The first screen shows what the app does: a beam reads a printed page, its words are spoken, and the English appears beside them. Sheets rise from the edge they belong to. Lists arrive one after another, quickly. Motion never delays a tap. With reduced motion set on the device, things appear in place.

Habre is drawn from about forty shapes by `core/js/avatar.js`. He breathes, blinks, looks up when he thinks, tilts his head when he listens, and his mouth follows the sound of his voice. No video and no picture files.
