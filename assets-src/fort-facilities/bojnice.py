"""Bojnice, a medieval castle rebuilt from 1889 to 1910 by Count Janos Palffy in the manner of the chateaux of the Loire, for
a bride he never married.

Laid out as the map lies: x to the east, z to the south, metres from the castle's reference point; y = 0 is the floor of
the inner wards. The gatehouse on the north is its front, so the whole is turned to look to +z at the end.

Sources: photographs from the air on three sides, from the lake and of the courts, the castle seen from above, and the
traced wings with their heights in src/city-editor/data/references/castles/bojnice.json. This model was made from those
alone, without looking at the viewer's older `bojnice-castle`. Window counts and the roofs' ornament are interpretive.
"""

import math

from model import LIMESTONE, SHIKKUI, SLATES, TILES
from show_kit import NORTH, SHADOW, SOUTH, Castle, shaded, spread

STONE = (0.86, 0.75, 0.58)
TRIM = (0.95, 0.86, 0.7)
ROUGH = (0.72, 0.63, 0.5)
COPPER = (0.27, 0.45, 0.39)
RED = (1.0, 0.95, 0.9)
GLAZE = ((0.2, 0.3, 0.17), (0.5, 0.33, 0.12), (0.2, 0.3, 0.17), (0.62, 0.5, 0.26), (0.24, 0.2, 0.12), (0.2, 0.32, 0.18))


def _round_tower(c, x, z, radius, base, top, tip, open_, rows, sides=None):
    """A round tower with a machicolated storey carried out under a tall green cone."""
    at = c.drum(x, z, radius, base, top, sides=sides, foot=0.4)
    for y in rows:
        for a in open_:
            c.light(at(a), 0, y, 1.0, 2.0, "round")
    c.ring(x, z, radius, top * 0.55, 0.35, sides=sides)
    n = sides or c.sides(radius + 0.9)
    c.loose(LIMESTONE).tube(x, z, [(top - 1.6, radius), (top - 0.4, radius + 0.9)], n, TRIM, phase=math.pi / n)
    if c.lod == 0:
        for k in range(20):
            a = 2 * math.pi * k / 20
            face = c.face(None, x + (radius + 0.45) * math.cos(a), z + (radius + 0.45) * math.sin(a), math.cos(a), math.sin(a))
            face.box(LIMESTONE, -0.22, 0.22, top - 1.9, top - 0.2, -0.6, 0.42, TRIM)
    at = c.drum(x, z, radius + 0.9, top - 0.4, top + 3.6, plan=False, sides=sides)
    for a in open_:
        c.light(at(a), 0, top + 0.9, 0.9, 1.7, "round")
    c.ring(x, z, radius + 0.9, top + 3.3, 0.35, sides=sides)
    c.cone(x, z, radius + 0.9, top + 3.6, tip, SHIKKUI, COPPER, sides=sides, flare=0.6, finial=4)


def _palace(c):
    """The oval inner castle on the crag: two great towers, a turret and the copper-roofed ranges between them."""
    ring = [(-20.5, 4), (-17, -5), (4, -13), (20, -13), (28.5, -6), (25, 6), (6, 26), (-5, 26)]
    c.prism(ring, -8, 7.5, ROUGH)
    if c.lod < 2:
        for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
            length, turn = math.hypot(bx - ax, bz - az), -math.degrees(math.atan2(bz - az, bx - ax))
            with c.placed((ax + bx) / 2, 0, (az + bz) / 2, turn):
                c.battlement(-length / 2, length / 2, -0.2, 0.3, 7.5, 0.8, 0.7, 0.5, 1.8, "f", ROUGH)
    _round_tower(c, 20, -4.5, 6.2, -4, 27, 44, (-150, -100, -50, 0, 50), (10, 16, 22))
    _round_tower(c, -13, 3, 6.4, -4, 26, 45, (-120, -75, -165, 165, 120), (10, 16, 21.5))
    at = c.drum(-1.5, 19, 2.9, -4, 26.5)
    for y in (9, 15, 21):
        for a in (45, 90, 135):
            c.light(at(a), 0, y, 0.8, 1.9, "round")
    c.gallery(-1.5, 19, 2.9, 25, 0.5, 1.4, merlons=False)
    c.cone(-1.5, 19, 3.0, 26.6, 35, SHIKKUI, COPPER, finial=2.4)
    for cx, cz, turn, length, width, eave, ridge in ((9, 9.5, 43, 24, 12, 22.5, 30), (-7, 11, -54, 17, 10, 21.5, 28)):
        with c.placed(cx, 0, cz, turn):
            x0, x1, z0, z1 = -length / 2, length / 2, -width / 2, width / 2
            front, back, _r, _l = c.block(x0, x1, z0, z1, -4, eave)
            for face in (front, back):
                c.grid(face, spread(-length / 2 + 1, length / 2 - 1, round(length / 4)), ((9.5, 1.3, 2.2), (14.2, 1.5, 2.6)), bars=True)
                c.corbel_table(face, -length / 2, length / 2, 19, 0.7, 1.2, 1.0)
                face.box(LIMESTONE, -length / 2, length / 2, 19, eave, -0.05, 0.7, STONE)
                if c.lod < 2:
                    for s in spread(-length / 2 + 1, length / 2 - 1, round(length / 3)):
                        face.box(LIMESTONE, s - 0.35, s + 0.35, 19.9, 21.3, 0.6, 0.74, (0.12, 0.14, 0.17))
            c.roof(x0, x1, z0, z1, eave, ridge, hips=(None, None), material=SHIKKUI, color=COPPER, over=0.9)
            for x in spread(x0 + 2, x1 - 2, 3):
                for z, look in ((z1 + 0.1, SOUTH), (z0 - 0.1, NORTH)):
                    c.dormer(x, eave + 0.6, z - (0.6 if z > 0 else -0.6), look, 1.5, 1.7, 2.4, 1.5, roof=SHIKKUI, tint=COPPER)
            c.stack(0, 1, eave + 3, ridge + 3, 1.6, 0.9, TRIM, True)


