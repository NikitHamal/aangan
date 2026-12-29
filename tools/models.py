#!/usr/bin/env python3
"""Lists the model files with sizes and checksums, or lays them out for the command line test.

  models.py            writes web/models/models.json (copied from spec, with sizes and SHA-256 filled in)
  models.py <folder>   joins the parts into <folder>/<voice|ear|eye|keys>/ for core/tests
"""
import hashlib, json, pathlib, sys
ROOT = pathlib.Path(__file__).parent.parent
MODELS = ROOT / "web/models"
TOOLS = [
    {"id": "voice", "credit": "Voice by Sakhiya", "link": "https://github.com/NikitHamal/Sakhiya", "licence": "Sakhiya model licence, noncommercial",
     "files": ["model.q8_0.gguf", "frontend.json", "en_lexicon.bin"]},
    {"id": "ear", "credit": "Powered by Shrota ASR by Nikit Hamal", "link": "https://huggingface.co/NikitHamal/shrota-swara", "licence": "CC BY 4.0",
     "files": ["model.q8_0.gguf"]},
    {"id": "eye", "credit": "Powered by Glyph OCR", "link": "https://github.com/prashantchataut/ocr", "licence": "Glyph OCR model licence; text finder Apache 2.0",
     "files": ["det.f16.gguf", "glyph-core.q8_0.gguf"]},
    {"id": "keys", "credit": "TransliterationLM by Nikit Hamal", "link": "https://github.com/NikitHamal/transliteration", "licence": "MIT",
     "files": ["model.q8_0.gguf", "vocab.json", "config.json", "lex_ne.tsv", "direct_ne.tsv"]},
    *({"id": d, "credit": "IndicTrans2 by AI4Bharat", "link": "https://github.com/AI4Bharat/IndicTrans2", "licence": "MIT",
       "files": ["encoder.onnx", "cross.onnx", "next.onnx", "ort-wasm-simd-threaded.wasm", "index.txt", "weights.bin", "pieces.json"]} for d in ("ne-en", "en-ne")),
    {"id": "dict", "credit": "Wiktionary, and IndicTrans2 for words it does not have", "link": "https://en.wiktionary.org/wiki/Category:Nepali_language", "licence": "CC BY-SA 4.0",
     "files": ["words.tsv"]},
]

# Windows has nothing of its own that opens a PDF everywhere. PDFium as pypdfium2 packs it: 5.9.0, and 3.10.0 (2022), the last that runs on Windows 7 and 8
WINDOWS = [
    {"id": "pdf", "credit": "PDFium", "link": "https://pdfium.googlesource.com/pdfium/", "licence": "BSD 3-Clause and Apache 2.0", "files": {"x64": "x64.dll", "x86": "x86.dll", "x64-old": "x64-old.dll", "x86-old": "x86-old.dll"}},
]

# The browser runs the ONNX files; the apps have their own engine, which finds the weights with index.txt
FOR = {"encoder.onnx": "web", "cross.onnx": "web", "next.onnx": "web", "ort-wasm-simd-threaded.wasm": "web", "index.txt": "app"}


def parts(tool, name):
    if name.endswith(".wasm"):
        return [ROOT / "web/engine/onnx" / name]
    whole = MODELS / tool / name
    return [whole] if whole.exists() else sorted((MODELS / tool).glob(name + ".[0-9]"))


if len(sys.argv) > 1:
    for t in TOOLS:
        folder = pathlib.Path(sys.argv[1]) / t["id"]
        folder.mkdir(parents=True, exist_ok=True)
        for f in t["files"]:
            (folder / f).write_bytes(b"".join(p.read_bytes() for p in parts(t["id"], f)))
else:
    out = []
    for t in TOOLS:
        files = []
        for f in t["files"]:
            pieces = parts(t["id"], f)
            data = b"".join(p.read_bytes() for p in pieces)
            files.append({"name": f, **({"for": FOR[f]} if f in FOR else {}), "parts": [str(p.relative_to(MODELS)) if MODELS in p.parents else str(p.relative_to(ROOT / "web")) for p in pieces], "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        out.append({**t, "files": files})
    windows = [{**t, "files": [{"name": "pdfium.dll", "for": k, "parts": [f"{t['id']}/{f}"], "size": len(data), "sha256": hashlib.sha256(data).hexdigest()} for k, f in t["files"].items() for data in [(MODELS / t["id"] / f).read_bytes()]]} for t in WINDOWS]
    (MODELS / "models.json").write_text(json.dumps({"format": 1, "tools": out, "windows": windows}, indent=1) + "\n")
    print({t["id"]: sum(f["size"] for f in t["files"] if f.get("for") != "web") for t in out})
