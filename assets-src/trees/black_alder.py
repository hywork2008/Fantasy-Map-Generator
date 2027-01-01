"""Black alder (Alnus glutinosa) of a carr: three dark stems from one stool, rounded leaves, and small woody cones all winter.

After Wikipedia (dark fissured bark, short-stalked round leaves up to 10 cm, notched at the tip, that fall
green; black cones and reddish catkins through the winter; roots that show at the foot). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, ahead, blade, bough, lay, new_drawing, on_trunk, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, bark_strip, hsl

ID = "black-alder"
BARK = to_linear(np.array([0x5C, 0x54, 0x4A]) / 255)
SHOOT = to_linear(np.array([0x5E, 0x4C, 0x42]) / 255)
BUD = to_linear(np.array([0x6A, 0x44, 0x4E]) / 255)
CONE = to_linear(np.array([0x2E, 0x25, 0x1D]) / 255)
CATKIN = to_linear(np.array([0x7C, 0x4C, 0x3A]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 4.1, "height": 13.1}
BOLE = foot(top=1.4, count=6, stand=0.03, spread=0.14, dies=0.2, toes=0.2, seed=9)
LEAFY = {"near": (1950, 0.76, 1.0), "mid": (640, 1.16, 0.92), "far": (150, 2.25, 0.75)}
BARE = {"near": 4, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP = 0.55, 0.40
LEAF = [(0, 0.0), (0.10, 0.03), (0.25, 0.14), (0.36, 0.30), (0.42, 0.48), (0.42, 0.66), (0.35, 0.82), (0.22, 0.92), (0.09, 0.94), (0, 0.87)]
SHOOTS = {"length": 1.22, "width": 0.0090, "step": 0.092, "zig": 0.09, "spread": 0.68, "side_length": 0.44}


def cones(rng, nodes, draw):
    """Bunches of three or four cones on short stalks near the ends of the shoots."""
    for at, heading, side, order, t in nodes:
        if order != 1 or t < 0.3 or rng.random() > 0.30:
            continue
        for j in range(3):
            stalk = at + ahead(heading + side * (0.9 + j * 0.5)) * (0.024 + 0.012 * j)
            end = stalk + ahead(heading + side * (0.9 + j * 0.5)) * 0.024
            if abs(end[0]) < SIDE and 0 < end[1] < TOP:
                draw(at, stalk, 0.0018, 0.0016, SHOOT)
                draw(stalk, end, 0.0100, 0.0072, CONE)


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.7)
    leaves = [(at, heading + side * (0.75 + rng.random() * 0.6) + (rng.random() - 0.5) * 0.3) for at, heading, side, order, _ in nodes for _ in range(2 if order else 1)]
    lay(rng, leaves, 0.148, lambda r: hsl(0.262 + r.random() * 0.045, 0.34 + r.random() * 0.16, 0.155 + r.random() * 0.105), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 6))
    cones(rng, nodes, lambda a, b, wide, narrow, colour: drawing.strip(a, b, wide, narrow, 0.25, colour))
    return drawing


def twig_spray(rng, index):
    """Fewer side twigs than leaf shoots: thin wood is drawn at least a texel wide, so a full spray would close up."""
    strokes, nodes = walk(rng, index, **{**SHOOTS, "step": 0.150})
    twigs = twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.015, 0.3)
    cones(rng, nodes, lambda a, b, wide, narrow, colour: twigs.strip(a, b, wide, narrow, 1, colour))
    for at, heading, side, order, t in nodes:
        if order == 1 and t == 1.0 and rng.random() < 0.6:
            for j in (-1, 0, 1):
                end = at + ahead(heading + j * 0.4) * (0.055 + rng.random() * 0.02)
                if abs(end[0]) < SIDE and end[1] < TOP:
                    twigs.strip(at, end, 0.0042, 0.0036, 1, CATKIN)
    return twigs


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1790)
    k = Skeleton([(V(0, -0.35, 0), 0.48), (V(0, 0.2, 0), 0.34), (V(0.10, 0.9, 0.05), 0.20), (V(0.30, 3, 0.12), 0.165), (V(0.38, 6.5, 0.05), 0.115), (V(0.20, 9.8, 0.05), 0.055), (V(0.15, 12.2, 0), 0.012)])
    stems = [
        k.trunk,
        [(V(-0.10, -0.30, 0.08), 0.22), (V(-0.55, 1.2, 0.42), 0.165), (V(-1.00, 3.6, 0.85), 0.130), (V(-1.10, 6.8, 1.05), 0.080), (V(-0.95, 10.6, 0.95), 0.014)],
        [(V(0.04, -0.30, -0.12), 0.21), (V(0.12, 1.2, -0.70), 0.150), (V(0.30, 3.5, -1.30), 0.115), (V(0.15, 6.4, -1.55), 0.070), (V(0.05, 9.6, -1.45), 0.013)],
    ]
    k.limbs += stems[1:]

    class Stem:
        def __init__(self, trunk):
            self.trunk = trunk

    for s, (rings, count, outward) in enumerate(zip(stems, (13, 10, 9), (0.2, 2.4, -1.45))):
        top, stem = rings[-1][0][1], Stem(rings)
        for i in range(count):
            level = i / (count - 1)
            low = 3.0 + level * (top - 4.4)
            # The stems share one crown, so each grows outwards.
            angle = i * 2.39996 + s
            open_side = 0.5 + 0.5 * math.cos(angle - outward)
            reach = float(np.interp(level, [0, 0.3, 0.7, 1], [2.0, 2.5, 1.9, 0.9])) * (0.62 + 0.50 * open_side)
            bough(rng, k, on_trunk(stem, low), angle, reach, low + reach * 0.65 + 0.35, 0.062 - 0.036 * level, 1.3, 0.16, (0.45, 0.72, 0.95) if reach > 1.5 else (0.55, 0.92), 0.85, (0.70, 0.56), 0.35)
        k.clusters.append((on_trunk(stem, top - 1.1), rings[-1][0] + V(0, 0.05, 0), 0.40, 0.50))
    return k.finish()


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        t = float(np.clip(1 - b.points[i][1] / 1.8, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.26 * t, 1 - 0.10 * t, 1 - 0.30 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
