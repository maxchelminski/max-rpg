"""Draw a free (no image-quota) 2x2 pose guide for animated digitized photo-sprites.

Layout:
  Top-Left:     idle1  (ready stance A)
  Top-Right:    idle2  (2-frame idle bounce / breathing shift B)
  Bottom-Left:  attack (lunging forward / casting)
  Bottom-Right: hurt   (recoiling / arms raised guard)
"""
from pathlib import Path

from PIL import Image, ImageDraw

S = 512
MAG = (255, 0, 255)
FIG = (42, 42, 42)
HEAD_ACCENT = (70, 70, 70)


def figure(d: ImageDraw.ImageDraw, ox: int, oy: int, pose: str) -> None:
    cx = ox + S // 2
    base = oy + S - 36
    if pose == "idle1":
        head_y = oy + 82
        sh = (cx - 4, head_y + 52)
        hip = (cx - 6, base - 156)
        d.ellipse((cx - 32, head_y - 30, cx + 28, head_y + 30), fill=HEAD_ACCENT)
        d.line((cx - 2, head_y + 28, *sh), fill=FIG, width=20)
        d.line((*sh, *hip), fill=FIG, width=42)
        d.line((*sh, cx - 50, sh[1] + 108), fill=FIG, width=18)
        d.line((*sh, cx + 52, sh[1] + 92), fill=FIG, width=18)
        d.line((*hip, cx - 34, base), fill=FIG, width=24)
        d.line((*hip, cx + 32, base), fill=FIG, width=24)
    elif pose == "idle2":
        # Subtle breathing/weight-forward shift for 2-frame idle loop
        head_y = oy + 96
        sh = (cx + 8, head_y + 50)
        hip = (cx + 4, base - 146)
        d.ellipse((cx - 22, head_y - 30, cx + 38, head_y + 30), fill=HEAD_ACCENT)
        d.line((cx + 8, head_y + 28, *sh), fill=FIG, width=20)
        d.line((*sh, *hip), fill=FIG, width=42)
        d.line((*sh, cx - 44, sh[1] + 86), fill=FIG, width=18)
        d.line((*sh, cx + 68, sh[1] + 72), fill=FIG, width=18)
        d.line((*hip, cx - 42, base), fill=FIG, width=24)
        d.line((*hip, cx + 42, base), fill=FIG, width=24)
    elif pose == "attack":
        head_y = oy + 92
        sh = (cx + 16, head_y + 50)
        hip = (cx - 8, base - 146)
        d.ellipse((cx - 12, head_y - 30, cx + 48, head_y + 30), fill=HEAD_ACCENT)
        d.line((cx + 18, head_y + 28, *sh), fill=FIG, width=20)
        d.line((*sh, *hip), fill=FIG, width=42)
        d.line((*sh, cx + 148, sh[1] - 6), fill=FIG, width=18)
        d.line((*sh, cx - 64, sh[1] + 84), fill=FIG, width=18)
        d.line((*hip, cx - 86, base), fill=FIG, width=24)
        d.line((*hip, cx + 84, base - 8), fill=FIG, width=24)
    else:  # hurt
        head_y = oy + 102
        sh = (cx - 14, head_y + 52)
        hip = (cx - 6, base - 144)
        d.ellipse((cx - 46, head_y - 30, cx + 14, head_y + 30), fill=HEAD_ACCENT)
        d.line((cx - 14, head_y + 28, *sh), fill=FIG, width=20)
        d.line((*sh, *hip), fill=FIG, width=42)
        d.line((*sh, cx + 30, sh[1] - 28), fill=FIG, width=18)
        d.line((*sh, cx + 52, sh[1] - 12), fill=FIG, width=18)
        d.line((*hip, cx - 54, base), fill=FIG, width=24)
        d.line((*hip, cx + 26, base), fill=FIG, width=24)


def main() -> None:
    img = Image.new("RGB", (S * 2, S * 2), MAG)
    d = ImageDraw.Draw(img)
    for i, pose in enumerate(("idle1", "idle2", "attack", "hurt")):
        figure(d, (i % 2) * S, (i // 2) * S, pose)
    out = Path(__file__).resolve().parent.parent / "docs" / "pose-guide.png"
    img.save(out)
    print("saved", out)


if __name__ == "__main__":
    main()
