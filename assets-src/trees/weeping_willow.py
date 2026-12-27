"""Weeping willow (Salix babylonica) of a waterside graveyard: a ridged short bole, arching limbs, curtains of leafy whips.

After Wikipedia (strongly pendulous branches and twigs, yellowish-brown shoots, narrow light green leaves of 4-16 x 0.5-2 cm
with long tapered tips, gold-yellow autumn). Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from boughs import SIDE, TOP, ahead, blade, bough, lay, on_trunk
from broadleaf import Skeleton, Twigs
from foliage import Drawing, V, bark_strip, hsl

ID = "weeping-willow"
BARK = to_linear(np.array([0x7A, 0x6C, 0x5A]) / 255)
SHOOT = to_linear(np.array([0x9C, 0x86, 0x44]) / 255)
LEAF_CELLS, TWIG_CELLS = 2, 2
EXTENT = {"radius": 6.82, "height": 9.4}
ROOTS = (8, 0.70, 1.45)
LEAFY = {"near": (2100, 0.98, 1.0), "mid": (700, 1.48, 0.95), "far": (170, 2.45, 0.85)}
BARE = {"near": 4, "mid": 2, "far": 1}
LIE, DROOP, ALONG, STRAY, HANG = 0.0, 0.10, 0.10, 0.12, 2.6
LEAF = [(0, 0.0), (0.045, 0.10), (0.070, 0.30), (0.062, 0.55), (0.036, 0.80), (0.012, 0.98), (0, 1.12)]


def whips(rng, count):
    """Long shoots side by side; the card is hung upside down, so they start at its foot and all run one way."""
    out = []
    for i in range(count):
        x, long = ((i + 0.5) / count - 0.5) * 0.74 + (rng.random() - 0.5) * 0.05, 0.86 + rng.random() * 0.44
        p, heading, start = np.array([x * 0.72, rng.random() * 0.10]), x * 0.35, rng.random() * 6.28
        line = [p]
        while p[1] < long:
            heading = heading * 0.90 + 0.035 * math.sin(p[1] * 7 + start)
            p = p + ahead(heading) * 0.055
            line.append(p)
        out.append(line)
    return out


def leaf_spray(rng, index):
    drawing, leaves = Drawing(), []
    for line in whips(rng, 9):
        for i, (a, b) in enumerate(zip(line, line[1:])):
            drawing.strip(a, b, 0.0036, 0.0033, 0.0, SHOOT * 0.85)
            way = math.atan2(*(b - a))
            for side in (-1, 1):
                leaves.append((a + (b - a) * rng.random(), way + side * (0.20 + rng.random() * 0.30)))
    lay(rng, leaves, 0.150, lambda r: hsl(0.205 + r.random() * 0.045, 0.32 + r.random() * 0.16, 0.225 + r.random() * 0.125), lambda place, z, colour: blade(drawing, place, z, colour, LEAF, 0))
    return drawing


def twig_spray(rng, index):
    twigs = Twigs()
    for j, line in enumerate(whips(rng, 7)):
        for a, b in zip(line, line[1:]):
            if abs(b[0]) < SIDE and b[1] < TOP:
                twigs.strip(a, b, 0.0036, 0.0030, 0 if j % 2 else 1, SHOOT * (0.75 + rng.random() * 0.3))
    return twigs


def bark(rng, width):
    return bark_strip(rng, width, BARK).astype(np.float32)


def skeleton():
    rng = np.random.default_rng(1736)
    k = Skeleton([(V(0, -0.35, 0), 0.80), (V(0, 0.2, 0), 0.62), (V(0.10, 1.0, 0.04), 0.54), (V(0.02, 2.0, 0.14), 0.48), (V(0.25, 3.4, 0.05), 0.30), (V(0.0, 5.4, -0.10), 0.19), (V(0.15, 7.4, 0), 0.08), (V(0.05, 8.6, 0), 0.02)])
    for count, low, reach, high, thick in ((9, 1.9, 5.3, 6.2, 0.200), (7, 2.8, 3.6, 7.9, 0.150), (5, 4.6, 1.8, 8.9, 0.090)):
        turn = rng.random() * 6.28
        for i in range(count):
            far, angle = reach * (0.82 + rng.random() * 0.26), turn + i * 2 * math.pi / count + (rng.random() - 0.5) * 0.4
            kept = len(k.clusters)
            bough(rng, k, on_trunk(k, low + rng.random() * 0.6), angle, far, high + (rng.random() - 0.5) * 0.7, thick, 2.1, 0.40, (0.48, 0.66, 0.83, 0.98), 0.75, (0.62, 0.62), 0.25)
            # Below each branch end the whips go on as a curtain, longer towards the rim.
            for foot, tip, rh, rv in k.clusters[kept:]:
                out = math.hypot(tip[0], tip[2]) / 5.6
                fall = float(np.clip(tip[1] - 1.55 - rng.random() * 1.2, 0, 1.2 + 3.6 * out))
                for d in np.arange(1.25, fall, 1.25):
                    k.clusters.append((tip - V(0, d - 1.1, 0), tip - V(0, d, 0) + V(tip[0], 0, tip[2]) * 0.012 * d, rh * 0.88, 0.62))
    k.clusters.append((on_trunk(k, 7.9), V(0.05, 8.7, 0), 0.75, 0.45))
    return k.finish()


FAR_THIN = True


def shape_trunk(b, first):
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        fold = math.cos(math.atan2(n[2], n[0]) * 6 + p[1] * 0.6)
        b.points[i] = p + n * 0.055 * float(np.clip(1.2 - p[1] * 0.3, 0, 1)) * fold
        b.colours[i] = tuple(np.array(b.colours[i]) * (0.90 + 0.12 * fold))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
