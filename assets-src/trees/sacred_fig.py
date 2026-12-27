"""Sacred fig (Ficus religiosa) of a temple precinct: a fluted pale bole, great arching limbs, heart-shaped leaves with tails.

After Wikipedia (heart-shaped leaves of 10-17 cm drawn out into a drip tip, on stalks of 6-10 cm; leafless or half so for part
of the dry season). The figs, 1-1.5 cm, are left out. Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import ahead, blade, bough, lay, new_drawing, on_trunk, smooth_bark, twigs_of, walk
from broadleaf import Skeleton
from foliage import V, hsl

ID = "sacred-fig"
BARK = to_linear(np.array([0xA2, 0x9A, 0x8C]) / 255)
STREAK = to_linear(np.array([0x80, 0x78, 0x6A]) / 255)
SHOOT = to_linear(np.array([0x8C, 0x82, 0x68]) / 255)
BUD = to_linear(np.array([0x8E, 0x62, 0x4A]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 8.387, "height": 10.4}
ROOTS = (10, 0.95, 1.95)
LEAFY = {"near": (2700, 1.05, 1.0), "mid": (880, 1.60, 0.92), "far": (185, 3.1, 0.80)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP, HANG = 0.45, 0.35, 0.20
LEAF = [(0, 0.06), (0.10, 0.0), (0.24, 0.02), (0.36, 0.13), (0.39, 0.27), (0.34, 0.42), (0.22, 0.57), (0.10, 0.70), (0.035, 0.82), (0.014, 1.0), (0, 1.14)]
SHOOTS = {"length": 1.16, "width": 0.0105, "step": 0.120, "zig": 0.10, "spread": 0.70, "side_length": 0.42}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        for j in range(2 if order else 1):
            a = heading + (side or 1) * (0.6 + j * 1.0) + (rng.random() - 0.5) * 0.6
            foot = at + ahead(a) * (0.05 + rng.random() * 0.05)
            drawing.strip(at, foot, 0.0019, 0.0014, 0.004, SHOOT * 1.1)
            leaves.append((foot, a + (rng.random() - 0.5) * 0.5))
    lay(rng, leaves, 0.180, lambda r: hsl(0.245 + r.random() * 0.045, 0.34 + r.random() * 0.17, 0.185 + r.random() * 0.120), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 5))
    return drawing


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **{**SHOOTS, "step": 0.150})
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.020, 0.4)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, STREAK, 16, 0.07, streaks=0.10)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 1.10), (V(0, 0.2, 0), 0.88), (V(0.06, 1.0, 0), 0.74), (V(-0.04, 2.0, 0.08), 0.66), (V(0.15, 3.3, 0), 0.42), (V(-0.10, 5.2, 0.15), 0.24), (V(0.10, 7.4, 0), 0.11), (V(0, 9.2, 0), 0.02)])
    for count, low, reach, high, thick in ((8, 1.9, 7.2, 5.2, 0.300), (7, 2.7, 5.4, 7.6, 0.220), (6, 4.2, 3.0, 9.0, 0.130)):
        turn = rng.random() * 6.28
        for i in range(count):
            far = reach * (0.82 + rng.random() * 0.28)
            bough(rng, k, on_trunk(k, low + rng.random() * 0.7), turn + i * 2 * math.pi / count + (rng.random() - 0.5) * 0.4, far, high + (rng.random() - 0.5) * 0.9, thick, 1.75, 0.55, (0.36, 0.50, 0.64, 0.79, 0.95) if reach > 4 else (0.45, 0.70, 0.95), 1.55, (1.25, 0.66), 0.40)
    k.clusters.append((on_trunk(k, 8.0), V(0, 9.6, 0), 1.3, 0.60))
    # A few aerial roots hang from the lowest limbs; the longest have reached the ground.
    for i in (0, 2, 5):
        p = k.limbs[i][2][0]
        k.limbs.append([(p, 0.035), (p * V(1.01, 0.5, 1.01), 0.028), (p * V(1.02, 0, 1.02) + V(0, -0.3 if i != 2 else p[1] * 0.35, 0), 0.018)])
    return k.finish()


def shape_trunk(b, first):
    """Roots that ran down the stem have grown into it as ribs."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        fold = math.cos(math.atan2(n[2], n[0]) * 6 + 0.6 * math.sin(p[1])) + 0.5 * math.cos(math.atan2(n[2], n[0]) * 11 + p[1] * 0.4)
        size = float(np.clip(1.25 - p[1] * 0.26, 0, 1))
        b.points[i] = p + n * 0.095 * size * fold
        b.colours[i] = tuple(np.array(b.colours[i]) * (0.88 + 0.14 * fold * size))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
