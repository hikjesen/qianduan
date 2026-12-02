"""Rebuild the optical samples and small marks from the two original captures.

Usage: python tools/sample_reference.py path/to/cover.mp4 path/to/ash.mp4
Requires FFmpeg on PATH, NumPy, Pillow and SciPy. The site itself is static.
"""

import argparse
import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from daylight import LUMA, develop_daylight, resolve_dark_ridges
from marks import save_fingerprint, save_infinity


ASSETS = Path(__file__).resolve().parents[1] / "assets"
WIDTH, HEIGHT = 576, 1280
COLS, GUTTER, RATE = 8, 2, 10
# Frame numbers refer to the first stable dark image in each 30 fps recording.
SCENES = {
    "cover": {"top": 75, "depth": 715, "dark": 137 / 30, "light_end": 130 / 30},
    "ash": {"top": 78, "depth": 974, "dark": 130 / 30, "light_end": 129 / 30},
}


def frame_at(path, time):
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-ss", str(time), "-i", str(path), "-frames:v", "1",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
    ])
    return np.frombuffer(raw, np.uint8).reshape(HEIGHT, WIDTH, 3)


def sampled_frames(path, start, duration):
    command = [
        "ffmpeg", "-v", "error", "-ss", str(start), "-i", str(path), "-an",
        "-t", str(duration), "-vf", f"select=not(mod(n\\,{30 // RATE}))",
        "-fps_mode", "vfr", "-pix_fmt", "rgb24",
        "-f", "rawvideo", "-",
    ]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as decoder:
        while raw := decoder.stdout.read(WIDTH * HEIGHT * 3):
            yield np.frombuffer(raw, np.uint8).reshape(HEIGHT, WIDTH, 3)
        if decoder.wait():
            raise RuntimeError("FFmpeg could not decode the reference")


def edge_profile(image, *, clear_light_marks=False):
    gray = ndi.uniform_filter1d(image.mean(axis=2), 5, axis=1)
    left = np.median(gray[:, 12:150], axis=1)
    right = np.median(gray[:, 450:570], axis=1)
    threshold = 0.51 * left + 0.49 * right
    start = 155
    crossed = gray[:, start:] < threshold[:, None]
    if clear_light_marks:
        # Letter strokes and the fixed crosshair are dark on this exposure.
        # A solid ink strip continues horizontally beyond isolated marks.
        crossed[12:48, :185 - start] = False
        crossed[480:525, 195 - start:232 - start] = False
        crossed = ndi.binary_closing(crossed, structure=np.ones((1, 3)))
        crossed = ndi.binary_opening(crossed, structure=np.ones((1, 10)))
    edge = np.argmax(crossed, axis=1) + start
    return np.where(crossed.any(axis=1), edge, 410)


