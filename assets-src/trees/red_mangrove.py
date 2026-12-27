"""Red mangrove (Rhizophora mangle) of a tidal shore: a short bole held above the mud on arching prop roots.

After Wikipedia (aerial roots that arch above the water and hold up the tree, thick grey-brown bark, elliptical leaves of
8-13 cm, darker above, and long hanging propagules). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import ahead, blade, bough, lay, new_drawing, on_trunk, smooth_bark
from broadleaf import Skeleton
from foliage import V, hsl

ID = "red-mangrove"
BARK = to_linear(np.array([0x7E, 0x70, 0x62]) / 255)
MARK = to_linear(np.array([0x5A, 0x4E, 0x44]) / 255)
SHOOT = to_linear(np.array([0x7E, 0x60, 0x4C]) / 255)
POD = to_linear(np.array([0x6E, 0x66, 0x34]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 4.7, "height": 7.8}
ROOTS = None
LEAFY = {"near": (1950, 0.80, 1.0), "mid": (640, 1.22, 0.92), "far": (150, 2.35, 0.78)}
SIZED = True
LIE, DROOP = 0.55, 0.35
LEAF = [(0, 0.0), (0.09, 0.08), (0.19, 0.25), (0.235, 0.46), (0.20, 0.70), (0.10, 0.90), (0, 1.0)]
SHOOTS = {"length": 1.10, "width": 0.0120, "step": 0.200, "zig": 0.05, "spread": 0.72, "side_length": 0.42, "paired": True, "side_from": 1}


def leaf_spray(rng, index):
    """Thick leaves crowd in rosettes at the joints and ends of stout shoots."""
    drawing, nodes = new_drawing(rng, index, SHOOTS, SHOOT * 0.8)
    leaves = []
    for at, heading, side, order, t in nodes:
        for j in range(8 if side == 0 else 4 if order else 2):
            leaves.append((at, heading + (j * 0.785 if side == 0 else side * (0.35 + j * 0.5)) + (rng.random() - 0.5) * 0.4))
        if side == 0 and rng.random() < 0.7 and at[1] > 0.35:
            drawing.strip(at, at + ahead(math.pi + (rng.random() - 0.5) * 0.4) * 0.19, 0.0055, 0.0030, 0.26, POD)
    lay(rng, leaves, 0.162, lambda r: hsl(0.255 + r.random() * 0.045, 0.38 + r.random() * 0.17, 0.165 + r.random() * 0.12), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 0))
    return drawing


def bark(rng, width):
    return smooth_bark(rng, width, BARK, MARK, 30, 0.06, streaks=0.08)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, 1.05, 0), 0.11), (V(0, 1.5, 0), 0.20), (V(0.08, 2.4, 0.03), 0.18), (V(-0.05, 3.8, 0.12), 0.14), (V(0.12, 5.4, 0), 0.08), (V(0, 7.0, 0), 0.02)])
    # Prop roots spring from the bole, arch over and go down into the mud; the outer ones fork.
    for i in range(15):
        a = i * 2.39996 + rng.random() * 0.4
        top = 1.15 + (i % 5) * 0.36
        reach = (0.75 + 0.36 * (i % 5)) * (0.85 + rng.random() * 0.35)
        out = V(math.cos(a), 0, math.sin(a))
        crest = top + 0.10
        foot = [(on_trunk(k, top) + out * 0.08, 0.085), (out * reach * 0.42 + V(0, crest, 0), 0.074), (out * reach * 0.80 + V(0, crest * 0.60, 0), 0.066), (out * reach + V(0, -0.30, 0), 0.056)]
        k.limbs.append(foot)
        if i % 3 == 0:
            b = a + 0.7
            k.limbs.append([(out * reach * 0.62 + V(0, crest * 0.86, 0), 0.045), (out * reach * 0.75 + V(math.cos(b), 0, math.sin(b)) * 0.45 + V(0, crest * 0.62, 0), 0.040), (out * reach * 0.85 + V(math.cos(b), 0, math.sin(b)) * 0.75 + V(0, -0.30, 0), 0.032)])
    count = 17
    for i in range(count):
        level = i / (count - 1)
        low = 2.4 + level * 3.3
        reach = float(np.interp(level, [0, 0.3, 0.7, 1], [3.2, 3.7, 2.7, 1.1])) * (0.78 + rng.random() * 0.34)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + 0.9 + rng.random() * 0.4, reach, low + reach * 0.42 + 0.7, 0.090 - 0.05 * level, 1.35, 0.26, (0.45, 0.63, 0.80, 0.96) if reach > 2 else (0.6, 0.95), 0.90, (0.78, 0.42), 0.45)
    # Two roots hang from limbs on their way to the ground.
    for rings in (k.limbs[-count + 1], k.limbs[-count + 4]):
        p = rings[2][0]
        k.limbs.append([(p, 0.030), (p * V(1.03, 0.5, 1.03), 0.026), (p * V(1.04, 0, 1.04) - V(0, 0.30, 0), 0.022)])
    k.clusters.append((on_trunk(k, 6.2), V(0, 7.2, 0), 0.80, 0.42))
    return k.finish()


def shape_trunk(b, first):
    pass


def shape_wood(b, first):
    """Roots are dark up to the tide mark."""
    for i in range(first, len(b.points)):
        t = float(np.clip((0.85 - b.points[i][1]) / 0.35, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.42 * t, 1 - 0.40 * t, 1 - 0.42 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
