#!/usr/bin/env python3
"""Checks spec/strings.txt and writes spec/strings.json, which all three apps read.

One text per line: key | English | Nepali. {n} and similar are filled in by the app.
"""
import json, pathlib, re, sys
ROOT = pathlib.Path(__file__).parent.parent
en, ne = {}, {}
for number, line in enumerate((ROOT / "spec/strings.txt").read_text().splitlines(), 1):
    if not line.strip() or line.startswith("#"):
        continue
    key, a, b = (x.strip() for x in line.split(" | "))
    if key in en or set(re.findall(r"{\w+}", a)) != set(re.findall(r"{\w+}", b)) or "—" in a + b:
        sys.exit(f"strings.txt:{number}: repeated key, different blanks or a long dash: {line}")
    en[key], ne[key] = a.replace("\\n", "\n"), b.replace("\\n", "\n")
(ROOT / "spec/strings.json").write_text(json.dumps({"en": en, "ne": ne}, ensure_ascii=False, indent=0) + "\n")
print(len(en), "texts")
