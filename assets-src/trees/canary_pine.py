"""Canary Island pine (Pinus canariensis) of volcanic slopes: thick russet bark, tiers of limbs, long drooping needles.

After Wikipedia (needles in threes, 20-30 cm long, often drooping; shoots sprout from the trunk after fire).
Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import bough, on_trunk
from broadleaf import Skeleton, foot
from foliage import V, bark_strip, hsl
from needles import fringed

ID = "canary-pine"
BARK = to_linear(np.array([0x8C, 0x5C, 0x44]) / 255)
SHOOT = to_linear(np.array([0x96, 0x74, 0x48]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 4.9, "height": 15.5}
BOLE = foot(top=2.0, count=6, stand=0.03, spread=0.12, dies=0.25, seed=10)
LEAFY = {"near": (2000, 0.86, 1.0), "mid": (660, 1.30, 0.92), "far": (150, 2.5, 0.78)}
SIZED = True
LIE, DROOP, STRAY, HANG = 0.25, 0.40, 0.50, 0.42
SHOOTS = {"length": 0.92, "width": 0.0105, "step": 0.145, "zig": 0.05, "spread": 0.55, "side_length": 0.42, "paired": True}


def leaf_spray(rng, index):
    return fringed(rng, index, SHOOTS, (0.255, 0.0026, 0.0085, 0.50), lambda r: hsl(0.250 + r.random() * 0.055, 0.29 + r.random() * 0.13, 0.155 + r.random() * 0.095), SHOOT * 0.6, 1.25)


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1815)
    k = Skeleton([(V(0, -0.35, 0), 0.50), (V(0, 0.3, 0), 0.40), (V(0.06, 2, 0.03), 0.34), (V(0.14, 5, 0.02), 0.28), (V(0.04, 8.5, 0.10), 0.20), (V(0.10, 12, 0), 0.10), (V(0.02, 14.6, 0), 0.020)])
    for tier in range(8):
        level = tier / 7
        low = 4.4 + level * 8.9
        arms = 4 if tier < 6 else 3
        for arm in range(arms):
            reach = float(np.interp(level, [0, 0.2, 0.6, 1], [3.5, 3.9, 3.0, 1.2])) * (0.72 + rng.random() * 0.42)
            foot = on_trunk(k, low + (rng.random() - 0.5) * 0.8)
            bough(rng, k, foot, arm * 2 * math.pi / arms + tier * 0.9 + rng.random() * 0.4, reach, foot[1] + reach * (0.32 + 0.35 * level) + 0.35, 0.090 - 0.05 * level, 0.75, 0.16, (0.50, 0.76, 0.96) if reach > 1.9 else (0.6, 0.95), 0.70, (0.66, 0.42), 0.6)
    k.clusters.append((on_trunk(k, 13.6), V(0.02, 14.8, 0), 0.55, 0.50))
    # Tufts that broke from the trunk after an old fire.
    for i in range(7):
        a, foot = i * 2.39996, on_trunk(k, 1.9 + i * 0.42)
        way = V(math.cos(a), 0.35, math.sin(a))
        k.clusters.append((foot + way * 0.2, foot + way * 0.48, 0.20, 0.20))
    return k.finish()


def shape_trunk(b, first):
    """Fire has blackened the foot."""
    for i in range(first, len(b.points)):
        p = b.points[i]
        t = float(np.clip((2.6 - p[1] + 0.8 * math.sin(math.atan2(p[2], p[0]) * 2 + 1)) / 2.4, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.58 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