def _north(c):
    """The red-roofed northern range between the gate and its square tower."""
    front, back, _r, _l = c.gabled(-19, 24, -37, -28, -17, 7.6, 13)
    c.roof(-19, 24, -37, -28, 7.6, 13, hips=(None, None), material=TILES, color=RED)
    c.course(-19, 24, -37, -28, 7, 0.5, 0.25)
    c.grid(back, spread(-19, 17, 9), ((-6, 0.8, 1.2), (-0.8, 1.2, 1.9), (3.6, 1.2, 1.7)))
    c.grid(front, spread(-20, 20, 10), ((1.2, 1.3, 2.2), (4.6, 1.2, 1.7)))
    for x in (-8, 3, 13):
        c.stack(x, -34.5, 8, 14.5, 1.5, 1.0, (1, 1, 1))
    for x in spread(-15, 20, 5):
        c.dormer(x, 8.4, -36.2, NORTH, 1.0, 1.0, 1.8, 0.7, STONE, TILES, RED, kind="flat")
    tower = c.block(-21.5, -13, -38, -28.5, -17, 11)
    c.grid(tower[1], (-2, 2), ((-1, 1.1, 1.8), (6, 1.1, 1.8)))
    c.pyramid(-21.5, -13, -38, -28.5, 11, 19.5, TILES, RED)
    # The gatehouse: a rococo front before the medieval gate, opening on the outer ward.
    front, back, right, left = c.gabled(-23.5, -12.5, -46.5, -37, -17, 1.5, 7, "z", (0.94, 0.9, 0.8))
    c.roof(-23.5, -12.5, -46.5, -37, 1.5, 7, "z", (0, None), material=TILES, color=RED)
    c.portal(back, 0, -8.6, 3.4, 5.2)
    c.light(back, 0, -1.6, 1.5, 2.4, "round")
    c.light(back, 0, 3, 1.0, 1.6, "round")
    for s in (-4.8, 4.8):
        c.pilaster(back, s, -10, 1.2, 0.8, 0.3)
        c.pinnacle(-18 + s, -46.6, 1.6, 4.4, 0.7)
    for face in (left, right):
        c.grid(face, (-2, 2), ((-4, 1, 1.8),))
    # The square north-eastern tower under its red pyramid.
    faces = c.block(16.2, 26.2, -45.5, -35.5, -20, 15)
    for face in faces:
        c.grid(face, (-2.4, 2.4), ((-5, 0.9, 1.5), (1, 1.1, 1.8), (6.4, 1.1, 1.8)))
        c.corbel_table(face, -5, 5, 15, 0.6, 1.2)
        face.box(LIMESTONE, -5.6, 5.6, 15, 18.4, -0.4, 0.6, STONE)
        for s in spread(-4.6, 4.6, 4):
            if c.lod < 2:
                face.box(LIMESTONE, s - 0.4, s + 0.4, 16, 17.5, 0.5, 0.64, (0.12, 0.14, 0.17))
    c.pyramid(15.6, 26.8, -46.1, -34.9, 18.4, 27.5, TILES, RED)


