# What is new, what is not, and which AI tools were used

## Made during the hackathon

Everything in this repository that is not listed below was written after the hackathon opened on 29 December 2026: the three apps, the site, the school server, the learning rules, the book format, the content pipeline, the native core that joins the four models, the tests and the documents.

## Existed before

| what | whose | where it is here |
|---|---|---|
| Sakhiya, Shrota and TransliterationLM: trained models and their inference code | Nikit Hamal | `web/models/{voice,ear,keys}`, `web/engine`, `core/third_party` |
| Glyph OCR: trained model and inference code | Glyph OCR authors | `web/models/eye`, `web/engine/glyph`, `core/third_party/engines` |
| Colours, spacing and type of the Consica Labs design system | Nikit Hamal | `web/css/tokens.css` and its copies |
| The books: texts, translations and pictures | Let's Read, The Asia Foundation, and the people named in `CONTENT-LICENCES.md` | `web/content` |
| QuickJS, Poppins, Noto Sans Devanagari, Jetpack Compose, Django, Rust crates | their authors | see `core/third_party/README.md`, `android/app/build.gradle.kts`, `windows/Cargo.toml`, `server/requirements.txt` |

The models were trained before the event. No model was trained for it. Two files of inference code received small speed changes, noted in `core/third_party/README.md`.

## AI tools

- **Claude Code (Anthropic)** wrote most of the code, tests and documents in this repository, directed by Nikit Hamal. Its commits carry a `Co-Authored-By: Claude` line.
- **Sakhiya, Shrota, Glyph OCR and TransliterationLM** run inside the product, on the user's device.

No AI tool wrote, translated or voiced any text in Tharu or another home language.

## Sources for the facts we use

- Curriculum Development Centre, *आधारभूत तह (कक्षा १–३) को पाठ्यक्रम, २०७६*: themes, hours for mother tongue, language of teaching.
- Let's Read, https://www.letsreadasia.org: books and their licences.
- Sociolinguistic surveys of Dangaura Tharu and Rana Tharu, Central Department of Linguistics, Tribhuvan University: speakers prefer schooling in their mother tongue.
- UDAAN problem booklet, ED-03.
