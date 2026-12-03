#!/usr/bin/env python3
"""Build the launcher icon for the Scratch extension docs.

Approach (see "icon making" notes): the geometry is computed here and emitted as
plain SVG, Inkscape does the rasterising, and every result is checked with pixel
statistics, because whoever runs this cannot see the picture.

Outputs, next to this script:
    scratch3-ext-docs.svg          vector master
    png/scratch3-ext-docs-<size>.png   512 256 128 64 48 32

Usage:
    python3 assets/icon/build-icon.py [--check]

--check re-validates the SVG and PNGs already on disk without rewriting them.

Requires: inkscape in PATH. Pillow is optional (validation is skipped without it).
Exit codes: 0 ok, 1 validation failed, 2 missing tool/input.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SVG_NAME = "scratch3-ext-docs.svg"
PNG_DIR = HERE / "png"
SIZES = (512, 256, 128, 64, 48, 32)

# --- geometry (all values in a 512x512 canvas) -----------------------------
CANVAS = 512
BG = dict(x=40, y=40, w=432, h=432, r=96)
BG_TOP, BG_BOTTOM = "#7C3AED", "#4C1D95"      # violet, top -> bottom
PAGE = dict(x=146, y=96, w=220, h=320, r=20)
PAGE_FILL = "#FFFFFF"
FOLD_FILL = "#D1D5DB"
FOLD = 56                                      # folded corner size
TILE = 84
TILE_GAP = 20
TILE_R = 18
TILE_COLORS = ("#FFAB19", "#4C97FF", "#4CBF56", "#9966FF")   # orange, blue, green, purple
TILE_ORIGIN = (PAGE["x"] + (PAGE["w"] - (TILE * 2 + TILE_GAP)) // 2,
               PAGE["y"] + (PAGE["h"] - (TILE * 2 + TILE_GAP)) // 2)


def tile_rects():
    """Return the four tile rectangles as (id, x, y, w, h, fill)."""
    ox, oy = TILE_ORIGIN
    out = []
    for i, colour in enumerate(TILE_COLORS):
        col, row = i % 2, i // 2
        out.append((f"tile{i + 1}",
                    ox + col * (TILE + TILE_GAP),
                    oy + row * (TILE + TILE_GAP),
                    TILE, TILE, colour))
    return out


def build_svg() -> str:
    ox, oy = TILE_ORIGIN
    px, py, pw, ph = PAGE["x"], PAGE["y"], PAGE["w"], PAGE["h"]
    tri = (f"M {px + pw - FOLD} {py} L {px + pw} {py} L {px + pw} {py + FOLD} Z")
    tiles = "\n".join(
        f'  <rect id="{tid}" x="{x}" y="{y}" width="{w}" height="{h}" rx="{TILE_R}" '
        f'fill="{fill}"/>'
        for tid, x, y, w, h, fill in tile_rects()
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="{CANVAS}" height="{CANVAS}"
     viewBox="0 0 {CANVAS} {CANVAS}">
  <title>Scratch Extensions Docs</title>
  <defs>
    <linearGradient id="bgFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="{BG_TOP}"/>
      <stop offset="1" stop-color="{BG_BOTTOM}"/>
    </linearGradient>
  </defs>
  <rect id="bg" x="{BG['x']}" y="{BG['y']}" width="{BG['w']}" height="{BG['h']}"
        rx="{BG['r']}" fill="url(#bgFill)"/>
  <rect id="page" x="{px}" y="{py}" width="{pw}" height="{ph}" rx="{PAGE['r']}"
        fill="{PAGE_FILL}"/>
  <path id="fold" d="{tri}" fill="{FOLD_FILL}"/>
{tiles}
</svg>
"""


def render(svg: Path, size: int) -> Path:
    PNG_DIR.mkdir(parents=True, exist_ok=True)
    out = PNG_DIR / f"{svg.stem}-{size}.png"
    subprocess.run(
        ["inkscape", "--export-type=png", f"--export-filename={out}",
         f"--export-width={size}", str(svg)],
        check=True, capture_output=True, text=True,
    )
    return out


def query_all(svg: Path) -> dict:
    """Bounding boxes reported by Inkscape itself: {id: (x, y, w, h)}."""
    res = subprocess.run(["inkscape", "--query-all", str(svg)],
                         check=True, capture_output=True, text=True)
    out = {}
    for line in res.stdout.strip().splitlines():
        parts = line.split(",")
        if len(parts) == 5:
            try:
                out[parts[0]] = tuple(float(v) for v in parts[1:])
            except ValueError:
                continue
    return out


