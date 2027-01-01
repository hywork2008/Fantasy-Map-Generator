"""European yew (Taxus baccata) of a churchyard: a thick fluted red-brown bole under a broad, dark, low dome.

After Wikipedia (thin scaly reddish-brown bark, dense dark green foliage, flat needles of 1-4 cm in two rows). The needles
are drawn larger; the red arils are left out. Links: docs/plan/ce-biome-blender-trees.md.
"""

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
# Several stems have grown into one: flutes run up the bole and spread a little where they go into the ground, as on the
# churchyard yews of docs/plan/ce-tree-trunk-feet.md. No root shows on the grass.
BOLE = {
    "top": 2.9,
    "ribs": [
        (0.2, 0.27, 0.130, 0.15, 0.32, 0.12), (1.0, 0.20, 0.085, 0.08, 0.22, 0.02), (1.7, 0.29, 0.145, 0.18, 0.36, -0.07),
        (2.65, 0.23, 0.095, 0.10, 0.24, 0.10), (3.4, 0.28, 0.135, 0.20, 0.32, 0.05), (4.3, 0.24, 0.105, 0.10, 0.26, -0.10),
        (5.0, 0.21, 0.120, 0.14, 0.30, 0.07), (5.65, 0.21, 0.080, 0.07, 0.20, 0.00),
    ],
}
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
    k = Skeleton([(V(0, -0.35, 0), 0.44), (V(0, 0.2, 0), 0.40), (V(0.05, 0.9, 0), 0.36), (V(-0.05, 1.8, 0.08), 0.32), (V(0.10, 2.9, 0), 0.25), (V(-0.05, 4.4, 0.10), 0.13), (V(0.05, 6.0, 0), 0.05), (V(0, 7.0, 0), 0.02)])
    count = 26
    for i in range(count):
        level = i / (count - 1)
        low = 1.25 + level * 4.4
        reach = float(np.interp(level, [0, 0.25, 0.55, 0.8, 1], [4.6, 4.9, 4.0, 2.7, 1.3])) * (0.82 + rng.random() * 0.28)
        high = float(np.interp(level, [0, 0.3, 0.6, 1], [2.2, 3.7, 5.4, 7.0])) + (rng.random() - 0.5) * 0.6
        stations = (0.38, 0.56, 0.74, 0.93) if reach > 2.4 else (0.5, 0.9)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.5, reach, high, 0.110 - 0.07 * level, 1.4, 0.34, stations, 1.05, (0.96, 0.44), 0.25)
    k.clusters.append((on_trunk(k, 6.4), V(0, 7.3, 0), 0.85, 0.42))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
