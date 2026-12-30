"""Seamless roof and plaster maps for the fort's buildings, computed as height fields with numpy (run inside Blender).

The town wall textures are baked from modelled stones (../fortifications/masonry.py). A roof has hundreds of small
tiles to the same square, so its maps are computed instead: one height, tone and gap value per tile, then the tangent
normal, the occlusion in the gaps and the roughness from that height field. Every pattern wraps at the tile's edges.
"""

import os

import bpy
import numpy as np

from common import TILE_METERS

# Colours are linear light, like masonry.STYLES: a warm and a cool tone mixed per tile, and what shows in the gaps.
SURFACES = {
    # Plain clay peg tiles, 14 courses to 2 m, each course breaking joint with the next.
    "roof-tile": {
        "rows": 14, "columns": 12, "gap": 0.05, "lift": 0.022, "camber": 0.004, "jitter": 0.006,
        "warm": (0.36, 0.115, 0.055), "cool": (0.24, 0.10, 0.065), "dark": (0.05, 0.03, 0.025),
        "stain": (0.17, 0.15, 0.10), "stain_amount": 0.45, "rough": (0.78, 0.92),
    },
    # Riven slates of uneven width in thinner, longer courses.
    "roof-slate": {
        "rows": 10, "columns": 8, "gap": 0.035, "lift": 0.012, "camber": 0.0, "jitter": 0.005, "uneven": 0.32,
        "warm": (0.125, 0.125, 0.135), "cool": (0.075, 0.09, 0.115), "dark": (0.02, 0.02, 0.025),
        "stain": (0.16, 0.17, 0.12), "stain_amount": 0.35, "rough": (0.55, 0.8),
    },
    # Weathered reed thatch: fine streaks down the slope, combed in broad bands.
    "thatch": {
        "rows": 0, "streaks": True, "warm": (0.33, 0.25, 0.14), "cool": (0.22, 0.19, 0.14), "dark": (0.06, 0.05, 0.035),
        "stain": (0.13, 0.14, 0.07), "stain_amount": 0.5, "rough": (0.88, 0.98),
    },
    # Limewash over a rubble wall: soft hollows, trowel marks, rain-washed patches.
    "lime-plaster": {
        "rows": 0, "warm": (0.62, 0.55, 0.43), "cool": (0.55, 0.52, 0.45), "dark": (0.4, 0.34, 0.25),
        "stain": (0.38, 0.32, 0.23), "stain_amount": 0.55, "rough": (0.86, 0.96),
    },
}


def _noise(rng, size, frequency, falloff=1.0):
    """Periodic smooth noise in 0..1: white noise low-passed about `frequency` cycles per tile."""
    spectrum = np.fft.fft2(rng.standard_normal((size, size)))
    fx = np.fft.fftfreq(size) * size
    radius = np.sqrt(fx[None, :] ** 2 + fx[:, None] ** 2)
    spectrum *= np.exp(-((radius / frequency) ** 2) * falloff)
    field = np.real(np.fft.ifft2(spectrum))
    low, high = np.percentile(field, (1, 99))
    return np.clip((field - low) / (high - low), 0, 1)


def _courses(rng, size, spec):
    """Height (metres), tone 0..1 and gap mask of overlapping courses; row 0 is the bottom of the tile (the eave)."""
    rows, columns = spec["rows"], spec["columns"]
    v = (np.arange(size) + 0.5) / size
    height, tone, gap = np.zeros((size, size)), np.zeros((size, size)), np.zeros((size, size))
    for row in range(rows):
        inside = (v * rows >= row) & (v * rows < row + 1)
        along = v[inside] * rows - row
        edges = np.arange(columns + 1, dtype=float)
        uneven = spec.get("uneven", 0.0)
        edges[1:-1] += rng.uniform(-uneven, uneven, columns - 1)
        shift = (0.5 if row % 2 else 0.0) + rng.uniform(-0.08, 0.08)
        u = ((np.arange(size) + 0.5) / size * columns + shift) % columns
        index = np.clip(np.searchsorted(edges, u, side="right") - 1, 0, columns - 1)
        width = edges[index + 1] - edges[index]
        across = (u - edges[index]) / width
        lifts = rng.uniform(-spec["jitter"], spec["jitter"], columns)[index]
        tones = rng.random(columns)[index]
        near = np.minimum(across, 1 - across) * width
        joint = near < spec["gap"]
        # A tile rises toward its lower edge, which rides on the course below.
        slope = spec["lift"] * (1 - along)[:, None]
        body = slope + lifts[None, :] + spec["camber"] * (1 - (2 * across - 1) ** 2)[None, :]
        height[inside] = np.where(joint[None, :], slope * 0.35 - 0.004, body)
        tone[inside] = tones[None, :]
        shadow = np.clip((along - 0.88) / 0.12, 0, 1)[:, None]
        gap[inside] = np.maximum(joint[None, :] * 0.9, shadow * 0.75)
    return height, tone, gap