def light_field(frame, scene, *, daylight=False):
    config = SCENES[scene]
    depth = config["depth"]
    rgb = frame[config["top"]:config["top"] + depth]
    yy, xx = np.ogrid[:depth, :WIDTH]
    valid = np.ones((depth, WIDTH), dtype=bool)
    if scene == "cover":
        valid &= xx < edge_profile(rgb, clear_light_marks=daylight)[:, None] - 9
        if daylight:
            gray = rgb.mean(axis=2)
            ink = gray < np.median(gray[:, 12:150], axis=1)[:, None] - 46
            valid &= ~ndi.binary_dilation(ink, iterations=4)
        valid[14:46, 17:182] = False
        valid[661:] = False
    else:
        valid[25:65, 20:316] = False
        valid[24:65, 474:570] = False
        valid[75:105, 430:570] = False
        valid[919:] = False
    for x, y, radius in [(116, 201, 24), (213, 502, 17)]:
        valid &= (xx - x) ** 2 + (yy - y) ** 2 > radius ** 2

    # Estimate the colour under removed controls at low resolution. Visible
    # optical detail is taken from the native frame below.
    size = (224, round(depth * 224 / WIDTH))
    weight = np.asarray(Image.fromarray(valid.astype("float32")).resize(size, Image.Resampling.BOX))
    planes = []
    for channel in range(3):
        clean = rgb[:, :, channel].astype("float32") * valid
        plane = np.asarray(Image.fromarray(clean).resize(size, Image.Resampling.BOX))
        planes.append(plane / np.maximum(weight, 0.001))
    mapped = np.stack(planes, axis=2)
    good = weight > 0.90
    nearest = ndi.distance_transform_edt(~good, return_distances=False, return_indices=True)
    mapped = mapped[tuple(nearest)]
    # Remove isolated sub-pixel sparks while preserving the optical ridges.
    median = ndi.median_filter(mapped, size=(3, 3, 1))
    mapped = np.where(abs(mapped - median) > 12, .8 * median + .2 * mapped, mapped)
    smooth = ndi.gaussian_filter(mapped, (2.5, 2.5, 0))
    mapped = np.where(good[:, :, None], mapped, smooth)
    if daylight and scene == "cover":
        # Carry a soft row colour under the moving ink. A single edge pixel
        # extrapolated far into the occluded area would leave a coloured wedge.
        col = np.arange(size[0])
        last_good = np.max(np.where(good, col, 0), axis=1)
        weights = good * np.exp(-.5 * ((col - last_good[:, None] + 10) / 11) ** 2)
        mass = weights.sum(axis=1)
        rows = (mapped * weights[:, :, None]).sum(axis=1) / np.maximum(mass[:, None], .001)
        nearest_row = ndi.distance_transform_edt(mass < .001, return_distances=False, return_indices=True)[0]
        extension = ndi.gaussian_filter1d(rows[nearest_row], 3.5, axis=0)
        fade = np.clip((ndi.distance_transform_edt(~good) - 3) / 18, 0, 1)[:, :, None]
        mapped += fade * (extension[:, None, :] - mapped)
    fill = Image.fromarray(np.uint8(np.clip(mapped, 0, 255))).resize((WIDTH, depth), Image.Resampling.BICUBIC)
    source = rgb.astype(np.float32)
    light = source @ LUMA
    median = ndi.median_filter(light, 5)
    difference = light - median
    sign = np.sign(difference)
    horiz = light - (np.roll(light, 3, axis=1) + np.roll(light, -3, axis=1)) * .5
    vert = light - (np.roll(light, 3, axis=0) + np.roll(light, -3, axis=0)) * .5
    sparks = (abs(difference) > 9) & (sign * horiz > 6) & (sign * vert > 6)
    # Point lights have their own display-resolution layer. Protect continuous
    # ridges from the median filter and apply bounded luminance detail there.
    light = np.where(sparks, median, light)
    source -= (sparks * difference)[:, :, None]
    fine = ndi.gaussian_filter(light, .75) - ndi.gaussian_filter(light, 2.3)
    middle = ndi.gaussian_filter(light, 2.3) - ndi.gaussian_filter(light, 7)
    relief = np.clip(1.15 * fine + .55 * middle, -13, 13)
    relief *= np.clip((abs(fine) + .45 * abs(middle) - .7) / 3.3, 0, 1)
    source += relief[:, :, None]
    blend = np.clip(ndi.distance_transform_edt(valid) / 6, 0, 1)[:, :, None]
    fill = np.asarray(fill, dtype=np.float32)
    return np.uint8(np.clip(fill + blend * (source - fill), 0, 255))


