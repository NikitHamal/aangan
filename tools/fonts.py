#!/usr/bin/env python3
"""Builds the fonts: Aangan Sans from Poppins, and Aangan Hand, the writing on the board, from Kalam.

Poppins draws १२३ in the shapes of 123. This takes the Devanagari digits, in their Nepali forms, from Noto Sans
Devanagari and puts them in. Signs of mathematics that a font lacks come from Playpen Sans and Noto Sans Math, and small
raised and lowered digits are made from the font's own. All of these are under the SIL Open Font License, and so is the result.
It also writes core/js/hand.js, how wide each letter of the hand is, so that the board is laid out the same everywhere.

    npm pack @expo-google-fonts/{poppins,kalam,playpen-sans,noto-sans-devanagari,noto-sans-math}   (unpack each into a folder of its own)
    tools/fonts.py <folder with them>        needs: pip install fonttools brotli
"""
import glob, json, pathlib, sys
from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2BC, *range(0x2010, 0x2027), 0x2032, 0x2033, 0x20AC, 0x2122, 0x2212]
MATHS = [ord(c) for c in "√π≤≥≠∞∠△∴∵→←↑↓⇒⇔↔≈∈∪∩⊥∥αβγδθλμρσφωΔΣΩ∫∂∑∆"]
SMALL = {**{ord(c): (d, 1) for c, d in zip("⁰⁴⁵⁶⁷⁸⁹⁺⁻ⁿ", "0456789+-n")}, **{ord(c): (d, 0) for c, d in zip("₀₁₂₃₄₅₆₇₈₉₊₋ₙ", "0123456789+-n")}}
LATIN += [*MATHS, *SMALL]
NAGARI = [*range(0x900, 0x980), 0x200C, 0x200D, 0x25CC]


def nepali(font):
    """What the font swaps in for Nepali text."""
    table, swaps = font["GSUB"].table, {}
    for script in table.ScriptList.ScriptRecord:
        for lang in script.Script.LangSysRecord:
            if script.ScriptTag == "dev2" and lang.LangSysTag == "NEP ":
                for i in lang.LangSys.FeatureIndex:
                    feature = table.FeatureList.FeatureRecord[i]
                    if feature.FeatureTag == "locl":
                        for n in feature.Feature.LookupListIndex:
                            for part in table.LookupList.Lookup[n].SubTable:
                                swaps.update(getattr(getattr(part, "ExtSubTable", part), "mapping", {}))
    return swaps


def add(font, code, draw, width):
    """Puts a new glyph into a font, for a sign it did not have."""
    name, pen = f"uni{code:04X}", TTGlyphPen(None)
    draw(pen)
    glyph = pen.glyph()
    font.setGlyphOrder([*font.getGlyphOrder(), name]) if name not in font.getGlyphOrder() else None
    font["glyf"].glyphs[name] = glyph
    glyph.recalcBounds(font["glyf"])
    font["hmtx"][name] = (round(width), getattr(glyph, "xMin", 0))
    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap[code] = name


def signs(font, others):
    """The signs of mathematics that are missing."""
    have, unit = font.getBestCmap(), font["head"].unitsPerEm
    for code in MATHS:
        other = next((o for o in others if code in o.getBestCmap()), None)
        if code in have or not other:
            continue
        glyphs, k = other.getGlyphSet(), unit / other["head"].unitsPerEm
        glyph, record = glyphs[other.getBestCmap()[code]], DecomposingRecordingPen(glyphs)
        glyph.draw(record)
        add(font, code, lambda pen: record.replay(TransformPen(pen, (k, 0, 0, k, 0, 0))), glyph.width * k)
    glyphs = font.getGlyphSet()
    for code, (letter, up) in SMALL.items():
        if code in have:
            continue
        glyph, record = glyphs[have[ord(letter)]], DecomposingRecordingPen(glyphs)
        glyph.draw(record)
        add(font, code, lambda pen: record.replay(TransformPen(pen, (.6, 0, 0, .6, 0, unit * (.33 if up else -.12)))), glyph.width * .62)
    return font


def ligatures(font):
    """Every ligature of a font: its table, its first letter and the ligature itself."""
    for lookup in font["GSUB"].table.LookupList.Lookup:
        for part in lookup.SubTable:
            for first, many in getattr(getattr(part, "ExtSubTable", part), "ligatures", {}).items():
                for one in list(many):
                    yield many, first, one


def clearer(font):
    """Two shapes that Poppins draws too small to tell apart in a lesson: the र in ह्र, a tick that is lost in light
    text so that गह्रौँ reads as गहौँ, becomes a full stroke; and ँ over े ै ो ौ, which runs into them, stands clear beside them."""
    have, glyf = font.getBestCmap(), font["glyf"]
    ha, ra, halant, dot, moon = (have[ord(c)] for c in "हर\u094d\u0902\u0901")
    hra = next(one.LigGlyph for _, first, one in ligatures(font) if first == ha and one.Component == [halant, ra])
    glyph = glyf[hra]
    points, ends, _ = glyph.getCoordinates(glyf)
    low = [i for i, (x, y) in enumerate(points) if 80 < y < 100 and 300 < x < 430]
    assert len(low) == 2, "the tick of the ra is not where it was"
    down = points[low[0]][1] - next(y for x, y in points if 300 < x < 320 and -100 < y < 0) - 78  # clear of the bowl below it
    for i in low:  # further along the same slope, and a little wider there
        x, y = points[i]
        glyph.coordinates[i] = (round(x - down * .86 - (8 if points[i][0] == min(points[j][0] for j in low) else 0)), y - down)
    glyph.recalcBounds(glyf)
    glyphs = font.getGlyphSet()
    record, box = DecomposingRecordingPen(glyphs), glyf[moon]
    glyphs[moon].draw(record)
    k = .74
    for many, first, one in list(ligatures(font)):
        if one.Component != [dot] or first not in [have[ord(c)] for c in "\u0947\u0948\u094b\u094c"]:
            continue
        name, pen, tail = f"{first}_moon", TTGlyphPen(None), 0 if first in (have[0x94B], have[0x94C]) else -287
        whole = DecomposingRecordingPen(glyphs)
        glyphs[first].draw(whole)
        whole.replay(pen)
        record.replay(TransformPen(pen, (k, 0, 0, k, 128 + tail - k * box.xMin, 872 - k * box.yMin)))
        font.setGlyphOrder([*font.getGlyphOrder(), name])
        glyf.glyphs[name] = pen.glyph()
        glyf[name].recalcBounds(glyf)
        font["hmtx"][name] = (font["hmtx"][first][0], glyf[name].xMin)
        kinds = font["GDEF"].table.GlyphClassDef.classDefs
        if one.LigGlyph in kinds:
            kinds[name] = kinds[one.LigGlyph]
        joined = type(one)()
        joined.Component, joined.LigGlyph = [moon], name
        many.append(joined)
    return font


