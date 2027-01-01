"""French tamarisk (Tamarix gallica): thin red-brown stems arching from one root into feathery plumes, tipped with pink spikes.

After Wikipedia (a shrub or small tree of about 5 m, scale leaves on fine branchlets that fall with them in autumn, tiny pink
flowers on narrow spikes). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, ahead, bough, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl
from needles import fringed

ID = "tamarisk"
BARK = to_linear(np.array([0x70, 0x58, 0x4C]) / 255)
PORES = to_linear(np.array([0x9C, 0x7C, 0x66]) / 255)
SHOOT = to_linear(np.array([0x84, 0x4C, 0x3C]) / 255)
PINK = to_linear(np.array([0xE6, 0xA6, 0xB4]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 3.8, "height": 4.9}
BOLE = foot(top=0.7, count=5, stand=0.018, spread=0.06, dies=0.12, seed=22)
LEAFY = {"near": (1750, 0.60, 1.0), "mid": (580, 0.92, 0.95), "far": (145, 1.75, 0.8)}
BARE = {"near": 5, "mid": 2, "far": 1}
SIZED = True
LIE, DROOP, HANG = 0.15, 0.35, 0.30
SHOOTS = {"length": 1.26, "width": 0.0065, "step": 0.088, "zig": 0.04, "spread": 0.46, "side_length": 0.52}


def leaf_spray(rng, index):
    return fringed(rng, index, SHOOTS, (0.088, 0.0040, 0.0125, 0.52), lambda r: hsl(0.265 + r.random() * 0.06, 0.18 + r.random() * 0.11, 0.195 + r.random() * 0.110), SHOOT * 0.8, 1.30)


def flowering(rng, index):
    """Spikes gather towards the ends of the shoots."""
    drawing = leaf_spray(rng, index)
    _, nodes = walk(rng, index, **SHOOTS)
    for at, heading, side, order, t in nodes:
        if t < 0.35 or rng.random() > 0.80:
            continue
        for j in range(2):
            a = heading + (side or 1) * (0.25 + 0.5 * j) + (rng.random() - 0.5) * 0.4
            end = at + ahead(a) * (0.085 + rng.random() * 0.05)
            if abs(end[0]) > SIDE or not 0 < end[1] < TOP:
                continue
            for i in range(9):
                p = at + (end - at) * i / 9
                for lean in (-0.9, 0.9):
                    drawing.strip(p, p + ahead(a + lean) * 0.012, 0.0052, 0.0034, 0.26 + 0.001 * i, PINK * (0.72 + rng.random() * 0.42))
    return drawing


LEAFY_LOOKS = {"bloom": flowering}


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, SHOOT, 0.006, 0.9)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, PORES, 30, 0.05, streaks=0.14)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.3, 0), 0.26), (V(0, 0.12, 0), 0.17), (V(0.10, 0.8, 0.05), 0.105), (V(0.22, 1.9, 0.02), 0.075), (V(0.12, 3.1, 0.12), 0.042), (V(0.2, 4.2, 0), 0.010)])
    for i in range(15):
        outer = i < 8
        a = i * 2 * math.pi / 8 + rng.random() * 0.4 if outer else i * 2.39996
        reach = (2.9 if outer else 1.7) * (0.76 + rng.random() * 0.36)
        high = (2.75 if outer else 4.0) + (rng.random() - 0.5) * 0.7
        foot = V(math.cos(a) * 0.08, 0.12 + rng.random() * 0.35, math.sin(a) * 0.08)
        # Stems rise first, then arch over.
        bough(rng, k, foot, a, reach, high, 0.058 if outer else 0.046, 2.3, 0.20, (0.40, 0.58, 0.76, 0.95), 0.70, (0.58, 0.44), 0.25)
    k.clusters.append((V(0.15, 3.5, 0.05), V(0.2, 4.2, 0), 0.55, 0.42))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
