# What is new, what is not, and which AI tools were used

## Made during the hackathon

Everything in this repository that is not listed below was written after the hackathon opened on 29 December 2026: the three apps, the site, the shared logic, the board and the avatar, the native engine for translation, the dictionary's build, the tests and the documents.

The first version, made that morning, was a library of picture books. We replaced it the same day with the page reader that is here now. The history shows both.

## Existed before

| what | whose | where it is here |
|---|---|---|
| Sakhiya, Shrota and TransliterationLM: trained models and their inference code | Nikit Hamal | `web/models/{voice,ear,keys}`, `web/engine`, `core/third_party` |
| Glyph OCR: trained model and inference code | Glyph OCR authors | `web/models/eye`, `web/engine/glyph`, `core/third_party/engines` |
| The Consica Labs design system: colours, spacing, type and the layout of its pages; the program that prints its pictures in dots and one of its flowers | Nikit Hamal, Consica Labs | `web/css/tokens.css` and its copies, `web/css/front.css`, `web/index.html`, `web/ink/{press,parts,flora,bloom,worker}.js` |
| IndicTrans2, which wrote the dictionary's machine-made meanings; its models are no longer part of the apps | AI4Bharat | its words in `web/models/dict` |
| Wiktionary entries, by way of kaikki.org | Wiktionary's authors | `web/models/dict` |
| PDF.js, PDFium | Mozilla, the PDFium authors | `web/engine/pdf`, `web/models/pdf` |
| Rough.js, perfect-freehand and dagre, which draw the board; Lucide's line drawings; the Kalam typeface | their authors | `core/third_party/board`, `core/js/pictures.js`, `spec/fonts` |
| QuickJS, Poppins, Noto Sans Devanagari, Jetpack Compose, Rust crates | their authors | see `core/third_party/README.md`, `android/app/build.gradle.kts`, `windows/Cargo.toml` |

No model was trained for the event. Two files of inference code received small speed changes, noted in `core/third_party/README.md`.

The idea of calling an assistant that can use the app comes from an earlier, private project of ours. No code was taken from it.

## AI tools

- **Claude Code (Anthropic)** wrote most of the code, tests and documents in this repository, directed by Nikit Hamal. Most of its commits carry a `Co-Authored-By: Claude` line. Those of the front page (`web/index.html`, its scripts, its texts and the pictures in `web/ink/plate-*.js`) and of the logo do not, and Claude Code made both too.
- **Gemini (Google)** was also used alongside Claude Code for debugging, fixes, UI polish and release work (such as the Windows microphone fixes, reading-practice label clarity and the `v1.0.1` release), directed by Nikit Hamal.
- **The models in [MODELS.md](MODELS.md)** run inside the product, on the user's device.
- **Google Gemini** answers as Habre, only when a user has added their own key.
- **MyMemory** translates over the internet, only when a user asks for a translation. The web app asks once before the first one.

The meanings in the dictionary that Wiktionary did not have were written by IndicTrans2 and are marked in the app. The sample page about the water cycle was written for Aangan with Claude Code. The voice on the front page is Sakhiya's, a synthetic voice, recorded with the engine in this repository.

## Sources

- UDAAN problem booklet, ED-03.
- Google's Gemini API documentation and terms, read on 29 December 2026.
