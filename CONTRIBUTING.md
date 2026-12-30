# Contributing

## The most useful help is not code

- **You teach or study:** tell us which page was read, translated or spoken wrongly, and what it should be.
- **You write Nepali well:** correct the interface texts in `spec/strings.json`.

Send photos of printed pages only if you may share them, and never photos of people or documents.

## Code

Read [AGENTS.md](AGENTS.md) for the rules and [docs/architecture.md](docs/architecture.md) for the shape. A change in behaviour or look goes into all three apps in one pull request.

## Tests

| part | command |
|---|---|
| Shared files are in step | `python3 tools/sync.py --check` |
| Web app, in Chromium with Playwright | `node tests/web.cjs` |
| Habre's logic | `node tests/teacher.mjs` |
| The board | `node tests/board.mjs` |
| The article function | `node tests/page.mjs` |
| Native core, all models | `python3 core/tests/run.py build/core/aangan-core build/models` |
| Android | `./gradlew :app:testReleaseUnitTest :app:lintRelease` from `android/` |
| Windows logic and screens, on any system with Node | `cargo test` from `windows/` |

Build the core's test program with `cmake -S core -B build/core -DAANGAN_CLI=ON && cmake --build build/core -j`. `python3 tools/models.py build/models` lays out the models for it.

`AANGAN_SHOTS=<folder>` makes the Android and Windows tests save a picture of every screen, and `AANGAN_PDFIUM=<libpdfium.so>` lets them open a PDF on Linux.

## Commits

Say what changed for a reader, in one plain line. Name AI tools that helped with a `Co-Authored-By` line.
