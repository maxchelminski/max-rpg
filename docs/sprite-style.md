# Sprite Style Brief (v3 — Photorealistic Digitized Photo-Sprite)

Shared by every character prompt. The user rejected cartoon/chibi **and** painterly-illustrated styles: sprites must look like **real photographed people in physical cosplay outfits**, treated with a subtle film-grain/artistic filter (digitized live-action RPG sprite, matching the photographic realism of `inspiration1.png`).

## Style
- **Real DSLR studio photograph** of the actual person from the reference photos wearing real physical fabric, leather, and metal costume pieces.
- **Subtle artistic filter:** light film grain / soft tonal grading (just slightly filtered/digitized), NO cel shading, NO comic/cartoon outlines, NO anime/illustrated faces, NO stylized eyes.
- Real adult proportions (~7–7.5 heads tall), exact facial structure, skin texture, hair, glasses, and build matched to the reference photos.
- Even neutral studio lighting across all 4 cells so the cutout sits naturally in 3D arenas.

## Layout (critical, so `tools/slice_sheet.py` works)
- ONE image, strict **2×2 grid** of four EQUAL square cells, no borders, dividers, text, or labels.
- Same real person, same costume, same scale/camera distance, and same lighting in every cell; full body fully inside each cell with margin.
- Background: perfectly flat solid magenta `#FF00FF` (no gradient, no cast shadow on background, no magenta on the character).
  - **Top-Left (`idle1`):** Standing battle-ready stance A (3/4 view facing right, weight slightly back, prop held ready).
  - **Top-Right (`idle2`):** 2-frame idle animation partner B (weight shifted slightly forward, knees slightly bent, hands/prop/cloak subtly lifted for rhythmic breathing sway).
  - **Bottom-Left (`attack`):** Dynamic attack/cast lunge thrusting weapon/prop forward.
  - **Bottom-Right (`hurt`):** Recoiling / defensive guard stance bracing for impact.

## Generation Priority Order
1. **Zach** *(v3 style check — one-off test first!)*
2. **Ben**
3. **Bosses:** Siegel → Ethan (Major) → Ethan (Maione) → Steven → Ayako → Emperor Maximilian Chelminski
4. **Remaining Allies:** Tom → Josh → Izzy → Noah → Alex → Kent

## Approved Design Tweaks
- **Zach:** Fur-trimmed dark hoodie-cloak (hood UP like `zach.jpg`), League of Legends Bronze 4 shield emblem on taped cardboard pauldron, plain black tea thermos, glowing binder-clip contract scroll.
- **Ben:** Prius Pope — cream-and-gold papal vestment over leather driving jacket, receipt sash, chrome Prius-badge kite shield, leather ledger tome.
- **Siegel:** Sonic merch hoodie, lopsided cardboard gold crown, wired GameCube controller flail, Honeywell N95 lanyard.
- **Tom:** Solomon-from-Deadlock aesthetic mixed with tech-necromancer server-rack motifs.
- **Ayako:** Fantastical **feminine** plague-doctor aesthetic blended with biotech/CRISPR lab details.
- **Max:** Regal emperor attire (crown/mantle/ornate staff) — NOT copying `inspiration1.png` robes/mask.
- **Josh:** Never call him "Jogo".
