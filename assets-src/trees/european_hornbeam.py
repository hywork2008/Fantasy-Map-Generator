"""European hornbeam (Carpinus betulus): a fluted steel-grey bole that soon breaks into many climbing limbs under a dense crown.

After Wikipedia (fluted, often crooked stem, smooth greenish-grey bark, pleated and toothed leaves
of 4-9 cm, buds pressed to the twig). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import blade, bough, lay, new_drawing, on_trunk, smooth_bark, twigs_of, walk
from broadleaf import Skeleton
from foliage import V, hsl

ID = "european-hornbeam"
BARK = to_linear(np.array([0x8C, 0x8F, 0x86]) / 255)
STREAK = to_linear(np.array([0xAE, 0xAF, 0xA2]) / 255)
SHOOT = to_linear(np.array([0x6C, 0x5C, 0x4C]) / 255)
BUD = to_linear(np.array([0x7C, 0x5E, 0x40]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 5.0, "height": 16.5}
ROOTS = (7, 0.48, 1.05)
LEAFY = {"near": (2350, 0.84, 1.0), "mid": (770, 1.27, 0.92), "far": (168, 2.5, 0.75)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 0.70, 0.35
LEAF = [(0, 0.0), (0.13, 0.03), (0.23, 0.13), (0.22, 0.16), (0.285, 0.28), (0.27, 0.31), (0.30, 0.43), (0.28, 0.46), (0.275, 0.59), (0.25, 0.62), (0.20, 0.76), (0.17, 0.79), (0.07, 0.93), (0, 1.07)]
SHOOTS = {"length": 1.22, "width": 0.0080, "step": 0.080, "zig": 0.13, "spread": 0.66, "side_length": 0.46}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = [(at, heading + away * (0.85 + rng.random() * 0.4)) for at, heading, side, order, _ in nodes for away in ((side, -side) if order and rng.random() < 0.75 else (side,))]
    # Closely set veins pleat the leaf.
    lay(rng, leaves, 0.150, lambda r: hsl(0.238 + r.random() * 0.045, 0.36 + r.random() * 0.17, 0.195 + r.random() * 0.12), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 9))
    return drawing


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.013, 0.8)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, STREAK, 8, 0.04, streaks=0.17)


def skeleton():
    rng = np.random.default_rng(1597)
    k = Skeleton([(V(0, -0.35, 0), 0.50), (V(0, 0.3, 0), 0.40), (V(0.08, 1.6, 0.04), 0.34), (V(-0.06, 3.6, 0.10), 0.30), (V(0.14, 6.5, -0.06), 0.21), (V(-0.05, 10, 0.08), 0.125), (V(0.08, 13.4, 0), 0.05), (V(0, 15.3, 0), 0.014)])
    count = 25
    for i in range(count):
        level = i / (count - 1)
        low = 2.9 + level * 9.6
        reach = float(np.interp(level, [0, 0.2, 0.5, 0.8, 1], [3.5, 4.3, 4.1, 2.8, 1.3])) * (0.84 + rng.random() * 0.26)
        high = low + reach * (0.85 + 0.25 * level) + 0.4
        stations = (0.38, 0.58, 0.77, 0.94) if reach > 2.2 else (0.5, 0.88)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, high, 0.150 - 0.095 * level, 1.35, 0.28, stations, 1.15, (0.88, 0.60), 0.5)
    k.clusters.append((on_trunk(k, 14), V(0, 15.6, 0), 0.85, 0.75))
    return k.finish()


def shape_trunk(b, first):
    """Muscular flutes twist up the bole."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        fold = math.cos(math.atan2(n[2], n[0]) * 5 + p[1] * 0.28)
        b.points[i] = p + n * (0.10 * math.exp(-max(0, p[1]) / 2.4) + 0.028) * fold
        t = float(np.clip(1 - p[1] / 2.0, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (0.90 + 0.10 * fold) * (1 - 0.28 * t, 1 - 0.12 * t, 1 - 0.34 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