def _east(c):
    with c.placed(35.5, 0, -17, -55):
        front, back, _r, _l = c.block(-19, 19, -3.8, 3.8, -20, 3.4)
        c.grid(back, spread(-17, 17, 8), ((-6, 0.9, 1.4), (-0.6, 1.1, 1.8)))
        c.grid(front, spread(-15, 15, 7), ((0.4, 1.2, 2.0),))
        c.corbel_table(back, -19, 19, 3.4, 0.4)
        c.battlement(-19, 19, -4.2, 4.0, 3.4, sides="fb")
        c.roof(-19, 19, -3.2, 3.2, 3.4, 5.6, hips=(None, None), color=(1.5, 1.2, 1.0), over=0)
    faces = c.block(37.6, 47, -1.6, 7.8, -22, 15)
    for face in faces:
        c.grid(face, (-1.9, 1.9), ((-7, 0.9, 1.5), (0, 1.1, 1.9), (5.4, 1.1, 1.9), (10, 1.1, 1.9)))
        c.corbel_table(face, -4.7, 4.7, 15, 0.6, 1.3)
    c.block(37.1, 47.5, -2.1, 8.3, 14.9, 15.4, COPPER, plan=False, material=SHIKKUI)
    c.battlement(37, 47.6, -2.2, 8.4, 15.4)
    link = c.block(24, 38, 0, 6, -12, 8.6)
    c.grid(link[0], (-3.5, 3.5), ((1, 1.2, 2.2),), kind="round")
    c.battlement(24, 38, -0.3, 6.3, 8.6, sides="fb")
    # The long copper-roofed lodging on the lake side.
    with c.placed(31, 0, 23.5, 49):
        front, back, _r, _l = c.block(-17, 17, -6, 6, -22, 7.8)
        c.grid(front, spread(-15.5, 15.5, 8), ((-6, 0.9, 1.5), (0.4, 1.3, 2.3), (4.4, 1.2, 1.9)), bars=True)
        c.grid(back, spread(-15.5, 15.5, 8), ((0.4, 1.3, 2.3), (4.4, 1.2, 1.9)), bars=True)
        c.course(-17, 17, -6, 6, 7.3, 0.5, 0.25)
        c.roof(-17, 17, -6, 6, 7.8, 15.4, hips=(None, 5), material=SHIKKUI, color=COPPER)
        for x in spread(-15, 12, 5):
            c.dormer(x, 8.2, 5.4, SOUTH, 1.5, 1.8, 2.6, 1.3, roof=SHIKKUI, tint=COPPER)
            c.dormer(x, 8.2, -5.4, NORTH, 1.5, 1.8, 2.6, 1.3, roof=SHIKKUI, tint=COPPER)
        for x in (-9, 6):
            c.stack(x, 1.6, 12, 18.6, 1.5, 1, TRIM, True)
        faces = c.block(-22.5, -11.5, -7.5, 5.5, -20, 9.4)
        c.grid(faces[0], (-2.6, 2.6), ((0.4, 1.3, 2.3), (4.9, 1.3, 2.2)), bars=True)
        c.grid(faces[1], (-2.6, 2.6), ((0.4, 1.3, 2.3), (4.9, 1.3, 2.2)), bars=True)
        c.grid(faces[3], (-3, 3), ((0.4, 1.3, 2.3), (4.9, 1.3, 2.2)), bars=True)
        c.roof(-22.5, -11.5, -7.5, 5.5, 9.4, 17.6, "z", (5.4, 5.4), material=SHIKKUI, color=COPPER)


def _chapel(c):
    with c.placed(20, 0, 50, -46):
        front, back, right, left = c.gabled(-8.5, 8.5, -5.4, 5.4, -24, 5.4, 12.8)
        c.roof(-8.5, 8.5, -5.4, 5.4, 5.4, 12.8, hips=(0, 3.6), color=(1.2, 1.2, 1.25))
        for face in (front, back):
            for s in (-5, 0, 5):
                c.light(face, s, -3.2, 1.6, 5.6, "pointed", lights=2)
            for s in (-7.6, -2.5, 2.5, 7.6):
                c.buttress(face, s, -24, 3.4, 0.9, 2.0, 0.4)
        c.light(right, 0, -3.6, 3.0, 6.4, "pointed", lights=3)
        c.light(left, 0, -3, 1.8, 5, "pointed", lights=2)
        c.course(-8.5, 8.5, -5.4, 5.4, 4.9, 0.5, 0.25)
        at = c.drum(9, 0, 4.6, -24, -5.4, ROUGH)
        c.gallery(9, 0, 4.6, -5.4, 0.3, 0.9, color=ROUGH, corbels=False)
        c.lantern(0, 0, 0.75, 12.4, 16, 6)
        c.cone(0, 0, 0.8, 16, 24.5, color=(1.0, 1.0, 1.05), finial=1.6, flare=0.15)
        for a in (0, 45, -45):
            c.light(at(a), 0, -12, 0.8, 1.6)
    faces = c.block(2.5, 13, 41, 51, -22, 1.2)
    c.grid(faces[0], (-2.4, 2.4), ((-8, 0.9, 1.5), (-3, 1.2, 2.2)))
    c.roof(2.5, 13, 41, 51, 1.2, 5, hips=(3, None), material=SHIKKUI, color=COPPER)


