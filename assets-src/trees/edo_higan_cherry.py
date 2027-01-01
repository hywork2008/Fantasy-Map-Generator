"""Edo-higan cherry (Prunus itosakura, the wild upright form): a wide crown that flowers whitish pink on bare twigs, before its leaves.

Form after the Wikipedia article and the Morton Arboretum's cherry sheet (long-lived, 12-20 m, spreading; shiny red-brown
bark with long level pores; flowers before the leaves). Links: docs/plan/ce-japanese-seasonal-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, ahead, blade, bough, lay, new_drawing, on_trunk, polygon, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl

ID = "edo-higan-cherry"
BARK = to_linear(np.array([0x5E, 0x4C, 0x46]) / 255)
PORES = to_linear(np.array([0x9A, 0x84, 0x74]) / 255)
SHOOT = to_linear(np.array([0x6B, 0x50, 0x48]) / 255)
BUD = to_linear(np.array([0x7A, 0x4A, 0x3A]) / 255)
PETAL = to_linear(np.array([0xFD, 0xE8, 0xEE]) / 255)
HEART = to_linear(np.array([0xEC, 0xA0, 0xB8]) / 255)
CALYX = to_linear(np.array([0xB0, 0x62, 0x72]) / 255)
LEAF_CELLS, TWIG_CELLS, BLOOM_CELLS = 2, 2, 2
EXTENT = {"radius": 5.8, "height": 11.0}
BOLE = foot(top=2.0, count=6, stand=0.045, spread=0.2, dies=0.24, turn=0.05, toes=0.25, seed=8)
LEAFY = {"near": (1900, 0.94, 1.0), "mid": (620, 1.40, 0.92), "far": (140, 2.7, 0.75)}
BLOOM = {"near": (1700, 0.92, 1.0), "mid": (600, 1.36, 0.92), "far": (140, 2.6, 0.75)}
BARE = {"near": 6, "mid": 3, "far": 2}
LIE, DROOP = 0.55, 0.55
LEAF = [(0, 0.0), (0.08, 0.05), (0.16, 0.16), (0.21, 0.30), (0.22, 0.44), (0.20, 0.58), (0.15, 0.72), (0.08, 0.86), (0.03, 0.96), (0, 1.05)]
SHOOTS = {"length": 1.24, "width": 0.0105, "step": 0.10, "zig": 0.12, "spread": 0.75, "side_length": 0.46}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, {**SHOOTS, "length": 1.15}, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        for away in (side, -side) if order else (side,):
            leaves.append((at, heading + away * (0.7 + rng.random() * 0.5)))
    lay(
        rng,
        leaves,
        0.19,
        lambda r: hsl(0.235 + r.random() * 0.05, 0.36 + r.random() * 0.18, 0.21 + r.random() * 0.13),
        lambda place, z, colour: blade(drawing, place, z, colour, LEAF),
    )
    return drawing


def blossom_spray(rng, index):
    """Umbels of notched five-petalled flowers crowd every node of the leafless shoots."""
    drawing, nodes = new_drawing(rng, index, {**SHOOTS, "step": 0.075}, SHOOT * 0.75)
    flowers = []
    for at, heading, side, order, _ in nodes:
        for _ in range(4 + order):
            angle, stalk = heading + side * 0.8 + (rng.random() - 0.5) * 3.4, 0.03 + rng.random() * 0.075
            flowers.append((at, at + ahead(angle) * stalk))
    rng.shuffle(flowers)
    for i, (at, centre) in enumerate(flowers):
        radius, z = 0.027 + rng.random() * 0.010, 0.01 + 0.2 * i / len(flowers)
        if abs(centre[0]) > SIDE - 0.02 or not 0.05 < centre[1] < TOP - 0.03:
            continue
        drawing.strip(at, centre, 0.0018, 0.0014, z, CALYX)
        turn, squash, lean = rng.random() * 6.28, 0.6 + rng.random() * 0.4, rng.random() * 3.14
        light = (0.70 + 0.34 * i / len(flowers)) * (0.82 + rng.random() * 0.3)
        blush = rng.random() * 0.25
        petal = (PETAL * (1 - blush) + HEART * blush) * light

        def place(a, r):
            x, y = math.cos(a) * r, math.sin(a) * r * squash
            return centre + np.array([x * math.cos(lean) - y * math.sin(lean), x * math.sin(lean) + y * math.cos(lean)]) * radius

        for k in range(5):
            a, tone = turn + k * 1.2566, 0.9 + rng.random() * 0.2
            outline = [place(a, 0.05), place(a - 0.42, 0.5), place(a - 0.46, 0.86), place(a - 0.16, 1.0), place(a, 0.88), place(a + 0.16, 1.0), place(a + 0.46, 0.86), place(a + 0.42, 0.5)]
            deep = (petal * 0.45 + HEART * light * 0.55) * tone
            polygon(drawing, outline, z + 0.0002 * k, [deep] + [np.minimum(petal * tone, 1)] * 7)
        polygon(drawing, [place(j * 1.2566, 0.20) for j in range(5)], z + 0.0015, [CALYX * light * 1.3] * 5)
    return drawing


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.022, 0.55)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, PORES, 90, 0.16)


def skeleton():
    """A short bole that opens into long arching limbs, wider than high."""
    rng = np.random.default_rng(1603)
    k = Skeleton([(V(0, -0.35, 0), 0.56), (V(0, 0.3, 0), 0.46), (V(0.08, 1.3, 0.04), 0.39), (V(0.18, 2.6, -0.06), 0.35), (V(0.05, 4.2, 0.12), 0.24), (V(-0.18, 6.2, 0.05), 0.15), (V(0.05, 8.2, -0.08), 0.07), (V(0, 9.6, 0), 0.02)])
    count = 15
    for i in range(count):
        level = i / (count - 1)
        reach = float(np.interp(level, [0, 0.35, 0.6, 0.8, 1], [5.2, 5.0, 4.0, 2.8, 1.4])) * (0.9 + rng.random() * 0.2)
        high = float(np.interp(level, [0, 0.35, 0.6, 0.8, 1], [5.0, 6.8, 8.3, 9.4, 10.2])) + (rng.random() - 0.5) * 0.7
        stations = (0.34, 0.50, 0.65, 0.80, 0.94) if reach > 3 else (0.4, 0.65, 0.9)
        bough(rng, k, on_trunk(k, 1.9 + level * 5.6), i * 2.39996 + rng.random() * 0.4, reach, high, 0.20 - 0.13 * level, 1.6, 0.35, stations, 1.6, (1.0, 0.62), 0.55)
    k.clusters.append((on_trunk(k, 8.8), V(0, 10.3, 0), 1.0, 0.6))
    return k.finish()


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        t = float(np.clip(1 - b.points[i][1] / 1.8, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.25 * t, 1 - 0.16 * t, 1 - 0.30 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
