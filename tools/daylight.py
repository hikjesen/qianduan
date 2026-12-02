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
    penalty = ((y - guide) / 16) ** 2
    offsets = []
    for tile in tiles:
        light = tile @ LUMA
        detail = ndi.gaussian_filter(light, (1.25, 2.3)) - ndi.gaussian_filter(light, 6)
        peaks = (np.argmax(detail - penalty, axis=0) + .5) * scale
        offsets.append(peaks - guide)
    # Smooth in time as well as space so a star crossing the crest cannot
    # pull the refracted edge from one row to another between samples.
    offsets = ndi.gaussian_filter(np.array(offsets), (2.3, 6.0), mode="nearest")
    if scene == "cover":
        offsets *= np.clip((.63 - u) / .14, 0, 1)
    return guide + offsets


def bell(distance, width):
    return np.exp(-.5 * (distance / width) ** 2)


def develop_daylight(tiles, scene, rate):
    height, width = tiles[0].shape[:2]
    scale = 576 / width
    u = (np.arange(width) + .5) / width
    y = (np.arange(height)[:, None] + .5) * scale
    guide = PchipInterpolator(np.linspace(0, 1, len(CREST_Y[scene])), CREST_Y[scene])(u)
    crests = track_crest(tiles, scene, guide, y, u)
    paper_fade = np.clip((height * scale - y) / 85, 0, 1)[:, :, None]
    reach = .40 if scene == "cover" else .65
    frames, focus = [], []
    for i, (tile, crest) in enumerate(zip(tiles, crests)):
        rgb = tile.astype(np.float32)
        light = rgb @ LUMA
        diffuse = ndi.gaussian_filter(light, 10)
        luminance = 205 + .86 * (diffuse - 193) + 1.55 * (light - diffuse)
        distance = (y - crest) / np.sqrt(1 + np.gradient(crest, scale) ** 2)
        chroma = rgb - light[:, :, None]
        soft_chroma = ndi.gaussian_filter(chroma, (2.2, 2.2, 0))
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
        luminance += (22 * reflection + 9 * bell(u - center, .06)) * bell(distance, 2.4)
        for order in range(1, 7):
            offset = order * (8.6 + 2.3 * u + 1.3 * np.sin(3.3 * u + time * .32)) + order ** 2 * .19
            exposure = reflection * (1 - .10 * order) * (.64 + .36 * np.cos(6.7 * u + order * .60 + time * .64))
            luminance += exposure * (17 * bell(distance - offset, 2.1) - 8 * bell(distance - offset - 2.8, 2.6))

        chroma -= (chroma @ LUMA)[:, :, None]
        luminance = np.minimum(luminance, 253 - .76 * chroma.max(axis=2))
        graded = luminance[:, :, None] + chroma
        frames.append(np.uint8(np.clip(rgb + .97 * paper_fade * (graded - rgb), 0, 255)))
    return frames, focus
