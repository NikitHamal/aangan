# Changelog

## 1.0.1, 30 December 2026

- Fix Windows microphone recording when mic volume is low, has DC offset, or is blocked by Windows desktop microphone privacy.
- Pre-warm the listening model while recording starts so feedback appears faster.
- Surface listening engine errors directly instead of hiding them behind "I could not hear that".
- Rename the reading-practice button to "You read" so it is distinct from "Listen".

## 1.0.0, 30 December 2026

First version, for the UDAAN Provincial Hackathon.

- Scan pages one after another, or open photos, PDFs, web articles and text.
- Hear a page word by word, read it back, translate it between Nepali and English, look up and practise its words.
- Reading, speaking and listening run on the device after one download. Translation goes over the internet, if allowed.
- Whole documents are read and translated in the background, with pause and cancel.
- Habre, an optional teacher to call or write to, with your own Gemini key.
- Habre uses Aangan's own voice, ear, page reader and translator, finds news and Wikipedia articles, and opens links, photos and files.
- Habre also circles, labels, corrects, moves and erases what is already on the board.
- A demo page where all four models can be tried in the browser.
- The web app opens straight on its pages; each choice is asked for where it is first needed, and is kept in Settings.
- A hand-drawn board that Habre and you draw on together: flow charts, cycles, graphs, shapes, tables and more. Save it as a picture or as an Excalidraw file.
- The Android app looks like the web app, starts on one screen, and keeps every chat with Habre.
- Web, Android 5 and later, Windows 7 and later. The Android and Windows apps need no server of ours.
- Each version is its own GitHub release, and the site's downloads are always the newest one.
