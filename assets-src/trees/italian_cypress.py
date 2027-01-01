"""Italian cypress (Cupressus sempervirens) of a Mediterranean graveyard: a tight dark spindle of steep sprays.

After Wikipedia (cultivated trees narrow and upright, often less than a tenth as wide as tall, dark green sprays of scale
leaves on rounded shoots, cones of 25-40 mm that ripen to brown). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, polygon, walk
from broadleaf import Skeleton, foot
from foliage import V, bark_strip, hsl
from needles import fringed

ID = "italian-cypress"
BARK = to_linear(np.array([0x82, 0x6C, 0x5A]) / 255)
SHOOT = to_linear(np.array([0x60, 0x5C, 0x38]) / 255)
CONE = to_linear(np.array([0x86, 0x74, 0x5E]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 1.163, "height": 14.4}
BOLE = foot(top=1.0, count=5, stand=0.015, spread=0.06, dies=0.16, seed=26)
LEAFY = {"near": (2000, 0.42, 1.0), "mid": (680, 0.64, 0.95), "far": (130, 1.05, 0.62)}
FAR_THIN = True
# A negative HANG: the sprays stand up along the column.
LIE, DROOP, ALONG, STRAY, HANG = 0.0, 0.20, 0.55, 0.22, -1.9
SHOOTS = {"length": 1.28, "width": 0.0080, "step": 0.070, "zig": 0.05, "spread": 0.34, "side_length": 0.50}


def leaf_spray(rng, index):
    drawing = fringed(rng, index, SHOOTS, (0.060, 0.0066, 0.0135, 0.42), lambda r: hsl(0.285 + r.random() * 0.05, 0.27 + r.random() * 0.12, 0.100 + r.random() * 0.060), SHOOT * 0.6, 1.40)
    _, nodes = walk(rng, index, **SHOOTS)
    for at, _, _, order, t in nodes:
        if order and 0.2 < t < 0.8 and rng.random() < 0.035 and abs(at[0]) < SIDE - 0.04 and at[1] < TOP - 0.04:
            ring = [(at[0] + math.cos(j * 0.7854) * 0.026, at[1] + math.sin(j * 0.7854) * 0.029) for j in range(8)]
            polygon(drawing, ring, 0.27, [CONE * (1.25 if j in (1, 2, 3) else 0.72) for j in range(8)])
    return drawing


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 0.25), (V(0, 0.2, 0), 0.19), (V(0, 1.2, 0), 0.16), (V(0.02, 5, 0), 0.12), (V(0, 10, 0), 0.06), (V(0, 13.6, 0), 0.012)])
    rows = 40
    for i in range(rows):
        level = i / (rows - 1)
        y = 0.75 + level * 12.9
        # Widest a third of the way up, drawn out to a point.
        wide = 0.96 * min(1, 0.62 + level * 1.5) * (1 - max(0, level - 0.30) / 0.70) ** 0.72 + 0.05
        around = 5 if wide > 0.6 else 4 if wide > 0.35 else 2
        for j in range(around):
            a = i * 1.1 + j * 2 * math.pi / around + rng.random() * 0.4
            r = wide * (0.58 + rng.random() * 0.22)
            tip = V(math.cos(a) * r, y + (rng.random() - 0.5) * 0.3, math.sin(a) * r)
            foot = V(0, y - 0.7 * wide - 0.15, 0)
            k.clusters.append((foot, tip, 0.13 + 0.17 * wide, 0.26))
            if j % 2 == 0 and i < rows - 8:
                k.limbs.append([(foot, 0.022), (tip, 0.008)])
    k.clusters.append((V(0, 13.4, 0), V(0, 14.0, 0), 0.07, 0.22))
    return k.finish()


LIMBS = {"near": (2, 2), "mid": (4, 2), "far": (30, 2)}


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
