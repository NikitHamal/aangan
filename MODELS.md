# Models and data

Everything here runs on the device, on the processor, after one download. `web/models/models.json` lists every file with its size and SHA-256, and the apps check both. `tools/models.py` writes it.

| | does | download | credit to show | licence |
|---|---|---|---|---|
| [Glyph OCR](https://github.com/prashantchataut/ocr) | reads printed pages | 8.2 MB | Powered by Glyph OCR | [Glyph model licence](web/models/eye/LICENCE.md) |
| [Sakhiya](https://github.com/NikitHamal/Sakhiya) | speaks Nepali and English | 7.5 MB | Voice by Sakhiya | [noncommercial](web/models/voice/LICENCE.md) |
| [Shrota](https://huggingface.co/NikitHamal/shrota-swara) | recognises Nepali speech | 30.6 MB | Powered by Shrota ASR by Nikit Hamal | [CC BY 4.0](web/models/ear/LICENCE.md) |
| [TransliterationLM](https://github.com/NikitHamal/transliteration) | Roman letters to Devanagari | 7.2 MB | TransliterationLM by Nikit Hamal | [MIT](web/models/keys/LICENCE.md) |
| [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2), distilled 200M | Nepali to English, English to Nepali | 190 MB each | IndicTrans2 by AI4Bharat | [MIT](web/models/ne-en/LICENCE.md) |
| Dictionary | Nepali and English words | 0.6 MB | Wiktionary, and IndicTrans2 for words it does not have | [CC BY-SA 4.0](web/models/dict/LICENCE.md) |
| [PDFium](https://pdfium.googlesource.com/pdfium/), Windows only | opens PDF files | 5 to 7 MB | PDFium | [BSD and Apache 2.0](web/models/pdf/LICENSES.txt) |

## Their limits

**Glyph** reads clear print well. It is weaker on handwriting, tables, formulas and dark photos. Text is shown beside the picture so that mistakes can be seen, and any paragraph can be corrected.

**Sakhiya** is a synthetic voice. It can stress a rare word or a name wrongly.

**Shrota** learned from adults (OpenSLR 54, FLEURS, IndicVoices). It has not been measured on children, on the accents of Sudurpashchim or in noisy rooms. When someone reads aloud, the app colours the words it is sure of and offers the rest again. It never gives a grade, and nobody should judge a child by it.

**TransliterationLM** offers spellings to choose from.

**IndicTrans2** runs in the web app only: there is no public address for the Android and Windows apps to download it from. It was made for sentences. It can lose the sense of a very short line, a poem or a technical term. The original stays above the translation.

**The dictionary** marks the words whose meaning a machine wrote.

## Over the internet, only if the reader chooses

- **MyMemory** translates when the reader picks "Over the internet". The text of the paragraph is sent to it.
- **Google Gemini** is behind Habre, with an adult's own key: [docs/teacher.md](docs/teacher.md).
