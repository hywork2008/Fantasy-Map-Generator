"""What the conifers share: fringed sprays, a crown lit as a cone, and limbs with foliage along both sides."""

import math

import numpy as np

from boughs import SIDE, TOP, ahead, walk
from broadleaf import Skeleton
from foliage import Drawing, V, unit


class Cone(Skeleton):
    """A crown lit from the envelope of a cone: `base` and `top` height, `reach` radius of its foot."""

    def __init__(self, trunk, base, top, reach, bulge=0.85):
        super().__init__(trunk)
        self.base, self.top, self.reach, self.bulge = base, top, reach, bulge

    def radius(self, y):
        t = float(np.clip((y - self.base) / (self.top - self.base), 0, 1))
        return self.reach * (1 - t) ** self.bulge

    def light(self, p, outward, mix):
        away = math.hypot(p[0], p[2])
        n = unit(V(p[0] / max(away, 1e-6), 0.42, p[2] / max(away, 1e-6)) * mix + outward * (1 - mix))
        n = unit(n + V(0, 0.45, 0))
        t = np.clip((away / (self.radius(p[1]) + 0.3) - 0.2) / 0.65, 0, 1)
        height = np.clip((p[1] - self.base) / (self.top - self.base), 0, 1)
        return n, (0.46 + 0.54 * t * t * (3 - 2 * t)) * (0.84 + 0.16 * height)


def fringed(rng, index, shoots, needle, tint, wood, tips=1.25):
    """A spray of shoots with needles on both sides. `needle`: length, half width, spacing in metres and angle to the shoot;
    `tint(rng)`: their colour; `tips`: how much lighter the ends of the shoots are."""
    long, wide, step, lean = needle
    drawing = Drawing()
    strokes, _ = walk(rng, index, **shoots)
    for a, b, broad, narrow, order, t in strokes:
        length = np.linalg.norm(b - a)
        way = (b - a) / max(1e-6, length)
        heading, base = math.atan2(way[0], way[1]), rng.random() * 0.02
        # Side shoots lie over the main one, and later ones over earlier ones.
        z = 0.01 + 0.02 * order + rng.random() * 0.15
        drawing.strip(a, b, broad, narrow, z, wood)
        tone = 0.62 + 0.38 * rng.random() + (tips - 1) * t * (1 if order else 0.6)
        for i in range(max(1, int(length / step))):
            at = a + way * (i + rng.random()) * step
            for side in (-1, 1):
                reach = long * (0.75 + rng.random() * 0.4) * (1 - 0.25 * t)
                end = at + ahead(heading + side * lean * (0.8 + rng.random() * 0.4)) * reach
                if abs(end[0]) > SIDE + 0.01 or not 0 < end[1] < TOP + 0.01:
                    continue
                drawing.strip(at, end, wide, wide * 0.45, z + 0.002 + rng.random() * 0.01, tint(rng) * tone * (0.8 + rng.random() * 0.4))
        # Shoots end in a needle, not in a cut.
        drawing.strip(b, b + ahead(heading) * long * 0.7, wide, wide * 0.4, z + 0.004, tint(rng) * tone * 1.1)
    return drawing


def limb(rng, k, foot, angle, reach, line, thick, stations, wide, deep, bend=0.12):
    """A limb of `reach` metres whose height above its foot follows `line` (heights at equal steps, in metres), with a
    foliage cluster at each station: `wide` and `deep` are its horizontal and vertical radius at the middle of the limb."""
    steps = len(line) - 1
    turn = (rng.random() - 0.5) * 2 * bend
    rings = []
    for i, up in enumerate(line):
        t = i / steps
        a = angle + turn * t
        rings.append((foot + V(math.cos(a) * reach * t, up, math.sin(a) * reach * t), thick * (1 - t) ** 0.8 + 0.010))
    k.limbs.append(rings)
    ts = [i / steps for i in range(steps + 1)]

    def at(t):
        return V(*[np.interp(t, ts, [p[c] for p, _ in rings]) for c in range(3)])

    for t in stations:
        width = wide * (0.72 + 0.56 * math.sin(min(1, t) * math.pi) ** 0.8) * (0.88 + rng.random() * 0.24)
        k.clusters.append((at(max(0, t - 0.3)), at(t), width, deep))
    return at
