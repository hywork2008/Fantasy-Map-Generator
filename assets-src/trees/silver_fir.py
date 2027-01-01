"""European silver fir (Abies alba) of mountain forests: a pale straight bole, level limbs in regular tiers, a blunt top.

After Wikipedia (flat glossy needles of 2-3 cm parted to both sides of the shoot, so that sprays lie flat).
The needles are drawn larger. Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import smooth_bark
from broadleaf import foot
from foliage import V, hsl
from needles import Cone, fringed, limb

ID = "silver-fir"
BARK = to_linear(np.array([0x9A, 0x97, 0x8E]) / 255)
MARK = to_linear(np.array([0x6C, 0x68, 0x60]) / 255)
SHOOT = to_linear(np.array([0x7B, 0x68, 0x50]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 4.6, "height": 19.5}
BOLE = foot(top=1.8, count=6, stand=0.025, spread=0.13, dies=0.25, seed=14)
LEAFY = {"near": (2000, 0.92, 1.0), "mid": (660, 1.42, 0.95), "far": (155, 2.8, 0.8)}
SIZED = True
LIE, DROOP, ALONG, STRAY = 1.7, 0.20, 1.5, 0.35
LIMBS = {"near": (1, 3), "mid": (1, 2), "far": (8, 2)}
FAR_THIN = True
SHOOTS = {"length": 1.24, "width": 0.0085, "step": 0.104, "zig": 0.0, "spread": 0.78, "side_length": 0.50, "paired": True}


def leaf_spray(rng, index):
    return fringed(rng, index, SHOOTS, (0.058, 0.0040, 0.0105, 1.08), lambda r: hsl(0.335 + r.random() * 0.05, 0.27 + r.random() * 0.10, 0.115 + r.random() * 0.065), SHOOT * 0.6, 1.35)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, MARK, 26, 0.10, streaks=0.05)


def skeleton():
    """Tiers stand apart, so that light shows between them; the topmost limbs climb and blunt the crown like a nest."""
    rng = np.random.default_rng(1759)
    k = Cone([(V(0, -0.35, 0), 0.44), (V(0, 0.3, 0), 0.36), (V(0.02, 2.5, 0), 0.31), (V(0, 8, 0.03), 0.23), (V(0.02, 14, 0), 0.11), (V(0, 18.9, 0), 0.018)], 2.4, 21.5, 4.35, 0.62)
    whorls = 16
    for i in range(whorls):
        level = i / (whorls - 1)
        y = 2.9 + level * 15.0
        count = 6 if level < 0.75 else 5
        for j in range(count):
            reach = k.radius(y) * (0.80 + rng.random() * 0.30)
            lift = 0.02 + 0.55 * max(0, level - 0.55) / 0.45
            line = [0, reach * (lift * 0.35 - 0.02), reach * lift * 0.7, reach * (lift + 0.05)]
            stations = (0.38, 0.68, 0.97) if reach > 2.2 else (0.5, 0.95)
            limb(rng, k, V(0, y + (rng.random() - 0.5) * 0.24, 0), i * 0.61 + j * 2 * math.pi / count + rng.random() * 0.25, reach, line, 0.062 * (1 - 0.55 * level), stations, 0.36 + 0.17 * reach, 0.17)
    k.clusters.append((V(0, 17.6, 0), V(0, 18.7, 0), 0.42, 0.45))
    return k.finish()


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        t = float(np.clip(1 - b.points[i][1] / 2.4, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.30 * t, 1 - 0.22 * t, 1 - 0.36 * t))


def shape_wood(b, first):
    """Limbs are darker than the stem, as they carry last year's shade and lichen."""
    for i in range(first, len(b.points)):
        p = b.points[i]
        t = float(np.clip((math.hypot(p[0], p[2]) - 0.30) / 0.5, 0, 1)) if p[1] > 1.2 else 0
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.56 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
