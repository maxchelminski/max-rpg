"""Slice a 2x2 magenta-keyed animated sprite sheet into transparent pose PNGs + portrait.

Uses BFS border flood-fill keying from all 4 edges + 1px magenta fringe despill
so interior purple/glow details are preserved.

Usage: python tools/slice_sheet.py <sheet_path> <unit_id>
Outputs:
  public/sprites/<id>/{idle1,idle2,attack,hurt,idle}.png
  public/portraits/<id>_sprite.png
"""
from collections import deque
from pathlib import Path
import shutil
import sys

from PIL import Image

POSES = ("idle1", "idle2", "attack", "hurt")


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    """Generous check for JPEG-compressed #FF00FF studio background pixels."""
    return r > 155 and b > 140 and g < 115 and abs(r - b) < 95 and (r - g) > 70 and (b - g) > 55


def is_magenta_fringe(r: int, g: int, b: int) -> bool:
    return r > 120 and b > 110 and g < min(r, b) - 25


def flood_key_magenta(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    def try_push(x: int, y: int) -> None:
        if 0 <= x < w and 0 <= y < h and not visited[y][x]:
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b):
                visited[y][x] = True
                q.append((x, y))

    for x in range(w):
        try_push(x, 0)
        try_push(x, h - 1)
    for y in range(h):
        try_push(0, y)
        try_push(w - 1, y)

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        try_push(cx - 1, cy)
        try_push(cx + 1, cy)
        try_push(cx, cy - 1)
        try_push(cx, cy + 1)

    # Second pass: clear enclosed pockets of pure studio magenta (e.g. between legs & cloak)
    for y in range(h):
        for x in range(w):
            if visited[y][x]:
                continue
            r, g, b, _ = px[x, y]
            if r > 205 and b > 195 and g < 65 and abs(r - b) < 55:
                visited[y][x] = True
                px[x, y] = (0, 0, 0, 0)

    # 1px boundary despill to suppress pink JPEG halos on hair/fur edges
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if not (
                visited[y][x - 1]
                or visited[y][x + 1]
                or visited[y - 1][x]
                or visited[y + 1][x]
            ):
                continue
            if is_magenta_fringe(r, g, b):
                # Clamp R and B toward G so edge reflects neutral shadow instead of pink
                neutral = g + (min(r, b) - g) // 4
                nr = min(r, neutral + 12)
                nb = min(b, neutral + 12)
                px[x, y] = (nr, g, nb, 165)

    return rgba


def save_portrait_crop(idle_cell: Image.Image, out_path: Path) -> None:
    """Create a crisp square head-and-shoulders icon straight from idle1."""
    bbox = idle_cell.getbbox()
    cropped = idle_cell.crop(bbox) if bbox else idle_cell
    cw, ch = cropped.size
    head_h = max(1, int(ch * 0.38))
    side = max(head_h, min(cw, int(head_h * 1.05)))
    left = max(0, (cw - side) // 2)
    right = min(cw, left + side)
    top = 0
    bottom = min(ch, side)
    head = cropped.crop((left, top, right, bottom))

    # Place onto subtle dark square backing so UI icons look unified
    size = 256
    canvas = Image.new("RGBA", (size, size), (14, 20, 38, 255))
    head.thumbnail((size - 8, size - 8), Image.Resampling.LANCZOS)
    ox = (size - head.width) // 2
    oy = size - head.height
    canvas.alpha_composite(head, (ox, oy))
    canvas.save(out_path)


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit("Usage: python tools/slice_sheet.py <sheet_path> <unit_id>")
    sheet = Path(sys.argv[1])
    uid = sys.argv[2]
    root = Path(__file__).resolve().parent.parent
    img = Image.open(sheet)
    w, h = img.size
    cw, ch = w // 2, h // 2

    out = root / "public" / "sprites" / uid
    out.mkdir(parents=True, exist_ok=True)
    portraits_dir = root / "public" / "portraits"
    portraits_dir.mkdir(parents=True, exist_ok=True)

    for i, pose in enumerate(POSES):
        cell = img.crop(((i % 2) * cw, (i // 2) * ch, (i % 2 + 1) * cw, (i // 2 + 1) * ch))
        keyed = flood_key_magenta(cell)
        bbox = keyed.getbbox()
        trimmed = keyed.crop(bbox) if bbox else keyed
        trimmed.save(out / f"{pose}.png")
        if pose == "idle1":
            shutil.copy2(out / "idle1.png", out / "idle.png")
            save_portrait_crop(trimmed, portraits_dir / f"{uid}_sprite.png")

    print(f"sliced {uid} -> {out} (+ {portraits_dir / f'{uid}_sprite.png'})")


if __name__ == "__main__":
    main()
