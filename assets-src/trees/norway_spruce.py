"""Norway spruce (Picea abies) of the boreal forest: a dark, narrow spire of whorled limbs that sag and turn up at the tip.

After Wikipedia (dark green needles of 12-14 mm on orange-brown shoots, branchlets that hang).
The needles are drawn several times their size. Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from broadleaf import foot
from foliage import V, bark_strip, hsl
from needles import Cone, fringed, limb

ID = "norway-spruce"
BARK = to_linear(np.array([0x77, 0x63, 0x52]) / 255)
SHOOT = to_linear(np.array([0x86, 0x5A, 0x36]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 3.2, "height": 12.0}
BOLE = foot(top=1.2, count=6, stand=0.012, spread=0.1, dies=0.18, toes=0.14, seed=23)
LEAFY = {"near": (2300, 0.62, 1.0), "mid": (640, 0.98, 0.95), "far": (150, 2.0, 0.8)}
SIZED = True
LIE, DROOP, ALONG, STRAY, HANG = 1.0, 0.28, 1.5, 0.3, 0.38
LIMBS = {"near": (1, 3), "mid": (1, 2), "far": (9, 2)}
FAR_THIN = True
SHOOTS = {"length": 1.26, "width": 0.0085, "step": 0.082, "zig": 0.02, "spread": 0.70, "side_length": 0.47, "paired": True}


def leaf_spray(rng, index):
    return fringed(rng, index, SHOOTS, (0.052, 0.0030, 0.0085, 0.62), lambda r: hsl(0.300 + r.random() * 0.045, 0.30 + r.random() * 0.12, 0.105 + r.random() * 0.060), SHOOT * 0.55, 1.45)


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1753)
    k = Cone([(V(0, -0.3, 0), 0.27), (V(0, 0.25, 0), 0.21), (V(0.02, 1.6, 0), 0.175), (V(0, 5.0, 0.02), 0.125), (V(0.01, 9, 0), 0.055), (V(0, 11.7, 0), 0.010)], 0.9, 12.0, 3.0, 0.88)
    whorls = 17
    for i in range(whorls):
        level = i / (whorls - 1)
        y = 1.15 + level ** 0.93 * 9.9
        count = 6 if level < 0.6 else 5 if level < 0.9 else 4
        for j in range(count):
            reach = (k.radius(y) + 0.10) * (0.80 + rng.random() * 0.34)
            # Low limbs sag before they turn up, high ones climb.
            sag, lift = 0.30 * (1 - level) - 0.10, 0.75 * level - 0.02
            line = [0, reach * (lift * 0.5 - sag * 0.75), reach * (lift * 0.8 - sag * 0.95), reach * (lift - sag * 0.45)]
            stations = (0.42, 0.72, 0.98) if reach > 1.7 else (0.5, 0.95) if reach > 0.8 else (0.75,)
            limb(rng, k, V(0, y + (rng.random() - 0.5) * 0.28, 0), i * 0.83 + j * 2 * math.pi / count + rng.random() * 0.3, reach, line, 0.040 * (1 - 0.6 * level), stations, 0.24 + 0.17 * reach, 0.15)
    k.clusters.append((V(0, 10.6, 0), V(0, 11.35, 0), 0.16, 0.45))
    return k.finish()


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
