"""Render the two small screen marks at six device pixels per design pixel."""

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi


SCALE = 6


def save_fingerprint(foreground, alpha, theme, target):
    height, width = alpha.shape
    yy, xx = np.indices((height * SCALE, width * SCALE), dtype=float)
    xx, yy = (xx + .5) / SCALE - .5, (yy + .5) / SCALE - .5
    shape = ndi.binary_fill_holes(alpha > .32)
    regions, _ = ndi.label(shape)
    shape = regions == 1 + np.argmax(np.bincount(regions.ravel())[1:])
    distance = ndi.distance_transform_edt(shape) - ndi.distance_transform_edt(~shape)
    border = ndi.map_coordinates(ndi.gaussian_filter(distance, .7), [yy, xx], order=3, mode="nearest")
    silhouette = np.clip(.5 + border / 1.15, 0, 1)

    # Keep the observed outline and ink distribution. Engrave decorative
    # recurving ridges at output resolution, including a small fork on one side.
    y = yy - 27.0
    x = xx - 22.2 + .15 * y + 1.8 * np.sin((y + 3) / 13)
    v = .70 * y - .017 * x * y / 4
    radius = np.hypot(x, v) + .33 * np.sin(.36 * x + .11 * v)
    phase = 2 * np.pi * radius / 2.18 + np.arctan2(v, x)
    phase += np.arctan2(v - 6, x + 11) - np.arctan2(v - 8.8, x + 9)
    ridge = np.clip((np.cos(phase) + .38) / .64, 0, 1)
    ridge = ridge ** 2 * (3 - 2 * ridge)

    source = np.clip(foreground, 0, 255).mean(axis=2)
    weight = ndi.gaussian_filter(alpha, 1.1)
    tone = ndi.gaussian_filter(source * alpha, 1.1) / np.maximum(weight, .01)
    mid = np.median(tone[shape])
    tone = ndi.map_coordinates(tone, [yy, xx], order=1, mode="nearest")
    ink = np.array([29, 75, 147] if theme == "light" else [67, 112, 211])
    rgb = ink * np.clip(1 + (tone - mid) / 175, .75, 1.22)[:, :, None]
    wear = np.ones_like(xx)
    for px, py, length in [(15.2, 11.8, .8), (30, 18.3, .9), (12.5, 34.7, 1.0),
                           (26.8, 46.4, .7), (31.7, 37.5, .8), (16, 53.1, .9)]:
        wear -= .67 * np.exp(-.5 * (((xx - px) / length) ** 2 + ((yy - py) / .45) ** 2))
    opacity = silhouette * (.10 + .89 * ridge * wear)
    rgba = np.dstack([np.clip(rgb, 0, 255), 255 * opacity]).round().astype("uint8")
    Image.fromarray(rgba).save(target, optimize=True)


def save_infinity(target):
    # A single open stroke matches the visible gap on each side of the crossing.
    start = (44, 33.2)
    curves = [
        ((37.8, 40), (34.5, 47), (25.8, 47)),
        ((15.4, 47), (9.1, 38.7), (9.1, 28)),
        ((9.1, 17.8), (15.5, 8.8), (25.6, 8.8)),
        ((33.5, 8.8), (37.1, 14.1), (45, 23.3)),
        ((50.7, 29.8), (55.2, 35.3), (60.3, 41.0)),
        ((63.8, 45.0), (67.8, 47.0), (73, 47.0)),
        ((82.8, 47), (88.6, 38.8), (88.6, 28)),
        ((88.6, 17.7), (82.6, 8.8), (72.8, 8.8)),
        ((64.6, 8.8), (60.3, 15), (53.6, 23.8)),
    ]
    sample = np.linspace(0, 1, 48)[:, None]
    mask = Image.new("L", (97 * SCALE * 2, 56 * SCALE * 2))
    points = []
    for a, b, end in curves:
        curve = ((1 - sample) ** 3 * np.array(start) + 3 * (1 - sample) ** 2 * sample * a
                 + 3 * (1 - sample) * sample ** 2 * b + sample ** 3 * end)
        points.extend(map(tuple, (curve * SCALE * 2).round().astype(int)))
        start = end
    ImageDraw.Draw(mask).line(points, fill=255, width=round(9.8 * SCALE * 2), joint="curve")
    mark = Image.new("RGBA", (97 * SCALE, 56 * SCALE), "white")
    mark.putalpha(mask.resize(mark.size, Image.Resampling.LANCZOS))
    mark.save(target, optimize=True)
