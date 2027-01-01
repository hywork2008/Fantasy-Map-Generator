"""Domestic apple (Malus domestica) of a backyard: a short bole, low spreading limbs and a round, dense crown.

After Wikipedia (rounded to erect with a dense canopy, broadly toothed oval leaves, flowers of 3-4 cm in clusters of 3-7 that
open from rose-pink buds with the leaves, fruit often flushed red). Links: docs/plan/ce-biome-blender-trees.md.
"""

import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import blade, bough, lay, new_drawing, on_trunk, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl
from orchard import flowers, fruit

ID = "domestic-apple"
BARK = to_linear(np.array([0x85, 0x78, 0x69]) / 255)
FLAKE = to_linear(np.array([0x9C, 0x82, 0x66]) / 255)
SHOOT = to_linear(np.array([0x74, 0x5A, 0x4A]) / 255)
BUD = to_linear(np.array([0x7C, 0x5A, 0x50]) / 255)
PETAL = to_linear(np.array([0xFA, 0xEE, 0xEC]) / 255)
BLUSH = to_linear(np.array([0xE6, 0x9A, 0xAA]) / 255)
HEART = to_linear(np.array([0xD8, 0xC8, 0x72]) / 255)
STALK = to_linear(np.array([0x7A, 0x86, 0x48]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 3.8, "height": 6.1}
BOLE = foot(top=1.0, count=5, stand=0.025, spread=0.08, dies=0.16, turn=0.2, seed=18)
LEAFY = {"near": (1800, 0.66, 1.0), "mid": (600, 1.00, 0.92), "far": (145, 1.95, 0.76)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 0.50, 0.42
LEAF = [(0, 0.0), (0.12, 0.05), (0.22, 0.16), (0.27, 0.28), (0.26, 0.31), (0.30, 0.44), (0.275, 0.47), (0.27, 0.60), (0.235, 0.63), (0.18, 0.77), (0.15, 0.80), (0.05, 0.94), (0, 1.04)]
SHOOTS = {"length": 1.18, "width": 0.0100, "step": 0.092, "zig": 0.13, "spread": 0.74, "side_length": 0.44}
# Half a fruit: flat at the stalk, broad shoulders, a narrower foot.
APPLE = [(0, 0.06), (0.22, 0.0), (0.44, 0.12), (0.54, 0.36), (0.50, 0.64), (0.34, 0.88), (0.12, 0.96), (0, 0.93)]


def spray(rng, index, share=1.0, size=0.158, pale=1.0):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = [(at, heading + away * (0.65 + rng.random() * 0.6)) for at, heading, side, order, _ in nodes for away in ((side, -side, side * 0.3) if order else (side,)) if rng.random() < share]
    lay(rng, leaves, size, lambda r: hsl(0.238 + r.random() * 0.045, 0.33 + r.random() * 0.16, 0.190 + r.random() * 0.120) * pale, lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 5))
    return drawing, nodes


def leaf_spray(rng, index):
    return spray(rng, index)[0]


def flowering(rng, index):
    """The flowers open among small young leaves."""
    drawing, nodes = spray(rng, index, 0.42, 0.090, 1.35)
    flowers(drawing, rng, nodes, 6, 0.0300, PETAL, BLUSH, HEART, STALK, 1.0, 0.22)
    return drawing


def fruiting(rng, index):
    drawing, nodes = spray(rng, index)

    def skin(r):
        red = 0.35 + r.random() * 0.65
        ground, flush = to_linear(np.array([0xB4, 0xB0, 0x46]) / 255), to_linear(np.array([0xB8, 0x2C, 0x26]) / 255)
        return ground * (1 - red * 0.55) + flush * red * 0.55, ground * (1 - red) + flush * red

    fruit(drawing, rng, nodes, 0.17, APPLE, 0.098, skin, SHOOT)
    return drawing


LEAFY_LOOKS = {"bloom": flowering, "fruit": fruiting}


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **{**SHOOTS, "step": 0.120})
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.018, 0.5)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, FLAKE, 24, 0.05, streaks=0.09, flakes=0.22, flake=FLAKE)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 0.34), (V(0, 0.2, 0), 0.26), (V(0.06, 0.8, 0.02), 0.215), (V(0.02, 1.4, 0.09), 0.195), (V(0.20, 2.4, 0.02), 0.125), (V(0.02, 3.7, 0.12), 0.072), (V(0.12, 4.9, 0), 0.028), (V(0.05, 5.5, 0), 0.010)])
    for count, low, reach, high, thick in ((7, 1.25, 3.15, 3.0, 0.115), (6, 1.8, 2.4, 4.4, 0.085), (5, 3.0, 1.4, 5.2, 0.052)):
        turn = rng.random() * 6.28
        for i in range(count):
            far = reach * (0.80 + rng.random() * 0.32)
            bough(rng, k, on_trunk(k, low + rng.random() * 0.4), turn + i * 6.2832 / count + (rng.random() - 0.5) * 0.45, far, high + (rng.random() - 0.5) * 0.7, thick, 1.7, 0.26, (0.40, 0.58, 0.77, 0.96) if reach > 2 else (0.5, 0.9), 0.80, (0.66, 0.44), 0.45)
    k.clusters.append((on_trunk(k, 4.7), V(0.05, 5.7, 0), 0.62, 0.38))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
