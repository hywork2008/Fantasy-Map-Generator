"""Seamless maps for the Japanese town's walls and roofs, made as ../fort-facilities/surfaces.py makes the castle's (run
inside Blender): riven roof boards, board walls, earthen walls with their chopped straw, and cypress bark."""

import os

import numpy as np

import surfaces
from common import TILE_METERS

# Linear light, as in surfaces.SURFACES. `grain`: how strongly the fibres show, drawn out along the boards.
TOWN_SURFACES = {
    # Riven boards laid up the slope in lapping courses, bleached by the weather, no two of one tone.
    "itabuki": {
        "size": 1024, "rows": 4, "columns": 11, "uneven": 0.34, "gap": 0.045, "lift": 0.016, "camber": 0.002, "jitter": 0.004,
        "warm": (0.34, 0.255, 0.165), "cool": (0.215, 0.205, 0.185), "dark": (0.045, 0.036, 0.028),
        "stain": (0.135, 0.135, 0.105), "stain_amount": 0.45, "rough": (0.84, 0.97), "grain": 0.5,
    },
    # Upright wall boards, browner than the roof's.
    "itakabe": {
        "size": 1024, "rows": 1, "columns": 9, "uneven": 0.3, "gap": 0.04, "lift": 0.0, "camber": 0.001, "jitter": 0.003,
        "warm": (0.33, 0.205, 0.115), "cool": (0.175, 0.14, 0.11), "dark": (0.03, 0.022, 0.016),
        "stain": (0.20, 0.185, 0.155), "stain_amount": 0.4, "rough": (0.78, 0.93), "grain": 0.6,
    },
    # Earthen wall: clay and sand with chopped straw, hair cracks and rain-washed patches.
    "tsuchikabe": {
        "size": 1024, "straw": 900, "warm": (0.47, 0.345, 0.20), "cool": (0.385, 0.30, 0.20), "dark": (0.17, 0.12, 0.07),
        "stain": (0.29, 0.22, 0.145), "stain_amount": 0.5, "rough": (0.88, 0.98), "grain": 0.0,
    },
    # Hiwadabuki: cypress bark in courses a finger's breadth apart.
    "hiwada": {
        "size": 512, "rows": 26, "columns": 3, "uneven": 0.4, "gap": 0.006, "vary": 0.14, "lift": 0.01, "camber": 0.0, "jitter": 0.003,
        "warm": (0.205, 0.13, 0.08), "cool": (0.13, 0.105, 0.085), "dark": (0.03, 0.024, 0.019),
        "stain": (0.115, 0.125, 0.075), "stain_amount": 0.4, "rough": (0.88, 0.98), "grain": 0.45,
    },
}


def _fibres(rng, size):
    """Noise drawn out along v, in 0..1: the grain of boards laid up a slope or a wall."""
    f = np.abs(np.fft.fftfreq(size) * size)
    spectrum = np.fft.fft2(rng.standard_normal((size, size)))
    spectrum *= np.exp(-((f[None, :] / (size / 5)) ** 2) - (f[:, None] / 7) ** 2)
    field = np.real(np.fft.ifft2(spectrum))
    low, high = np.percentile(field, (1, 99))
    return np.clip((field - low) / (high - low), 0, 1)


def _straw(rng, size, count):
    """Chopped straw lying in the clay, wrapping at the tile's edges: 1 on a stalk, else 0."""
    field = np.zeros((size, size))
    for _ in range(count):
        x, y, angle = rng.random() * size, rng.random() * size, rng.random() * np.pi
        length, tone = rng.uniform(0.02, 0.07) / TILE_METERS * size, rng.uniform(0.35, 1.0)
        steps = np.arange(0, length, 0.5)
        rows = (y + np.sin(angle) * steps).astype(int) % size
        columns = (x + np.cos(angle) * steps).astype(int) % size
        field[rows, columns] = tone
    return field


def _cracks(rng, size):
    """Hair cracks: where two slow noises cross their middle."""
    lines = np.minimum(np.abs(surfaces._noise(rng, size, 7) - 0.5), np.abs(surfaces._noise(rng, size, 9) - 0.5))
    return np.clip(1 - lines / 0.0045, 0, 1) * np.clip(surfaces._noise(rng, size, 4) * 2.2 - 1.1, 0, 1)


def bake(out_dir, seed, material):
    """Write `<material>-color|normal|orm.png` and return their paths."""
    spec = TOWN_SURFACES[material]
    size = spec["size"]
    rng = np.random.default_rng([seed, sum(map(ord, material))])
    fine, broad = surfaces._noise(rng, size, size / 7), surfaces._noise(rng, size, 5)
    straw = None
    if spec.get("straw"):
        soft = surfaces._noise(rng, size, 16)
        straw, cracks = _straw(rng, size, spec["straw"]), _cracks(rng, size)
        height = 0.006 * soft + 0.0022 * fine + 0.008 * broad + 0.0012 * straw - 0.004 * cracks
        tone, gap = surfaces._noise(rng, size, 8), np.maximum(cracks * 0.8, np.clip(0.25 - soft, 0, 1) * 0.5)
        fibres = np.full((size, size), 0.5)
    else:
        height, tone, gap = surfaces._courses(rng, size, spec)
        fibres = _fibres(rng, size)
        height = height + 0.0022 * fibres + 0.0008 * fine
    texel = TILE_METERS / size
    du = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * texel)
    dv = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * texel)
    normal = np.dstack((-du, -dv, np.ones_like(du)))
    normal[..., :2] = np.clip(normal[..., :2], -1.4, 1.4)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    warm, cool, dark, stain = (np.array(spec[key]) for key in ("warm", "cool", "dark", "stain"))
    mix = np.clip(tone * 0.8 + broad * 0.35 - 0.08, 0, 1)[..., None]
    color = warm * (1 - mix) + cool * mix
    # Beyond the two tones, a board is lighter or darker as a whole.
    color = color * (1 + spec.get("vary", 0.44) * ((tone * 7.3) % 1.0 - 0.5))[..., None] if spec.get("rows") else color
    color = color * (1 - spec["grain"] / 2 + spec["grain"] * fibres[..., None]) * (0.9 + 0.2 * fine[..., None])
    patches = np.clip(surfaces._noise(rng, size, 6) * 1.7 - 0.85, 0, 1)[..., None] * spec["stain_amount"]
    color = color * (1 - patches) + stain * patches
    if straw is not None:
        color = color * (1 - 0.45 * straw[..., None]) + np.array((0.66, 0.54, 0.33)) * 0.45 * straw[..., None]
    color = color * (1 - gap[..., None]) + dark * gap[..., None]
    low, high = spec["rough"]
    orm = np.dstack((1 - 0.6 * gap, low + (high - low) * fine, np.zeros_like(gap)))
    os.makedirs(out_dir, exist_ok=True)
    paths = {key: os.path.join(out_dir, f"{material}-{key}.png") for key in ("color", "normal", "orm")}
    surfaces._save(paths["color"], surfaces._srgb(color), False)
    surfaces._save(paths["normal"], normal * 0.5 + 0.5, True)
    surfaces._save(paths["orm"], orm, True)
    return paths
