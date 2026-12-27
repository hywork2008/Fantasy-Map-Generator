"""Kapok (Ceiba pentandra) of the rainforest: plank buttresses, a tall smooth bole, and level limbs in storeys.

After Wikipedia (large plank buttresses, a crown on a few great branches, leaves of 5-9 leaflets each up to 20 cm, briefly
leafless in the dry season). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import ahead, bough, lay, new_drawing, on_trunk, polygon, smooth_bark, twigs_of, walk
from broadleaf import Skeleton
from foliage import ATLAS_H, CELL_H, V, hsl, unit

ID = "kapok"
BARK = to_linear(np.array([0x9C, 0x99, 0x8C]) / 255)
MARK = to_linear(np.array([0x76, 0x74, 0x66]) / 255)
SHOOT = to_linear(np.array([0x7C, 0x74, 0x58]) / 255)
BUD = to_linear(np.array([0x6A, 0x5C, 0x3E]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 9.8, "height": 18.2}
ROOTS = None
LEAFY = {"near": (2700, 1.30, 1.0), "mid": (880, 1.98, 0.93), "far": (230, 2.9, 0.95)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 1.0, 0.30
SHOOTS = {"length": 1.16, "width": 0.0125, "step": 0.150, "zig": 0.07, "spread": 0.74, "side_length": 0.40}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        for j in range(3):
            a = heading + (side or 1) * (0.2 + j * 0.85) + (rng.random() - 0.5) * 0.5
            foot = at + ahead(a) * (0.05 + rng.random() * 0.05)
            drawing.strip(at, foot, 0.0022, 0.0016, 0.004, SHOOT * 1.1)
            leaves.append((foot, a))

    def hand(place, z, colour):
        for i in range(7):
            turn, long = (i - 3) * 0.62, 1.0 - 0.09 * abs(i - 3)
            c, s = math.cos(turn), math.sin(turn)
            for half, tone in ((1, 1.12), (-1, 0.86)):
                ring = [(0, 0.02), (half * 0.085, 0.30), (half * 0.115, 0.58), (half * 0.075, 0.82), (0, 1.0)]
                polygon(drawing, [place(x * c + y * long * s, y * long * c - x * s) for x, y in ring], z + 0.0003 * i, [colour * tone * (0.9 + 0.05 * i)] * 5)

    lay(rng, leaves, 0.165, lambda r: hsl(0.250 + r.random() * 0.05, 0.36 + r.random() * 0.16, 0.165 + r.random() * 0.115), hand)
    return drawing


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.018, 0.4)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, MARK, 22, 0.16, streaks=0.05)


def skeleton():
    rng = np.random.default_rng(1791)
    k = Skeleton([(V(0, -0.35, 0), 0.86), (V(0, 0.6, 0), 0.74), (V(0, 2.5, 0), 0.62), (V(0.05, 6, 0), 0.52), (V(0.10, 9.5, 0.08), 0.42), (V(-0.05, 13, 0), 0.26), (V(0.1, 16, 0), 0.10), (V(0, 17.2, 0), 0.03)])
    # Limbs leave the bole nearly level, a few to a storey.
    for storey, (low, count, reach, thick) in enumerate(((8.7, 5, 8.2, 0.27), (11.2, 5, 7.2, 0.21), (13.6, 4, 5.4, 0.15), (15.4, 4, 3.4, 0.09))):
        for i in range(count):
            far = reach * (0.80 + rng.random() * 0.28)
            foot = on_trunk(k, low + (rng.random() - 0.5) * 0.8)
            bough(rng, k, foot, storey * 0.75 + i * 2 * math.pi / count + (rng.random() - 0.5) * 0.4, far, foot[1] + far * 0.17 + 0.5, thick, 1.5, 0.45, (0.34, 0.50, 0.66, 0.81, 0.96) if reach > 5 else (0.45, 0.72, 0.96), 1.75, (1.35, 0.50), 0.40)
    k.clusters.append((V(0.05, 16.4, 0), V(0, 17.5, 0), 1.3, 0.50))
    return k.finish()


def shape_trunk(b, first):
    """Plank buttresses: thin fins that curve out from the bole to the ground."""
    outline = [(0.0, 3.05), (0.5, 1.95), (1.1, 1.25), (1.9, 0.88), (2.9, 0.66), (4.2, 0.50)]
    for i in range(6):
        angle = i * 2 * math.pi / 6 + 0.25 * math.sin(i * 2.1)
        size = 0.82 + 0.26 * math.sin(i * 1.7 + 0.5) ** 2
        for side in (-1, 1):
            rows = []
            for j, (y, out) in enumerate([(-0.30, 3.25)] + outline):
                row = []
                for t, thick in ((0.30, 0.16), (0.65 * out * size, 0.085), (out * size, 0.030)):
                    reach = max(t, 0.30)
                    # The planks wander a little on their way out.
                    a = angle + 0.10 * math.sin(reach * 1.4 + i)
                    radial, across = V(math.cos(a), 0, math.sin(a)), V(-math.sin(a), 0, math.cos(a))
                    n = unit(across * side + V(0, 0.25, 0) + radial * 0.2)
                    shade = 0.72 + 0.28 * min(1, reach / 1.6)
                    p = radial * reach + across * side * thick + V(0, y * (0.9 + 0.2 * size), 0)
                    row.append(b.add(p, n, (0.25 + y * 0.12, (CELL_H + 20 + 90 * reach / 3) / ATLAS_H), (shade,) * 3))
                rows.append(row)
            for r0, r1 in zip(rows, rows[1:]):
                for c in range(2):
                    b.faces += [(r0[c], r1[c], r1[c + 1]), (r0[c], r1[c + 1], r0[c + 1])]


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
