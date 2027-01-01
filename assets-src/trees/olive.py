"""Old olive (Olea europaea): a short gnarled bole that parts into twisted stems under a loose, silvery crown.

After Wikipedia (gnarled grey trunk, narrow leaves grey-green above and whitish beneath, drupes of 1-2.5 cm).
Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, blade, bough, lay, new_drawing, on_trunk, polygon
from broadleaf import Skeleton
from foliage import V, bark_strip, hsl

ID = "olive"
BARK = to_linear(np.array([0x8E, 0x87, 0x7A]) / 255)
SHOOT = to_linear(np.array([0x94, 0x90, 0x7E]) / 255)
DRUPE = to_linear(np.array([0x38, 0x2A, 0x3C]) / 255)
GREEN = to_linear(np.array([0x7C, 0x86, 0x40]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 5.0, "height": 6.2}
# An old olive stands on a broad foot that is part of the trunk (docs/plan/ce-tree-trunk-feet.md): folds wind down the bole
# and run out into the ground, without roots lying about it.
BOLE = {
    "top": 2.1,
    "ribs": [
        (0.3, 0.34, 0.150, 0.30, 0.36, 0.60), (1.2, 0.22, 0.090, 0.14, 0.24, 0.50), (2.0, 0.38, 0.170, 0.36, 0.42, 0.68),
        (3.0, 0.24, 0.085, 0.16, 0.26, 0.46), (3.8, 0.32, 0.155, 0.30, 0.38, 0.62), (4.7, 0.22, 0.095, 0.16, 0.24, 0.54),
        (5.45, 0.28, 0.130, 0.24, 0.30, 0.58),
    ],
}
LEAFY = {"near": (2150, 0.76, 1.0), "mid": (710, 1.15, 0.92), "far": (160, 2.25, 0.75)}
SIZED = True
LIE, DROOP, HANG = 0.35, 0.45, 0.22
LEAF = [(0, 0.0), (0.045, 0.10), (0.085, 0.30), (0.095, 0.50), (0.075, 0.74), (0.035, 0.93), (0, 1.04)]
SHOOTS = {"length": 1.24, "width": 0.0075, "step": 0.066, "zig": 0.03, "spread": 0.56, "side_length": 0.50, "paired": True}


def spray(rng, index, fruit=False):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.75)
    leaves = [(at, heading + side * (0.45 + rng.random() * 0.55)) for at, heading, side, order, _ in nodes if order or rng.random() < 0.7]

    def tint(r):
        # A third of the leaves show their whitish underside.
        if r.random() < 0.34:
            return hsl(0.20 + r.random() * 0.05, 0.10 + r.random() * 0.06, 0.34 + r.random() * 0.14)
        return hsl(0.225 + r.random() * 0.05, 0.17 + r.random() * 0.09, 0.165 + r.random() * 0.09)

    lay(rng, leaves, 0.142, tint, lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 1))
    if fruit:
        for at, heading, side, order, t in nodes:
            if order and rng.random() < 0.20 and abs(at[0]) < SIDE - 0.03 and at[1] > 0.06:
                x, y, colour = at[0] + side * 0.012, at[1] - 0.024, GREEN if rng.random() < 0.3 else DRUPE
                ring = [(x + math.cos(j * 0.7854) * 0.0095, y + math.sin(j * 0.7854) * 0.0135) for j in range(8)]
                polygon(drawing, ring, 0.27, [colour * (1.5 if j in (1, 2, 3) else 0.9) for j in range(8)])
    return drawing


def leaf_spray(rng, index):
    return spray(rng, index)


LEAFY_LOOKS = {"fruit": lambda rng, index: spray(rng, index, True)}


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 0.45), (V(0, 0.2, 0), 0.40), (V(0.10, 0.8, 0.04), 0.35), (V(0.02, 1.5, 0.12), 0.31), (V(-0.25, 2.3, 0.25), 0.26), (V(-0.15, 3.4, 0.10), 0.15), (V(0.1, 4.6, 0), 0.06), (V(0, 5.3, 0), 0.02)])
    # Stems wind out of the bole, each with its own head of foliage.
    for i in range(12):
        ring = i < 7
        a = i * 2 * math.pi / 7 + rng.random() * 0.35 if ring else i * 2 * math.pi / 5 + 0.4 + rng.random() * 0.4
        reach = (3.9 if ring else 2.1) * (0.82 + rng.random() * 0.26)
        foot = on_trunk(k, 1.15 + rng.random() * 0.5 if ring else 1.9 + rng.random() * 0.9)
        high = (3.7 if ring else 5.0) + (rng.random() - 0.5) * 0.7
        bough(rng, k, foot, a, reach, high, 0.155 if ring else 0.105, 1.7, 0.42, (0.42, 0.60, 0.78, 0.96) if ring else (0.5, 0.75, 0.96), 1.05, (0.86, 0.46), 0.45)
    k.clusters.append((on_trunk(k, 4.5), V(0, 5.6, 0), 0.9, 0.45))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
