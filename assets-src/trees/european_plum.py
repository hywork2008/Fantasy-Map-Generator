"""European plum (Prunus domestica): a small tree that forks low into a vase of dark limbs.

After Wikipedia (a large shrub or small tree, white blossom in early spring, oval fruit, here the bluish-purple kind); limbs
and leaves are general knowledge. Links: docs/plan/ce-biome-blender-trees.md.
"""

import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import blade, bough, lay, new_drawing, on_trunk, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl
from orchard import flowers, fruit

ID = "european-plum"
BARK = to_linear(np.array([0x5E, 0x50, 0x48]) / 255)
PORES = to_linear(np.array([0x86, 0x70, 0x5E]) / 255)
SHOOT = to_linear(np.array([0x66, 0x4E, 0x44]) / 255)
BUD = to_linear(np.array([0x5A, 0x40, 0x38]) / 255)
PETAL = to_linear(np.array([0xFB, 0xFA, 0xF6]) / 255)
BLUSH = to_linear(np.array([0xEA, 0xEC, 0xDC]) / 255)
HEART = to_linear(np.array([0xC6, 0xC4, 0x74]) / 255)
STALK = to_linear(np.array([0x8A, 0x96, 0x54]) / 255)
LEAF_CELLS, TWIG_CELLS, BLOOM_CELLS = 2, 2, 2
EXTENT = {"radius": 2.8, "height": 6.0}
BOLE = foot(top=0.9, count=5, stand=0.018, spread=0.06, dies=0.14, turn=0.1, seed=20)
LEAFY = {"near": (1650, 0.58, 1.0), "mid": (550, 0.88, 0.92), "far": (140, 1.70, 0.76)}
BLOOM = {"near": (1500, 0.58, 1.0), "mid": (530, 0.87, 0.92), "far": (140, 1.65, 0.76)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 0.45, 0.42
LEAF = [(0, 0.0), (0.09, 0.06), (0.17, 0.20), (0.24, 0.36), (0.23, 0.39), (0.285, 0.54), (0.27, 0.57), (0.26, 0.70), (0.22, 0.73), (0.13, 0.88), (0.05, 0.97), (0, 1.05)]
SHOOTS = {"length": 1.20, "width": 0.0090, "step": 0.088, "zig": 0.15, "spread": 0.66, "side_length": 0.44}
PLUM = [(0, 0.03), (0.16, 0.0), (0.33, 0.18), (0.39, 0.45), (0.34, 0.74), (0.18, 0.95), (0, 1.0)]


def spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = [(at, heading + away * (0.60 + rng.random() * 0.60)) for at, heading, side, order, _ in nodes for away in ((side, -side, side * 0.3) if order else (side,))]
    lay(rng, leaves, 0.148, lambda r: hsl(0.248 + r.random() * 0.045, 0.31 + r.random() * 0.16, 0.175 + r.random() * 0.115), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 5))
    return drawing, nodes


def leaf_spray(rng, index):
    return spray(rng, index)[0]


def blossom_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, {**SHOOTS, "step": 0.072}, SHOOT * 0.75)
    flowers(drawing, rng, nodes, 4, 0.0235, PETAL, BLUSH, HEART, STALK)
    return drawing


def fruiting(rng, index):
    drawing, nodes = spray(rng, index)

    def skin(r):
        # A waxy bloom greys the blue of the ripest.
        wax = r.random()
        colour = to_linear(np.array([0x5E, 0x34, 0x58]) / 255) * (1 - wax) + to_linear(np.array([0x72, 0x72, 0x9C]) / 255) * wax
        return colour * 0.85, colour * 1.15

    fruit(drawing, rng, nodes, 0.30, PLUM, 0.074, skin, SHOOT)
    return drawing


LEAFY_LOOKS = {"fruit": fruiting}


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **{**SHOOTS, "step": 0.115})
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.013, 0.5)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, PORES, 44, 0.08, streaks=0.10)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 0.28), (V(0, 0.2, 0), 0.21), (V(0.04, 0.8, 0.03), 0.175), (V(0.0, 1.3, 0.08), 0.155), (V(0.14, 2.3, 0), 0.095), (V(-0.02, 3.6, 0.10), 0.052), (V(0.08, 4.8, 0), 0.020), (V(0.02, 5.4, 0), 0.008)])
    for count, low, reach, high, thick in ((6, 1.15, 2.25, 3.7, 0.095), (6, 1.6, 1.7, 4.7, 0.070), (4, 2.9, 0.95, 5.2, 0.042)):
        turn = rng.random() * 6.28
        for i in range(count):
            far = reach * (0.80 + rng.random() * 0.32)
            bough(rng, k, on_trunk(k, low + rng.random() * 0.35), turn + i * 6.2832 / count + (rng.random() - 0.5) * 0.45, far, high + (rng.random() - 0.5) * 0.6, thick, 1.25, 0.20, (0.42, 0.60, 0.78, 0.96) if reach > 1.5 else (0.5, 0.92), 0.65, (0.54, 0.42), 0.5)
    k.clusters.append((on_trunk(k, 4.6), V(0.02, 5.6, 0), 0.48, 0.36))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
