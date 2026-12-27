"""Ginkgo (Ginkgo biloba) of a temple yard: a straight leader, climbing limbs and fan leaves bunched on short spurs.

The model is illustrative. Links: docs/plan/ce-japanese-seasonal-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import ahead, bough, lay, new_drawing, on_trunk, polygon, twigs_of, walk
from broadleaf import Skeleton
from foliage import V, bark_strip, hsl

ID = "ginkgo"
BARK = to_linear(np.array([0x7D, 0x74, 0x66]) / 255)
SHOOT = to_linear(np.array([0x8E, 0x80, 0x6B]) / 255)
BUD = to_linear(np.array([0x7E, 0x5C, 0x40]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 5.2, "height": 20.0}
ROOTS = (7, 0.62, 1.3)
LEAFY = {"near": (2250, 0.92, 1.0), "mid": (740, 1.38, 0.92), "far": (165, 2.7, 0.75)}
BARE = {"near": 5, "mid": 2, "far": 1}
LIE, DROOP = 0.35, 0.6
SHOOTS = {"length": 1.22, "width": 0.0125, "step": 0.095, "zig": 0.04, "spread": 0.72, "side_length": 0.40, "side_from": 2}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        spur = at + ahead(heading + side * 1.3) * (0.014 if side else 0)
        drawing.strip(at, spur, 0.006, 0.005, 0.002, SHOOT * 0.7)
        for j in range(5):
            leaves.append((spur, heading + side * 1.1 + (j - 2) * 0.62 + (rng.random() - 0.5) * 0.4))

    def fan(place, z, colour):
        drawing.strip(place(0, 0), place(0, 0.46), 0.0020, 0.0016, z, colour * 1.1)
        for side, tone in ((1, 1.1), (-1, 0.88)):
            rim = [(side * math.sin(a) * r, 0.44 + math.cos(a) * r) for a, r in ((0.05, 0.40), (0.14, 0.53), (0.40, 0.56), (0.66, 0.54), (0.92, 0.55), (1.12, 0.47))]
            polygon(drawing, [place(0, 0.44)] + [place(*p) for p in rim], z + 0.0005, [colour * tone * 0.9] + [colour * tone * 1.05] * 6)
            for a in (0.25, 0.55, 0.85):
                drawing.strip(place(0, 0.46), place(side * math.sin(a) * 0.5, 0.44 + math.cos(a) * 0.5), 0.0007, 0.0010, z + 0.001, colour * tone * 1.22)

    lay(rng, leaves, 0.135, lambda r: hsl(0.220 + r.random() * 0.045, 0.38 + r.random() * 0.16, 0.24 + r.random() * 0.13), fan)
    return drawing


def twig_spray(rng, index):
    """Stout, sparsely forked shoots knobbed with spurs."""
    strokes, nodes = walk(rng, index, **SHOOTS)
    twigs = twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.012)
    for at, heading, side, order, _ in nodes:
        if side:
            twigs.strip(at, at + ahead(heading + side * 1.35) * 0.026, 0.0052, 0.0046, 2, SHOOT * 0.85)
    return twigs


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    """The leader runs to the top; limbs climb at about 45 degrees and carry short branches, so the crown tapers."""
    rng = np.random.default_rng(1191)
    k = Skeleton([(V(0, -0.35, 0), 0.62), (V(0, 0.3, 0), 0.52), (V(0.04, 1.4, 0), 0.45), (V(0.08, 4, 0.06), 0.40), (V(-0.05, 8, 0.05), 0.30), (V(0.05, 12, -0.05), 0.19), (V(0, 16, 0), 0.09), (V(0, 19, 0), 0.02)])
    count = 24
    for i in range(count):
        level = i / (count - 1)
        low = 2.9 + level * 13.0
        reach = float(np.interp(level, [0, 0.12, 0.4, 0.75, 1], [3.7, 4.5, 4.2, 2.7, 1.1])) * (0.85 + rng.random() * 0.25)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, low + reach * (0.75 + 0.35 * level) + 0.5, 0.15 - 0.085 * level, 1.15, 0.22, (0.36, 0.58, 0.78, 0.94) if reach > 2 else (0.5, 0.85), 1.0, (0.86, 0.80), 0.7)
    k.clusters.append((on_trunk(k, 17.4), V(0, 19.2, 0), 0.75, 0.9))
    return k.finish()


def shape_trunk(b, first):
    """Shallow flutes run up the bole."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        swell = 0.09 * math.exp(-max(0, p[1]) / 2.0) + 0.02
        b.points[i] = p + n * swell * math.cos(math.atan2(n[2], n[0]) * 6 + 0.4)
        t = float(np.clip(1 - p[1] / 2.0, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.22 * t, 1 - 0.12 * t, 1 - 0.28 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
