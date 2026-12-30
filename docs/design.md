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

## Paper, shelf and board

The web app and the front page share one look; `web/css/look.css` holds the app's half of it, over the layout in `app.css`. Pages have a corner turned down. Documents stand on a wooden shelf. A saved word is a plant that grows a leaf each time it is remembered. Habre's board is a blackboard in both themes. The art is drawn by the code in `web/ink`; `tools/plates.cjs` and `tools/plates.py` keep every picture ready in `web/art/plates`, so it shows at once. Run both after a change to a drawing. The bar under a page shows signs only. `web/js/menu.js` gives words, pages, documents, saved words and chats a menu on a right click, Shift+F10 or a long press; text boxes, links and selected text keep the browser's own. Buttons are pills, and things to choose from are joined tiles. On a phone a well-known sign stands alone, in the tabs, the reader's bar and the round main button; its name stays for screen readers and as a tooltip. Habre has a screen of his own with the chats so far, and each chat opens on a full screen without tabs. The front page and the demo page (`web/demo/`) share `web/js/site.js`: languages, themes, the menu and the header.

The pictures are built from solids in code and printed in dots (`web/ink`, drawn by one worker through `js/look.js`). They never carry anything the words do not say, so where a worker cannot run the ground stays plain. The Android app has the pictures that are kept ready, in `ui/Look.kt`: they are decoded when a screen first shows them and never drawn there. The Windows app carries the few pictures that it shows and draws the rest of the look itself (`windows/src/ui/look.rs`, `kit.rs`); its right click menus are in `ui/at_hand.rs`.

## Layout

Below 700 pixels wide there is a bar with the main screens at the bottom. From 700 there is a rail on the left, and a page shows its picture beside its text. Everything must work at 340 by 600.

## Motion

The Android app starts on one screen: the yard that gives it its name, what it does, the language and one button. It asks for nothing there; the camera, the microphone and downloads are asked for when they are first needed. Sheets rise from the edge they belong to. Lists arrive one after another, quickly. Motion never delays a tap. With reduced motion set on the device, things appear in place.

Habre is drawn from about forty shapes by `core/js/avatar.js`. He breathes, blinks, looks up when he thinks, tilts his head when he listens, and his mouth follows the sound of his voice. No video and no picture files.

## Lines of text

Headings and short texts break into lines of about equal length, and a paragraph never ends on a single short word. In the Android app that is `Balanced` in `ui/Look.kt`. `LookTest` draws every screen from 340 to 1200 wide in both languages and fails when a word is broken or the name of a button is cut.
