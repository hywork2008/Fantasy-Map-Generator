"""Black saxaul (Haloxylon ammodendron) of cold deserts: crooked pale stems and hanging tufts of leafless green shoots.

After Wikipedia (a shrub or small tree of 2-8 m, current shoots green and nearly leafless, older wood brown, grey or white).
Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, ahead, bough, on_trunk, walk
from broadleaf import Skeleton
from foliage import Drawing, V, bark_strip, hsl

ID = "saxaul"
BARK = to_linear(np.array([0xA2, 0x96, 0x84]) / 255)
SHOOT = to_linear(np.array([0x9A, 0x92, 0x78]) / 255)
LEAF_CELLS = 2
EXTENT = {"radius": 2.9, "height": 4.2}
ROOTS = (7, 0.32, 0.75)
LEAFY = {"near": (1200, 0.52, 1.1), "mid": (430, 0.76, 1.05), "far": (140, 1.25, 0.95)}
SIZED = True
LIE, DROOP, HANG = 0.10, 0.40, 0.55
SHOOTS = {"length": 0.95, "width": 0.0090, "step": 0.105, "zig": 0.12, "spread": 0.50, "side_length": 0.48}


def leaf_spray(rng, index):
    """Each woody shoot carries whips of short green joints that bend under their weight."""
    drawing = Drawing()
    strokes, nodes = walk(rng, index, **SHOOTS)
    for a, b, wide, narrow, _, _ in strokes:
        drawing.strip(a, b, wide, narrow, 0.0, SHOOT * 0.8)
    for at, heading, side, order, t in nodes:
        for _ in range(5 if order else 3):
            p, a = np.array(at), heading + (side or 1) * rng.random() * 0.9 - 0.25 * (side or 1)
            colour = hsl(0.205 + rng.random() * 0.055, 0.22 + rng.random() * 0.14, 0.20 + rng.random() * 0.13)
            z, bend = 0.01 + rng.random() * 0.2, (rng.random() - 0.5) * 0.24
            for j in range(int(6 + rng.random() * 6)):
                q = p + ahead(a) * 0.038
                if abs(q[0]) > SIDE or not 0 < q[1] < TOP:
                    break
                drawing.strip(p, q, 0.0052, 0.0040, z, colour * (0.78 + 0.05 * j) * (1.0 if j % 2 else 1.14))
                p, a = q, a + bend
    return drawing


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1829)
    k = Skeleton([(V(0, -0.3, 0), 0.34), (V(0, 0.15, 0), 0.25), (V(0.16, 0.6, 0.05), 0.19), (V(0.05, 1.2, 0.22), 0.14), (V(0.30, 2.0, 0.16), 0.09), (V(0.18, 3.0, 0.0), 0.045), (V(0.25, 3.7, 0.05), 0.012)])
    for i in range(12):
        low = 0.35 + (i % 6) * 0.30
        reach = (2.15 if i < 6 else 1.35) * (0.72 + rng.random() * 0.42)
        high = low + (1.55 if i < 6 else 2.1) * (0.8 + rng.random() * 0.4)
        bough(rng, k, on_trunk(k, low), i * 2.39996 + rng.random() * 0.6, reach, min(3.7, high), 0.075 if i < 6 else 0.055, 1.25, 0.34, (0.42, 0.62, 0.80, 0.97), 0.55, (0.42, 0.36), 0.5)
    k.clusters.append((V(0.2, 3.1, 0), V(0.25, 3.7, 0.05), 0.42, 0.32))
    return k.finish()


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        b.points[i] = p + n * 0.030 * math.cos(math.atan2(n[2], n[0]) * 5 + p[1] * 3.0)


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
