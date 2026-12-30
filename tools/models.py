#!/usr/bin/env python3
"""Lists the model files with sizes and checksums, or lays them out for the command line test.

  models.py            writes web/models/models.json (copied from spec, with sizes and SHA-256 filled in)
  models.py <folder>   joins the parts into <folder>/<voice|ear|eye|keys>/ for core/tests
"""
import hashlib, json, pathlib, sys
ROOT = pathlib.Path(__file__).parent.parent
MODELS = ROOT / "web/models"
TOOLS = [
    {"id": "voice", "credit": "Voice by Sakhiya (1 MB Lite)", "link": "https://github.com/NikitHamal/Sakhiya", "licence": "Sakhiya model licence, noncommercial",
     "files": ["model.q8_0.gguf", "frontend.json", "en_lexicon.bin"]},
    {"id": "voice-hq", "credit": "Voice by Sakhiya Laya Bi (5 MB)", "link": "https://huggingface.co/NikitHamal/sakhiya-laya-bi", "licence": "Sakhiya model licence, noncommercial",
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

# Where the apps get each file. The web app serves its own copies; Android and Windows have no site behind them.
# The large ones come from public Hugging Face repositories, pinned to a revision so that a later push there changes nothing.
HF = "https://huggingface.co/NikitHamal/"
PUBLIC = {
    "voice/model.q8_0.gguf": "sakhiya-2-lite-bi/resolve/d71e0408b7cae9a1b3ed8f49666a989c15b72766/model.q8_0.gguf",
    "voice-hq/model.q8_0.gguf": "sakhiya-laya-bi/resolve/f7e59dd2a4b1c0fc4c55a6b00ff082c064cde2c5/model.q8_0.gguf",
    "ear/model.q8_0.gguf": "shrota-swara/resolve/6bdb077a5cf2586e59779b977f714cfacedc865a/model.q8_0.gguf",
    "eye/det.f16.gguf": "glyph-ocr/resolve/13b49de0b681e8cdab619e71c4ce3da4bb2d7070/det.f16.gguf",
    "eye/glyph-core.q8_0.gguf": "glyph-ocr/resolve/13b49de0b681e8cdab619e71c4ce3da4bb2d7070/glyph-core.q8_0.gguf",
    "keys/model.q8_0.gguf": "transliteration-lm/resolve/ac9a8b83b795b9c981a8db4250cb46d893c03b25/v7_ultra_tiny/model.q8_0.gguf",
}
# The translators have no public copy yet: they are fetched from here, one file for one part of web/models
# The rest is small and goes inside the apps
BUNDLED = {"voice", "voice-hq", "keys", "dict", "pdf"}


def source(tool, name):
    """How an app gets this file: {"urls": [...]} to download it, {"bundled": True} when it carries it, {} when it cannot."""
    if FOR.get(name) == "web":
        return {}
    key = f"{tool}/{name}"
    if key in PUBLIC:
        return {"urls": [HF + PUBLIC[key]]}
    if tool in BUNDLED:
        return {"bundled": True}
    # The translators are in no public repository: only the site serves them, and the apps translate over the internet
    return {}


# The browser runs the ONNX files; the apps have their own engine, which finds the weights with index.txt
FOR = {"encoder.onnx": "web", "cross.onnx": "web", "next.onnx": "web", "ort-wasm-simd-threaded.wasm": "web", "index.txt": "app"}


def parts(tool, name):
    if name.endswith(".wasm"):
        return [ROOT / "web/engine/onnx" / name]
    whole = MODELS / tool / name
    if whole.exists():
        return [whole]
    if tool == "voice-hq" and (MODELS / "voice" / name).exists():
        return [MODELS / "voice" / name]
    return sorted((MODELS / tool).glob(name + ".[0-9]"))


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
            files.append({"name": f, **({"for": FOR[f]} if f in FOR else {}), **source(t["id"], f), "parts": [str(p.relative_to(MODELS)) if MODELS in p.parents else str(p.relative_to(ROOT / "web")) for p in pieces], "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        out.append({**t, "files": files})
    windows = [{**t, "files": [{"name": "pdfium.dll", "for": k, "bundled": True, "parts": [f"{t['id']}/{f}"], "size": len(data), "sha256": hashlib.sha256(data).hexdigest()} for k, f in t["files"].items() for data in [(MODELS / t["id"] / f).read_bytes()]]} for t in WINDOWS]
    (MODELS / "models.json").write_text(json.dumps({"format": 1, "tools": out, "windows": windows}, indent=1) + "\n")
    print({t["id"]: sum(f["size"] for f in t["files"] if f.get("for") != "web") for t in out})
