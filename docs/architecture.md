# How the parts fit

```
              spec/  strings, icons, sample page, site address
           ┌────────────┼──────────────┐
         web/        android/       windows/
     HTML CSS JS   Kotlin Compose     Rust
           │            └──── core/src ─┘   C++: voice, ear, eye, keys, translation, page finding
      WebAssembly           │
           └──── core/js ───┘                pages, sentences, articles, word lookup, Habre, board, avatar
           └── site: app/ models/ downloads/ ── Cloudflare Pages, or server/ in the school
```

The site is a folder of static files. The native apps read `models/models.json` from it and download the tools it lists. The school server hands out that same folder over local Wi-Fi, so an app needs only a different address.

## Decisions

**Three native apps, shared logic.** The apps share no interface code. They share strings and icons in `spec/`, and the logic in `core/js`: which lines make a paragraph, how a sentence splits into words to speak, which dictionary entry a word belongs to, what an article is, and everything Habre says and does. The web runs those files as they are. Android and Windows run the same files in QuickJS inside the native core, so the three cannot drift apart.

**One native core.** Android and Windows link the same C++ library with one small C interface, `core/include/aangan.h`.

**No build step for the web.** Plain modules, styles and HTML. Anyone can open a file and change it, and the site runs from any static host. `web/data` and `web/engine/shared` are copies that `tools/sync.py` keeps in step.

**Our own engine for translation in the apps.** ONNX Runtime would make each app several times larger, and its current versions no longer support Windows 7. `core/src/translate.cpp` runs the same weights. The browser uses ONNX Runtime Web.

**IndexedDB for storage, not the Cache API.** A school server is reached at `http://192.168.x.x`, where browsers switch off the Cache API, `crypto.subtle`, the camera and the microphone. Files, reading and translation still work there. Scanning and speaking need the https site or one of the native apps.

**Web articles need help in a browser.** A page may not read another site, so `functions/api/page.js` on Cloudflare, or the school server, fetches the article. The native apps fetch it themselves.

**Rust for Windows, not Blood.** We wanted to try Blood. Its Windows interface needs Windows 10 and Direct3D 12, and the school computers we want to reach run Windows 7 on old graphics. Rust 1.77.2 is the last version whose programs start on Windows 7. The app paints with the processor and needs nothing installed.

**PDF on Windows.** Windows 7 has nothing that opens a PDF, so the app downloads PDFium when the first one is opened. The current PDFium needs Windows 10; older systems get the last build that runs on them.

**Long work.** Reading or translating a whole document and downloads are jobs with a name, progress, pause and cancel, shown above every screen. Two jobs that need the processor wait for each other. On Android a foreground service with a notification keeps them going when the app is out of sight. On Windows they go on while the window is minimised.

## Privacy

No accounts, analytics or cookies. Pages, photos, recordings, notes and words stay on the device. The apps make requests only for files from the site or the school server, for an article or news the reader asked for (themselves, or through Habre: then the search goes straight to the newspapers' own feeds or to Wikipedia), and for two things that a reader has to switch on:

- **Translation over the internet** sends the paragraph to MyMemory.
- **Habre** sends what is said, written and shown to Google, with the reader's own key: [teacher.md](teacher.md).

## Known limits

- The Windows app has no support for screen readers yet.
- The Windows programs are not code-signed, so SmartScreen warns on first start.
- iPhone users have the web app only.
