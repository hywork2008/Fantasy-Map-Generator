"""European pear (Pyrus communis): an upright tree with a clear leader, cracked dark bark and glossy leaves.

Form and colours are general knowledge, as the sources read say little of them. Links: docs/plan/ce-biome-blender-trees.md.
"""

import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import blade, bough, lay, new_drawing, on_trunk, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, bark_strip, hsl
from orchard import flowers, fruit

ID = "european-pear"
BARK = to_linear(np.array([0x72, 0x68, 0x5C]) / 255)
SHOOT = to_linear(np.array([0x76, 0x62, 0x48]) / 255)
BUD = to_linear(np.array([0x62, 0x4C, 0x38]) / 255)
PETAL = to_linear(np.array([0xFB, 0xF9, 0xF2]) / 255)
BLUSH = to_linear(np.array([0xE6, 0xE8, 0xD2]) / 255)
HEART = to_linear(np.array([0xA6, 0x5C, 0x62]) / 255)
STALK = to_linear(np.array([0x86, 0x92, 0x50]) / 255)
LEAF_CELLS, TWIG_CELLS, BLOOM_CELLS = 2, 2, 2
EXTENT = {"radius": 3.0, "height": 8.8}
BOLE = foot(top=1.0, count=5, stand=0.02, spread=0.08, dies=0.16, seed=19)
LEAFY = {"near": (1900, 0.64, 1.0), "mid": (630, 0.97, 0.92), "far": (145, 1.90, 0.76)}
BLOOM = {"near": (1700, 0.64, 1.0), "mid": (600, 0.96, 0.92), "far": (145, 1.85, 0.76)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 0.35, 0.42
LEAF = [(0, 0.0), (0.13, 0.05), (0.25, 0.17), (0.32, 0.34), (0.31, 0.52), (0.24, 0.70), (0.13, 0.86), (0.04, 0.97), (0, 1.06)]
SHOOTS = {"length": 1.20, "width": 0.0095, "step": 0.090, "zig": 0.10, "spread": 0.60, "side_length": 0.42}
# Half a fruit: a slender neck over a heavy foot.
PEAR = [(0, 0.0), (0.12, 0.03), (0.18, 0.22), (0.22, 0.40), (0.36, 0.62), (0.38, 0.78), (0.26, 0.94), (0.08, 1.0), (0, 0.98)]


def spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = [(at, heading + away * (0.60 + rng.random() * 0.65)) for at, heading, side, order, _ in nodes for away in ((side, -side, side * 0.3) if order else (side,))]
    lay(rng, leaves, 0.142, lambda r: hsl(0.255 + r.random() * 0.045, 0.37 + r.random() * 0.17, 0.165 + r.random() * 0.120), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 4))
    return drawing, nodes


def leaf_spray(rng, index):
    return spray(rng, index)[0]


def blossom_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, {**SHOOTS, "step": 0.080}, SHOOT * 0.75)
    flowers(drawing, rng, nodes, 5, 0.0265, PETAL, BLUSH, HEART, STALK)
    return drawing


def fruiting(rng, index):
    drawing, nodes = spray(rng, index)

    def skin(r):
        ripe = r.random()
        colour = to_linear(np.array([0x9C, 0xA6, 0x46]) / 255) * (1 - ripe) + to_linear(np.array([0xCC, 0xAC, 0x4C]) / 255) * ripe
        return colour * 0.85, colour * 1.08

    fruit(drawing, rng, nodes, 0.16, PEAR, 0.128, skin, SHOOT)
    return drawing


LEAFY_LOOKS = {"fruit": fruiting}


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **{**SHOOTS, "step": 0.115})
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.017, 0.5)


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    """The leader runs to the top; limbs climb steeply and close the crown to a tall egg."""
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 0.34), (V(0, 0.2, 0), 0.25), (V(0.04, 1.0, 0), 0.205), (V(-0.05, 2.2, 0.05), 0.165), (V(0.08, 4.2, 0), 0.105), (V(-0.02, 6.2, 0.05), 0.055), (V(0.04, 7.8, 0), 0.018), (V(0, 8.3, 0), 0.008)])
    count = 23
    for i in range(count):
        level = i / (count - 1)
        low = 1.65 + level * 5.0
        reach = float(np.interp(level, [0, 0.2, 0.5, 0.8, 1], [2.1, 2.5, 2.2, 1.5, 0.7])) * (0.80 + rng.random() * 0.32)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, low + reach * (0.85 + 0.35 * level) + 0.35, 0.078 - 0.048 * level, 1.25, 0.16, (0.42, 0.68, 0.94) if reach > 1.3 else (0.6, 0.95), 0.65, (0.54, 0.46), 0.6)
    k.clusters.append((on_trunk(k, 7.4), V(0, 8.4, 0), 0.42, 0.42))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
