"""Slice a 2x2 magenta-keyed sprite sheet into transparent pose PNGs + a portrait.

Usage: python tools/slice_sheet.py <sheet_path> <unit_id>
Outputs public/sprites/<id>/{idle,attack,hurt,victory}.png and public/portraits/<id>_sprite.png
"""
import sys
from pathlib import Path

from PIL import Image

POSES = ("idle", "attack", "hurt", "victory")


def key_magenta(img: Image.Image) -> Image.Image:
    img = img.convert("RGBA")
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            # distance from magenta; soft edge to despill fringes
            if r > 150 and b > 150 and g < 120 and abs(r - b) < 90:
                px[x, y] = (0, 0, 0, 0)
            elif r > 200 and b > 200 and g < 170:
                px[x, y] = (r, min(g + 40, 255), b - 60 if b > 60 else b, 128)
    return img


def main() -> None:
    sheet = Path(sys.argv[1])
    uid = sys.argv[2]
    root = Path(__file__).resolve().parent.parent
    img = Image.open(sheet)
    w, h = img.size
    cw, ch = w // 2, h // 2
    out = root / "public" / "sprites" / uid
    out.mkdir(parents=True, exist_ok=True)
    for i, pose in enumerate(POSES):
        cell = img.crop(((i % 2) * cw, (i // 2) * ch, (i % 2 + 1) * cw, (i // 2 + 1) * ch))
        cell = key_magenta(cell)
        bbox = cell.getbbox()
        if bbox:
            cell = cell.crop(bbox)
        cell.save(out / f"{pose}.png")
        if pose == "idle":
            head = cell.crop((0, 0, cell.width, int(cell.height * 0.45)))
            head.save(root / "public" / "portraits" / f"{uid}_sprite.png")
    print("sliced", uid, "->", out)


if __name__ == "__main__":
    main()
