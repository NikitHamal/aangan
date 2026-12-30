# Aangan

Reads any page aloud, translates it between Nepali and English and explains its words, on the web, Android and Windows. Start with `README.md` and `docs/architecture.md`.

## Rules

- Nepali and English only. Never generate, translate or voice text in Tharu, Doteli or any other home language.
- One product, three apps. A change in look, words or behaviour goes into `web/`, `android/` and `windows/` together. Strings go in `spec/strings.json`, in Nepali and English.
- Logic that all three need goes in `core/js`. The web runs it as it is, the native apps in QuickJS.
- `web/` has no build step and no packages. `web/data` and `web/engine/shared` are copies: edit `spec/` and `core/`, then run `python3 tools/sync.py`.
- Nothing is bundled with the apps. Tools download when someone asks.
- No accounts or analytics. What the reader brings, says and writes stays on the device. Two exceptions, both off until the reader turns them on and told so there: translation over the internet (MyMemory), and Habre (Google Gemini with an adult's own key). Do not add a third. Read `docs/teacher.md` before touching Habre; the 18+ check and the switch in `spec/site.json` stay.
- Reading aloud never gives a grade.
- Design: `docs/design.md`. Flat, one gold button on a screen, 44 pixel targets, works at 340 by 600, respects reduced motion.
- Old devices are the point: Android 5, Windows 7 (Rust 1.77.2 at most), plain http, where browsers have no Cache API, `crypto.subtle`, camera or microphone.
- `core/third_party` is other projects' code. Do not tidy it. List any change in its README.
- `web/models/models.json` is written by `tools/models.py`, and `web/downloads` by `tools/release.py`. The live site serves the newest GitHub release's apps, so an app change reaches people only with a new `VERSION`: `docs/release.md`.
- Never commit API keys, `keystore.properties`, real recordings of people or scans of real books.

## Checks

The commands are in `CONTRIBUTING.md`. Run those for the parts you touched. Look at the screens too: 390 and 1280 wide, light and dark, Nepali and English.
