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
    # Hongawara: round cover tiles over flat ones, in lines that run up the roof, their joints a hand's breadth apart.
    "kawara": {
        "rows": 8, "columns": 7, "pantile": True, "warm": (0.115, 0.118, 0.125), "cool": (0.075, 0.08, 0.09),
        "dark": (0.015, 0.016, 0.018), "stain": (0.15, 0.155, 0.15), "stain_amount": 0.3, "rough": (0.5, 0.75),
    },
    # White lime plaster (shikkui), polished, faintly streaked by rain.
    "shikkui": {
        "rows": 0, "smooth": True, "warm": (0.80, 0.78, 0.73), "cool": (0.74, 0.74, 0.72), "dark": (0.6, 0.58, 0.54),
        "stain": (0.56, 0.55, 0.51), "stain_amount": 0.3, "rough": (0.72, 0.85),
    },
    # Uchikomi-hagi stonework: roughly dressed boulders fitted without courses, small stones in the gaps.
    "ishigaki": {
        "rows": 0, "stones": 4, "warm": (0.33, 0.295, 0.235), "cool": (0.235, 0.24, 0.235), "dark": (0.035, 0.035, 0.03),
        "stain": (0.15, 0.17, 0.10), "stain_amount": 0.45, "rough": (0.82, 0.95),
    },
    # Finely jointed pale limestone, sawn smooth: the show castles' walls, tinted per castle by the vertex colour.
    "limestone": {
        "rows": 5, "columns": 3, "ashlar": True, "warm": (0.80, 0.77, 0.70), "cool": (0.70, 0.70, 0.68),
        "dark": (0.42, 0.40, 0.36), "stain": (0.52, 0.50, 0.45), "stain_amount": 0.28, "rough": (0.82, 0.93),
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


def _ashlar(rng, size, spec):
    """Level courses of sawn blocks, breaking joint, with a fine recessed joint."""
    rows, columns = spec["rows"], spec["columns"]
    grid = (np.arange(size) + 0.5) / size
    height, tone, gap = np.zeros((size, size)), np.zeros((size, size)), np.zeros((size, size))
    joint = 0.011 / TILE_METERS
    for row in range(rows):
        inside = (grid * rows >= row) & (grid * rows < row + 1)
        along = grid[inside] * rows - row
        u = (grid * columns + (0.5 if row % 2 else 0.0) + rng.uniform(-0.1, 0.1)) % columns
        index = u.astype(int)
        across = u - index
        side = np.minimum(across, 1 - across) / columns
        bed = np.minimum(along, 1 - along) / rows
        open_ = np.maximum(side[None, :] < joint, bed[:, None] < joint)
        height[inside] = np.where(open_, -0.006, rng.uniform(-0.0015, 0.0015, columns)[index][None, :])
        tone[inside] = rng.random(columns)[index][None, :]
        gap[inside] = open_ * 0.8
    return height, tone, gap


def _pantiles(rng, size, spec):
    """Lines of round tiles up the slope: a half cylinder over a shallow trough, each tile lapping the next."""
    rows, columns = spec["rows"], spec["columns"]
    u = (np.arange(size) + 0.5) / size * columns
    v = (np.arange(size) + 0.5) / size * rows
    across, along = u % 1.0, v % 1.0
    x = (across - 0.5) / 0.24
    cover = np.abs(x) < 1
    round_ = np.where(cover, np.sqrt(np.clip(1 - x * x, 0, 1)) * 0.055, 0.0)
    trough = np.where(cover, 0.0, 0.012 * np.cos((across - 0.0) * 2 * np.pi))
    lap = 0.012 * (1 - along)
    height = round_[None, :] + trough[None, :] + lap[:, None]
    tone = rng.random((rows, columns * 2))[(v.astype(int) % rows)[:, None], ((u * 2 + 0.5).astype(int) % (columns * 2))[None, :]]
    side = np.clip(1 - np.abs(np.abs(x) - 1.08) / 0.16, 0, 1)
    joint = np.clip((along - 0.92) / 0.08, 0, 1)
    gap = np.maximum(side[None, :] * 0.85, joint[:, None] * 0.7)
    return height, tone, gap


def _boulders(rng, size, spec):
    """Irregular fitted stones: the cells of jittered points on a wrapping lattice, domed and pitted."""
    n = spec["stones"]
    points = []
    for i in range(n):
        for j in range(n):
            points.append(((j + 0.5 * (i % 2) + rng.uniform(-0.3, 0.3) + 0.5) / n, (i + 0.5 + rng.uniform(-0.27, 0.27)) / n))
    # Fillers between the great stones.
    for i in range(n):
        for j in range(n):
            if rng.random() < 0.6:
                points.append(((j + 0.5 * (i % 2) + rng.uniform(-0.1, 0.1)) / n, (i + rng.uniform(-0.1, 0.1)) / n))
    grid = (np.arange(size) + 0.5) / size
    first, second = np.full((size, size), 9.0), np.full((size, size), 9.0)
    owner = np.zeros((size, size), dtype=int)
    for index, (px, py) in enumerate(points):
        weight = 0.0 if index < n * n else 0.055
        dx = np.abs(grid - px % 1.0)
        dy = np.abs(grid - py % 1.0)
        dx, dy = np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)
        d = np.sqrt((dx[None, :] * 0.82) ** 2 + (dy[:, None] * 1.12) ** 2) + weight
        closer = d < first
        second = np.where(closer, first, np.minimum(second, d))
        owner = np.where(closer, index, owner)
        first = np.where(closer, d, first)
    edge = np.clip((second - first) / 0.05, 0, 1)
    proud = rng.uniform(-0.012, 0.012, len(points))[owner]
    height = 0.075 * np.sqrt(edge) + proud + 0.012 * _noise(rng, size, 40)
    return height, rng.random(len(points))[owner], np.clip(1 - edge * 3.2, 0, 1)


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
    if spec.get("pantile"):
        height, tone, gap = _pantiles(rng, size, spec)
        height = height + 0.0012 * fine
    elif spec.get("stones"):
        height, tone, gap = _boulders(rng, size, spec)
        height = height + 0.004 * fine
    elif spec.get("ashlar"):
        height, tone, gap = _ashlar(rng, size, spec)
        height = height + 0.0008 * fine
    elif spec.get("smooth"):
        height = 0.002 * _noise(rng, size, 20) + 0.0006 * fine
        tone, gap = _noise(rng, size, 5), np.zeros((size, size))
    elif spec["rows"]:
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
    grain = 0.12 if spec.get("smooth") else 0.2 if spec.get("ashlar") else 0.44
    color = color * (1 - grain / 2 + grain * fine[..., None])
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
