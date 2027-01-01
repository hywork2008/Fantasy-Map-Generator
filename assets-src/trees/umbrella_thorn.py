"""Umbrella thorn (Vachellia tortilis) of the savanna: a low fork, limbs like ribs, and a flat, thin parasol of leaves.

After Wikipedia (leaves of about 2.5 cm with 4-10 pairs of pinnae, paired pale thorns, the umbrella crown that names it).
Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, bough, lay, new_drawing, on_trunk
from broadleaf import Skeleton, foot
from foliage import V, bark_strip, hsl

ID = "umbrella-thorn"
BARK = to_linear(np.array([0x6E, 0x5E, 0x4E]) / 255)
SHOOT = to_linear(np.array([0x80, 0x68, 0x50]) / 255)
THORN = to_linear(np.array([0xD6, 0xCE, 0xBA]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 6.2, "height": 7.8}
BOLE = foot(top=1.5, count=6, stand=0.04, spread=0.11, dies=0.2, turn=0.15, seed=15)
LEAFY = {"near": (2100, 0.84, 1.0), "mid": (700, 1.26, 0.95), "far": (160, 2.45, 0.85)}
SIZED = True
LIE, DROOP = 1.35, 0.20
SHOOTS = {"length": 1.24, "width": 0.0080, "step": 0.092, "zig": 0.20, "spread": 0.70, "side_length": 0.46}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        for j in range(3):
            leaves.append((at, heading + (side or 1) * (0.3 + j * 0.75) + (rng.random() - 0.5) * 0.5))
        if side and rng.random() < 0.5 and abs(at[0]) < SIDE - 0.06:
            a = heading - side * 1.2
            drawing.strip(at, at + np.array([math.sin(a), math.cos(a)]) * 0.045, 0.0018, 0.0006, 0.24, THORN)

    def feather(place, z, colour):
        """Pairs of pinnae, each a comb of leaflets too small to draw one by one."""
        drawing.strip(place(0, 0), place(0, 0.95), 0.0011, 0.0008, z, colour)
        for i in range(6):
            y = 0.18 + i * 0.145
            for side in (-1, 1):
                drawing.strip(place(0, y), place(side * 0.40 * (1.1 - 0.4 * abs(y - 0.5)), y + 0.17), 0.0058, 0.0030, z + 0.001, colour * (0.85 + rng.random() * 0.35))

    lay(rng, leaves, 0.105, lambda r: hsl(0.225 + r.random() * 0.045, 0.28 + r.random() * 0.15, 0.185 + r.random() * 0.110), feather)
    return drawing


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1775)
    k = Skeleton([(V(0, -0.35, 0), 0.40), (V(0, 0.25, 0), 0.31), (V(0.10, 1.0, 0.02), 0.26), (V(0.02, 1.9, 0.12), 0.24), (V(-0.35, 3.2, 0.05), 0.15), (V(-0.2, 5.0, -0.15), 0.09), (V(0.1, 6.6, 0), 0.03)])
    # Three rings of limbs reach one flat storey; it dips a little towards its rim.
    for count, low, reach, high, thick in ((5, 1.6, 5.2, 6.65, 0.165), (4, 2.1, 3.4, 7.05, 0.110), (3, 3.4, 1.7, 7.25, 0.070)):
        turn = rng.random() * 6.28
        for i in range(count):
            far = reach * (0.80 + rng.random() * 0.28)
            bough(rng, k, on_trunk(k, low + rng.random() * 0.5), turn + i * 2 * math.pi / count + (rng.random() - 0.5) * 0.35, far, high + (rng.random() - 0.5) * 0.35, thick, 2.6, 0.50, (0.52, 0.64, 0.74, 0.83, 0.91, 0.99) if reach > 3 else (0.60, 0.78, 0.96), 1.45, (1.02, 0.17), 0.08)
    k.clusters.append((V(0.1, 6.6, 0), V(0, 7.3, 0), 1.1, 0.18))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
