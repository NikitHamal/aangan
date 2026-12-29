# core

Speech, listening, reading print and Roman typing for Nepali, as one C interface ([include/aangan.h](include/aangan.h)). The Android app and the Windows app link this library. The web app runs the same engines as WebAssembly.

| part | what it does | engine |
|---|---|---|
| `voice` | says a Nepali or English sentence, with a start time for every word | Sakhiya |
| `ear` | follows a child reading a known sentence and says how surely each word was heard | Shrota |
| `eye` | reads a photographed page into lines of text | Glyph OCR |
| `keys` | turns Roman letters into Devanagari | TransliterationLM |

Model files are never in the library. The apps download them when someone asks for them, check their SHA-256, and pass the folder in. [`web/models/models.json`](../web/models/models.json) lists every file.

`js/` and the text rules in `third_party/` run in a small JavaScript engine (QuickJS) inside the library. They are the same files the browser runs, so a word is pronounced the same way on a phone, on a PC and on the web. They are compiled in and are never downloaded.

## Build and try

```bash
cmake -S core -B build/core -DAANGAN_CLI=ON && cmake --build build/core -j
```

```bash
build/core/aangan-core say models/voice "मेरो घरमा एउटा बिरालो छ।" ne 1 out.raw
```

`python3 tools/models.py models` downloads the models for this. `core/tests/run.py` checks all four parts against known sentences.

## What the ear can and cannot do

Shrota was trained on adult speech. We have not measured it on children, on Tharu-accented Nepali or in a noisy classroom. The app therefore never gives a mark: it colours the words it is sure it heard and offers the others again.
