# How the parts fit

```
              spec/  strings, icons, sample page, site address
           ┌────────────┼──────────────┐
         web/        android/       windows/
     HTML CSS JS   Kotlin Compose     Rust
           │            └──── core/src ─┘   C++: voice, ear, eye, keys, translation, page finding
      WebAssembly           │
           └──── core/js ───┘                pages, sentences, articles, word lookup, Habre, board, avatar
           └── site: app/ models/ downloads/ ── GitHub Pages (or Cloudflare Pages)
```

The site is a folder of static files, and the web app downloads its tools from it. **The native apps need no site.** `web/models/models.json` is built into them, with the small data files (frontend/lexicon, transliteration tables, dictionary, and PDFium on Windows). The models come straight from public Hugging Face repositories, each pinned to a revision and checked by SHA-256; `tools/models.py` holds the addresses.

## Decisions

**Three native apps, shared logic.** The apps share no interface code. They share strings and icons in `spec/`, and the logic in `core/js`: which lines make a paragraph, how a sentence splits into words to speak, which dictionary entry a word belongs to, what an article is, and everything Habre says and does. The web runs those files as they are. Android and Windows run the same files in QuickJS inside the native core, so the three cannot drift apart.

**One native core.** Android and Windows link the same C++ library with one small C interface, `core/include/aangan.h`.

**No build step for the web.** Plain modules, styles and HTML. Anyone can open a file and change it, and the site runs from any static host. `web/data` and `web/engine/shared` are copies that `tools/sync.py` keeps in step.

**Translation is online only.** All three apps tell Nepali from English and translate through MyMemory over the internet. The two offline translators took about 200 MB each, too much for the phones this is for, so they are gone, and the web app takes their files off devices that had them. The web app asks once before any text goes online. The sample pages carry their translations with them.

**IndexedDB for storage, not the Cache API.** On a plain `http` address browsers switch off the Cache API, `crypto.subtle`, the camera and the microphone. Files, reading and translation still work there. Scanning and speaking need the https site or one of the native apps.

**Web articles need help in a browser.** A page may not read another site, so `functions/api/page.js` on Cloudflare fetches the article. The native apps fetch it themselves.

**Rust for Windows, not Blood.** We wanted to try Blood. Its Windows interface needs Windows 10 and Direct3D 12, and the school computers we want to reach run Windows 7 on old graphics. Rust 1.77.2 is the last version whose programs start on Windows 7. The app paints with the processor and needs nothing installed.

**PDF on Windows.** Windows 7 has nothing that opens a PDF, so the program carries PDFium and puts it beside its data. The current PDFium needs Windows 10; older systems get the last build that runs on them.

**Long work.** Reading or translating a whole document and downloads are jobs with a name, progress, pause and cancel, shown above every screen. Two jobs that need the processor wait for each other. On Android a foreground service with a notification keeps them going when the app is out of sight. On Windows they go on while the window is minimised.

## Privacy

No accounts, analytics or cookies. Pages, photos, recordings, notes and words stay on the device. The apps make requests only for tool files (the web app: from its own site; the native apps: from Hugging Face), for an article or news the reader asked for (themselves, or through Habre: then the search goes straight to the newspapers' own feeds or to Wikipedia), and for two things that a reader has to switch on:

- **Translation over the internet** sends the paragraph to MyMemory.
- **Habre** sends what is said, written and shown to Google, with the reader's own key: [teacher.md](teacher.md).

## Known limits

- The Windows app has no support for screen readers yet.
- The Windows programs are not code-signed, so SmartScreen warns on first start.
- iPhone users have the web app only.