def save_sheet(tiles, columns, path, quality):
    h, w = tiles[0].shape[:2]
    tw, th = w + 2 * GUTTER, h + 2 * GUTTER
    rows = (len(tiles) + columns - 1) // columns
    sheet = Image.new("RGB", (min(len(tiles), columns) * tw, rows * th))
    for index, tile in enumerate(tiles):
        padded = np.pad(tile, ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), mode="edge")
        sheet.paste(Image.fromarray(padded), (index % columns * tw, index // columns * th))
    sheet.save(path, quality=quality, method=4)


def atlas(path, scene, theme, start, duration):
    tiles = [light_field(frame, scene, daylight=theme == "light") for frame in sampled_frames(path, start, duration)]
    metadata = {}
    if theme == "light":
        tiles, metadata["focus"] = develop_daylight(tiles, scene, RATE)
    else:
        tiles = resolve_dark_ridges(tiles, scene)
    h, w = tiles[0].shape[:2]
    columns, per_page = 3, 6
    (ASSETS / "fields").mkdir(exist_ok=True)
    pages = []
    for start_index in range(0, len(tiles), per_page):
        name = f"fields/{scene}-{theme}-{len(pages):02}.webp"
        save_sheet(tiles[start_index:start_index + per_page], columns, ASSETS / name, 94)
        pages.append(name)
    metadata["native"] = dict(width=w, height=h, columns=columns, perPage=per_page, pages=pages)
    size = (224, round(h * 224 / w))
    previews = [np.asarray(Image.fromarray(tile).resize(size, Image.Resampling.LANCZOS)) for tile in tiles]
    filename = f"{scene}-{theme}.webp"
    save_sheet(previews, COLS, ASSETS / filename, 88)
    return dict(file=filename, count=len(tiles), width=size[0], height=size[1], **metadata)


def stars(frames, scene, reference_edge):
    top = SCENES[scene]["top"]
    limit = 649 if scene == "cover" else 900
    residuals = []
    for frame in frames:
        plane = frame[top:top + limit].mean(axis=2)
        residuals.append(plane - ndi.median_filter(plane, 7))
    signal = .75 * residuals[0] + .25 * np.median(residuals, axis=0)
    plane = frames[0][top:top + limit].mean(axis=2)
    peaks = np.abs(signal)
    local = peaks == ndi.maximum_filter(peaks, 7)
    yy, xx = np.nonzero(local & (peaks > 4.8))
    records = []
    for y, x in zip(yy, xx):
        if scene == "cover" and (x > reference_edge[y] - 17 or (14 < y < 46 and 18 < x < 182)):
            continue
        if scene == "ash" and ((26 < y < 63 and (x < 315 or x > 476)) or (74 < y < 104 and x > 429)):
            continue
        if min(x, 575 - x, y, limit - y) < 6:
            continue
        if any(np.hypot(x - cx, y - cy) < r for cx, cy, r in [(116, 201, 27), (213, 502, 19)]):
            continue
        delta = signal[y, x]
        sign = np.sign(delta)
        horizontal = plane[y, x] - (plane[y, x - 4] + plane[y, x + 4]) / 2
        vertical = plane[y, x] - (plane[y - 4, x] + plane[y + 4, x]) / 2
        if min(sign * horizontal, sign * vertical) < 2.5:
            continue
        background = plane[y, x] - delta
        scale = 255 - background if sign > 0 else background
        opacity = round(np.clip(delta / max(12, scale), -.94, .94) * 100)
        patch = sign * signal[y - 3:y + 4, x - 3:x + 4]
        diameter = round(np.clip(np.sqrt(np.sum(patch > abs(delta) * .42)), 1, 4.2) * 10)
        records.append((abs(delta), [int(x), int(y), opacity, diameter]))
    return [point for _, point in sorted(records, reverse=True)[:330]]


def small_marks(light, dark):
    # Two exposures let us remove the paper from the blue print without
    # losing the faint ridges around its perimeter.
    box = np.s_[1073:1135, 269:315, :]
    a, b = light[box].astype(float), dark[box].astype(float)
    paper = np.median(light[1080:1130, 321:332], axis=(0, 1))
    ink = np.median(dark[1080:1130, 321:332], axis=(0, 1))
    alpha = np.clip(1 - np.median((a - b) / np.maximum(paper - ink, 1), axis=2), 0, 1)
    yy, xx = np.ogrid[:alpha.shape[0], :alpha.shape[1]]
    alpha[((xx - 23) / 22.7) ** 2 + ((yy - 31) / 30.8) ** 2 > 1.03] = 0
    alpha[alpha < 0.038] = 0
    for name, pixels, background in [("light", a, paper), ("dark", b, ink)]:
        foreground = (pixels - (1 - alpha[:, :, None]) * background) / np.maximum(alpha[:, :, None], .001)
        save_fingerprint(foreground, alpha, name, ASSETS / f"fingerprint-{name}.png")
    save_infinity(ASSETS / "infinity.png")


def resolve_print(rgb, gain):
    light = rgb @ LUMA
    edge = ndi.gaussian_filter(light, .5) - ndi.gaussian_filter(light, 1.7)
    relief = np.clip(gain * edge, -11, 11) * np.clip((abs(edge) - .8) / 3, 0, 1)
    return np.uint8(np.clip(rgb + relief[:, :, None], 0, 255))


def print_layers(cover_path, ash_path):
    for scene, path in [("cover", cover_path), ("ash", ash_path)]:
        top = SCENES[scene]["top"]
        frames = [frame_at(path, t)[top:top + 1128].copy() for t in (3, 7.1)]
        lum_light, lum_dark = [frame.mean(axis=2) for frame in frames]
        if scene == "cover":
            gray = lum_light[:715]
            x = np.arange(WIDTH)[None, :]
            # The printed dots extend a little beyond the solid scan lines.
            background = ndi.percentile_filter(gray, 78, size=(5, 15))
            dots = np.clip((background - gray - 3) / np.maximum(background, 1), 0, .78)
            for filename, daylight in [("ink-fringe.png", False), ("ink-fringe-light.png", True)]:
                edge = edge_profile(frames[0][:715], clear_light_marks=daylight)[:, None]
                alpha = dots * ((x >= edge - 98) & (x <= edge + 2))
                if daylight:
                    alpha[12:48, 18:185] = 0
                    alpha[480:525, 195:232] = 0
                fringe = Image.new("RGBA", (WIDTH, len(gray)), (11, 12, 14))
                fringe.putalpha(Image.fromarray(np.uint8(alpha * 255)))
                fringe.save(ASSETS / filename, optimize=True)
        start, finish = (592, 782) if scene == "cover" else (825, 1026)
        y = np.arange(1128)[:, None]
        left = np.clip((lum_light - 150) / 87, 0, 1)
        right = np.clip((44 - lum_dark) / 39, 0, 1)
        # Where both exposures converge to the paper colour, the coarse
        # printed cells cover the moving light. Retain their individual holes.
        alpha = np.minimum(left, right)
        alpha *= np.clip((y - start) / 70, 0, 1)
        alpha = np.maximum(alpha, np.clip((y - finish + 28) / 28, 0, 1))
        for theme, frame in zip(["light", "dark"], frames):
            if scene == "cover":
                # Remove foreground type and the blue print from the paper.
                regions = [(239, 785, 345, 850), (104, 865, 479, 898),
                           (185, 920, 402, 956), (256, 985, 327, 1073)]
                for x1, y1, x2, y2 in regions:
                    patch = frame[y1:y2, x1:x2]
                    gray = patch.mean(axis=2)
                    if y1 == 985:
                        frame[y1:y2, x1:x2] = frame[y1:y2, x2 + 12:x2 + 12 + x2 - x1]
                        continue
                    marked = gray < 177 if theme == "light" else gray > 63
                    marked = ndi.binary_dilation(marked, iterations=3)
                    nearest = ndi.distance_transform_edt(marked, return_distances=False, return_indices=True)
                    patch[:] = patch[tuple(nearest)]
            # The ASH toolbar sits below this texture and is drawn in HTML.
            stop = 1128 if scene == "cover" else 1044
            a = alpha[start:stop]
            paper = np.array([243, 245, 246] if theme == "light" else [2, 4, 4])
            raw = frame[start:stop].astype(float)
            detail = np.clip((a - .67) / .33, 0, 1)[:, :, None]
            rgb = paper + detail * (raw - paper)
            rgba = np.dstack([resolve_print(rgb, 1.25), a * 255]).astype("uint8")
            Image.fromarray(rgba).save(ASSETS / f"{scene}-paper-{theme}.webp", quality=96, method=5)
            if scene != "cover":
                continue
            # Uncover the printed right panel under the DOM log readout.
            if theme == "light":
                panel = frame_at(path, 4.366)[top:top + 715].copy()
                # The capture's tap indicator briefly covers this patch.
                panel[3:41, 27:67] = panel[3:41, 69:109]
            else:
                edges = edge_profile(frames[0][:715])
                yy, xx = np.indices(edges.shape + (WIDTH,))
                inner = np.minimum(edges + 12, 535)[:, None]
                sample_x = np.where(xx >= inner, xx, inner + (inner - xx) % (WIDTH - inner))
                panel = frame[:715][yy, sample_x]
            # Only erase letter strokes, retaining the grid behind the label.
            for x1, y1, x2, y2 in [(424, 73, 542, 92), (423, 103, 561, 125),
                                    (423, 133, 501, 154), (425, 168, 535, 198)]:
                patch = panel[y1:y2, x1:x2]
                marked = ndi.binary_dilation(patch.mean(axis=2) > 66, iterations=2)
                nearest = ndi.distance_transform_edt(marked, return_distances=False, return_indices=True)
                patch[:] = patch[tuple(nearest)]
            Image.fromarray(resolve_print(panel, 1.35)).save(ASSETS / f"ink-{theme}.webp", quality=96, method=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cover", type=Path)
    parser.add_argument("ash", type=Path)
    args = parser.parse_args()
    ASSETS.mkdir(exist_ok=True)
    meta = {}
    for name, path in vars(args).items():
        cfg = SCENES[name]
        end = float(subprocess.check_output([
            "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
            "stream=duration", "-of", "csv=p=0", str(path),
        ]))
        ref_edge = edge_profile(frame_at(path, 3)[cfg["top"]:cfg["top"] + 715])
        meta[name] = {
            "depth": cfg["depth"], "switchAt": cfg["dark"], "end": end,
            "light": atlas(path, name, "light", 0, cfg["light_end"]),
            "dark": atlas(path, name, "dark", cfg["dark"], end - cfg["dark"]),
            "stars": {theme: stars([frame_at(path, t) for t in times], name, ref_edge)
                      for theme, times in [("light", [3, 1.2, 2.25]), ("dark", [7.1, 6.15, 7.8])]},
        }
        print(name, {theme: meta[name][theme]["count"] for theme in ("light", "dark")}, flush=True)
    profiles = {}
    edge_times = {
        "light": [0, .5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.3],
        "dark": [0, 1, 1.5, 2, 7.1 - SCENES["cover"]["dark"], 3, 3.5, 4, 4.5, 4.9],
    }
    for theme, times in edge_times.items():
        rows = []
        for moment in times:
            time = moment if theme == "light" else SCENES["cover"]["dark"] + max(1, moment)
            rgb = frame_at(args.cover, time)[75:75 + 714]
            rows.append(edge_profile(rgb, clear_light_marks=theme == "light")[::2].tolist())
        profiles[theme] = {"times": times, "rows": rows}
    small_marks(frame_at(args.cover, 3), frame_at(args.cover, 7.1))
    print_layers(args.cover, args.ash)
    data = dict(rate=RATE, columns=COLS, gutter=GUTTER, scenes=meta, edges=profiles)
    (ASSETS / "optics-data.js").write_text(
        "// Generated by tools/sample_reference.py\nwindow.OPTICS = " +
        json.dumps(data, separators=(",", ":")) + ";\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
