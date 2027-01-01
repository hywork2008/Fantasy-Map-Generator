"""Japanese maple (Acer palmatum) of a wood's edge: a low forked stem and small lobed leaves held in level tiers.

Form after the RHS profile (a small tree 4-8 m high and wide, leaves deeply cut into 5-7 lobes, orange and red in autumn).
Links: docs/plan/ce-japanese-seasonal-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import ahead, bough, lay, new_drawing, on_trunk, polygon, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl

ID = "japanese-maple"
BARK = to_linear(np.array([0x82, 0x79, 0x68]) / 255)
PALE = to_linear(np.array([0xA9, 0xA2, 0x8D]) / 255)
SHOOT = to_linear(np.array([0x7C, 0x50, 0x42]) / 255)
BUD = to_linear(np.array([0x94, 0x3E, 0x36]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 4.6, "height": 8.4}
BOLE = foot(top=1.3, count=6, stand=0.03, spread=0.12, dies=0.18, turn=0.1, toes=0.16, seed=17)
LEAFY = {"near": (1900, 0.80, 1.0), "mid": (600, 1.22, 0.94), "far": (135, 2.35, 0.8)}
BARE = {"near": 6, "mid": 3, "far": 2}
LIE, DROOP = 1.5, 0.25
# Lobes of the leaf: angle from the middle one, length and half width.
LOBES = [(2.15, 0.36, 0.055), (-2.15, 0.36, 0.055), (1.38, 0.66, 0.085), (-1.38, 0.66, 0.085), (0.68, 0.90, 0.10), (-0.68, 0.90, 0.10), (0.0, 1.0, 0.105)]
SHOOTS = {"length": 1.18, "width": 0.0080, "step": 0.115, "zig": 0.05, "spread": 0.62, "side_length": 0.44, "paired": True}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        # The blade sits at the end of a slender stalk.
        for _ in range(2 if order else 1):
            angle = heading + side * (0.75 + rng.random() * 0.6) + (rng.random() - 0.5) * 0.4
            foot = at + ahead(angle) * (0.03 + rng.random() * 0.045)
            drawing.strip(at, foot, 0.0016, 0.0012, 0.004, SHOOT)
            leaves.append((foot, angle + (rng.random() - 0.5) * 0.5))

    def palm(place, z, colour):
        for j, (angle, long, wide) in enumerate(LOBES):
            c, s = math.cos(angle), math.sin(angle)

            def at(x, y):
                return place(x * c + y * s, y * c - x * s + 0.12)

            for side, tone in ((1, 1.12), (-1, 0.86)):
                half = [at(0, -0.02), at(side * wide * 0.8, long * 0.24), at(side * wide, long * 0.46), at(side * wide * 0.5, long * 0.78), at(0, long)]
                polygon(drawing, half, z + 0.0002 * j, [colour * tone * 1.1] + [colour * tone] * 4)
            drawing.strip(at(0, 0), at(0, long * 0.8), 0.0011, 0.0005, z + 0.002, colour * 1.35)

    lay(rng, leaves, 0.118, lambda r: hsl(0.215 + r.random() * 0.05, 0.42 + r.random() * 0.18, 0.23 + r.random() * 0.13), palm)
    return drawing


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.014, 0.6)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, PALE, 14, 0.05, streaks=0.10)


def skeleton():
    """Limbs part from the stem low down, climb, then spread level so the foliage lies in shelves with gaps between them."""
    rng = np.random.default_rng(1688)
    k = Skeleton([(V(0, -0.35, 0), 0.34), (V(0, 0.25, 0), 0.27), (V(0.10, 0.9, 0.05), 0.23), (V(0.02, 1.8, -0.12), 0.19), (V(-0.22, 3.2, 0.05), 0.135), (V(0.10, 4.8, 0.16), 0.08), (V(0, 6.4, 0), 0.04), (V(0.05, 7.4, 0), 0.014)])
    count = 14
    for i in range(count):
        level = i / (count - 1)
        reach = float(np.interp(level, [0, 0.3, 0.6, 0.8, 1], [4.1, 4.2, 3.4, 2.4, 1.2])) * (0.88 + rng.random() * 0.2)
        high = float(np.interp(level, [0, 0.3, 0.6, 0.8, 1], [3.0, 4.4, 5.9, 6.9, 7.7])) + (rng.random() - 0.5) * 0.5
        stations = (0.36, 0.52, 0.67, 0.81, 0.95) if reach > 2.3 else (0.45, 0.7, 0.92)
        bough(rng, k, on_trunk(k, 0.9 + level * 4.9), i * 2.39996 + rng.random() * 0.4, reach, high, 0.125 - 0.08 * level, 2.3, 0.28, stations, 1.3, (0.92, 0.28), 0.12)
    k.clusters.append((on_trunk(k, 6.7), V(0, 7.9, 0), 0.9, 0.35))
    return k.finish()


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        t = float(np.clip(1 - b.points[i][1] / 1.6, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.28 * t, 1 - 0.10 * t, 1 - 0.34 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
