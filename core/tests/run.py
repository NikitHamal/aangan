#!/usr/bin/env python3
"""Checks the parts of the core with real models.

    python3 core/tests/run.py build/core/aangan-core models [wine]

What the voice says, the ear has to hear; what the page shows, the eye has to read.
The translator and the dictionary are checked too when the folder has `ne-en` and `dict`. Needs Pillow.
"""
import array, json, pathlib, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont, features

program, models, *through = sys.argv[1:]
models = pathlib.Path(models)
font = pathlib.Path(__file__).parents[2] / "spec/fonts/aangan_regular.ttf"
tmp = pathlib.Path(tempfile.mkdtemp())
failed = 0


def core(what, *args):
    out = []
    for i, a in enumerate(args):
        if isinstance(a, str) and not a.isascii():
            (tmp / f"arg{i}").write_text(a, encoding="utf-8")
            a = "@" + str(tmp / f"arg{i}")
        out.append(str(a))
    r = subprocess.run([*through, program, what, str(models / {"say": "voice", "follow": "ear", "read": "eye", "type": "keys", "translate": "ne-en", "ask": "dict"}[what]), *out], capture_output=True, timeout=120)
    if r.returncode:
        sys.exit(f"{what} failed: {r.stderr.decode(errors='replace')}")
    return r.stdout.decode().replace("\r\n", "\n"), r.stderr.decode(errors="replace").strip().splitlines()[-1]


def check(name, ok, seen, time):
    global failed
    failed += not ok
    print(f"{'ok  ' if ok else 'FAIL'} {name}: {seen} ({time})")


said = "मेरो घरमा एउटा बिरालो छ"
line, time = core("say", said, "ne", "1", tmp / "a.raw")
pcm = array.array("h", (tmp / "a.raw").read_bytes())
marks = [int(m) for m in line.split(":")[1].split()]
check("voice", 24000 < len(pcm) < 24000 * 5 and len(marks) == 5 and marks == sorted(marks), line.strip(), time)
slow = array.array("h", (v for i in range(0, len(pcm) - 2, 3) for v in ((pcm[i] + pcm[i + 1]) // 2, pcm[i + 2])))
(tmp / "b.raw").write_bytes(slow.tobytes())
line, time = core("follow", tmp / "b.raw", said)
check("ear hears what was read", all(int(s) >= 60 for s in line.split("|")[0].split()), line.strip(), time)
line, time = core("follow", tmp / "b.raw", "हामी भोलि विद्यालय जान्छौँ")
check("ear notices other words", sum(int(s) >= 60 for s in line.split("|")[0].split()) <= 1, line.strip(), time)

page = Image.new("RGBA", (900, 420), "white")
draw = ImageDraw.Draw(page)
if not features.check("raqm"):
    sys.exit("Pillow needs raqm to print Devanagari")
for i, text in enumerate(["मेरो घर", "यो मेरो घर हो ।"]):
    draw.text((60, 60 + i * 130), text, "black", ImageFont.truetype(str(font), 56))
(tmp / "p.rgba").write_bytes(page.tobytes())
line, time = core("read", tmp / "p.rgba", 900, 420)
got = [l["t"] for l in json.loads(line)]
check("eye", [g.replace(" ", "") for g in got] == ["मेरोघर", "योमेरोघरहो।"], got, time)
line, time = core("type", "namaste", "mero ghar", "bidyalaya")
got = [l.split("\t")[1] for l in line.strip().split("\n")]
check("keys", got == ["नमस्ते", "मेरो घर", "विद्यालय"], got, time)
if (models / "ne-en").exists():
    line, time = core("translate", "मेरो घर ठूलो छ।")
    check("translator", "house" in line or "home" in line, line.strip(), time)
if (models / "dict").exists():
    line, time = core("ask", "open", "[]", "look", '["घरमा"]')
    line = line.strip().split("\n")[-1]
    check("dictionary", json.loads(line)["word"] == "घर", line[:80], time)
sys.exit(failed > 0)