def check_geometry(svg: Path) -> bool:
    boxes = query_all(svg)
    ok = True
    want = (BG["x"], BG["y"], BG["w"], BG["h"])
    got = boxes.get("bg")
    if got is None:
        print("  FAIL bg: no bounding box reported")
        return False
    if any(abs(a - b) > 0.5 for a, b in zip(got, want)):
        print(f"  FAIL bg bbox {got} != expected {want}")
        ok = False
    else:
        print(f"  OK   bg bbox {got}")
    for tid, x, y, w, h, _ in tile_rects():
        got = boxes.get(tid)
        if got is None or any(abs(a - b) > 0.5 for a, b in zip(got, (x, y, w, h))):
            print(f"  FAIL {tid} bbox {got} != expected {(x, y, w, h)}")
            ok = False
    if ok:
        print("  OK   all four tiles sit where the geometry says")
    return ok


def check_pngs() -> bool:
    try:
        from PIL import Image
    except ImportError:
        print("  SKIP pixel checks: Pillow is not installed")
        return True

    ok = True
    for size in SIZES:
        path = PNG_DIR / f"scratch3-ext-docs-{size}.png"
        if not path.is_file():
            print(f"  FAIL missing {path.name}")
            ok = False
            continue
        im = Image.open(path).convert("RGBA")
        px = im.load()
        w, h = im.size
        solid = [(x, y) for y in range(h) for x in range(w) if px[x, y][3] > 200]
        if not solid:
            print(f"  FAIL {size}px: fully transparent")
            ok = False
            continue
        xs = [p[0] for p in solid]
        ys = [p[1] for p in solid]
        cx = sum(xs) / len(xs)
        cy = sum(ys) / len(ys)
        cover = len(solid) / (w * h) * 100
        centre_off = max(abs(cx - (w - 1) / 2), abs(cy - (h - 1) / 2))
        corners = (px[0, 0][3], px[w - 1, 0][3], px[0, h - 1][3], px[w - 1, h - 1][3])
        print(f"  {size:>3}px  coverage {cover:5.1f}%  centroid ({cx:5.1f},{cy:5.1f})  "
              f"centre offset {centre_off:4.1f}px  corners {corners}")

        if cover < 60:
            print(f"  FAIL {size}px: coverage too low ({cover:.1f}%)")
            ok = False
        if centre_off > 2.0:
            print(f"  FAIL {size}px: not centred (offset {centre_off:.1f}px)")
            ok = False
        if any(corners):
            print(f"  FAIL {size}px: corners are not transparent {corners}")
            ok = False

        if size <= 64:
            scale = size / CANVAS
            hits = []
            for tid, x, y, tw, th, fill in tile_rects():
                sx = int((x + tw / 2) * scale)
                sy = int((y + th / 2) * scale)
                sx = min(max(sx, 0), w - 1)
                sy = min(max(sy, 0), h - 1)
                got = px[sx, sy][:3]
                want = tuple(int(fill[i:i + 2], 16) for i in (1, 3, 5))
                dist = sum((a - b) ** 2 for a, b in zip(got, want)) ** 0.5
                hits.append((tid, got, want, round(dist, 1)))
            bad = [h for h in hits if h[3] > 70]
            if bad:
                print(f"  FAIL {size}px: tiles not recognisable {hits}")
                ok = False
            else:
                print(f"  OK   {size}px: all four tiles still identifiable")
    return ok


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true",
                    help="validate existing outputs instead of rebuilding")
    args = ap.parse_args()

    if shutil.which("inkscape") is None:
        print("FAIL: inkscape is not in PATH", file=sys.stderr)
        return 2

    svg = HERE / SVG_NAME
    if not args.check:
        svg.write_text(build_svg(), encoding="utf-8")
        print(f"wrote {svg.relative_to(HERE.parent.parent)}")
        for size in SIZES:
            out = render(svg, size)
            print(f"rendered {out.relative_to(HERE.parent.parent)} "
                  f"({out.stat().st_size} bytes)")
    elif not svg.is_file():
        print(f"FAIL: {svg} does not exist; run without --check first", file=sys.stderr)
        return 2

    print("geometry:")
    ok = check_geometry(svg)
    print("pixels:")
    ok = check_pngs() and ok
    print("RESULT:", "ok" if ok else "failed")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
