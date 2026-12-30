#!/usr/bin/env python3
"""Copies the shared files into web/, which is served as it is. --check fails if a copy is out of date."""
import pathlib, re, sys
ROOT = pathlib.Path(__file__).parent.parent
COPIES = {
    "spec/strings.json": "web/data/strings.json", "spec/icons.json": "web/data/icons.json", "spec/site.json": "web/data/site.json", "spec/sample/sample.json": "web/data/sample.json", "spec/sample/samples.json": "web/data/samples.json",
    **{f"core/js/{n}.js": f"web/engine/shared/{n}.js" for n in ("voice", "ear", "keys", "page", "phrase", "article", "online", "meaning", "teacher", "board", "draw", "how", "chalk", "hand", "pictures", "avatar")},
    **{f"core/data/{n}.json": f"web/engine/shared/{n}.json" for n in ("voice", "tokenizer", "cmvn", "charset", "linguistic-rules.v1")},
    **{f"core/third_party/sakhiya/{n}.js": f"web/engine/sakhiya/{n}.js" for n in ("g2p", "voca_frontend", "prosody", "mixed", "tts")},
    **{f"core/third_party/board/{n}.js": f"web/engine/shared/{n}.js" for n in ("rough", "dagre", "freehand")},
    "core/third_party/transliteration/tlm.js": "web/engine/shared/tlm.js",
}
stale = []
for a, b in COPIES.items():
    data, target = (ROOT / a).read_bytes(), ROOT / b
    if target.exists() and target.read_bytes() == data:
        continue
    stale.append(b)
    if "--check" not in sys.argv:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
if stale and "--check" in sys.argv:
    sys.exit("Run tools/sync.py. Out of date: " + ", ".join(stale))
if "--check" in sys.argv:
    cached = set()
    for rel in ("web/js/runtimes.js", "web/sw.js"):
        text = (ROOT / rel).read_text(encoding="utf-8")
        cached.update(re.findall(r"['\"](engine/(?:shared|sakhiya)/[^'\"]+)['\"]", text))
        for arr, prefix, suffix in re.findall(r"\[([^\]]+)\]\.map\(\w+\s*=>\s*`(engine/(?:shared|sakhiya)/)\$\{\w+\}([^`]+)`\)", text):
            for item in re.findall(r"['\"]([^'\"]+)['\"]", arr):
                cached.add(f"{prefix}{item}{suffix}")
    missing = [b for b in COPIES.values() if b.startswith(("web/engine/shared/", "web/engine/sakhiya/")) and b[4:] not in cached]
    if missing:
        sys.exit("Not in web/js/runtimes.js or web/sw.js: " + ", ".join(missing))
    runtimes_text = (ROOT / "web/js/runtimes.js").read_text(encoding="utf-8")
    absent = [p for p in re.findall(r"['\"]((?:js|engine)/[^'\"]+)['\"]", runtimes_text) if not (ROOT / "web" / p).exists()]
    if absent:
        sys.exit("Missing runtime files in web/: " + ", ".join(absent))
print(f"{len(COPIES)} shared files, {len(stale)} updated")
