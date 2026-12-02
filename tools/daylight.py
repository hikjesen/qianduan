"""Prepare the light exposure of the two optical fields, in reference pixels."""

import numpy as np
from scipy import ndimage as ndi
from scipy.interpolate import PchipInterpolator


LUMA = np.array([.2126, .7152, .0722], dtype=np.float32)
# Approximate crest height at nine positions across the 576 px capture.
CREST_Y = {
    "cover": (437, 401, 377, 383, 411, 460, 510, 564, 599),
    "ash": (355, 336, 322, 331, 369, 426, 480, 529, 564),
}


def track_crest(tiles, scene, guide, y, u):
    scale = 576 / tiles[0].shape[1]
    density = tiles[0].shape[1] / 224
    penalty = ((y - guide) / 16) ** 2
    offsets = []
    for tile in tiles:
        light = tile @ LUMA
        detail = ndi.gaussian_filter(light, (1.25 * density, 2.3 * density)) - ndi.gaussian_filter(light, 6 * density)
        peaks = (np.argmax(detail - penalty, axis=0) + .5) * scale
        offsets.append(peaks - guide)
    # Smooth in time as well as space so a star crossing the crest cannot
    # pull the refracted edge from one row to another between samples.
    offsets = ndi.gaussian_filter(np.array(offsets), (2.3, 6 * density), mode="nearest")
    if scene == "cover":
        offsets *= np.clip((.63 - u) / .14, 0, 1)
    return guide + offsets


def bell(distance, width):
    return np.exp(-.5 * (distance / width) ** 2)


def crest_coordinates(tiles, scene):
    height, width = tiles[0].shape[:2]
    scale = 576 / width
    u = (np.arange(width) + .5) / width
    y = (np.arange(height)[:, None] + .5) * scale
    guide = PchipInterpolator(np.linspace(0, 1, len(CREST_Y[scene])), CREST_Y[scene])(u)
    return scale, u, y, track_crest(tiles, scene, guide, y, u)


def develop_daylight(tiles, scene, rate):
    height, width = tiles[0].shape[:2]
    scale, u, y, crests = crest_coordinates(tiles, scene)
    paper_fade = np.clip((height * scale - y) / 85, 0, 1)[:, :, None]
    reach = .40 if scene == "cover" else .65
    frames, focus = [], []
    for i, (tile, crest) in enumerate(zip(tiles, crests)):
        rgb = tile.astype(np.float32)
        light = rgb @ LUMA
        diffuse = ndi.gaussian_filter(light, 10 * width / 224)
        luminance = 205 + .86 * (diffuse - 193) + 1.55 * (light - diffuse)
        distance = (y - crest) / np.sqrt(1 + np.gradient(crest, scale) ** 2)
        chroma = rgb - light[:, :, None]
        soft_chroma = ndi.gaussian_filter(chroma, (2.2 * width / 224, 2.2 * width / 224, 0))
        detail = .45 + .4 * np.clip(np.abs(light - diffuse) / 12, 0, 1)
        chroma = soft_chroma + detail[:, :, None] * (chroma - soft_chroma)
        spread = np.ptp(chroma, axis=2)
        upper_falloff = 1 - .40 * np.clip((-distance - 85) / 155, 0, 1)
        gain = 1.08 + 1.85 * upper_falloff * np.clip((spread - 3) / 20, 0, 1) + .42 * np.clip((light - diffuse) / 14, 0, 1)
        # A soft shoulder keeps already colourful pixels inside the pearl palette.
        chroma *= (90 * np.tanh(spread * gain / 90) / np.maximum(.001, spread))[:, :, None]

        time = i / rate
        center = .12 + reach * (.5 - .5 * np.cos(time * 1.13))
        reflection = .36 + .64 * bell(u - center, .23)
        focus.append([round(center * 576, 1), round(float(np.interp(center, u, crest)), 1)])
        luminance -= reflection * (13 * bell(distance - 23, 23) + 3 * bell(distance + 24, 18))
        chroma += reflection[None, :, None] * (
            bell(distance + 6.5, 8)[:, :, None] * [28, 7, -22]
            + bell(distance - 5.7, 6)[:, :, None] * [-25, 7, 29]
            + bell(distance - 22, 13)[:, :, None] * [1, -6, 13]
        )
        luminance += reflection * (13 * bell(distance, 3.0) + 22 * bell(distance, 1.02)
                                   - 8 * bell(distance - 3.4, 1.65))
        luminance += 9 * bell(u - center, .06) * bell(distance, 1.45)
        for order in range(1, 7):
            offset = order * (8.6 + 2.3 * u + 1.3 * np.sin(3.3 * u + time * .32)) + order ** 2 * .19
            exposure = reflection * (1 - .10 * order) * (.64 + .36 * np.cos(6.7 * u + order * .60 + time * .64))
            luminance += exposure * (28 * bell(distance - offset, 1.18) - 10 * bell(distance - offset - 2.5, 1.7))

        chroma -= (chroma @ LUMA)[:, :, None]
        luminance = np.minimum(luminance, 253 - .76 * chroma.max(axis=2))
        graded = luminance[:, :, None] + chroma
        frames.append(np.uint8(np.clip(rgb + .97 * paper_fade * (graded - rgb), 0, 255)))
    return frames, focus


def resolve_dark_ridges(tiles, scene):
    """Resolve the visible interference lines, following local peaks in the source."""
    scale, u, y, crests = crest_coordinates(tiles, scene)
    search = np.arange(-5, 6)[:, None]
    columns = np.arange(len(u))
    lines, levels = [], []
    for tile, crest in zip(tiles, crests):
        light = tile @ LUMA
        detail = ndi.gaussian_filter(light, (.85, 2.2)) - ndi.gaussian_filter(light, 4.0)
        slope = np.sqrt(1 + np.gradient(crest, scale) ** 2)
        frame_lines, frame_levels = [], []
        for order in range(8):
            nominal = crest + (order * (11.5 + 1.8 * u) + .26 * order ** 2) * slope
            rows = np.clip(np.round((nominal + search) / scale - .5).astype(int), 0, len(y) - 1)
            samples = detail[rows, columns]
            best = np.argmax(samples - .10 * search ** 2, axis=0)
            frame_lines.append(nominal + search[:, 0][best])
            frame_levels.append(np.clip((samples[best, columns] - .45) / 6.0, 0, 1))
        lines.append(frame_lines)
        levels.append(frame_levels)
    lines = ndi.gaussian_filter(np.array(lines), (1.0, 0, 5.5), mode="nearest")
    levels = ndi.gaussian_filter(np.array(levels), (1.0, 0, 6.5), mode="nearest")
    frames = []
    for tile, crest, peaks, strengths in zip(tiles, crests, lines, levels):
        slope = np.sqrt(1 + np.gradient(crest, scale) ** 2)
        relief = np.zeros(tile.shape[:2], dtype=np.float32)
        for order, (peak, strength) in enumerate(zip(peaks, strengths)):
            d = (y - peak) / slope
            gain = (1 - .068 * order) * strength
            relief += gain * ((25 if order == 0 else 17) * bell(d, 1.2) - 6 * bell(d - 2.8, 1.8))
        frames.append(np.uint8(np.clip(tile + relief[:, :, None], 0, 255)))
    return frames
