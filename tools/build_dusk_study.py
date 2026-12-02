"""Build the opt-in Dusk study from the repository's native light frames."""

import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi


ASSETS = Path(__file__).resolve().parents[1] / "assets"
OUT = ASSETS / "dusk"
LUMA = np.array([.2126, .7152, .0722], dtype=np.float32)


def rgb(hex_color):
    return np.array(list(bytes.fromhex(hex_color)), dtype=np.float32)


def ramp(values, stops, colors):
    return np.stack([np.interp(values, stops, [c[i] for c in colors]) for i in range(3)], axis=-1).astype(np.float32)


def dusk_field(tile):
    source = np.asarray(tile, dtype=np.float32)
    light = source @ LUMA
    local = light - ndi.gaussian_filter(light, 7)
    y = np.arange(len(light))[:, None] / 1128
    sky = ramp(y, [0, .25, .52, .76, 1], [rgb(c) for c in ("b9b0ce", "c9afd0", "e8b1c7", "f6cbc6", "fff0f1")])
    color = sky + ((light - 204) * .65 + local * .83)[:, :, None]
    warm = np.clip((source[:, :, 0] - source[:, :, 2] + 3) / 46, 0, 1)
    cool = np.clip((source[:, :, 2] - source[:, :, 0] - 1) / 42, 0, 1)
    for amount, target in [(.30 * warm, "f5babd"), (.44 * cool, "9583ab")]:
        mix = amount[:, :, None]
        color = color * (1-mix) + (rgb(target) + .52 * local[:, :, None]) * mix
    # The soft body of the wave catches rose light. Reserve the pale core for
    # locally bright ridges so one large white patch cannot swallow the pink.
    glow = np.clip((light - 217) / 39, 0, 1)
    shoulder = (.44 * glow * (1-.32*cool))[:, :, None]
    color = color * (1-shoulder) + rgb("fad1cf") * shoulder
    core = (.88 * glow * (.22 + .78 * np.clip((local + 1) / 13, 0, 1)) * (1-.30*cool))[:, :, None]
    color = color * (1-core) + rgb("fff3eb") * core
    return Image.fromarray(np.uint8(np.clip(color, 0, 255)))


def put_padded(sheet, tile, cell, columns, gutter):
    w, h = tile.size
    padded = Image.fromarray(np.pad(np.asarray(tile), ((gutter, gutter), (gutter, gutter), (0, 0)), mode="edge"))
    sheet.paste(padded, (cell % columns * (w+2*gutter), cell // columns * (h+2*gutter)))


def field_pages(tile, gutter, columns):
    native = tile["native"]
    w, h = native["width"], native["height"]
    thumb = (tile["width"], tile["height"])
    rows = (tile["count"] + columns - 1) // columns
    preview = Image.new("RGB", ((thumb[0]+2*gutter)*columns, (thumb[1]+2*gutter)*rows))
    for page, name in enumerate(native["pages"]):
        with Image.open(ASSETS/name) as source:
            sheet = Image.new("RGB", source.size)
            count = min(native["perPage"], tile["count"] - page*native["perPage"])
            for cell in range(count):
                x = cell % native["columns"] * (w + 2*gutter) + gutter
                y = cell // native["columns"] * (h + 2*gutter) + gutter
                frame = dusk_field(source.crop((x, y, x+w, y+h)))
                put_padded(sheet, frame, cell, native["columns"], gutter)
                put_padded(preview, frame.resize(thumb, Image.Resampling.LANCZOS),
                           page*native["perPage"]+cell, columns, gutter)
            sheet.save(OUT/name, quality=94, method=4)
    preview.save(OUT/tile["file"], quality=88, method=4)


def ink_plate():
    source = np.asarray(Image.open(ASSETS/"ink-light.webp").convert("RGB"), dtype=np.float32)
    light = source @ LUMA
    broad = ndi.gaussian_filter(light, 5.5)
    local = light - ndi.gaussian_filter(light, 1.9)
    base = np.interp(broad, [0, 20, 75, 150, 230, 255], [10, 14, 22, 31, 39, 44])
    relief = .83 * local + .37 * (light-local-broad)
    level = base + np.clip(relief, -7, 43) + .60 * np.clip(relief-43, 0, 100)
    color = np.clip(level[:, :, None] + np.array([-.5, 0, 1.5]), 0, 255)
    Image.fromarray(np.uint8(color)).save(OUT/"ink-light.webp", quality=96, method=5)


def print_materials():
    ink_plate()
    for scene in ["cover", "ash"]:
        name = scene + "-paper-light.webp"
        rgba = np.array(Image.open(ASSETS/name).convert("RGBA"))
        rgba[:, :, :3] = np.uint8(np.clip(rgb("fff0f1") + ((rgba[:, :, :3] @ LUMA-244)*.92)[:, :, None], 0, 255))
        if scene == "cover":
            # Taper the dense black ink into the existing printed cells before
            # the lower limit of the scan mask. Retain holes in the upper edge.
            yy, xx = np.indices(rgba.shape[:2])
            entry = np.clip(yy / 42, 0, 1)
            right = np.clip((xx/576 - .35) / .24, 0, 1)
            opacity = 1 - right * (1 - entry**2 * (3 - 2*entry))
            rgba[:, :, 3] = np.uint8(rgba[:, :, 3] * opacity)
            cells = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])
            grain = (cells[(yy//3)%4, (xx//3)%4] + .5) / 16
            boundary = 713 + 6*np.sin(xx/57) + 4*np.cos((xx//10)*1.27)
            rise = np.clip((yy+592-boundary)/36, 0, 1)
            fade = np.clip((rise-grain+.09)/.09, 0, 1) * np.clip((xx/576-.31)/.18, 0, 1)
            rgba[:, :, 3] = np.maximum(rgba[:, :, 3], np.uint8(255*fade))
        Image.fromarray(rgba).save(OUT/name, lossless=True, method=4)
    for name, tint in [("ink-fringe-light.png","18191b"), ("fingerprint-light.png","57488f"), ("infinity.png","302435")]:
        rgba = np.array(Image.open(ASSETS/name).convert("RGBA"))
        light = rgba[:, :, :3] @ LUMA
        variation = (light-np.median(light[rgba[:, :, 3]>80]))*.32 if name.startswith("fingerprint") else np.zeros_like(light)
        rgba[:, :, :3] = np.uint8(np.clip(rgb(tint) + variation[:, :, None], 0, 255))
        Image.fromarray(rgba).save(OUT/name, optimize=True)


def main():
    (OUT/"fields").mkdir(parents=True, exist_ok=True)
    script = (ASSETS/"optics-data.js").read_text(encoding="utf-8")
    data = json.loads(script.split(" = ", 1)[1].strip().removesuffix(";"))
    for scene, info in data["scenes"].items():
        field_pages(info["light"], data["gutter"], data["columns"])
        print(scene, info["light"]["count"], "Dusk frames", flush=True)
    print_materials()


if __name__ == "__main__":
    main()
