"""Pedunculate oak (Quercus robur) of a woodland: a short stout bole, crooked heavy limbs and leaves in tufts.

Form after Forest Research (no apical dominance), the Virginia Tech dendrology sheet (leaves with 3-7 pairs of rounded
lobes cut about half way, tiny ear-lobes and hardly a stalk; short round buds) and the Wikipedia description (spreading,
unevenly domed crown on massive low limbs; grooved bark in upright plates). Links: docs/plan/ce-forest-biome-tree-lod-tasks.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from broadleaf import Skeleton, Twigs
from foliage import STRIP_H, Drawing, V, hsl, unit

ID = "pedunculate-oak"
BARK = to_linear(np.array([0x6E, 0x64, 0x56]) / 255)
SHOOT = to_linear(np.array([0x72, 0x62, 0x4B]) / 255)
BUD = to_linear(np.array([0x7C, 0x52, 0x34]) / 255)
LEAF_CELLS, TWIG_CELLS = 4, 2
# Crown radius and height of the tree the placements were made for.
EXTENT = {"radius": 7.7034, "height": 17.4141}
ROOTS = (8, 0.80, 1.55)
# Cards in the crown, their width in metres and how far they scatter in a cluster.
LEAFY = {"near": (2480, 0.98, 0.95), "mid": (820, 1.52, 0.85), "far": (180, 2.9, 0.65)}
BARE = {"near": 7, "mid": 3, "far": 2}
LIE, DROOP = 0.55, 0.45
# Half outline of the lobed leaf, widest beyond the middle, with its ear-lobe; length 1 along +y.
LEAF = [(0, 0.0), (0.05, -0.02), (0.085, 0.03), (0.05, 0.09), (0.11, 0.15), (0.18, 0.22), (0.19, 0.27), (0.11, 0.32), (0.20, 0.39), (0.28, 0.46), (0.28, 0.52), (0.16, 0.57), (0.26, 0.64), (0.33, 0.71), (0.31, 0.77), (0.20, 0.80), (0.25, 0.88), (0.20, 0.95), (0.10, 0.99), (0, 1.0)]


def crooked(rng, at, angle, length, steps):
    """Points of a shoot that changes its mind at every node."""
    points, p, heading = [np.array(at, float)], np.array(at, float), angle
    for k in range(steps):
        turn = (0.38 if k % 2 else -0.38) + (rng.random() - 0.5) * 0.5
        p = p + np.array([math.sin(heading + turn), math.cos(heading + turn)]) * length / steps
        points.append(p)
    return points, heading


def leaf_spray(rng, index):
    """Leaves in rosettes at the ends of short crooked shoots, 0.9 x 1.35 m."""
    drawing = Drawing()
    leaves = []

    def draw(points, wide, narrow):
        for i, (a, b) in enumerate(zip(points, points[1:])):
            t = i / (len(points) - 1)
            drawing.strip(a, b, wide + (narrow - wide) * t, wide + (narrow - wide) * (t + 1 / (len(points) - 1)), 0.0, SHOOT * 0.75)

    stem, _ = crooked(rng, (0.0, 0.01), 0.0, 1.0, 6)
    draw(stem, 0.012, 0.006)
    ends = [(stem[-1], 0.0)]
    for k in range(1, 6):
        side = 1 if (k + index) % 2 else -1
        angle = side * (0.75 + rng.random() * 0.45)
        points, _ = crooked(rng, stem[k], angle, 0.30 - k * 0.02, 2)
        draw(points, 0.007, 0.004)
        ends.append((points[-1], angle))
        if k % 2:
            ends.append((stem[k], -angle))
    for at, angle in ends:
        for j in range(7):
            leaves.append((at, angle + (j - 3) * 0.62 + (rng.random() - 0.5) * 0.4, j))
    rng.shuffle(leaves)
    for i, (at, angle, _) in enumerate(leaves):
        layer = i / len(leaves)
        size = 0.225 + rng.random() * 0.075
        tip = np.array(at) + np.array([math.sin(angle), math.cos(angle)]) * size
        if abs(tip[0]) > 0.43 or tip[1] > 1.32 or tip[1] < 0.02:
            continue
        colour = hsl(0.205 + rng.random() * 0.055, 0.30 + rng.random() * 0.2, 0.22 + rng.random() * 0.15)
        colour = colour * (0.55 + 0.55 * layer) * (0.5 + rng.random() * 0.95)
        narrow = 0.8 + rng.random() * 0.3
        ca, sa, z = math.cos(angle), math.sin(angle), 0.01 + layer * 0.2

        def place(x, y):
            x, y = x * size * narrow, y * size
            return (at[0] + x * ca + y * sa, at[1] - x * sa + y * ca)

        for side, tone in ((1, 1.15), (-1, 0.83)):
            base = len(drawing.verts)
            for x, y in LEAF:
                drawing.verts.append((*place(x * side, y), z))
                drawing.colours.append(colour * tone * (1.14 if x == 0 else 0.95))
            ring = list(range(base, base + len(LEAF)))
            drawing.faces.append(tuple(ring if side < 0 else ring[::-1]))
            for y, x, up in ((0.12, 0.14, 0.24), (0.28, 0.22, 0.48), (0.46, 0.26, 0.72), (0.66, 0.18, 0.90)):
                drawing.strip(place(0, y), place(x * side, up), 0.0020, 0.0010, z + 0.001, colour * tone * 1.3)
    return drawing


def twig_spray(rng, index):
    """The spray in winter: stout crooked shoots that end in a cluster of buds."""
    twigs = Twigs()

    def shoot(at, angle, length, width, order):
        steps = (7, 3, 2)[order]
        points, heading = crooked(rng, at, angle, length, steps)
        for k, (p, q) in enumerate(zip(points, points[1:])):
            if abs(q[0]) > 0.43 or q[1] > 1.31:
                return
            t = k / steps
            colour = (BARK * (1 - t) + SHOOT * t if order == 0 else SHOOT) * (0.75 + rng.random() * 0.4)
            twigs.strip(p, q, width * (1 - 0.6 * t), width * (1 - 0.6 * (t + 1 / steps)), order, colour)
            if order < 2 and k < steps - 1:
                for side in (-1, 1):
                    if rng.random() < (0.78, 0.5)[order]:
                        shoot(q, heading + side * (0.75 + rng.random() * 0.5), length * (0.40 - 0.14 * t), width * 0.58, order + 1)
        for a in (-0.6, 0, 0.6):
            end = points[-1] + np.array([math.sin(heading + a), math.cos(heading + a)]) * 0.016
            twigs.strip(points[-1], end, 0.0062, 0.003, 3, BUD)

    shoot((0.0, 0.0), 0.0, 1.22, 0.0155, 0)
    return twigs


def bark(rng, width):
    """Grooved bark, periodic both ways (u along the wood): long upright plates between dark forking fissures."""
    y, x = np.mgrid[0:STRIP_H, 0:width].astype(np.float32)
    u, v = x / width, y / STRIP_H
    scale = width // 1024
    drift = sum(np.sin(2 * np.pi * (ku * scale * u + kv * v) + ph) * a for ku, kv, ph, a in ((2, 1, 0.4, 0.012), (5, -1, 2.2, 0.007), (9, 2, 4.0, 0.004)))
    plates = np.full_like(u, 9.0)
    second = np.full_like(u, 9.0)
    rows, columns = 26, 5 * scale
    for r in range(rows):
        for c in range(columns):
            cu, cv = (c + (r % 2) * 0.5 + (rng.random() - 0.5) * 0.95) / columns, (r + (rng.random() - 0.5) * 0.5) / rows
            du = ((u - cu + 0.5) % 1 - 0.5) * columns * 0.55
            dv = ((v + drift - cv + 0.5) % 1 - 0.5) * rows
            d = np.hypot(du, dv)
            second = np.minimum(second, np.maximum(plates, d))
            plates = np.minimum(plates, d)
    gap = np.clip((second - plates) / 0.42, 0, 1)
    grain = sum(np.sin(2 * np.pi * (int(rng.integers(-9, 10)) * scale * u + int(rng.integers(20, 60)) * v) + rng.random() * 6.28) for _ in range(9)) / 4
    tone = (0.30 + 0.86 * gap**0.7) * (1 + 0.09 * grain) + (rng.random((STRIP_H, width)) - 0.5) * 0.08
    return np.clip(BARK[None, None] * (tone / tone.mean())[..., None], 0, 1).astype(np.float32)


def skeleton():
    """The bole breaks up into its limbs; each limb and branch turns at every joint, and no two reach equally far."""
    rng = np.random.default_rng(1753)
    k = Skeleton(
        [
            (V(0, -0.35, 0), 0.86),
            (V(0.02, 0.35, 0), 0.68),
            (V(0.10, 1.5, 0.05), 0.55),
            (V(0.05, 3.2, -0.10), 0.50),
            (V(-0.22, 4.9, 0.08), 0.42),
            (V(0.18, 7.0, 0.25), 0.30),
            (V(-0.25, 9.4, -0.10), 0.19),
            (V(0.20, 11.8, 0.15), 0.10),
            (V(-0.05, 13.6, 0.0), 0.035),
        ]
    )
    ys = [p[1] for p, _ in k.trunk]

    def on_trunk(y):
        return V(np.interp(y, ys, [p[0] for p, _ in k.trunk]), y, np.interp(y, ys, [p[2] for p, _ in k.trunk]))

    # Where a limb leaves the bole, where it ends, and how far out.
    limbs = [(3.7, 7.6, 6.1), (4.3, 9.0, 5.0), (4.9, 8.3, 6.5), (5.4, 11.2, 4.9), (6.0, 9.7, 5.9), (6.7, 12.6, 4.0), (7.3, 11.3, 5.4), (8.2, 14.2, 2.9), (9.0, 12.9, 4.2), (10.2, 15.2, 1.7), (11.2, 14.4, 2.9)]
    for i, (low, high, reach) in enumerate(limbs):
        angle = i * 2.39996 + (rng.random() - 0.5) * 0.7
        foot = on_trunk(low)
        out, across = V(math.cos(angle), 0, math.sin(angle)), V(-math.sin(angle), 0, math.cos(angle))
        thick = 0.31 - 0.019 * i
        rings = [(foot, thick)]
        for j, t in enumerate((0.2, 0.4, 0.6, 0.8, 1.0)):
            swing = (1 if (i + j) % 2 else -1) * (0.30 + rng.random() * 0.35) * (1 if t < 1 else 0.3)
            lift = (high - low) * (t**0.85) + (1 if j % 2 else -1) * (0.15 + rng.random() * 0.25)
            rings.append((foot + out * reach * t + across * swing + V(0, lift, 0), thick * (1 - t) ** 0.7 * 0.85 + 0.03))
        k.limbs.append(rings)
        for j in range(1, 5):
            for side in (-1, 1):
                if j == 1 and side == (1 if i % 2 else -1):
                    continue
                start, r = rings[j + 1] if j < 4 else rings[4]
                yaw = angle + side * (0.6 + rng.random() * 0.7) * (1 if j < 4 else 0.7)
                length = (1.5 + rng.random() * 1.0) * (1.12 - 0.11 * j) * min(1, 0.55 + reach / 9)
                way = V(math.cos(yaw), 0.35 + rng.random() * 0.75, math.sin(yaw))
                kink = V(math.cos(yaw + side * 0.9), rng.random() * 0.7 - 0.1, math.sin(yaw + side * 0.9))
                elbow = start + unit(way) * length * 0.5
                tip = elbow + unit(way * 0.7 + kink * 0.6) * length * 0.55
                k.branches.append([(start, min(0.075, r * 0.6)), (elbow, 0.040), (tip, 0.014)])
                k.clusters.append((start, tip, 0.95 + rng.random() * 0.55, 0.70 + rng.random() * 0.35))
        k.clusters.append((rings[-2][0], rings[-1][0], 1.05 + rng.random() * 0.4, 0.8 + rng.random() * 0.3))
    k.clusters.append((on_trunk(12.4), V(0.0, 14.6, 0.0), 1.2, 0.9))
    return k.finish()


def shape_trunk(b, first):
    """Buttresses run up the bole and fade into it; moss sits low on the shaded side."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        angle = math.atan2(n[2], n[0])
        swell = 0.10 * math.exp(-max(0, p[1]) / 2.4) + 0.035
        b.points[i] = p + n * swell * math.cos(angle * 5 + math.sin(p[1] * 0.5)) * 0.55
        t = float(np.clip(1 - p[1] / 2.6, 0, 1)) * (0.6 + 0.4 * math.cos(angle - 2.0))
        b.colours[i] = tuple(np.array(b.colours[i]) * (1 - 0.32 * t, 1 - 0.08 * t, 1 - 0.42 * t))


def build(folder, export):
    return broadleaf.build(sys.modules[__name__], folder, export)
