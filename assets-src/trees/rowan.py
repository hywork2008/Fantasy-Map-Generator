"""Rowan (Sorbus aucuparia) of heath and mountain: a slim grey stem, a loose crown of feathered leaves, scarlet berries.

After Wikipedia (4-9 pairs of toothed leaflets and one at the end, bulging yellowish-white corymbs,
bunches of 80-100 orange to scarlet pomes, yellow to dark red autumn). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, ahead, bough, lay, new_drawing, on_trunk, polygon, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl

ID = "rowan"
BARK = to_linear(np.array([0x8E, 0x8A, 0x80]) / 255)
PORES = to_linear(np.array([0xA8, 0x8E, 0x66]) / 255)
SHOOT = to_linear(np.array([0x72, 0x5C, 0x50]) / 255)
BUD = to_linear(np.array([0x54, 0x40, 0x46]) / 255)
BERRY = to_linear(np.array([0xD8, 0x3A, 0x18]) / 255)
CREAM = to_linear(np.array([0xF2, 0xEC, 0xD6]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 3.8, "height": 9.5}
BOLE = foot(top=1.0, count=5, stand=0.01, spread=0.06, dies=0.14, seed=25)
LEAFY = {"near": (1750, 0.68, 1.0), "mid": (580, 1.03, 0.92), "far": (140, 2.0, 0.75)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 0.75, 0.35
SHOOTS = {"length": 1.16, "width": 0.0085, "step": 0.150, "zig": 0.10, "spread": 0.66, "side_length": 0.40}


def spray(rng, index, heads=None):
    """`heads(drawing, at, heading)` draws what stands or hangs at the ends of the shoots."""
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = [(at, heading + away * (0.55 + rng.random() * 0.7)) for at, heading, side, order, _ in nodes for away in ((side, -side) if side else (-0.8, 0, 0.8))]

    def pinnate(place, z, colour):
        drawing.strip(place(0, 0), place(0, 0.86), 0.0020, 0.0010, z, colour * 1.25)
        leaflets = [(0.20 + 0.105 * i, side * 1.05) for i in range(6) for side in (-1, 1)] + [(0.84, 0.0)]
        for y, turn in leaflets:
            long, tone = 0.235 if y < 0.8 else 0.22, 0.90 + rng.random() * 0.22
            c, s = math.cos(turn), math.sin(turn)
            for half, light in ((1, 1.10), (-1, 0.88)):
                ring = [(0, 0), (half * 0.036, 0.25), (half * 0.044, 0.5), (half * 0.030, 0.78), (0, 1)]
                polygon(drawing, [place(x * c + v * long * s, y - x * s + v * long * c) for x, v in ring], z + 0.001, [colour * tone * light] * 5)

    lay(rng, leaves, 0.285, lambda r: hsl(0.245 + r.random() * 0.045, 0.34 + r.random() * 0.16, 0.185 + r.random() * 0.115), pinnate)
    if heads:
        for at, heading, side, order, t in nodes:
            if t == 1.0 and rng.random() < 0.55 and abs(at[0]) < SIDE - 0.09 and 0.12 < at[1] < TOP - 0.08:
                heads(drawing, at, heading)
    return drawing


def leaf_spray(rng, index):
    return spray(rng, index)


def cluster(drawing, rng, at, count, reach, size, colour):
    """A domed head of small round things, lit from above."""
    for i in range(count):
        r, a = reach * math.sqrt((i + 0.5) / count), i * 2.39996
        x, y = at[0] + math.cos(a) * r, at[1] + math.sin(a) * r * 0.72
        tone = 0.72 + 0.30 * (math.sin(a) * 0.5 + 0.5) + rng.random() * 0.22
        ring = [(x + math.cos(j * 1.0472) * size, y + math.sin(j * 1.0472) * size) for j in range(6)]
        polygon(drawing, ring, 0.26 + rng.random() * 0.02, [colour * tone * (1.18 if j in (1, 2) else 0.86) for j in range(6)])


def fruiting(rng, index):
    return spray(rng, index, lambda d, at, heading: cluster(d, rng, at + ahead(heading) * 0.03, 34, 0.074, 0.0115, BERRY))


def flowering(rng, index):
    return spray(rng, index, lambda d, at, heading: cluster(d, rng, at + ahead(heading) * 0.03, 52, 0.088, 0.0105, CREAM * 0.95))


LEAFY_LOOKS = {"bloom": flowering, "fruit": fruiting}


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.022, 0.5)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, PORES, 46, 0.045)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.3, 0), 0.22), (V(0, 0.25, 0), 0.165), (V(0.05, 1.2, 0.02), 0.135), (V(0.16, 2.8, 0.0), 0.110), (V(0.02, 4.8, 0.12), 0.075), (V(0.12, 7, 0), 0.036), (V(0.05, 8.7, 0), 0.010)])
    # A second stem parts from the first near the ground.
    k.limbs.append([(V(0.02, 0.5, 0.02), 0.105), (V(-0.35, 1.8, -0.25), 0.088), (V(-0.75, 3.8, -0.50), 0.058), (V(-0.95, 6.4, -0.70), 0.012)])
    for i, (at, reach) in enumerate([(3.1, 1.9), (3.8, 1.8), (4.6, 1.5), (5.4, 1.1)]):
        rings = k.limbs[0]
        foot = V(*[np.interp(at, [p[1] for p, _ in rings], [p[c] for p, _ in rings]) for c in range(3)])
        bough(rng, k, foot, 3.7 + (i % 2 * 2 - 1) * 0.8 + i * 0.2, reach, at + reach * 0.75, 0.045, 1.3, 0.14, (0.5, 0.78, 0.96), 0.70, (0.60, 0.42), 0.5)
    k.clusters.append((V(-0.9, 5.6, -0.66), V(-0.95, 6.7, -0.7), 0.60, 0.45))
    count = 17
    for i in range(count):
        level = i / (count - 1)
        low = 2.5 + level * 5.0
        reach = float(np.interp(level, [0, 0.25, 0.6, 1], [2.5, 2.9, 2.3, 0.9])) * (0.80 + rng.random() * 0.34)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, low + reach * (0.70 + 0.2 * level) + 0.3, 0.062 - 0.034 * level, 1.3, 0.18, (0.45, 0.68, 0.92) if reach > 1.5 else (0.6, 0.95), 0.80, (0.66, 0.42), 0.5)
    k.clusters.append((on_trunk(k, 7.9), V(0.05, 9.0, 0), 0.50, 0.42))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
