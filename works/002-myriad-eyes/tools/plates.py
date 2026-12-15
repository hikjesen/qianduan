"""Decompose the supplied 720 × 1280 clip into a screen and three moving ink masks.
Usage: py tools/plates.py path/to/12151728.mp4 [--inspect path]
Requires FFmpeg, NumPy, Pillow. The matting heuristics are specific to this work.
"""
import argparse
import base64
import gzip
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
W, H, COUNT = 720, 1280, 100
Y, X = np.ogrid[:H, :W]


def read(path):
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", path, "-an", "-pix_fmt", "gray",
        "-f", "rawvideo", "-fps_mode", "passthrough", "pipe:1"
    ])
    if len(raw) != W * H * COUNT:
        raise ValueError("Expected the 100-frame 720 × 1280 source")
    return np.frombuffer(raw, np.uint8).reshape(COUNT, H, W) < 128


def screen(freq):
    # The source adds lines at offsets 0, 4, 2, 6 of an 8-column cell.
    # Uncovered lines stay black for a whole cycle. Ignore dark transients
    # outside the grid, including the fixed strokes of the rosette.
    paper = (freq >= 96) & (X % 2 == 0)
    # Even columns under the most heavily inked regions need extrapolation.
    dense = ((X-270)**2/163**2 + (Y-350)**2/123**2 < 1) | (Y >= 1120)
    paper |= dense & (X % 8 == 0)
    paper |= (Y >= 1120) & (X % 4 == 0) & (freq >= 86)
    paper |= (X % 8 == 0) & (freq >= 76)
    # Suppress isolated flecks from eye outlines. Extend the last readable
    # part of the robe through the area hidden by the densely packed eyes.
    def majority(lines, radius):
        sums = np.pad(lines, ((radius+1, radius), (0, 0))).cumsum(axis=0)
        return sums[radius*2+1:] - sums[:-radius*2-1] > radius
    paper = majority(paper, 3)
    paper[dense] = majority(paper, 13)[dense]
    paper[1120:] = paper[1100:1120].mean(axis=0) > .5
    return paper


def owners():
    # The core and glyph paths cross, so these are spatial mattes, not a
    # claim to recover disjoint objects behind occluding strokes.
    core = (((X-263)/185)**2 + ((Y-335)/160)**2 < 1)
    core |= (((X-362)/134)**2 + ((Y-394)/117)**2 < 1)
    core |= (((X-303)/85)**2 + ((Y-478)/84)**2 < 1)
    core |= (Y < 190) & (X > 144) & (X < 330)
    core |= (np.abs(X-275) < 22) & (Y < 550)
    core |= (np.abs(Y-358) < 20) & (np.abs(X-270) < 204)

    # Diagonal stream of folded glyphs passes *between* the large eyes.
    edge_x = [71, 106, 160, 190, 211, 288, 353, 402, 453, 532, 591, 682, 720]
    edge_y = [763, 819, 863, 899, 935, 976, 1004, 1018, 1042, 1094, 1123, 1202, 1240]
    band = (X >= 77) & (np.abs(Y-np.interp(X, edge_x, edge_y)) < 26)
    eyes = (Y >= 853) & ~band
    for x, y, r in [(29,907,24),(204,976,25),(292,943,22),(303,1014,20),
                    (344,1006,19),(380,1056,22),(457,982,25),(246,1070,19),
                    (138,588,12),(707,625,12),(636,683,12),(484,710,12),
                    (225,758,12),(50,794,10),(689,758,11),(545,870,12)]:
        eyes |= ((X-x)/r)**2 + ((Y-y)/(r*.65))**2 <= 1
    eyes |= Y >= 1116
    return core, eyes


def pack(m):
    return np.packbits(m, axis=-1, bitorder="little")


def save(path, mask):
    Image.fromarray(~mask).save(path)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("video", type=Path)
    p.add_argument("--inspect", type=Path)
    args = p.parse_args()
    a = read(args.video)
    freq = a.sum(axis=0)
    plate = screen(freq)
    core, eyes = owners()
    # The other regions are the orbit. Store one delta stream shared by all
    # mattes. Disabled regions reveal the screen. All layers on is lossless
    # with respect to the thresholded source, including negative cutouts.
    deltas = pack(a)
    deltas[1:] ^= deltas[:-1].copy()
    deltas[0] ^= pack(plate)
    data = b"".join(pack(img).tobytes() for img in (plate, core, eyes))
    data += deltas.tobytes()
    z = gzip.compress(data, compresslevel=7, mtime=0)
    folder = ROOT / "assets"
    folder.mkdir(exist_ok=True)
    (folder / "plates.js").write_bytes(
        b'window.MyriadPlates="' + base64.b64encode(z) + b'";\n')
    save(folder / "proof.png", a[0])
    # Small, antialiased study plates for the field notes.
    def thumb(name, pixels):
        image = Image.fromarray(np.asarray(pixels, np.uint8))
        image.resize((360, 640), Image.Resampling.LANCZOS).save(
            folder / (name+".webp"), lossless=True, method=6)
    thumb("still", (~plate)*255)
    thumb("figure", (~a[0])*255)
    # Brightness shows how often black switches to white or vice versa.
    switches = np.sum(a != np.roll(a, 1, axis=0), axis=0)
    thumb("movement", np.minimum(255, np.sqrt(switches/24)*255))
    if args.inspect:
        d = args.inspect
        d.mkdir(parents=True, exist_ok=True)
        save(d / "plate.png", plate)
        save(d / "core.png", a[0] & core & ~plate)
        save(d / "orbit.png", a[0] & ~(core | eyes | plate))
        save(d / "eyes.png", a[0] & eyes & ~plate)
        changed = np.minimum(freq, COUNT - freq)
        Image.fromarray(np.uint8(np.minimum(255,changed*9))).save(d/"activity.png")
    print(f"Total black {a.mean():.5%}, constant {(freq % COUNT == 0).mean():.5%}")
    print(f"Mean frame change {(a != np.roll(a, 1, axis=0)).mean():.5%}")
    print(f"Loop seam {(a[0] != a[-1]).mean():.5%}")
    print(f"Packed {len(z):,} bytes")


if __name__ == "__main__":
    main()
