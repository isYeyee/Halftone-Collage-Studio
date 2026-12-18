"""Prepare web-sized assets.

    pip install pillow numpy scipy
    python scripts/prepare_assets.py wash
    python scripts/prepare_assets.py photos <folder of jpgs> public/assets/samples/<name>

wash   : public/assets/wash/*.png -> public/assets/wash/clean/*.png. Removes specks and
         scanner lines, crops to the paper, fills hidden pixels with the paper tone
         (port of scripts/hcollage/paper.py `load` in halftone-collage-skill).
photos : EXIF-rotated, 2000 px long side, metadata stripped, WebP.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]


def wash():
    src = ROOT / "public/assets/wash"
    for f in sorted(src.glob("*.png")):
        a = np.asarray(Image.open(f).convert("RGBA")).astype(np.float32) / 255
        A, G = a[..., 3], a[..., :3].mean(-1)
        lab, n = ndimage.label(A > 0.5, np.ones((3, 3)))
        area = np.bincount(lab.ravel(), minlength=n + 1)
        area[0] = 0
        A = A * ndimage.binary_dilation((area >= 0.005 * area.max())[lab], np.ones((5, 5)))
        ys, xs = np.where(A > 0.02)
        box = slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1)
        A, G = A[box], G[box]
        G = np.where(A > 0.5, G, np.median(G[A > 0.9]))
        im = Image.fromarray((np.dstack([G, A]) * 255).round().astype(np.uint8), "LA")
        im.thumbnail((2048, 2048), Image.LANCZOS)
        out = src / "clean" / f.name
        out.parent.mkdir(exist_ok=True)
        im.save(out, optimize=True)
        print(out.relative_to(ROOT), im.size, f"{out.stat().st_size / 1e3:.0f} kB")


def photos(src, dst):
    dst = Path(dst)
    dst.mkdir(parents=True, exist_ok=True)
    for i, f in enumerate(sorted(Path(src).glob("*.jpg")), 1):
        im = ImageOps.exif_transpose(Image.open(f)).convert("RGB")
        im.thumbnail((2000, 2000), Image.LANCZOS)
        out = dst / f"{i}.webp"
        im.save(out, quality=78, method=6)
        print(out, im.size, f"{out.stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    {"wash": wash, "photos": photos}[sys.argv[1]](*sys.argv[2:])
