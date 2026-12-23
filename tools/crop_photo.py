#!/usr/bin/env python3
"""Crop Navya's portrait into the two assets the site uses.

Usage:  python3 tools/crop_photo.py path/to/photo.jpg

Writes:
  assets/navya.jpg         720x900 (4:5) hero "camera feed" crop
  assets/navya-avatar.jpg  320x320 face crop for the contact section

Crop boxes are tuned for the original portrait (960x1280, subject standing
right of centre in front of the tiled building) and scale to any resolution
of that same photo. The detection-box overlay positions in css/style.css
(--px/--py/--fx/--fy...) match this crop.
"""
import sys
from pathlib import Path
from PIL import Image, ImageOps

REF_W, REF_H = 960, 1280
HERO_BOX = (300, 560, 860, 1260)     # 560x700 -> 4:5
AVATAR_BOX = (438, 640, 698, 900)    # 260x260 around the face

def scaled(box, sx, sy):
    l, t, r, b = box
    return (round(l * sx), round(t * sy), round(r * sx), round(b * sy))

def main(src):
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    sx, sy = im.width / REF_W, im.height / REF_H
    out = Path(__file__).resolve().parent.parent / "assets"
    hero = im.crop(scaled(HERO_BOX, sx, sy)).resize((720, 900), Image.LANCZOS)
    hero.save(out / "navya.jpg", quality=86, optimize=True, progressive=True)
    av = im.crop(scaled(AVATAR_BOX, sx, sy)).resize((320, 320), Image.LANCZOS)
    av.save(out / "navya-avatar.jpg", quality=86, optimize=True, progressive=True)
    print("wrote", out / "navya.jpg", "and", out / "navya-avatar.jpg")

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
