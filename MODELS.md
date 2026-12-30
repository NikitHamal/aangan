# Models and data

Everything here runs on the device, on the processor, after one download. `web/models/models.json` lists every file with its size and SHA-256, and the apps check both. `tools/models.py` writes it.

| | does | download | credit to show | licence |
|---|---|---|---|---|
| [Glyph OCR](https://github.com/prashantchataut/ocr) | reads printed pages | 8.2 MB | Powered by Glyph OCR | [Glyph model licence](web/models/eye/LICENCE.md) |
| [Sakhiya Lite](https://github.com/NikitHamal/Sakhiya) (1 MB model) | speaks Nepali and English (with frontend & lexicon) | 7.5 MB | Voice by Sakhiya (1 MB Lite) | [noncommercial](web/models/voice/LICENCE.md) |
| [Sakhiya Laya Bi](https://huggingface.co/NikitHamal/sakhiya-laya-bi) (5 MB model) | richer Nepali and English voice (with frontend & lexicon) | 11.2 MB | Voice by Sakhiya Laya Bi (5 MB) | [noncommercial](web/models/voice/LICENCE.md) |
| [Shrota](https://huggingface.co/NikitHamal/shrota-swara) | recognises Nepali speech | 30.6 MB | Powered by Shrota ASR by Nikit Hamal | [CC BY 4.0](web/models/ear/LICENCE.md) |
| [TransliterationLM](https://github.com/NikitHamal/transliteration) | Roman letters to Devanagari | 7.2 MB | TransliterationLM by Nikit Hamal | [MIT](web/models/keys/LICENCE.md) |
| Dictionary | Nepali and English words | 0.6 MB | Wiktionary | [CC BY-SA 4.0](web/models/dict/LICENCE.md) |
| [PDFium](https://pdfium.googlesource.com/pdfium/), Windows only | opens PDF files | 5 to 7 MB | PDFium | [BSD and Apache 2.0](web/models/pdf/LICENSES.txt) |

## Their limits

**Glyph** reads clear print well. It is weaker on handwriting, tables, formulas and dark photos. Text is shown beside the picture so that mistakes can be seen, and any paragraph can be corrected.

**Sakhiya** is a synthetic voice available in two sizes: **1 MB Lite** (fastest, smallest) and **5 MB Laya Bi** (higher naturalness). Both share the full Nepali/English pronunciation frontend and lexicon. It can still stress a rare word or a name wrongly.

**Shrota** learned from adults (OpenSLR 54, FLEURS, IndicVoices). It has not been measured on children, on the accents of Sudurpashchim or in noisy rooms. When someone reads aloud, the app colours the words it is sure of and offers the rest again. It never gives a grade, and nobody should judge a child by it.

**TransliterationLM** offers spellings to choose from.

**The dictionary** marks the words whose meaning a machine wrote.

## Over the internet, only if the reader chooses

- **MyMemory** provides 1-tap auto-detected Nepali <-> English translation when the reader translates a paragraph or page, without needing a large offline translation model download. The text of the paragraph is sent to it.
- **Google Gemini** is behind Habre, with an adult's own key: [docs/teacher.md](docs/teacher.md).
