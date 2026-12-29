# Code from other projects

| folder | from | licence |
|---|---|---|
| `engines/sakhiya_laya.hpp`, `laya_post.hpp`, `sakhiya/*.js` | [Sakhiya](https://github.com/NikitHamal/Sakhiya) by Nikit Hamal | MIT (code) |
| `engines/shrota_gguf.hpp` | Shrota ASR by Nikit Hamal ([web version](https://github.com/NikitHamal/asr)) | used by its author |
| `engines/glyph_gguf.hpp` | [Glyph OCR](https://github.com/prashantchataut/ocr) | Apache 2.0 (code) |
| `engines/tlm_gguf.hpp`, `transliteration/tlm.js` | [TransliterationLM](https://github.com/NikitHamal/transliteration) by Nikit Hamal | MIT |
| `quickjs/` | [quickjs-ng](https://github.com/quickjs-ng/quickjs) 0.8 by Fabrice Bellard, Charlie Gordon and others | MIT |

Local changes: `glyph_gguf.hpp`, `shrota_gguf.hpp` and `tlm_gguf.hpp` also take their WebAssembly SIMD paths when `engines/simd_from_wasm.h` provides those operations for SSE2 or NEON. In `glyph_gguf.hpp` two convolutions also take a range of rows, so that the text finder can share its work between cores; the numbers are the same, and `fast_dots` lets the host put in its own dot products. Nothing else was changed.
