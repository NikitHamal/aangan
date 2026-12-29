# Models

Four small Nepali models. All run on the device, on the CPU, after one download. `web/models/models.json` lists every file with its size and SHA-256; the apps check both.

| | Sakhiya | Shrota | Glyph OCR | TransliterationLM |
|---|---|---|---|---|
| job | speaks Nepali and English | follows a child reading aloud | reads printed pages | Roman letters to Devanagari |
| download | 7.5 MB | 30.6 MB | 8.2 MB | 7.2 MB |
| credit to show | Voice by Sakhiya | Powered by Shrota ASR by Nikit Hamal | Powered by Glyph OCR | TransliterationLM by Nikit Hamal |
| licence | [noncommercial](web/models/voice/LICENCE.md) | [CC BY 4.0](web/models/ear/LICENCE.md) | [Glyph model licence](web/models/eye/LICENCE.md) | [MIT](web/models/keys/LICENCE.md) |
| link | [GitHub](https://github.com/NikitHamal/Sakhiya) | [Hugging Face](https://huggingface.co/NikitHamal/shrota-swara) | [GitHub](https://github.com/prashantchataut/ocr) | [GitHub](https://github.com/NikitHamal/transliteration) |

## How each is used, and its limits

**Sakhiya** reads Nepali and English lines. It is a synthetic voice and the app says so. It is not used for Tharu, Doteli or any other home language, because it does not know them.

**Shrota** is given the sentence on the page and reports how surely it heard each word. The app colours the words it is sure of and offers the rest again. It says how many words it heard, and never grades the child. It was trained on adults (OpenSLR 54, FLEURS, IndicVoices). It has not been measured on children, on Tharu-accented Nepali or in noisy rooms, and nobody should judge a child by it.

**Glyph** turns a photo of a printed page into text that a teacher corrects. It has not been measured on photos of Nepali school textbooks.

**TransliterationLM** offers Devanagari spellings to choose from. It knows Nepali; for Tharu words the teacher checks the letters.
