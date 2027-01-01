"""Ripe rice of the old tall landraces: a long panicle, heavy with grain, that hangs over the blades in a bow."""

import math

import numpy as np

from crop_kit import Crop, Stalk, srgb, unit


def blades(stalk, rng, points, count, length, rise, droop, width, colours):
    """Long narrow blades that leave the stem steeply and bow over; one colour of `colours` each."""
    top = points[-1][2]
    for i in range(count):
        level = top * (0.3 + 0.6 * (i + rng.random()) / count)
        k = next(k for k in range(1, len(points)) if points[k][2] >= level or k == len(points) - 1)
        before, after = points[k - 1], points[k]
        at = before + (after - before) * np.clip((level - before[2]) / max(1e-6, after[2] - before[2]), 0, 1)
        turn, reach = rng.random() * 2 * math.pi, length * (0.75 + rng.random() * 0.5)
        out, across = np.array([math.cos(turn), math.sin(turn), 0]), np.array([-math.sin(turn), math.cos(turn), 0])
        steep, bow = rise * (0.8 + rng.random() * 0.3), droop * (0.5 + rng.random())
        n, p = (3 if stalk.light else 7), at.copy()
        colour = colours[int(rng.integers(len(colours)))] * (0.82 + rng.random() * 0.34)
        pts, tones, faces = [], [], []
        for s in range(n + 1):
            t = s / n
            half = width * (0.7 + t) if t < 0.3 else width * (1 - ((t - 0.3) / 0.7) ** 1.7)
            pts += [p - across * (half + 0.0004), p + across * (half + 0.0004)]
            tones += [colour * (0.78 + 0.34 * t)] * 2
            bend = steep - bow * t
            p = p + (out * math.cos(bend) + np.array([0, 0, 1]) * math.sin(bend)) * reach / n
            if s:
                faces.append((2 * s - 2, 2 * s - 1, 2 * s + 1, 2 * s))
        stalk.add(pts, faces, np.array(tones))


class Rice(Stalk):
    HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 1.15, 0.05, 0.12
    BENDING = 0.3
    NOD, HEAD = (0.75, 0.6, 1.0), (0.05, 0.02)
    STEM, STEM_LOW = srgb("cdbd72"), srgb("a79a5c")
    EAR = EAR_WARM = AWN = srgb("dcb75a")
    LEAF, LEAF_GREY = srgb("cdbb6c"), srgb("b3a468")
    GREEN = srgb("98a04c")

    def greenness(self, rng):
        """The straw keeps some green when the grain is ripe."""
        return max(0, rng.random() - 0.45) * 0.9

    def leaves(self, rng, points, green, tone):
        colours = [self.LEAF * tone, self.LEAF_GREY * tone, (self.LEAF + self.GREEN) / 2 * tone, self.GREEN * tone]
        blades(self, rng, points, 1 if self.light else 3, 0.3, 1.25, 1.7, 0.0048, colours)

    def head(self, rng, points, angle, nod, side, length, tone, bearded):
        """Branches lie close along the bowed axis, each with its grains; some landraces are awned and reddish."""
        light = self.light
        size, strands = 0.17 + rng.random() * 0.06, 3 if light else 7
        red = rng.random() < 0.16
        colour = srgb("c8894e") if red else srgb("dfb856") * (0.92 + rng.random() * 0.16)
        for strand in range(strands):
            start, turn = (strand / strands) * 0.45 * size, strand * 2.39996 + rng.random()
            spread = np.array([math.cos(turn), math.sin(turn), 0]) * (0.006 + 0.016 * rng.random())
            p, a = points[-1] + spread * 0.3, angle
            reach = size * (0.62 + rng.random() * 0.38) - start
            grains = 5 if light else 13
            a += nod * 0.5 * start / size
            p = p + (side * math.sin(a) + np.array([0, 0, math.cos(a)])) * start
            for k in range(grains):
                t = k / grains
                # Past the top of its bow it hangs nearly straight down.
                bend = min(2.95, a + 1.9 * t)
                d = side * math.sin(bend) + np.array([0, 0, math.cos(bend)])
                p = p + d * reach / grains + spread / grains
                across = unit(np.cross(d, side) + np.array([1e-4, 2e-4, 0]))
                around = rng.random() * 6.28
                out = across * math.cos(around) + unit(np.cross(across, d)) * math.sin(around)
                axis = unit(d + out * 0.3)
                wide = unit(np.cross(axis, out))
                body = 0.0092 if light else 0.0049
                shade = colour * tone * (0.8 + rng.random() * 0.4)
                self.grain(p + out * 0.0032, axis, wide, body, shade)
                if red and not light:
                    foot = p + axis * body
                    self.add([foot - wide * 0.0005, foot + wide * 0.0005, foot + unit(axis + out * 0.2) * 0.03], [(0, 1, 2)], srgb("d8a06c") * tone)


class RiceCrop(Crop):
    ID, HEIGHT = "rice", 1.15
    SEED, PIECE_SEED = 2301, 2302
    CARD, CELL_PX = (0.9375, 1.5), (640, 1024)
    EDGE, EDGE_PX = (2.4, 1.5), (1024, 640)
    CANOPY_PX = 768
    STAND, CARD_STALKS = 260, 50
    INSIDE = Rice.STEM_LOW

    def stalk(self, rng, light=False):
        return Rice(rng, light)


CROP = RiceCrop()