def make(source, digits, called="Poppins", ours_called="Aangan Sans"):
    font, other = TTFont(source), TTFont(digits)
    swaps, glyphs, theirs = nepali(other), other.getGlyphSet(), other.getBestCmap()
    ours = font.getBestCmap()
    scale = 1.14 * 1000 / other["head"].unitsPerEm
    for code in range(0x966, 0x970):
        name = theirs[code]
        name = swaps.get(name, name)
        record, pen = DecomposingRecordingPen(glyphs), TTGlyphPen(None)
        glyphs[name].draw(record)
        record.replay(TransformPen(pen, (scale, 0, 0, scale, 0, 0)))
        glyph = pen.glyph()
        glyph.recalcBounds(font["glyf"])
        font["glyf"][ours[code]] = glyph
        font["hmtx"][ours[code]] = (round(glyphs[name].width * scale), glyph.xMin)
    for record in font["name"].names:
        if record.nameID in (1, 3, 4, 6, 16):
            record.string = str(record).replace(called, ours_called.replace(" ", "") if record.nameID == 6 else ours_called)
        if record.nameID == 0:
            record.string = str(record) + ". Digits: Copyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari)"
    return signs(clearer(font) if called == "Poppins" else font, maths)


def save(font, codes, path, flavor=None):
    options = subset.Options(layout_features=["*"], name_IDs=["*"], notdef_outline=True, hinting=False, flavor=flavor)
    cut = subset.Subsetter(options)
    cut.populate(unicodes=codes)
    cut.subset(font)
    font.flavor = flavor
    font.save(path)
    print(path.relative_to(ROOT), path.stat().st_size)


source = pathlib.Path(sys.argv[1]).resolve()
native, web = ROOT / "spec/fonts", ROOT / "web/fonts"
native.mkdir(exist_ok=True)
find = lambda k, folder: glob.glob(f"{source}/*{k}/package/{folder}/*[a-z].ttf")[0]
maths = [TTFont(find("playpen-sans", "400Regular")), TTFont(find("noto-sans-math", "400Regular"))]
css = ["/* Written by tools/fonts.py */"]
SPANS = (("nagari", NAGARI, "U+900-97F,U+200C-200D,U+25CC"), ("latin", LATIN, "U+20-7E,U+A0-17F,U+2BC,U+370-3FF,U+2010-20FF,U+2122,U+2190-22FF,U+25B3"))
for name, weight, folder in (("light", 300, "300Light"), ("regular", 400, "400Regular"), ("medium", 500, "500Medium")):
    poppins, noto = (find(k, folder) for k in ("poppins", "noto-sans-devanagari"))
    save(make(poppins, noto), LATIN + NAGARI, native / f"aangan_{name}.ttf")
    for part, codes, span in SPANS:
        save(make(poppins, noto), codes, web / f"aangan-{name}-{part}.woff2", "woff2")
        css.append(f"@font-face {{ font-family:'Aangan Sans'; font-weight:{weight}; font-display:swap; src:url('../fonts/aangan-{name}-{part}.woff2') format('woff2'); unicode-range:{span}; }}")
hand = lambda: make(find("kalam", "400Regular"), find("noto-sans-devanagari", "400Regular"), "Kalam", "Aangan Hand")
save(hand(), LATIN + NAGARI, native / "aangan_hand.ttf")
for part, codes, span in SPANS:
    save(hand(), codes, web / f"aangan-hand-{part}.woff2", "woff2")
    css.append(f"@font-face {{ font-family:'Aangan Hand'; font-display:swap; src:url('../fonts/aangan-hand-{part}.woff2') format('woff2'); unicode-range:{span}; }}")
widths = TTFont(native / "aangan_hand.ttf")
(ROOT / "core/js/hand.js").write_text("// Written by tools/fonts.py: how wide the letters of Aangan Hand are, in thousandths of its size.\nexport default " + json.dumps({chr(c): widths["hmtx"][n][0] for c, n in sorted(widths.getBestCmap().items())}, ensure_ascii=False, separators=(",", ":")) + ";\n")
(ROOT / "web/css/fonts.css").write_text("\n".join(css) + "\n")
licence = pathlib.Path(glob.glob(f"{source}/*poppins*/package/LICENSE_FONT")[0]).read_text()
first, rest = licence.split("\n", 1)
for folder in (native, web):
    (folder / "OFL.txt").write_text(first + "\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari), for the Devanagari digits and some signs\nCopyright 2014 Indian Type Foundry, for Aangan Hand (Kalam)\nCopyright 2023 The Playpen Sans Project Authors, for some signs of mathematics\n" + rest)
