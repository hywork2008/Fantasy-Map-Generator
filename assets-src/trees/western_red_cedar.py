"""Western red cedar (Thuja plicata) of the coast rainforest: a swollen fluted base, J-shaped limbs and hanging fern-like sprays.

After Wikipedia (flat sprays of scale leaves, grey-brown bark fissured into upright bands, a trunk that
swells at its base). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from foliage import V, bark_strip, hsl
from needles import Cone, fringed, limb

ID = "western-red-cedar"
BARK = to_linear(np.array([0x86, 0x66, 0x50]) / 255)
SHOOT = to_linear(np.array([0x72, 0x5A, 0x38]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 4.9, "height": 18.5}
ROOTS = (8, 0.66, 1.35)
LEAFY = {"near": (2000, 0.98, 1.0), "mid": (660, 1.50, 0.95), "far": (155, 2.95, 0.8)}
SIZED = True
LIE, DROOP, ALONG, STRAY, HANG = 0.75, 0.30, 0.95, 0.40, 0.95
LIMBS = {"near": (1, 4), "mid": (1, 3), "far": (8, 2)}
FAR_THIN = True
SHOOTS = {"length": 1.26, "width": 0.0080, "step": 0.074, "zig": 0.05, "spread": 0.62, "side_length": 0.50}


def leaf_spray(rng, index):
    """Alternate flat shoots, each again feathered with short overlapping branchlets."""
    return fringed(rng, index, SHOOTS, (0.082, 0.0074, 0.017, 0.60), lambda r: hsl(0.262 + r.random() * 0.045, 0.33 + r.random() * 0.13, 0.125 + r.random() * 0.075), SHOOT * 0.6, 1.40)


def bark(rng, width):
    """Fibrous strips: ridges drawn out along the wood."""
    strip = bark_strip(rng, width, BARK)
    pull = max(1, width // 64)
    return np.mean([np.roll(strip, i, 1) for i in range(-pull, pull + 1, 2)], 0).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1824)
    k = Cone([(V(0, -0.35, 0), 0.80), (V(0, 0.25, 0), 0.62), (V(0, 1.1, 0), 0.47), (V(0.02, 3.4, 0), 0.36), (V(0, 9, 0.04), 0.23), (V(0.03, 14, 0), 0.11), (V(0.10, 17.4, 0.05), 0.035), (V(0.34, 18.2, 0.12), 0.012)], 1.3, 19.0, 4.6, 0.80)
    count = 86
    for i in range(count):
        level = i / (count - 1)
        y = 2.1 + level ** 0.95 * 14.9
        reach = (k.radius(y) + 0.12) * (0.76 + rng.random() * 0.36)
        # Down from the stem, level, then up: the J of the species; it flattens towards the top.
        fall = 0.34 * (1 - 0.75 * level)
        line = [0, -reach * fall * 0.75, -reach * fall, -reach * fall * 0.78, -reach * fall * 0.28]
        stations = (0.36, 0.68, 0.98) if reach > 2.2 else (0.5, 0.95) if reach > 1.0 else (0.8,)
        limb(rng, k, V(0, y, 0), i * 2.39996 + (rng.random() - 0.5) * 0.7, reach, line, 0.060 * (1 - 0.6 * level), stations, 0.34 + 0.15 * reach, 0.34)
    k.clusters.append((V(0.05, 16.6, 0), V(0.18, 17.5, 0.06), 0.34, 0.5))
    return k.finish()


def shape_trunk(b, first):
    """The base swells into flutes that die out some metres up."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        swell = 0.16 * math.exp(-max(0, p[1]) / 1.5)
        b.points[i] = p + n * swell * math.cos(math.atan2(n[2], n[0]) * 5 + 0.7)
        t = float(np.clip(1 - p[1] / 2.6, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.32 * t, 1 - 0.20 * t, 1 - 0.36 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
