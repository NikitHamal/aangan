#!/usr/bin/env python3
"""Cuts the five scenes of the frieze from Kailari (drawn by Mitthu Tharu, CC BY-NC 4.0) into web/art.

The photographed paper is lifted to white so that the scenes stand next to each other as one long wall
painting. The red and green triangle border is drawn by each app. Needs tools/content/content.py fetch.
"""
import json, pathlib, sys
from PIL import Image, ImageFilter
sys.path.insert(0, str(pathlib.Path(__file__).parent / "content"))
import content

HEIGHT = 420
# page, crop in thousandths of the page (x0, y0, x1, y1), and where to look first (thousandths of the scene)
SCENES = [("village", 18, (0, 232, 618, 806), 400), ("family", 4, (0, 195, 910, 822), 560), ("children", 8, (0, 232, 1000, 812), 200),
          ("journey", 5, (0, 222, 1000, 818), 790), ("friends", 21, (199, 228, 995, 706), 560)]


def main():
    import io
    import numpy as np
    book = next(b for b in json.loads((content.HERE / "books.json").read_text()) if b["id"].startswith(content.FIRST))
    keys = content.align(content.load(book["id"]))[1]
    folder = content.HERE.parent.parent / "web/art"
    out = []
    for name, page, (x0, y0, x1, y1), focus in SCENES:
        image = Image.open(io.BytesIO(content.get(keys[page - 1] + "=w2400", content.CACHE / "kailari-big" / f"{page:02d}.img"))).convert("RGB")
        w, h = image.size
        image = image.crop((x0 * w // 1000, y0 * h // 1000, x1 * w // 1000, y1 * h // 1000))
        small = image.resize((image.width // 6, image.height // 6), Image.BOX).filter(ImageFilter.MaxFilter(21)).filter(ImageFilter.GaussianBlur(10)).resize(image.size)
        a, paper = np.asarray(image, float), np.maximum(np.asarray(small, float), 200)
        v = np.clip(a / paper, 0, 1)
        v = np.clip((v - 0.02) / 0.90, 0, 1)
        if name == "friends":  # the end of another border hangs into this scene
            v[: int(v.shape[0] * 0.31), int(v.shape[1] * 0.08):int(v.shape[1] * 0.245)] = 1
        # the outer edges fade to paper so that neighbours meet without a seam
        n = 26
        edge = np.minimum(np.arange(v.shape[1]), np.arange(v.shape[1])[::-1]).clip(0, n) / n
        v = 1 - (1 - v) * edge[None, :, None]
        done = Image.fromarray((v * 255).astype("uint8"))
        done = done.resize((round(done.width * HEIGHT / done.height), HEIGHT), Image.LANCZOS)
        done.save(folder / f"{name}.webp", quality=74, method=6)
        out.append({"name": name, "w": done.width, "h": HEIGHT, "focus": focus})
    (folder / "frieze.json").write_text(json.dumps({"credit": "Kailari, drawn by Mitthu Tharu. Srijanalaya and The Asia Foundation, CC BY-NC 4.0", "scenes": out}) + "\n")


main()