def _save(path, pixels, data):
    size = pixels.shape[0]
    image = bpy.data.images.new(os.path.basename(path), size, size, alpha=False, float_buffer=False)
    image.colorspace_settings.name = "Non-Color" if data else "sRGB"
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(pixels, 0, 1)
    image.pixels[:] = rgba.ravel()
    image.filepath_raw = path
    image.file_format = "PNG"
    image.save()
    bpy.data.images.remove(image)


def _srgb(linear):
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(np.maximum(linear, 1e-9), 1 / 2.4) - 0.055)


def bake(out_dir, seed, size, material):
    """Write `<material>-color|normal|orm.png` and return their paths, as masonry.bake does."""
    spec = SURFACES[material]
    rng = np.random.default_rng([seed, sum(map(ord, material))])
    fine, broad = _noise(rng, size, size / 7), _noise(rng, size, 5)
    if spec["rows"]:
        height, tone, gap = _courses(rng, size, spec)
        height = height + 0.0025 * fine
    elif spec.get("streaks"):
        # A reed's width across (u), drawn out down the slope (v).
        fx = np.abs(np.fft.fftfreq(size) * size)
        spectrum = np.fft.fft2(rng.standard_normal((size, size)))
        spectrum *= np.exp(-((fx[None, :] / (size / 6)) ** 2) - (fx[:, None] / 9) ** 2)
        reeds = np.real(np.fft.ifft2(spectrum))
        low, high = np.percentile(reeds, (1, 99))
        reeds = np.clip((reeds - low) / (high - low), 0, 1)
        height = 0.011 * reeds + 0.03 * broad
        tone, gap = _noise(rng, size, 6) * 0.6 + reeds * 0.4, np.clip(0.3 - reeds, 0, 1) * 2.2
    else:
        soft = _noise(rng, size, 22)
        height = 0.012 * soft + 0.0035 * fine + 0.01 * broad
        tone, gap = _noise(rng, size, 9), np.clip(0.35 - soft, 0, 1) * 0.5
    texel = TILE_METERS / size
    du = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * texel)
    dv = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * texel)
    normal = np.dstack((-du, -dv, np.ones_like(du)))
    # The step under a course is steeper than a normal map can show; keep it readable.
    normal[..., :2] = np.clip(normal[..., :2], -1.6, 1.6)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    warm, cool, dark, stain = (np.array(spec[key]) for key in ("warm", "cool", "dark", "stain"))
    color = warm * (1 - tone[..., None]) + cool * tone[..., None]
    color = color * (0.78 + 0.44 * fine[..., None])
    patches = np.clip(_noise(rng, size, 7) * 1.7 - 0.85, 0, 1)[..., None] * spec["stain_amount"]
    color = color * (1 - patches) + stain * patches
    color = color * (1 - gap[..., None]) + dark * gap[..., None]
    low, high = spec["rough"]
    orm = np.dstack((1 - 0.65 * gap, low + (high - low) * fine, np.zeros_like(gap)))
    os.makedirs(out_dir, exist_ok=True)
    paths = {key: os.path.join(out_dir, f"{material}-{key}.png") for key in ("color", "normal", "orm")}
    _save(paths["color"], _srgb(color), False)
    _save(paths["normal"], normal * 0.5 + 0.5, True)
    _save(paths["orm"], orm, True)
    return paths
