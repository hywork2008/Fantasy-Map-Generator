"""Silver birch (Betula pendula): a white stem scarred with black, thin climbing limbs and hanging outer twigs.

After Wikipedia (papery white bark, dark and rugged at the foot, an open crown, slender pendulous twigs,
triangular double-toothed leaves of 3-7 cm, clear yellow autumn). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import blade, bough, lay, new_drawing, on_trunk, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl

ID = "silver-birch"
BARK = to_linear(np.array([0xDE, 0xDA, 0xCE]) / 255)
SCAR = to_linear(np.array([0x33, 0x2F, 0x2A]) / 255)
SHOOT = to_linear(np.array([0x5E, 0x40, 0x38]) / 255)
BUD = to_linear(np.array([0x54, 0x3E, 0x2C]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 3.1, "height": 11.0}
BOLE = foot(top=1.1, count=6, stand=0.012, spread=0.08, dies=0.16, seed=24)
LEAFY = {"near": (1500, 0.60, 1.05), "mid": (520, 0.90, 0.98), "far": (135, 1.65, 0.85)}
BARE = {"near": 4, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP, HANG = 0.15, 0.35, 0.95
LEAF = [(0, 0.0), (0.10, 0.02), (0.27, 0.10), (0.37, 0.24), (0.32, 0.29), (0.32, 0.38), (0.26, 0.43), (0.25, 0.53), (0.18, 0.58), (0.16, 0.70), (0.09, 0.78), (0.04, 0.92), (0, 1.08)]
SHOOTS = {"length": 1.28, "width": 0.0062, "step": 0.078, "zig": 0.10, "spread": 0.42, "side_length": 0.50}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = [(at, heading + side * (0.8 + rng.random() * 0.6)) for at, heading, side, _, _ in nodes for side in ((side, -side) if rng.random() < 0.55 else (side,))]
    lay(rng, leaves, 0.112, lambda r: hsl(0.222 + r.random() * 0.045, 0.36 + r.random() * 0.16, 0.225 + r.random() * 0.13), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 5))
    return drawing


def twig_spray(rng, index):
    """Fewer side twigs than leaf shoots: thin wood is drawn at least a texel wide, so a full spray would close up."""
    strokes, nodes = walk(rng, index, **{**SHOOTS, "step": 0.135, "side_length": 0.42})
    return twigs_of(rng, strokes, nodes, SHOOT, SHOOT, BUD, 0.012, 0.5)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, SCAR, 34, 0.085, flakes=0.10, flake=BARK * 0.62)


def skeleton():
    """Many thin limbs climb steeply and end in foliage that hangs below them."""
    rng = np.random.default_rng(1788)
    k = Skeleton([(V(0, -0.3, 0), 0.24), (V(0, 0.25, 0), 0.185), (V(0.02, 0.8, 0), 0.168), (V(0.05, 1.5, 0), 0.155), (V(0.14, 4, 0.05), 0.115), (V(0.04, 7, 0.10), 0.066), (V(0.10, 9.4, 0.02), 0.026), (V(0.12, 10.5, 0), 0.008)])
    count = 25
    for i in range(count):
        level = i / (count - 1)
        low = 2.3 + level * 6.9
        reach = float(np.interp(level, [0, 0.2, 0.5, 0.8, 1], [2.0, 2.4, 2.0, 1.15, 0.5])) * (0.82 + rng.random() * 0.32)
        high = low + reach * (0.80 + 0.30 * level) + 0.25
        stations = (0.45, 0.68, 0.92) if reach > 1.3 else (0.6, 0.95)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, high, 0.048 - 0.028 * level, 1.45, 0.12, stations, 0.60, (0.44, 0.66), -0.45)
    k.clusters.append((on_trunk(k, 9.6), V(0.12, 10.4, 0), 0.40, 0.50))
    return k.finish()


def shape_wood(b, first):
    """Only the stem and the foot of the limbs are white: thin wood is purple-brown, the foot of the tree dark and rugged."""
    for i in range(first, len(b.points)):
        p = b.points[i]
        stem = on_trunk(b.skeleton, p[1])
        t = float(np.clip((math.hypot(p[0] - stem[0], p[2] - stem[2]) - 0.35) / 0.9, 0, 1)) if p[1] > 1.6 else 0
        foot = float(np.clip((1.15 - p[1] + 0.3 * math.sin(math.atan2(p[2], p[0]) * 3)) / 0.9, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.80 * t, 1 - 0.87 * t, 1 - 0.88 * t) * (1 - 0.70 * foot))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
