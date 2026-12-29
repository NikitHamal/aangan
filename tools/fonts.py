#!/usr/bin/env python3
"""Builds the Aangan Sans fonts: Poppins, with the digits a Nepali child learns.

Poppins draws १२३ in the shapes of 123. This takes the Devanagari digits, in their Nepali forms, from Noto Sans
Devanagari and puts them in. Both fonts are under the SIL Open Font License, and so is the result.

    npm pack @expo-google-fonts/poppins @expo-google-fonts/noto-sans-devanagari   (unpack both)
    tools/fonts.py <folder with both>        needs: pip install fonttools brotli
"""
import glob, pathlib, shutil, sys
from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2BC, *range(0x2010, 0x2027), 0x2032, 0x2033, 0x20AC, 0x2122, 0x2212]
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


def make(source, digits):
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
            record.string = str(record).replace("Poppins", "AanganSans" if record.nameID == 6 else "Aangan Sans")
        if record.nameID == 0:
            record.string = str(record) + ". Digits: Copyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari)"
    return font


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
css = ["/* Written by tools/fonts.py */"]
for name, weight, folder in (("light", 300, "300Light"), ("regular", 400, "400Regular"), ("medium", 500, "500Medium")):
    poppins, noto = (glob.glob(f"{source}/*{k}*/package/{folder}/*[a-z].ttf")[0] for k in ("poppins", "noto"))
    save(make(poppins, noto), LATIN + NAGARI, native / f"aangan_{name}.ttf")
    for part, codes, span in (("nagari", NAGARI, "U+900-97F,U+200C-200D,U+25CC"), ("latin", LATIN, "U+20-7E,U+A0-17F,U+2BC,U+2010-2026,U+2032-2033,U+20AC,U+2122,U+2212")):
        save(make(poppins, noto), codes, web / f"aangan-{name}-{part}.woff2", "woff2")
        css.append(f"@font-face {{ font-family:'Aangan Sans'; font-weight:{weight}; font-display:swap; src:url('../fonts/aangan-{name}-{part}.woff2') format('woff2'); unicode-range:{span}; }}")
(ROOT / "web/css/fonts.css").write_text("\n".join(css) + "\n")
licence = pathlib.Path(glob.glob(f"{source}/*poppins*/package/LICENSE_FONT")[0]).read_text()
first, rest = licence.split("\n", 1)
for folder in (native, web):
    (folder / "OFL.txt").write_text(first + "\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari), for the Devanagari digits\n" + rest)
