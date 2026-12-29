# Aangan

Picture books that cross from home language to school language, on the web, Android and Windows. Start with `README.md` and `docs/architecture.md`.

## Rules

- Never generate, translate or voice text in Tharu, Doteli or any home language. Only people do. Nepali and English interface text is fine.
- One product, three apps. A change in look, words or behaviour goes into `web/`, `android/` and `windows/` together. Strings go in `spec/strings.json`, in Nepali and English.
- The learning rules exist three times and must agree: `docs/lesson.md`.
- `web/` has no build step and no packages. `web/data` and `web/engine/shared` are copies: edit `spec/` and `core/`, then run `python3 tools/sync.py`.
- Nothing is bundled with the apps. Books and models download when someone asks.
- No accounts, analytics or requests to third parties. A child's voice and photos stay on the device.
- Reading aloud never gives a grade.
- Design: `docs/design.md`. Flat, one gold button on a screen, 44 pixel targets, works at 340 by 600, respects reduced motion.
- Old devices are the point: Android 5, Windows 7 (Rust 1.77.2 at most), plain http on a school network, where browsers have no Cache API, `crypto.subtle` or microphone.
- `core/third_party` is other projects' code. Do not tidy it. List any change in its README.
- `web/content` is written by `tools/content/content.py`. Do not edit packs by hand, and keep every credit.
- Never commit keys, `keystore.properties` or real recordings of people.

## Checks

The commands are in `CONTRIBUTING.md`. Run those for the parts you touched. Look at the screens too: 390 and 1280 wide, light and dark, Nepali and English.
