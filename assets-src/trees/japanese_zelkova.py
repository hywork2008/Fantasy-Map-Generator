"""Japanese zelkova (Zelkova serrata, keyaki): a short bole that opens like a vase into many steep limbs.

Form after the UConn, NC State and Trees and Shrubs Online sheets (20-35 m, vase-shaped then broadly rounded; smooth grey
bark that later sheds flakes over orange; pointed, toothed oval leaves; yellow, orange to red-brown autumn).
Links: docs/plan/ce-japanese-seasonal-trees.md.
"""

import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import blade, bough, lay, new_drawing, on_trunk, smooth_bark, twigs_of, walk
from broadleaf import Skeleton, foot
from foliage import V, hsl

ID = "japanese-zelkova"
BARK = to_linear(np.array([0x8B, 0x86, 0x7C]) / 255)
PORES = to_linear(np.array([0xA8, 0x9C, 0x8A]) / 255)
FLAKE = to_linear(np.array([0xA5, 0x7A, 0x58]) / 255)
SHOOT = to_linear(np.array([0x74, 0x62, 0x52]) / 255)
BUD = to_linear(np.array([0x6E, 0x4A, 0x36]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 7.4, "height": 19.0}
BOLE = foot(top=2.6, count=7, stand=0.05, spread=0.28, dies=0.3, toes=0.35, seed=4)
LEAFY = {"near": (2450, 1.02, 1.0), "mid": (800, 1.52, 0.92), "far": (175, 3.0, 0.75)}
BARE = {"near": 5, "mid": 2, "far": 1}
LIE, DROOP = 0.7, 0.35
LEAF = [(0, 0.0), (0.11, 0.03), (0.19, 0.12), (0.18, 0.15), (0.235, 0.27), (0.22, 0.30), (0.24, 0.43), (0.22, 0.46), (0.205, 0.59), (0.18, 0.62), (0.14, 0.76), (0.11, 0.79), (0.05, 0.93), (0, 1.06)]
SHOOTS = {"length": 1.24, "width": 0.0085, "step": 0.08, "zig": 0.17, "spread": 0.62, "side_length": 0.46}


def leaf_spray(rng, index):
    drawing, nodes = new_drawing(rng, index, {**SHOOTS, "length": 1.15}, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, _ in nodes:
        for away in (side, -side) if order and rng.random() < 0.7 else (side,):
            leaves.append((at, heading + away * (0.85 + rng.random() * 0.35)))
    lay(
        rng,
        leaves,
        0.155,
        lambda r: hsl(0.225 + r.random() * 0.05, 0.34 + r.random() * 0.18, 0.21 + r.random() * 0.13),
        lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 6),
    )
    return drawing


def twig_spray(rng, index):
    strokes, nodes = walk(rng, index, **SHOOTS)
    return twigs_of(rng, strokes, nodes, BARK, SHOOT, BUD, 0.012, 0.75)


def bark(rng, width):
    return smooth_bark(rng, width, BARK, PORES, 60, 0.05, flakes=0.35, flake=FLAKE)


def skeleton():
    """Steep limbs from one height spread evenly, and fork again half way up."""
    rng = np.random.default_rng(1590)
    k = Skeleton([(V(0, -0.35, 0), 0.74), (V(0, 0.3, 0), 0.60), (V(0.03, 1.4, 0), 0.50), (V(0.05, 3.2, 0.04), 0.46), (V(0.0, 4.6, 0.05), 0.34), (V(0.15, 8.0, -0.1), 0.21), (V(-0.1, 12, 0.1), 0.12), (V(0.1, 15.5, 0), 0.05), (V(0, 17.6, 0), 0.015)])
    stations = (0.42, 0.54, 0.66, 0.77, 0.87, 0.96)
    # Foot, height and reach: the outer ring opens the vase, the inner ones fill its top.
    rings = [(3.2, 7, ((12.0, 6.3), (13.6, 5.9)), 0.22), (4.0, 6, ((15.0, 4.5), (16.2, 3.5)), 0.18), (7.2, 5, ((16.6, 2.7), (17.4, 1.7)), 0.12)]
    turn = 0.0
    for low, count, ends, thick in rings:
        for i in range(count):
            angle = turn + i * 6.28318 / count + (rng.random() - 0.5) * 0.35
            high, reach = ends[i % 2]
            bough(rng, k, on_trunk(k, low + rng.random() * 0.9), angle, reach * (0.93 + rng.random() * 0.14), high, thick, 1.12, 0.35, stations, 1.9, (1.2, 0.72), 0.7)
        turn += 0.45
    k.clusters.append((on_trunk(k, 16), V(0, 18.0, 0), 1.3, 0.8))
    return k.finish()


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        t = float(np.clip(1 - b.points[i][1] / 2.2, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.24 * t, 1 - 0.12 * t, 1 - 0.30 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
