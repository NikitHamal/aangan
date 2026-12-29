#!/usr/bin/env python3
"""Writes core/js/pictures.js: the drawings that the board knows by name, taken from Lucide (ISC licence).

    npm pack lucide-static   (unpack it)
    tools/pictures.py <its folder>        needs: pip install fonttools

Each drawing is a list of strokes on a grid of 24: a start point and then cubic curves of six numbers each.
"""
import json, pathlib, sys
from fontTools.pens.recordingPen import RecordingPen
from fontTools.svgLib.path import parse_path

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Our name: theirs. The names are plain words, because the teacher picks from them.
NAMES = """sun moon star cloud rain:cloud-rain storm:cloud-lightning snow:snowflake wind rainbow drop:droplet water:waves-horizontal
mountain tree:tree-deciduous pine:tree-pine leaf plant:sprout flower wheat fish bird cat dog rabbit turtle bug worm snail egg bone
house school building hospital shop:store tractor car bus motorbike plane ship rocket train:train-front person:user people:users baby heart
brain eye ear hand book:book-open pencil ruler calculator clock calendar earth map flag bulb:lightbulb battery plug lightning:zap
fire:flame thermometer magnet atom flask:flask-conical microscope telescope tube:test-tube scale gear:cog hammer key lock coins
basket:shopping-basket apple carrot cup:cup-soda bowl:soup spoon:utensils milk phone:smartphone laptop camera ball:volleyball trophy bell
letter:mail orbit satellite recycle factory umbrella glasses shirt gift dna pill syringe bed door:door-open lamp tv radio""".split()


def strokes(node):
    kind, a = node
    f = lambda k, other=0: float(a.get(k, other))
    if kind == "path":
        d = a["d"]
    elif kind in ("circle", "ellipse"):
        x, y, rx, ry = f("cx"), f("cy"), f("r") or f("rx"), f("r") or f("ry")
        d = f"M{x + rx} {y}A{rx} {ry} 0 0 1 {x - rx} {y}A{rx} {ry} 0 0 1 {x + rx} {y}"
    elif kind == "line":
        d = f"M{a['x1']} {a['y1']}L{a['x2']} {a['y2']}"
    elif kind == "rect":
        x, y, w, h, r = f("x"), f("y"), f("width"), f("height"), f("rx") or f("ry")
        d = f"M{x + r} {y}h{w - 2 * r}" + (f"a{r} {r} 0 0 1 {r} {r}" if r else "") + f"v{h - 2 * r}" + (f"a{r} {r} 0 0 1 {-r} {r}" if r else "") + f"h{2 * r - w}" + (f"a{r} {r} 0 0 1 {-r} {-r}" if r else "") + f"v{2 * r - h}" + (f"a{r} {r} 0 0 1 {r} {-r}" if r else "")
    else:
        d = "M" + " ".join(a["points"].split()) + ("Z" if kind == "polygon" else "")
    pen = RecordingPen()
    parse_path(d, pen)
    out, at = [], (0, 0)
    for op, points in pen.value:
        if op == "moveTo":
            out.append([*points[0]]); first = at = points[0]
        elif op == "lineTo" or op == "closePath":
            to = points[0] if points else first
            if to != at:
                out[-1] += [at[0] + (to[0] - at[0]) / 3, at[1] + (to[1] - at[1]) / 3, at[0] + (to[0] - at[0]) * 2 / 3, at[1] + (to[1] - at[1]) * 2 / 3, *to]
            at = to
        elif op == "curveTo":
            out[-1] += [v for p in points for v in p]; at = points[-1]
        elif op == "qCurveTo":
            (q, to) = points
            out[-1] += [at[0] + (q[0] - at[0]) * 2 / 3, at[1] + (q[1] - at[1]) * 2 / 3, to[0] + (q[0] - to[0]) * 2 / 3, to[1] + (q[1] - to[1]) * 2 / 3, *to]; at = to
    return [[round(v, 2) for v in s] for s in out if len(s) > 2]


nodes, all_ = json.loads((pathlib.Path(sys.argv[1]) / "icon-nodes.json").read_text()), {}
for pair in NAMES:
    ours, _, theirs = pair.partition(":")
    all_[ours] = [s for n in nodes[theirs or ours] for s in strokes(n)]
rows = ",\n".join(f"{json.dumps(k)}:{json.dumps(v, separators=(',', ':'))}" for k, v in all_.items())
path = ROOT / "core/js/pictures.js"
path.write_text("// Written by tools/pictures.py from Lucide (ISC licence, core/third_party/board/LICENSES.txt).\nexport default {\n" + rows + "\n};\n")
print(len(all_), "drawings,", path.stat().st_size, "bytes")
