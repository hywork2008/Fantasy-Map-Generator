"""Scots pine (Pinus sylvestris) of a mixed wood: a long clean bole, orange above, under an uneven crown of needle tufts.

After Wikipedia (orange-red flaking upper bark over grey-brown plates, a rounded or
flat-topped mass of foliage on a bare trunk, paired blue-green needles of 2.5-5 cm). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import bough, on_trunk
from broadleaf import Skeleton, foot
from foliage import V, bark_strip, hsl
from needles import fringed

ID = "scots-pine"
BARK = to_linear(np.array([0xB4, 0x78, 0x50]) / 255)
SHOOT = to_linear(np.array([0x8A, 0x66, 0x40]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 5.2, "height": 21.0}
BOLE = foot(top=1.8, count=6, stand=0.025, spread=0.12, dies=0.22, seed=13)
LEAFY = {"near": (1950, 0.88, 1.0), "mid": (650, 1.34, 0.92), "far": (150, 2.6, 0.75)}
SIZED = True
LIE, DROOP, STRAY = 0.30, 0.45, 0.45
SHOOTS = {"length": 1.12, "width": 0.0100, "step": 0.150, "zig": 0.06, "spread": 0.58, "side_length": 0.52, "paired": True}


def leaf_spray(rng, index):
    return fringed(rng, index, SHOOTS, (0.118, 0.0030, 0.0075, 0.60), lambda r: hsl(0.335 + r.random() * 0.075, 0.20 + r.random() * 0.12, 0.150 + r.random() * 0.085), SHOOT * 0.6, 1.30)


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    """Limbs of unequal reach leave the upper half in loose storeys; each ends in a rounded cushion."""
    rng = np.random.default_rng(1754)
    k = Skeleton([(V(0, -0.35, 0), 0.44), (V(0, 0.3, 0), 0.35), (V(0.04, 2, 0), 0.30), (V(0.10, 4, 0.03), 0.285), (V(0.16, 6, 0.06), 0.27), (V(0.12, 8, 0.12), 0.25), (V(0.05, 10, 0.18), 0.23), (V(0.22, 14, 0.05), 0.17), (V(0.0, 17.5, -0.05), 0.09), (V(0.1, 19.6, 0), 0.025)])
    count = 19
    for i in range(count):
        level = i / (count - 1)
        low = 10.2 + level * 8.2
        reach = float(np.interp(level, [0, 0.25, 0.6, 0.85, 1], [3.5, 4.4, 4.1, 3.0, 1.7])) * (0.70 + rng.random() * 0.45)
        high = low + reach * (0.18 + 0.42 * level) + 0.5 + rng.random() * 0.5
        stations = (0.52, 0.74, 0.94) if reach > 2.4 else (0.6, 0.92)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.8, reach, high, 0.115 - 0.055 * level, 1.5, 0.30, stations, 0.95, (0.86, 0.46), 0.75)
    k.clusters.append((on_trunk(k, 18.8), V(0.1, 20.2, 0), 1.0, 0.55))
    # Dead snags below the crown.
    for i in range(5):
        a, foot = i * 2.5 + 0.6, on_trunk(k, 6.4 + i * 0.75)
        k.limbs.append([(foot, 0.040), (foot + V(math.cos(a) * 0.5, 0.05, math.sin(a) * 0.5), 0.028), (foot + V(math.cos(a), -0.02, math.sin(a)) * (0.8 + 0.1 * i), 0.012)])
    return k.finish()


def shape_wood(b, first):
    """Grey-brown plates below, orange above, the change spread over some metres."""
    for i in range(first, len(b.points)):
        p = b.points[i]
        t = float(np.clip((p[1] - 4.6 - 0.9 * math.sin(math.atan2(p[2], p[0]) * 2)) / 5.0, 0, 1))
        t = t * t * (3 - 2 * t)
        low, high = np.array((0.42, 0.56, 0.74)), np.array((1.0, 0.93, 0.86))
        b.colours[i] = tuple(np.minimum(1.35, np.array(b.colours[i]) * (low * (1 - t) + high * t)))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
