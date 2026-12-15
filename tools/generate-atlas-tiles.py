#!/usr/bin/env python3
"""Generate lazy icon-atlas tiles for GTNH Atlas.

The published icon atlases are single 8192px-wide lossless WebP sprites
(14.9 MB / 25.2 MB); browsers must download and decode the whole sprite
(~175-215 MB decoded, taller than many phone GPUs' 4096px texture limit)
before any icon can render. This tool slices each atlas into 1024x1024
lossless WebP tiles (32x32 icons each) with one ffmpeg decode pass, and
records per-tile SHA-256 hashes in data/manifest.json under
`atlasTiles`. At runtime `setIcon` loads only the tile(s) an icon falls
in. The full atlas.webp stays in the repo as the generation source and
fallback for datasets without tiles.

Requires ffmpeg (with libwebp) and ffprobe on PATH
(Termux: pkg install ffmpeg). Run: python3 tools/generate-atlas-tiles.py [--check]
"""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TILE = 1024
ICON = 32


def probe_size(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height", "-of", "json", str(path)],
        capture_output=True, text=True, check=True).stdout
    s = json.loads(out)["streams"][0]
    return int(s["width"]), int(s["height"])


def tile_relpath(dataset_id, row, col):
    return f"data/tiles/{dataset_id}/tile-{row}-{col}.webp"


def generate_tiles(atlas_path, dest_dir):
    """One ffmpeg decode pass -> N crop outputs. Returns [(row, col, w, h, bytes)]."""
    width, height = probe_size(atlas_path)
    cols = -(-width // TILE)
    rows = -(-height // TILE)
    dest_dir.mkdir(parents=True, exist_ok=True)
    count = rows * cols
    filters = [f"[0:v]split={count}" + "".join(f"[s{i}]" for i in range(count))]
    outputs = []
    idx = 0
    for r in range(rows):
        for c in range(cols):
            w = min(TILE, width - c * TILE)
            h = min(TILE, height - r * TILE)
            filters.append(f"[s{idx}]crop={w}:{h}:{c * TILE}:{r * TILE}[f{idx}]")
            outputs += ["-map", f"[f{idx}]", "-frames:v", "1", "-c:v", "libwebp",
                        "-lossless", "1", str(dest_dir / f"tile-{r}-{c}.webp")]
            if idx < count - 1:
                pass
            idx += 1
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(atlas_path),
           "-filter_complex", ";".join(filters), *outputs]
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    tiles = []
    for r in range(rows):
        for c in range(cols):
            p = dest_dir / f"tile-{r}-{c}.webp"
            tiles.append((r, c, min(TILE, width - c * TILE), min(TILE, height - r * TILE), p.read_bytes()))
    return width, height, cols, rows, tiles


def main():
    check_only = "--check" in sys.argv
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise SystemExit("ffmpeg/ffprobe not found on PATH (Termux: pkg install ffmpeg)")
    manifest = json.loads((ROOT / "data/manifest.json").read_text())
    with tempfile.TemporaryDirectory(prefix="atlas-tiles-") as td:
        tmp = Path(td)
        for dataset in manifest["datasets"]:
            if not dataset.get("available"):
                continue
            atlas_path = ROOT / dataset["atlasUrl"]
            gen_dir = tmp / dataset["id"]
            width, height, cols, rows, tiles = generate_tiles(atlas_path, gen_dir)
            tile_entries = []
            total = 0
            for r, c, w, h, data in tiles:
                rel = tile_relpath(dataset["id"], r, c)
                tile_entries.append({"url": rel, "sha256": hashlib.sha256(data).hexdigest(),
                                     "width": w, "height": h})
                total += len(data)
                if check_only:
                    current = ROOT / rel
                    if not current.exists() or hashlib.sha256(current.read_bytes()).hexdigest() != tile_entries[-1]["sha256"]:
                        raise SystemExit(f"STALE {rel}: committed tile differs from regeneration")
                else:
                    dest = ROOT / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
            print(f"{dataset['id']}: atlas {width}x{height} -> {rows}x{cols} tiles "
                  f"({len(tiles)} tiles, {total / 1_000_000:.1f} MB vs atlas {atlas_path.stat().st_size / 1_000_000:.1f} MB)")
            dataset["atlasTiles"] = {"tileSize": TILE, "cols": cols, "rows": rows,
                                     "atlasWidth": width, "atlasHeight": height, "tiles": tile_entries}
    if not check_only:
        (ROOT / "data/manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        print("updated data/manifest.json with atlasTiles")
    else:
        print("all committed tiles match regeneration")


if __name__ == "__main__":
    main()
