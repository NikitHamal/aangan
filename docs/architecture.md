# How the parts fit

```
              spec/  strings, icons, learning rules and their test answers
           ┌────────────┼──────────────┐
         web/        android/       windows/
     HTML CSS JS   Kotlin Compose     Rust
           │            └──── core/ ───┘   C++: voice, ear, eye, keys
      WebAssembly
           └── site: content/ models/ downloads/ ── Cloudflare Pages, or server/ in the school
```

The site is a folder of static files. The apps read the same `catalog.json`, `.aangan` packs and `models.json` from it. The school server hands out that same folder over local Wi-Fi, so an app needs only a different address.

## Decisions

**Three native apps, one specification.** The apps share no interface code. They share strings, icons, the painted scene, the learning rules and test answers in `spec/`. Each platform's tests run the same `lesson-fixtures.json`, so a book gives the same questions everywhere.

**One native core.** Android and Windows link the same C++ library. The rules for pronouncing Nepali already existed in JavaScript, so the core runs that JavaScript in QuickJS instead of a second copy that could drift. The word list of Roman typing is the exception: indexing 147,000 words in JavaScript took a second on a fast PC, so `core/src/words.hpp` does it in a tenth of that, and a test compares every word.

**No build step for the web.** Plain modules, styles and HTML. Anyone can open a file and change it, and the site runs from any static host.

**IndexedDB for storage, not the Cache API.** A school server is reached at `http://192.168.x.x`, where browsers switch off the Cache API, `crypto.subtle` and the microphone. Books still download, stay and open there. Recording and reading aloud need the https site or one of the native apps.

**Rust for Windows, not Blood.** We wanted to try Blood. Its Windows interface needs Windows 10 and Direct3D 12, and the school computers we want to reach run Windows 7 on old graphics. Rust 1.77.2 is the last version whose programs start on Windows 7. The app paints with the CPU and needs nothing installed.

**Own interface kits, no Material and no WebView.** The same shapes, type and motion on all three, small downloads, and Android 5 support.

## Privacy

No accounts, no analytics, no cookies. The apps make requests only to the site or the school server, for files. Recordings, photos and progress stay on the device until someone shares a file. The school server accepts pages without a sign-in but shows nothing to others until a teacher accepts it.

## Known limits

- The Windows app has no support for screen readers yet.
- The Windows programs are not code-signed, so SmartScreen warns on first start.
- iPhone users have the web app only.
