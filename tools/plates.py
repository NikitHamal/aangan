"""Packs the pictures that tools/plates.cjs made as lossless WebP into web/art/plates."""
import pathlib, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
source = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/plates-out')
target = pathlib.Path(__file__).parent.parent / 'web/art/plates'
target.mkdir(parents=True, exist_ok=True)


def pack(png):
    webp = target / (png.stem + '.webp')
    Image.open(png).convert('RGBA').save(webp, lossless=True, quality=100, method=6)
    return webp.stat().st_size


if __name__ == '__main__':
    with ProcessPoolExecutor() as pool:
        sizes = list(pool.map(pack, sorted(source.glob('*.png'))))
    print(len(sizes), 'pictures,', round(sum(sizes) / 1000), 'kB')
