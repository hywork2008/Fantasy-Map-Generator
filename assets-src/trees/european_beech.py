"""European beech (Fagus sylvatica) of a high forest: a clean silver-grey bole and leaf sprays held in level plates.

Form after Forest Research (clean, unforked stems in stands), the Virginia Tech dendrology sheet (slender zigzag twigs,
long narrow buds held away from the twig, oval leaves of 5-10 cm with 7-9 pairs of veins) and the Wikipedia description
(smooth silvery bark, branches set high in a forest). Links: docs/plan/ce-forest-biome-tree-lod-tasks.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from broadleaf import Skeleton, Twigs, foot
from foliage import STRIP_H, Drawing, V, hsl

ID = "european-beech"
BARK = to_linear(np.array([0xA3, 0xA5, 0x9D]) / 255)
SHOOT = to_linear(np.array([0x80, 0x73, 0x66]) / 255)
BUD = to_linear(np.array([0x8A, 0x62, 0x48]) / 255)
LEAF_CELLS, TWIG_CELLS = 4, 2
# Crown radius and height of the tree the placements were made for.
EXTENT = {"radius": 6.3644, "height": 20.2037}
BOLE = foot(top=2.4, count=7, stand=0.035, spread=0.26, dies=0.28, toes=0.4, seed=3)
# Cards in the crown, their width in metres and how far they scatter in a cluster.
LEAFY = {"near": (2500, 0.92, 1.0), "mid": (810, 1.36, 0.92), "far": (170, 2.75, 0.75)}
BARE = {"near": 5, "mid": 2, "far": 1}
LIE, DROOP = 0.95, 0.35
# Half outline of the oval, pointed leaf with its shallow waves; length 1 along +y.
LEAF = [(0, 0.0), (0.12, 0.05), (0.22, 0.16), (0.29, 0.25), (0.31, 0.36), (0.34, 0.45), (0.31, 0.57), (0.29, 0.66), (0.20, 0.79), (0.10, 0.91), (0, 1.03)]


def leaf_spray(rng, index):
    """A level spray: leaves in two ranks on a zigzag shoot and its side shoots, 0.9 x 1.35 m."""
    drawing = Drawing()
    leaves = []

    def shoot(at, angle, length, width, order):
        steps = max(3, int(length / 0.088))
        p, heading = np.array(at, float), angle
        for k in range(steps):
            t = k / steps
            zig = 0.13 if k % 2 else -0.13
            q = p + np.array([math.sin(heading + zig), math.cos(heading + zig)]) * length / steps
            drawing.strip(p, q, width * (1 - 0.6 * t), width * (1 - 0.6 * (t + 1 / steps)), 0.0, SHOOT * 0.8)
            side = 1 if (k + index) % 2 else -1
            if order == 0 and 0 < k < steps - 1:
                shoot(q, heading + side * (0.72 + rng.random() * 0.25), 0.40 - 0.18 * t, width * 0.6, 1)
            leaves.append((q, heading + side * (0.85 + rng.random() * 0.35), order))
            if order:
                leaves.append((p + (q - p) * 0.4, heading - side * (0.85 + rng.random() * 0.35), order))
            p, heading = q, heading + (rng.random() - 0.5) * 0.12
        leaves.append((p, heading, order))

    shoot((0.0, 0.01), (rng.random() - 0.5) * 0.1, 1.12, 0.008, 0)
    rng.shuffle(leaves)
    for i, (at, angle, _) in enumerate(leaves):
        layer = i / len(leaves)
        size = 0.165 + rng.random() * 0.055
        tip = at + np.array([math.sin(angle), math.cos(angle)]) * size
        if abs(tip[0]) > 0.43 or tip[1] > 1.32 or tip[1] < 0.02:
            continue
        colour = hsl(0.235 + rng.random() * 0.055, 0.36 + rng.random() * 0.2, 0.22 + rng.random() * 0.15)
        colour = colour * (0.60 + 0.50 * layer) * (0.55 + rng.random() * 0.85)
        narrow = 0.75 + rng.random() * 0.3
        ca, sa, z = math.cos(angle), math.sin(angle), 0.01 + layer * 0.2

        def place(x, y):
            x, y = x * size * narrow, y * size
            return (at[0] + x * ca + y * sa, at[1] - x * sa + y * ca)

        for side, tone in ((1, 1.14), (-1, 0.84)):
            base = len(drawing.verts)
            for x, y in LEAF:
                drawing.verts.append((*place(x * side, y), z))
                drawing.colours.append(colour * tone * (1.12 if x == 0 else 0.96))
            ring = list(range(base, base + len(LEAF)))
            drawing.faces.append(tuple(ring if side < 0 else ring[::-1]))
            for vein in range(6):
                y = 0.10 + vein * 0.125
                x = np.interp(y + 0.10, [q[1] for q in LEAF], [q[0] for q in LEAF]) * 0.86
                drawing.strip(place(0, y), place(x * side, y + 0.13), 0.0016, 0.0008, z + 0.001, colour * tone * 1.32)
    return drawing


def twig_spray(rng, index):
    """The spray in winter: fine zigzag shoots with long pointed buds standing away from them."""
    twigs = Twigs()

    def shoot(at, angle, length, width, order):
        steps = max(3, int(length / 0.08))
        p, heading = np.array(at, float), angle
        for k in range(steps):
            t = k / steps
            zig = 0.2 if k % 2 else -0.2
            q = p + np.array([math.sin(heading + zig), math.cos(heading + zig)]) * length / steps
            if abs(q[0]) > 0.43 or q[1] > 1.32:
                break
            colour = (BARK * (1 - t) + SHOOT * t if order == 0 else SHOOT) * (0.8 + rng.random() * 0.35)
            twigs.strip(p, q, width * (1 - 0.65 * t), width * (1 - 0.65 * (t + 1 / steps)), order, colour)
            side = 1 if (k + index) % 2 else -1
            if order < 2 and k > 0 and rng.random() < (0.92, 0.42)[order]:
                shoot(q, heading + side * (0.6 + rng.random() * 0.3), length * (0.46 - 0.2 * t), width * 0.6, order + 1)
            elif k > 0:
                a = heading + side * 0.75
                twigs.strip(q, q + np.array([math.sin(a), math.cos(a)]) * 0.030, 0.0042, 0.001, 3, BUD)
            p, heading = q, heading + (rng.random() - 0.5) * 0.14 - heading * 0.04
        twigs.strip(p, p + np.array([math.sin(heading), math.cos(heading)]) * 0.034, 0.0044, 0.001, 3, BUD)

    shoot((0.0, 0.0), 0.0, 1.28, 0.0115, 0)
    return twigs


def bark(rng, width):
    """Smooth bark, periodic both ways (u along the wood): soft mottling, pale lichen and short level creases."""
    y, x = np.mgrid[0:STRIP_H, 0:width].astype(np.float32)
    u, v = x / width, y / STRIP_H

    def field(fu, fv, count):
        total = np.zeros_like(u)
        for _ in range(count):
            ku, kv = int(rng.integers(-fu, fu + 1)), int(rng.integers(-fv, fv + 1))
            total += np.sin(2 * np.pi * (ku * u + kv * v) + rng.random() * 6.28)
        return total / math.sqrt(count / 2)

    scale = width // 1024
    mottle = field(9 * scale, 3, 9) * 0.6 + field(26 * scale, 7, 10) * 0.4
    lichen = np.clip(field(34 * scale, 11, 14) * 0.7 + field(12 * scale, 3, 6) * 0.5 - 0.95, 0, 1)
    tone = 1 + 0.11 * mottle + (rng.random((STRIP_H, width)) - 0.5) * 0.05
    for _ in range(46 * scale):
        # A crease runs round the stem, so along v.
        cu, cv, long, deep = rng.random(), rng.random(), 0.05 + rng.random() * 0.16, 0.10 + rng.random() * 0.2
        dv = np.abs((v - cv + 0.5) % 1 - 0.5)
        du = np.abs((u - cu + 0.006 * np.sin(v * 25 + cu * 40) + 0.5) % 1 - 0.5) * width
        tone -= deep * np.clip(1 - dv / long, 0, 1) * np.exp(-((du / 1.8) ** 2))
    rgb = BARK[None, None] * tone[..., None]
    pale = to_linear(np.array([0xB4, 0xB9, 0xA6]) / 255)
    return np.clip(rgb * (1 - 0.4 * lichen[..., None]) + pale * 0.4 * lichen[..., None], 0, 1).astype(np.float32)


def skeleton():
    """A leader kept to the top; limbs climb from it, then level out and carry side branches in their own plane."""
    rng = np.random.default_rng(1758)
    trunk = [(-0.35, 0.60), (0.3, 0.50), (1.2, 0.42), (3.4, 0.37), (6.5, 0.32), (10.0, 0.23), (13.6, 0.14), (16.6, 0.07), (18.7, 0.025)]
    sway = [(0.10 * math.sin(y * 0.33), 0.09 * math.sin(y * 0.27 + 1.2)) for y, _ in trunk]
    k = Skeleton([(V(x if y > 0 else 0, y, z if y > 0 else 0), r) for (y, r), (x, z) in zip(trunk, sway)])
    ys = [y for y, _ in trunk]

    def on_trunk(y):
        return V(np.interp(y, ys, [p[0][0] for p in k.trunk]), y, np.interp(y, ys, [p[0][2] for p in k.trunk]))

    count = 25
    for i in range(count):
        level = i / (count - 1)
        top = 6.9 + level * 11.9 + (rng.random() - 0.5) * 0.5
        reach = np.interp(top, [6.5, 8.5, 11, 13.5, 15.5, 17.4, 19], [3.3, 4.3, 4.7, 4.5, 4.0, 3.0, 1.5]) * (0.86 + rng.random() * 0.2)
        angle = i * 2.39996 + (rng.random() - 0.5) * 0.5
        foot = on_trunk(max(4.9, top - reach * 0.80 - 0.4))
        rings = []
        for t in (0, 0.22, 0.5, 0.78, 1):
            bend = angle + 0.16 * math.sin(t * 4 + i)
            p = foot + V(math.cos(bend) * reach * t, (top - foot[1]) * (1 - (1 - t) ** 1.8), math.sin(bend) * reach * t)
            rings.append((p, (0.155 - 0.095 * level) * (1 - t) ** 0.8 + 0.018))
        k.limbs.append(rings)
        along = [0, 0.22, 0.5, 0.78, 1]

        def at(t):
            return V(*[np.interp(t, along, [p[0][c] for p in rings]) for c in range(3)])

        for j, t in enumerate((0.40, 0.58, 0.75, 0.90) if reach > 2.6 else (0.55, 0.85)):
            yaw = angle + (1 if (i + j) % 2 else -1) * (0.75 + rng.random() * 0.35)
            length = (1.15 + rng.random() * 0.6) * (0.75 + 0.35 * (1 - t)) * min(1, 0.45 + reach / 6)
            start = at(t)
            way = V(math.cos(yaw), 0.25 + rng.random() * 0.45, math.sin(yaw))
            elbow = start + way * length * 0.5
            tip = elbow + V(math.cos(yaw - 0.15), (rng.random() - 0.25) * 0.5, math.sin(yaw - 0.15)) * length * 0.55
            k.branches.append([(start, 0.036), (elbow, 0.022), (tip, 0.007)])
            k.clusters.append((start, tip, 1.0 + rng.random() * 0.4, 0.52 + rng.random() * 0.2))
        k.clusters.append((at(0.8), rings[-1][0], 1.05 + rng.random() * 0.3, 0.55 + 0.3 * level))
    k.clusters.append((on_trunk(17.6), V(0.05, 19.1, 0), 0.9, 0.75))
    return k.finish()


def shape_trunk(b, first):
    """Damp bark near the ground carries a green film."""
    for i in range(first, len(b.points)):
        t = float(np.clip(1 - b.points[i][1] / 2.2, 0, 1))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.30 * t, 1 - 0.12 * t, 1 - 0.38 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
