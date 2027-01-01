"""Rice before its ears, as tall as it gets by the end of summer: bundles of steep green blades. Its top alone, cut off
below, stands for younger rice and for seedlings (src/city3d/three/cropMaterials.ts)."""

import numpy as np

from crop_kit import Crop, Stalk, srgb
from rice import blades


class GreenRice(Stalk):
    # What the kit calls the top of the ear is the joint the last blades leave: they rise on to the crop's height.
    HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 0.74, 0.05, 0.1
    BENDING = 0.2
    NOD, HEAD = (0.02, 0.1, 1.0), (0.01, 0.01)
    STEM, STEM_LOW = srgb("86a548"), srgb("70883f")
    EAR = EAR_WARM = AWN = LEAF = LEAF_GREY = GREEN = srgb("7d9f45")
    BLADES = [srgb(c) for c in ("6f9a3c", "7ca644", "8bb04e", "648c38", "9ab65a")]

    def greenness(self, rng):
        return 0.0

    def leaves(self, rng, points, green, tone):
        colours = [c * tone for c in self.BLADES]
        blades(self, rng, points, 3 if self.light else 5, 0.42, 1.42, 1.0, 0.0056, colours)

    def head(self, rng, points, angle, nod, side, length, tone, bearded):
        """No ear yet."""


class GreenRiceCrop(Crop):
    ID, HEIGHT = "greenrice", 1.05
    SEED, PIECE_SEED = 2311, 2312
    CARD, CELL_PX = (0.9375, 1.5), (640, 1024)
    EDGE, EDGE_PX = (2.4, 1.5), (1024, 640)
    CANOPY_PX = 768
    STAND, CARD_STALKS = 260, 44
    INSIDE = np.array(srgb("4f6a2c"))

    def stalk(self, rng, light=False):
        return GreenRice(rng, light)


CROP = GreenRiceCrop()
