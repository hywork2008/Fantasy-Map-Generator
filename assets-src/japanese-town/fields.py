"""What stands in the fields of a Japanese village about 1500: the racks the reaped rice dries on (haza, inahata).

The simplest kind, of one bar: three-legged props every 2-3 m carry a pole about 1.2 m up, and the sheaves are split over
it, butts up and ears down (Sekai Daihyakka Jiten, "haza"). The medieval size is not recorded; later ones are taken for it.
"""

import math

from carpentry import BAMBOO, ROPE, SILVERED, Build, scaled
from model import THATCH, TIMBER

# Multipliers on the thatch map: fresh straw, its cut ends and the ears.
# Fresh straw is lighter than any thatch, and a file holds no multiplier over 1: the City Editor lightens the whole rack by
# RACK_LIGHT (japaneseLayers.ts), for which its props are darkened here.
SHEAF = (0.84, 0.73, 0.44)
CUT = (0.95, 0.89, 0.64)
EARS = (0.84, 0.6, 0.235)
PROP, POLE, TIE = (scaled(color, 0.5) for color in (SILVERED, BAMBOO, ROPE))


def rice_rack(lod, length=5.0, bar=1.22, seed=61):
    """Five metres of a rack under its sheaves, to be laid end to end along x."""
    part = Build(lod, seed)
    half, straw, wood = length / 2, part.loose(THATCH), part.loose(TIMBER)
    if lod == 2:
        for s in (-1, 1):
            rows = ((bar + 0.16, 0.02, CUT), (0.52, 0.27, SHEAF), (0.2, 0.3, EARS))
            for (y1, z1, _), (y0, z0, color) in zip(rows, rows[1:]):
                # The shade between the sheaves, which the slab has none of.
                color = scaled(color, 0.74)
                straw.hull([(x, y0, s * z) for x, z in ((-half, z0 - 0.1), (half, z0 - 0.1), (half, z0), (-half, z0))],
                           [(x, y1, s * z) for x, z in ((-half, max(0, z1 - 0.1)), (half, max(0, z1 - 0.1)), (half, z1), (-half, z1))], color, True)
        return part
    for x in (-length / 4, length / 4):
        for dx, dz in ((0.3, 0.42), (-0.3, 0.42), (0.04, -0.5)):
            top = (x - dx * 0.18, bar + 0.2, -dz * 0.16)
            wood.beam((x + dx, -0.15, dz), top, 0.05, color=part.tone(PROP))
        if lod == 0:
            wood.box(x - 0.055, x + 0.055, bar - 0.05, bar + 0.09, -0.06, 0.06, part.tone(TIE))
    wood.beam((-half - 0.03, bar, 0), (half + 0.03, bar, 0), 0.06, color=part.tone(POLE))
    count, sides = (34, 6) if lod == 0 else (20, 4)
    pitch, rng = length / count, part.rng
    blades, ears, butts = (7, 15, 5) if lod == 0 else (0, 6, 0)

    def blade(a, b, width, color, lean=0.0):
        """A flat bunch of straws from a, `width` wide, to its point b; seen from both sides."""
        side = (width / 2, 0, lean)
        ring = [tuple(p - q for p, q in zip(a, side)), tuple(p + q for p, q in zip(a, side)), b]
        straw.face(ring, color, True)
        straw.face(ring[::-1], color, True)

    for k in range(count):
        x = -half + (k + 0.5) * pitch + rng.uniform(-0.18, 0.18) * pitch
        long = rng.uniform(0.9, 1.05)
        for s in (-1, 1):
            color = part.tone(SHEAF, 0.16)
            turn, sway = rng.random() * 6.28, rng.uniform(-0.05, 0.05)
            # Down from the cut ends: height, distance from the bar, half the width and the thickness, colour below.
            rows = [(bar + 0.15, 0.02, 0.05, 0.03, scaled(CUT, rng.uniform(0.8, 1.05))), (bar + 0.04, 0.06, 0.05, 0.035, color),
                    (bar - 0.4 * long, 0.18, 0.1, 0.055, scaled(color, 0.94)), (bar - 0.78 * long, 0.25, 0.105, 0.055, None)]
            if lod:
                rows = [(y, z, wide * 1.35, *rest) for y, z, wide, *rest in (rows[0], rows[2], rows[3])]

            def at(y, z, u, v):
                """`u` across and `v` out from the middle of the sheaf."""
                return (x + sway * (bar - y) + u, y, s * (z + v))

            def ring(y, z, wide, thick):
                spin = turn if lod == 0 else 0.785
                return [at(y, z, wide * math.cos(spin + 2 * math.pi * i / sides), thick * math.sin(spin + 2 * math.pi * i / sides))
                        for i in range(sides)]

            for (y1, *upper, tint), (y0, *lower, _) in zip(rows, rows[1:]):
                straw.hull(ring(y0, *lower), ring(y1, *upper), tint, True)
            foot, z, wide, thick, _ = rows[-1]
            for _ in range(blades):
                u, top = rng.uniform(-1, 1), bar - rng.uniform(0.02, 0.4)
                out = math.sqrt(1 - u * u * 0.8)
                blade(at(top, 0.06 + 0.3 * (bar - top), u * 0.05, 0.05 * out), at(foot + rng.uniform(-0.05, 0.2), z, u * wide * 1.3, thick * out + 0.025), 0.022,
                      part.tone(SHEAF, 0.34))
            for j in range(ears):
                # The ears hang from the sheaf's foot in a ragged fringe, a few of them higher up its face.
                u, v = rng.uniform(-1, 1), rng.uniform(-0.8, 1)
                high = rng.uniform(0.06, 0.34) if j % 3 == 0 else 0.06
                blade(at(foot + high, z, u * wide * 0.95, (thick + 0.012) * (1 if j % 3 == 0 else v)),
                      at(foot + high - rng.uniform(0.2, 0.34), z + 0.02, u * wide * 1.35, v * thick + 0.04 * (high > 0.1)),
                      0.04 if lod == 0 else 0.07, part.tone(EARS, 0.3), rng.uniform(-0.012, 0.012))
            for _ in range(butts):
                u = rng.uniform(-1, 1)
                blade(at(bar + 0.1, 0.03, u * 0.045, 0), at(bar + rng.uniform(0.17, 0.25), 0.0, u * 0.085, rng.uniform(-0.03, 0.03)), 0.02, part.tone(CUT, 0.2))
    return part
