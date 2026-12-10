# Draws the app icons in icons/ (like the section headings of the PDF: red on yellow, framed).
# Usage: python tools/make-icons.py fonts/lmroman10-bold.woff icons
import sys
from PIL import Image, ImageDraw, ImageFont
font_path, out_dir = sys.argv[1], sys.argv[2]

def icon(size, maskable=False, frame=True):
    img = Image.new("RGB", (size, size), "#ffff00")
    d = ImageDraw.Draw(img)
    # maskable icons get cropped to a circle/rounded shape: keep the content in the inner 80 %
    inner = size * (0.62 if maskable else 0.84)
    off = (size - inner) / 2
    if frame:
        w = max(2, round(size * 0.035))
        d.rectangle([off, off, off + inner - 1, off + inner - 1], outline="#ff0000", width=w)
    font = ImageFont.truetype(font_path, round(inner * 0.78))
    l, t, r, b = d.textbbox((0, 0), "R", font=font)
    d.text(((size - (r - l)) / 2 - l, (size - (b - t)) / 2 - t), "R", font=font, fill="#ff0000")
    return img

icon(192).save(f"{out_dir}/icon-192.png")
icon(512).save(f"{out_dir}/icon-512.png")
icon(512, maskable=True).save(f"{out_dir}/icon-maskable-512.png")
icon(180).save(f"{out_dir}/apple-touch-icon.png")

icon(32).save(f"{out_dir}/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("ok")
