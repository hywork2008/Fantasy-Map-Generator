"""Ripe two-rowed barley of the old landraces: a flat ear that hangs from a bent neck, with awns longer than itself."""

import math

import numpy as np

from crop_kit import Crop, Stalk, srgb, unit


class Barley(Stalk):
    HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 1.3, 0.06, 0.14
    BENDING = 0.2
    # Ripe, the neck gives way: most ears point sideways or down.
    NOD, HEAD = (1.3, 1.5, 0.9), (0.07, 0.03)
    LEAF_WIDTH = 0.006
    STEM, STEM_LOW = srgb("dccb98"), srgb("b7a572")
    EAR, EAR_WARM, AWN = srgb("dfcc95"), srgb("c9ac6c"), srgb("f0e4b8")
    LEAF, LEAF_GREY = srgb("d3c391"), srgb("b0a27a")
    GREEN = srgb("a3aa66")

    def ear(self, rng, at, angle, nod, side, length, tone, bearded):
        """Two flat ranks of grains; every grain's awn runs on past the tip, all of them in one narrow fan."""
        warm = rng.random()
        colour = (self.EAR * (1 - warm * 0.6) + self.EAR_WARM * warm * 0.6) * tone
        rows, light = (6 if self.light else 13), self.light
        flat = unit(np.cross(side, [0, 0, 1.0]))
        spin, p = rng.random() * math.pi, at.copy()
        for k in range(rows * 2):
            t = (k // 2 + (k % 2) * 0.5) / rows
            a = angle + nod * 0.3 * t
            d = side * math.sin(a) + np.array([0, 0, math.cos(a)])
            up = unit(np.cross(flat, d))
            rank = unit(flat * math.cos(spin) + up * math.sin(spin)) * (1 if k % 2 else -1)
            p = p + d * length / (rows * 2)
            centre = p + rank * 0.0036
            axis = unit(d + rank * 0.22)
            size = (0.0118 if light else 0.0078) * (1.06 - 0.5 * abs(t - 0.4))
            across = unit(np.cross(axis, rank))
            self.grain(centre, axis, across, size, colour * (0.82 + rng.random() * 0.36))
            reach = 0.1 + rng.random() * 0.045
            out = unit(d + rank * (0.1 + rng.random() * 0.13) + across * (rng.random() - 0.5) * 0.16)
            width = across * (0.0011 if light else 0.0005)
            foot = centre + axis * size * 0.6
            # A little drooping, as stiff hairs do.
            middle, tip = foot + out * reach * 0.55, foot + out * reach + np.array([0, 0, -0.008])
            shade = self.AWN * tone * (0.85 + rng.random() * 0.25)
            if light:
                self.add([foot - width, foot + width, tip], [(0, 1, 2)], shade)
            else:
                self.add([foot - width, foot + width, middle - width * 0.8, middle + width * 0.8, tip], [(0, 1, 3, 2), (2, 3, 4)], shade)


class BarleyCrop(Crop):
    ID, HEIGHT = "barley", 1.3
    SEED, PIECE_SEED = 2206, 2207
    CARD, CELL_PX = (0.9375, 1.5), (640, 1024)
    EDGE, EDGE_PX = (2.4, 1.5), (1024, 640)
    CANOPY_PX = 768
    INSIDE = Barley.STEM_LOW

    def stalk(self, rng, light=False):
        return Barley(rng, light)


CROP = BarleyCrop()
