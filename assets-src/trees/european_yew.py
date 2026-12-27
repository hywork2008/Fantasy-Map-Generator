"""European yew (Taxus baccata) of a churchyard: a thick fluted red-brown bole under a broad, dark, low dome.

After Wikipedia (thin scaly reddish-brown bark, dense dark green foliage, flat needles of 1-4 cm in two rows). The needles
are drawn larger; the red arils are left out. Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import bough, on_trunk
from broadleaf import Skeleton
from foliage import V, bark_strip, hsl
from needles import fringed

ID = "european-yew"
BARK = to_linear(np.array([0x72, 0x56, 0x4A]) / 255)
SHOOT = to_linear(np.array([0x6C, 0x6A, 0x3C]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 5.6, "height": 7.8}
ROOTS = (9, 0.78, 1.45)
LEAFY = {"near": (2500, 0.80, 1.0), "mid": (820, 1.22, 0.93), "far": (235, 2.25, 0.90)}
SIZED = True
LIE, DROOP, HANG = 0.75, 0.30, 0.12
SHOOTS = {"length": 1.22, "width": 0.0075, "step": 0.088, "zig": 0.05, "spread": 0.66, "side_length": 0.50}


def leaf_spray(rng, index):
    return fringed(rng, index, SHOOTS, (0.056, 0.0042, 0.0110, 1.05), lambda r: hsl(0.295 + r.random() * 0.05, 0.30 + r.random() * 0.12, 0.095 + r.random() * 0.060), SHOOT * 0.6, 1.50)


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    """Low limbs reach out nearly level, later ones climb, so the foliage comes down close to the ground."""
    rng = np.random.default_rng(1753)
    k = Skeleton([(V(0, -0.35, 0), 0.92), (V(0, 0.2, 0), 0.74), (V(0.05, 0.9, 0), 0.64), (V(-0.05, 1.8, 0.08), 0.56), (V(0.10, 2.9, 0), 0.38), (V(-0.05, 4.4, 0.10), 0.22), (V(0.05, 6.0, 0), 0.09), (V(0, 7.0, 0), 0.02)])
    count = 26
    for i in range(count):
        level = i / (count - 1)
        low = 1.25 + level * 4.4
        reach = float(np.interp(level, [0, 0.25, 0.55, 0.8, 1], [4.6, 4.9, 4.0, 2.7, 1.3])) * (0.82 + rng.random() * 0.28)
        high = float(np.interp(level, [0, 0.3, 0.6, 1], [2.2, 3.7, 5.4, 7.0])) + (rng.random() - 0.5) * 0.6
        stations = (0.38, 0.56, 0.74, 0.93) if reach > 2.4 else (0.5, 0.9)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, high, 0.200 - 0.14 * level, 1.4, 0.34, stations, 1.05, (0.96, 0.44), 0.25)
    k.clusters.append((on_trunk(k, 6.4), V(0, 7.3, 0), 0.85, 0.42))
    return k.finish()


def shape_trunk(b, first):
    """Several stems have grown into one: deep flutes that lean a little."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        fold = math.cos(math.atan2(n[2], n[0]) * 7 + p[1] * 0.5) + 0.6 * math.cos(math.atan2(n[2], n[0]) * 4 - p[1] * 0.7)
        size = float(np.clip(1.2 - p[1] * 0.28, 0, 1))
        b.points[i] = p + n * 0.080 * size * fold
        b.colours[i] = tuple(np.array(b.colours[i]) * (0.86 + 0.18 * fold * size))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
