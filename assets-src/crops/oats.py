"""Oats turning ripe: an open, one-sided to spreading panicle whose large spikelets hang on fine branches."""

import math

import numpy as np

from crop_kit import Crop, Stalk, srgb, unit

HUSK, HUSK_GREEN, HUSK_SHADE = srgb("e6ddb8"), srgb("b9c08a"), srgb("b9a878")


class Oat(Stalk):
    HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 1.25, 0.07, 0.16
    BENDING = 0.42
    # The stem goes on through the panicle: its top bends over a little.
    NOD, HEAD = (0.15, 0.75, 1.2), (0.01, 0.01)
    LEAF_WIDTH = 0.0075
    STEM, STEM_LOW = srgb("cfc78e"), srgb("a9a068")
    EAR = EAR_WARM = AWN = HUSK
    LEAF, LEAF_GREY = srgb("c2bd84"), srgb("a49c70")
    GREEN = srgb("8ea05a")

    def greenness(self, rng):
        """Oats ripen last and unevenly: many a stalk is still green."""
        return max(0, rng.random() - 0.35) * 1.1

    def head(self, rng, points, angle, nod, side, length, tone, bearded):
        light = self.light
        size = 0.2 + rng.random() * 0.1
        top = points[-1]
        # Distances down the stem from its tip, along the points of the spine.
        spine = np.array(points)[::-1]
        run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(spine, axis=0), axis=1))]

        def on(down):
            return np.array([np.interp(down, run, spine[:, k]) for k in range(3)])

        green = self.greenness(rng)
        whorls = 3 if light else 6
        turn = rng.random() * 6.28
        for w in range(whorls):
            t = (w + 0.4) / whorls
            foot = on(size * t)
            branches = (3 if light else 4) if w else 1
            for b in range(branches):
                a = turn + w * 1.1 + b * 2 * math.pi / branches + rng.random() * 0.8
                out = np.array([math.cos(a), math.sin(a), 0])
                reach = (0.022 + 0.065 * t) * (0.65 + rng.random() * 0.6)
                bow = foot + out * reach * 0.6 + np.array([0, 0, reach * 0.75])
                end = foot + out * reach + np.array([0, 0, reach * (0.55 - rng.random() * 0.5)])
                for p, q in ((foot, bow), (bow, end)):
                    wide = unit(np.cross(q - p, [0.3, 0.2, 1.0])) * (0.0008 if light else 0.00045)
                    self.add([p - wide, p + wide, q + wide, q - wide], [(0, 1, 2, 3)], self.STEM * tone)
                self.spikelet(rng, end, out, green, tone)
                if not light and rng.random() < 0.55:
                    self.spikelet(rng, bow + out * 0.004, unit(out + rng.normal(size=3) * 0.5), green, tone)
        self.spikelet(rng, top, side, green, tone)

    def spikelet(self, rng, at, out, green, tone):
        """Two boat-shaped papery husks gaping about the grain, hanging from the end of the branch."""
        length = 0.023 + rng.random() * 0.004
        axis = unit(np.array([0, 0, -1.0]) + out * (0.25 + rng.random() * 0.5))
        wide = unit(np.cross(axis, out + np.array([0.01, 0.02, 0])))
        colour = (HUSK * (1 - green) + HUSK_GREEN * green) * tone * (0.86 + rng.random() * 0.26)
        for sign in (-1, 1):
            deep = np.cross(axis, wide) * sign
            open_ = 0.0034 + rng.random() * 0.002
            waist = at + axis * length * 0.42 + deep * open_
            tip = at + axis * length + deep * open_ * 1.7
            half = wide * 0.0036
            keel = waist + deep * 0.0016
            self.add([at, waist - half, keel, waist + half, tip], [(0, 1, 2), (0, 2, 3), (1, 4, 2), (2, 4, 3)], np.array([HUSK_SHADE * tone * 0.8, colour * 0.9, colour * 1.1, colour * 0.95, colour * 1.12]))
        if not self.light:
            grain = at + axis * length * 0.45
            self.grain(grain, axis, wide, 0.0075, colour * 0.75)
            if rng.random() < 0.5:
                w = wide * 0.0003
                self.add([grain - w, grain + w, grain + axis * 0.026 + out * 0.012], [(0, 1, 2)], HUSK_SHADE * tone)


class OatCrop(Crop):
    ID, HEIGHT = "oats", 1.25
    SEED, PIECE_SEED = 3206, 3207
    CARD, CELL_PX = (0.9375, 1.5), (640, 1024)
    EDGE, EDGE_PX = (2.4, 1.5), (1024, 640)
    CANOPY_PX = 768
    CARD_INSET = 0.2
    INSIDE = Oat.STEM_LOW

    def stalk(self, rng, light=False):
        return Oat(rng, light)


CROP = OatCrop()
