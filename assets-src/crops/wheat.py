"""Ripe wheat of the old landraces: tall straw with nodding ears, some bearded, sown broadcast (no drill rows)."""

import math

import numpy as np

import weeds
from crop_kit import SIDE, Crop, Piece, Stalk, painted_mesh, srgb


class Wheat(Stalk):
    STEM, STEM_LOW = srgb("d9bb74"), srgb("b89a5c")
    EAR, EAR_WARM, AWN = srgb("dcb768"), srgb("c79a52"), srgb("ead39a")
    LEAF, LEAF_GREY = srgb("cdb27a"), srgb("a9956a")
    GREEN = srgb("8f9a52")


def weed_piece(plant):
    verts, normals, colours, faces = plant
    piece = Piece()
    piece.points, piece.normals, piece.colours, piece.faces = list(verts), list(normals), list(colours), faces
    piece.uvs = [(0.0, 0.0)] * len(verts)
    return piece


def weed_sprites(studio, plants, cell_px, grid, sprite, top, boost=1.8):
    """The weeds one by one: two upright pictures of each, square to each other, then those from above."""
    width, height = cell_px
    wide, tall = width // grid, height // grid
    linear, alpha, cells = np.zeros((height, width, 3), np.float32), np.zeros((height, width), np.float32), []

    def draw(x, y, size, location, rotation):
        rows, columns = slice(y, y + size[1]), slice(x, x + size[0])
        linear[rows, columns], a = studio.render(size, sprite[0], location, rotation, 96)
        # A stem is about a texel thick: without help it would fail the alpha test in places.
        alpha[rows, columns] = np.minimum(1, a * boost)
        cells.append((y, y + size[1], x, x + size[0]))

    middle = top - sprite[1] / 2
    for i, (kind, state, (verts, _, colours, faces)) in enumerate(plants):
        mesh = painted_mesh(f"{kind}-{state}", verts, faces, colours)
        mesh.materials.append(studio.painted)
        mesh.shade_smooth()
        studio.place(mesh, 0, 0)
        for view, (location, rotation) in enumerate((((0, -5, middle), SIDE), ((5, 0, middle), (math.pi / 2, 0, math.pi / 2)))):
            slot = 2 * i + view
            draw(slot % grid * wide, slot // grid * tall, (wide, tall), location, rotation)
        slot = 2 * len(plants) + i // 2
        draw(slot % grid * wide, slot // grid * tall + i % 2 * wide, (wide, wide), (0, 0, 10), (0, 0, 0))
        studio.clear()
    return linear, alpha, cells


def weed_facts(plants, height, sprite, top, grid):
    """The weeds' models and what the manifest says of them."""
    pieces = [(weed_piece(plant), f"weed-{kind}-{state}") for kind, state, plant in plants]
    listed = [{"kind": kind, "node": node, **piece.size()} for (kind, _, _), (piece, node) in zip(plants, pieces)]
    return pieces, {"heightMeters": height, "sprite": {"meters": list(sprite), "topMeters": top, "grid": grid}, "plants": listed}


class WheatCrop(Crop):
    # Straw before short-strawed breeding (docs/plan/ce-meshless-crop-fields.md §2).
    ID, HEIGHT = "wheat", 1.6
    SEED, PIECE_SEED = 1206, 1207
    # The last cell of the cards holds the weeds.
    CARD_CELLS = 3
    # 300 stalks per square metre are thin beside the 400-600 of a modern crop.
    STAND = 300
    INSIDE = Wheat.STEM_LOW

    def stalk(self, rng, light=False):
        return Wheat(rng, light)

    def after_stalks(self, rng):
        # Numbers an earlier version used up: without them every picture of the wheat would change.
        rng.random(36)

    def last_cells(self, studio):
        return weed_sprites(studio, weeds.build_plants(), self.CELL_PX, weeds.SPRITE_GRID, (weeds.SPRITE_W, weeds.SPRITE_H), weeds.SPRITE_TOP)

    def more_pieces(self):
        pieces, facts = weed_facts(weeds.build_plants(), weeds.HEIGHT, (weeds.SPRITE_W, weeds.SPRITE_H), weeds.SPRITE_TOP, weeds.SPRITE_GRID)
        return pieces, {"weeds": facts}


CROP = WheatCrop()
