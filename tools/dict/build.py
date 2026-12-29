#!/usr/bin/env python3
"""Builds web/models/dict/words.tsv: build.py <wiktionary.jsonl> <ne-en.tsv> <en-ne.tsv>

Entries written by people come from the Nepali section of Wiktionary (kaikki.org extract, CC BY-SA). For frequent words it does not
have, IndicTrans2 supplies a meaning, marked m so that the app can say so. A machine meaning is checked by
translating it back. Names come back as a different spelling of themselves, and those are left out.  Line: word, w or m, part of speech, meanings split by "; "."""
import collections, difflib, json, re, sys
wik, forth, back = sys.argv[1:]
NE = re.compile(r"[\u0900-\u0963 -]+$")
people, rows = {}, []
for line in open(wik, encoding="utf8"):
    d = json.loads(line)
    w = d["word"]
    if not NE.match(w) or d.get("pos") in ("character", "symbol", "suffix", "prefix", "letter", "punct"):
        continue
    means = []
    for s in d.get("senses", []):
        if s.get("form_of") or "romanization" in s.get("tags", []):
            continue
        for g in s.get("glosses", [])[-1:]:
            g = re.sub(r"\s+", " ", g).strip(" .;").replace("; ", ", ")
            if g and len(g) < 160 and g not in means:
                means.append(g)
    if means:
        rows.append((w, "w", d.get("pos", ""), means[:6]))
        people[w] = True
def tidy(s):
    s = re.sub(r"[.!?,;]+$", "", s.strip())
    s = re.sub(r"^(The|the|A|a|An|an)\s+", "", s)
    return s if re.search(r"\b[A-Z]{2,}|\d", s) else s[:1].lower() + s[1:]
stem = lambda w: re.sub(r"(हरू|लाई|बाट|सँग|को|का|की|ले|मा)$", "", w)
again = {}
for line in open(back, encoding="utf8"):
    e, n = line.rstrip("\n").split("\t")
    again[e] = re.sub(r"[।.,!?]+$", "", n.strip())
kept, sources = 0, collections.defaultdict(list)
for n, line in enumerate(open(forth, encoding="utf8")):
    w, e = line.rstrip("\n").split("\t")
    m = tidy(e)
    turned = again.get(m.lower())
    if turned:
        sources[m.lower()].append(w)
    if w in people or not m or not turned:
        continue
    same = stem(turned) == stem(w)
    if same or (n < 9000 and difflib.SequenceMatcher(None, stem(turned), stem(w)).ratio() < .6):
        rows.append((w, "m", "", [m])); kept += 1
for e, n in sorted(again.items()):
    froms = sources.get(e, [])
    if NE.match(n) and len(n.split()) < 3 and len(e) > 1 and (any(stem(w) == stem(n) for w in froms) or not any(difflib.SequenceMatcher(None, stem(n), stem(w)).ratio() >= .6 for w in froms)):
        rows.append((e, "m", "", [n]))
open("web/models/dict/words.tsv", "w", encoding="utf8").write("".join(f"{w}\t{k}\t{p}\t{'; '.join(m)}\n" for w, k, p, m in rows))
print(len(people), "words by people,", kept, "by machine from Nepali,", len(rows), "lines")
