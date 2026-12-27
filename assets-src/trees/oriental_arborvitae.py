"""Chinese arborvitae (Platycladus orientalis) of old temple yards and tombs: twisting upright leaders and standing fans.

After Wikipedia (short, loosely set branches angled sharply upward, twigs flattened in vertical planes, brownish bark that
peels in narrow strips, cones of 1.5-2.5 cm). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, bough, on_trunk, polygon, walk
from broadleaf import Skeleton
from foliage import V, bark_strip, hsl
from needles import fringed

ID = "oriental-arborvitae"
BARK = to_linear(np.array([0x8A, 0x72, 0x5E]) / 255)
SHOOT = to_linear(np.array([0x78, 0x60, 0x3C]) / 255)
CONE = to_linear(np.array([0x8C, 0x98, 0x90]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 2.784, "height": 9.6}
ROOTS = (7, 0.38, 0.80)
LEAFY = {"near": (1900, 0.56, 1.0), "mid": (630, 0.86, 0.93), "far": (145, 1.65, 0.78)}
SIZED = True
LIE, DROOP, STRAY, HANG = 0.0, 0.30, 0.32, -1.15
SHOOTS = {"length": 1.20, "width": 0.0075, "step": 0.072, "zig": 0.04, "spread": 0.50, "side_length": 0.54}


def leaf_spray(rng, index):
    drawing = fringed(rng, index, SHOOTS, (0.072, 0.0070, 0.0150, 0.48), lambda r: hsl(0.255 + r.random() * 0.05, 0.31 + r.random() * 0.13, 0.135 + r.random() * 0.080), SHOOT * 0.6, 1.40)
    _, nodes = walk(rng, index, **SHOOTS)
    for at, _, _, order, t in nodes:
        if order and t > 0.4 and rng.random() < 0.05 and abs(at[0]) < SIDE - 0.03 and at[1] < TOP - 0.03:
            ring = [(at[0] + math.cos(j * 1.0472) * 0.016, at[1] + math.sin(j * 1.0472) * 0.019) for j in range(6)]
            polygon(drawing, ring, 0.27, [CONE * (1.15 if j in (1, 2) else 0.75) for j in range(6)])
    return drawing


def bark(rng, width):
    """Narrow strips along the wood."""
    strip = bark_strip(rng, width, BARK)
    pull = max(1, width // 80)
    return np.mean([np.roll(strip, i, 1) for i in range(-pull, pull + 1, 2)], 0).astype(np.float32)


class Stem:
    def __init__(self, trunk):
        self.trunk = trunk


def skeleton():
    rng = np.random.default_rng(1763)
    k = Skeleton([(V(0, -0.35, 0), 0.46), (V(0, 0.2, 0), 0.36), (V(0.05, 0.9, 0.02), 0.31), (V(0.02, 1.7, 0.08), 0.27), (V(0.20, 3.4, 0.12), 0.17), (V(0.02, 5.6, 0.02), 0.10), (V(0.12, 7.8, 0.05), 0.045), (V(0.05, 9.0, 0), 0.010)])
    stems = [
        k.trunk,
        [(V(0.02, 1.35, 0.05), 0.20), (V(-0.50, 2.4, 0.30), 0.15), (V(-0.62, 4.2, 0.62), 0.10), (V(-0.88, 6.2, 0.55), 0.045), (V(-0.80, 7.5, 0.62), 0.010)],
        [(V(0.03, 1.6, 0.02), 0.18), (V(0.42, 2.7, -0.42), 0.13), (V(0.50, 4.4, -0.80), 0.085), (V(0.78, 6.0, -0.78), 0.040), (V(0.70, 7.0, -0.88), 0.010)],
    ]
    k.limbs += stems[1:]
    for s, (rings, count) in enumerate(zip(stems, (17, 11, 10))):
        top = rings[-1][0][1]
        for i in range(count):
            level = i / (count - 1)
            low = 1.9 + level * (top - 2.9)
            reach = float(np.interp(level, [0, 0.25, 0.7, 1], [1.55, 1.75, 1.2, 0.45])) * (0.72 + rng.random() * 0.5)
            bough(rng, k, on_trunk(Stem(rings), low), i * 2.39996 + s * 1.3, reach, low + reach * 0.95 + 0.25, 0.055 - 0.030 * level, 0.8, 0.10, (0.50, 0.92) if reach > 0.9 else (0.85,), 0.50, (0.48, 0.52), 1.0)
        k.clusters.append((on_trunk(Stem(rings), top - 0.9), rings[-1][0] + V(0, 0.1, 0), 0.32, 0.45))
    return k.finish()


def shape_trunk(b, first):
    """The grain twists round the stem."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        fold = math.cos(math.atan2(n[2], n[0]) * 5 + p[1] * 1.3)
        b.points[i] = p + n * 0.032 * float(np.clip(1.3 - p[1] * 0.3, 0, 1)) * fold
        b.colours[i] = tuple(np.array(b.colours[i]) * (0.92 + 0.10 * fold))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