def _west(c):
    """The Golden Hall under its glazed roof, the south-western rondel and the outer lodgings."""
    with c.placed(-13, 0, 30.5, 31):
        front, back, right, left = c.gabled(-13, 13, -6.4, 6.4, -20, 7.6, 18.6)
        c.banded_roof(-13, 13, -6.4, 6.4, 7.6, 18.6, GLAZE)
        c.grid(front, spread(-11.5, 11.5, 6), ((-6, 0.9, 1.5), (-0.6, 1.3, 2.2), (3.4, 1.5, 3.0)), bars=True)
        c.grid(back, spread(-11.5, 11.5, 5), ((1.0, 1.4, 2.6), (4.6, 1.2, 1.9)), bars=True)
        for face in (right, left):
            c.grid(face, (-3, 3), ((-0.6, 1.3, 2.2), (3.4, 1.5, 3.0)), bars=True)
            c.light(face, 0, 9.4, 1.4, 2.8, "pointed", lights=2)
        c.course(-13, 13, -6.4, 6.4, 7.1, 0.5, 0.25)
        c.spirelet(13, 6.4, 1.2, 3, 9.6, 15, corbel=2, roof=SHIKKUI, tint=COPPER, windows=((45, 5.4),))
    with c.placed(-28.5, 0, 34.5, -51):
        front, back, _r, _l = c.block(-12, 12, -3.4, 3.4, -22, 1.6)
        c.grid(front, spread(-10.5, 10.5, 7), ((-10, 0.8, 1.3), (-5, 1.1, 1.9)))
        c.grid(front, spread(-11, 11, 8), ((-1.8, 1.6, 2.6),), kind="round", back=SHADOW)
        c.roof(-12, 12, -3.4, 3.4, 1.6, 4.4, hips=(None, None), material=SHIKKUI, color=COPPER)
    faces = c.block(-25, -16.5, 41.5, 50, -22, 2.6)
    for face in faces:
        c.grid(face, (-1.8, 1.8), ((-10, 0.8, 1.3), (-4.4, 1.1, 1.9)))
        c.corbel_table(face, -4.2, 4.2, 2.6, 0.5)
    c.battlement(-25.4, -16.1, 41.1, 50.4, 2.6)
    # The rondel, half its head still a gun platform, half under a dark bell roof.
    x, z = -36, 18.5
    at = c.drum(x, z, 7, -21, 9, foot=0.8)
    for a in (90, 130, 170, 210, 250):
        for y in (-10, -3, 3):
            c.light(at(a), 0, y, 1.0, 1.8)
    c.gallery(x, z, 7, 9, 0.8, 1.1)
    at = c.drum(x + 0.5, z, 5.2, 8.8, 12.6, plan=False)
    for a in (90, 135, 180, 225):
        c.light(at(a), 0, 10, 0.9, 1.6)
    c.loose(SLATES).tube(x + 0.5, z, [(12.5, 6.1), (14.2, 5.0), (16.6, 2.6), (19, 0.1)], c.pick(24, 16, 8), (1.1, 1.2, 1.0))
    c.finial(x + 0.5, z, 18.8, 2)
    with c.placed(-29.5, 0, -9.5, 80):
        front, back, _r, _l = c.block(-20, 20, -3.8, 3.8, -20, 0.6)
        c.grid(back, spread(-18, 18, 8), ((-10, 0.8, 1.2), (-4.4, 1.1, 1.8)))
        c.grid(front, spread(-16, 16, 6), ((-3, 1.2, 2.0),))
        c.corbel_table(back, -20, 20, 0.6, 0.4)
        c.battlement(-20, 20, -4.2, 4.0, 0.6, sides="fb")
        c.loose(LIMESTONE).box(-19.6, 19.6, 0.5, 0.75, -3.4, 3.4, shaded(STONE, 0.6))


def bojnice(lod):
    c = Castle(lod, STONE, TRIM)
    # The gate on the north is its front; the origin stands in the inner castle, 3 m east and 5 m south of the point.
    with c.placed(0, 0, 0, 180), c.placed(-3, 0, -5):
        _palace(c)
        _north(c)
        _east(c)
        _chapel(c)
        _west(c)
    return c
