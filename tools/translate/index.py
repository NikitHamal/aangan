#!/usr/bin/env python3
"""Writes index.txt next to an exported translator: which weight is where in weights.bin, for core/src/translate.cpp.

    python3 -I tools/translate/index.py <folder with encoder.onnx, cross.onnx, next.onnx>    (needs onnx)

Lines:  m <name> <in> <out> <offset> <offset of scales>      8-bit matrix, in x out, one scale for each output
        f <name> <count> <offset>                            floats
        e <name> <rows> <width> <offset> <scale> <zero>      8-bit table
"""
import pathlib, re, sys
import onnx
from onnx import numpy_helper

folder = pathlib.Path(sys.argv[1])
short = {"self_attn": "self", "encoder_attn": "cross", "q_proj": "q", "k_proj": "k", "v_proj": "v", "out_proj": "o", "self_attn_layer_norm": "self.norm", "encoder_attn_layer_norm": "cross.norm", "final_layer_norm": "ff.norm", "encoder": "e", "decoder": "d"}
lines = {}


def name(path):
    path = path.strip("/").replace("layers.", "").replace("/", ".")
    return ".".join(short.get(p, p) for p in path.split("."))


for file in ("encoder", "cross", "next"):
    graph = onnx.load(folder / f"{file}.onnx", load_external_data=False).graph
    at = {t.name: t for t in graph.initializer}
    where = lambda t: int(next((e.value for e in at[t].external_data if e.key == "offset"), -1))
    one = lambda t: numpy_helper.to_array(at[t]).item()
    for t in at.values():
        if t.external_data and re.match(r"(encoder|decoder)\..*(bias|weight)$", t.name):
            lines[f"f {name(t.name)}"] = f"{t.dims[0]} {where(t.name)}"
        elif t.name.endswith("_quantized") and len(t.dims) == 2 and t.data_type == 2:
            what = "e.table" if "embed_tokens" in t.name and file == "encoder" else "d.table" if "lm_head" in t.name else f"{file[0] if file == 'encoder' else 'd'}.places"
            root = t.name[:-len("quantized")]
            lines[f"e {what}"] = f"{t.dims[0]} {t.dims[1]} {where(t.name)} {one(root + 'scale')!r} {one(root + 'zero_point')}"
    for n in graph.node:
        if n.op_type == "MatMulInteger" and n.input[1] in at:
            t = at[n.input[1]]
            role = name(re.sub(r"/MatMul.*", "", n.output[0])).replace("lm_head", "d.head")
            lines[f"m {role}"] = f"{t.dims[0]} {t.dims[1]} {where(t.name)} {where(t.name.replace('quantized', 'scale'))}"
assert not any("-1" in v.split() for v in lines.values())
(folder / "index.txt").write_text("".join(f"{k} {v}\n" for k, v in lines.items()))
print(len(lines), "tensors")
