"""Hohenzollern, rebuilt from 1850 to 1867 for Frederick William IV of Prussia as a monument to his family, never lived in:
a Gothic Revival palace round a narrow court on an isolated hill.

Laid out in its own axis: x along the court from the towers in the west to its open end in the east, y = 0 at the court.
The bastions round the hilltop are the map's own walls and ground, so they are not part of the model.

Sources: photographs from the air (south-west and south-east) and of the Protestant chapel, the hilltop seen from above,
and the traced ranges and heights in src/city-editor/data/references/castles/hohenzollern.json. The ornament and the
number of windows are interpretive.
"""

import math

from model import LIMESTONE, SHIKKUI
from show_kit import NORTH, SHADOW, Castle, shaded, spread

STONE = (0.82, 0.63, 0.39)
TRIM = (0.95, 0.82, 0.6)
PALE = (0.8, 0.76, 0.68)
ROOF = (0.9, 1.0, 1.18)
RED = (0.72, 0.3, 0.2)


def _tower(c, x, z, radius, base, top, tip, sides=None, lights=(), gallery=0.6, tint=ROOF):
    """A tower with a corbelled walk and a tall spire rising from behind its merlons."""
    at = c.drum(x, z, radius, base, top, sides=sides, foot=0.5)
    for y in lights:
        for a in (0, 90, 180, 270):
            c.light(at(a + (22 if int(y) % 2 else 0)), 0, y, 0.7, 2.0, "pointed")
    for y in (top * 0.36, top * 0.7):
        c.ring(x, z, radius, y, sides=sides)
    c.gallery(x, z, radius, top, gallery, sides=sides)
    c.drum(x, z, radius - 0.35, top - 0.2, top + 2.0, plan=False, sides=sides)
    c.cone(x, z, radius - 0.35, top + 2.0, tip, color=tint, sides=sides, finial=2.2)


def _south_range(c):
    front, back, _right, left = c.gabled(-41, 0, 9.5, 19.5, -14, 15.5, 23)
    c.roof(-41, 0, 9.5, 19.5, 15.5, 23, over=0, hips=(None, 0), color=ROOF)
    for y in (0.2, 9.8):
        c.course(-41, 0, 9.5, 19.5, y)
    c.grid(front, spread(-15.5, 3.5, 7), ((-5, 1.0, 1.8), (1.2, 1.5, 2.6, {"lights": 2}), (5.6, 1.5, 2.8, {"lights": 2}), (10.8, 1.5, 2.7, {"lights": 2})), kind="pointed")
    c.grid(front, spread(10.5, 19.5, 3), ((-5, 1.0, 1.8), (1.2, 1.5, 2.6, {"lights": 2}), (5.6, 1.5, 2.8, {"lights": 2}), (10.8, 1.5, 2.7, {"lights": 2})), kind="pointed")
    c.grid(back, spread(-18, 17, 9), ((1.0, 1.4, 2.4), (5.6, 1.5, 2.7, {"lights": 2}), (10.8, 1.4, 2.6, {"lights": 2})), kind="pointed")
    c.battlement(-41.2, 0.2, 9.3, 19.7, 15.5, breast=0.5, merlon=0.7, sides="fb")
    for x in (-34, -22):
        gable = c.gabled(x - 3.4, x + 3.4, 14, 20.2, -14, 17, 24, "z")
        c.roof(x - 3.4, x + 3.4, 14, 20.2, 17, 24, "z", (None, 0), color=ROOF)
        c.light(gable[0], 0, 1.2, 2.6, 2.8, "pointed", lights=3)
        c.light(gable[0], 0, 5.6, 2.6, 3.0, "pointed", lights=3)
        c.light(gable[0], 0, 10.8, 2.6, 3.0, "pointed", lights=3)
        c.light(gable[0], 0, 17.2, 1.2, 2.4, "pointed")
        with c.placed(x, 0, 20.2, -90):
            c.stepped_gable(0, -3.4, 3.4, 17, 24, 1, 5, 0.5, 0.7)
        for s in (-3.4, 3.4):
            c.pinnacle(x + s, 20.1, 17.5, 21.5, 0.6)
    # The painted bay: a many-sided oriel under a green-gold cap.
    x, z = -8.6, 20.2
    at = c.drum(x, z, 2.7, -14, 17.6, sides=8, foot=0.4)
    for y in (1.4, 6, 11):
        for a in (45, 90, 135):
            c.light(at(a), 0, y, 1.2, 3.0, "pointed")
    for y in (4.9, 9.8):
        c.ring(x, z, 2.7, y, 0.5, 0.18, RED if y > 9 else None, sides=8)
    c.ring(x, z, 2.7, 15.2, 1.6, 0.12, RED, sides=8)
    c.ring(x, z, 2.7, 17.2, 0.4, 0.35, sides=8)
    c.cone(x, z, 2.7, 17.6, 23, SHIKKUI, (0.27, 0.45, 0.39), sides=8)
    for x in spread(-40, -1, 6):
        c.dormer(x, 16.6, 10.8, NORTH, 1.4, 1.7, 2.4, 1.3, color=TRIM, tint=ROOF, kind="pointed")
    for x, z in ((-28, 14), (-15, 16), (-3, 13.5)):
        c.stack(x, z, 18, 26, 1.7, 0.9, TRIM, True)
    # St Michael's chapel, the one part older than the rebuilding: paler stone, a steep roof, an apse to the east.
    front, back, right, _left = c.gabled(-0.5, 14, 10.4, 18.8, -14, 9.4, 17.5, color=PALE)
    c.roof(0, 14, 10.4, 18.8, 9.4, 17.5, hips=(None, None), color=shaded(ROOF, 1.15))
    c.grid(front, spread(-6.4, 6.6, 4), ((0.8, 1.5, 6.2, {"lights": 2}),), kind="pointed")
    c.grid(back, spread(-6.2, 6.2, 4), ((0.8, 1.5, 6.2, {"lights": 2}),), kind="pointed")
    for face in (front, back):
        for s in spread(-8, 8, 5):
            c.buttress(face, s, -14 if face is front else -2, 7.6, 0.8, 1.7, 0.35, PALE)
    ring = [(14, 10.4), (17.6, 12.0), (17.6, 17.2), (14, 18.8)]
    apse = c.prism(ring, -14, 9.4, PALE)
    for face in apse[:3]:
        c.light(face, 0, 1.2, 1.2, 5.8, "pointed", lights=2)
    c.loose("roof-slate").hull([(x, 9.4, z) for x, z in ((13.8, 10.0), (18.1, 11.8), (18.1, 17.4), (13.8, 19.2))],
                               [(13.8, 17.6, 14.5), (14.2, 17.6, 14.5), (14.2, 17.6, 14.7), (13.8, 17.6, 14.7)], shaded(ROOF, 1.15))


def _north_range(c):
    """The Counts' Hall behind its row of tall windows, and the Protestant chapel at its east end."""
    front, back, right, _left = c.gabled(-30, 24, -15.6, -4.4, -13, 14, 24.5)
    c.roof(-30, 24, -15.6, -4.4, 14, 24.5, over=0, hips=(None, 0), color=ROOF)
    for y in (4.6, 13.4):
        c.course(-30, 24, -15.6, -4.4, y)
    bays = spread(-25, 25, 9)
    c.grid(front, bays, ((0.6, 1.8, 3.2, {"lights": 2}), (5.6, 2.2, 6.4, {"lights": 2})), kind="pointed")
    c.grid(back, bays, ((-6, 1.0, 1.8), (0.2, 1.4, 2.6), (5.6, 2.2, 6.2, {"lights": 2})), kind="pointed")
    for s in spread(-27.8, 27.8, 10):
        c.buttress(back, s, -13, 11.5, 0.9, 1.9, 0.4)
        c.buttress(front, s, -1, 12, 0.8, 1.2, 0.35)
        if c.lod == 0:
            for face in (front, back):
                x, _y, z = face.at(s, 0, 0.25)
                c.pinnacle(x, z, 12, 17.2, 0.55)
    c.battlement(-30, 24.2, -15.8, -4.2, 14, breast=0.5, merlon=0.7, sides="fb")
    # Cross gables over the court, stepped, as seen from the terrace.
    for x in (-18, 6):
        gable = c.gabled(x - 4, x + 4, -10, -3.4, -1, 15, 23, "z")
        c.roof(x - 4, x + 4, -10, -3.4, 15, 23, "z", (None, 0), color=ROOF)
        c.portal(gable[0], 0, 0.2, 2.6, 4.2, "pointed")
        c.light(gable[0], 0, 5.8, 3.8, 6.6, "pointed", lights=3)
        c.light(gable[0], 0, 15.4, 1.6, 3.0, "pointed", lights=2)
        with c.placed(x, 0, -3.4, -90):
            c.stepped_gable(0, -4, 4, 15, 23, 1, 6, 0.5, 0.7)
    for x in spread(-28, 22, 8):
        c.dormer(x, 16.4, -14.4, NORTH, 1.5, 1.8, 2.6, 1.4, color=TRIM, tint=ROOF, kind="pointed")
    for x in (-24, -6, 0, 17):
        c.stack(x, -10 + (1.5 if x % 4 else -1.5), 21, 28.5, 1.7, 0.9, TRIM, True)
    # The stair of the Counts' Hall, a slender spire in the middle of the ridge.
    c.spirelet(-6, -4.2, 1.5, 1, 19, 28, corbel=1.5, tint=ROOF, windows=((90, 5), (90, 12)), sides=8)
    # The chapel: three gabled bays, tall traceried windows and a five-sided apse crowned with gables.
    front, back, right, _left = c.gabled(23, 35, -14.6, -5.4, -14, 11.5, 19)
    c.roof(23, 35, -14.6, -5.4, 11.5, 19, hips=(None, None), color=ROOF)
    for face in (front, back):
        for s in (-3.8, 0, 3.8):
            c.light(face, s, 2.4, 1.7, 7.4, "pointed", lights=2)
        for s in (-5.8, -1.9, 1.9, 5.8):
            c.buttress(face, s, -14 if face is back else -8, 9.4, 0.8, 1.9, 0.4)
            x, _y, z = face.at(s, 0, 0.25)
            c.pinnacle(x, z, 9.4, 15.2, 0.6)
    ring = [(35, -14.6), (39, -13.2), (41, -10), (39, -6.8), (35, -5.4)]
    apse = c.prism(ring, -14, 11.5)
    for face in apse[:4]:
        c.light(face, 0, 2.4, 1.6, 7.4, "pointed", lights=2)
        with face.local():
            width = 2.05 if face in apse[1:3] else 2.1
            solid = c.loose(LIMESTONE)
            solid.hull([face.at(-width, 11, -0.4), face.at(width, 11, -0.4), face.at(0, 15.4, -0.4)],
                       [face.at(-width, 11, 0.06), face.at(width, 11, 0.06), face.at(0, 15.4, 0.06)], TRIM)
    for x, z in ring:
        c.pinnacle(x + 0.2, z, 9.8, 16.4, 0.7)
    c.loose("roof-slate").hull([(x, 11.5, z) for x, z in ((34.8, -14.8), (39.2, -13.4), (41.3, -10), (39.2, -6.6), (34.8, -5.2))],
                               [(34.8, 19.2, -10.1), (35.0, 19.2, -10.1), (35.2, 19.2, -10), (35.0, 19.2, -9.9), (34.8, 19.2, -9.9)], ROOF)
    # Its openwork flèche.
    x, z = 24.4, -10
    at = c.drum(x, z, 0.95, 17.5, 23.5, TRIM, plan=False, sides=8)
    for a in range(0, 360, 90):
        c.light(at(a), 0, 20.4, 0.5, 2.4, "pointed", back=SHADOW, sill=False)
        c.pinnacle(x + 1.1 * math.cos(math.radians(a)), z + 1.1 * math.sin(math.radians(a)), 21.5, 25.4, 0.35)
    c.cone(x, z, 0.95, 23.5, 32, LIMESTONE, TRIM, sides=8, flare=0.1, finial=1.6)


def _west(c):
    """The range across the head of the court, the northern wing and the four great towers."""
    front, back, right, left = c.gabled(-42, -31, -14, 14, -14, 16, 24.5, "z")
    c.roof(-42, -31, -14, 14, 16, 24.5, "z", (None, None), color=ROOF, over=0)
    c.grid(left, spread(-10, 11, 5), ((-5, 1.0, 1.8), (1.2, 1.5, 2.6, {"lights": 2}), (5.6, 1.6, 3, {"lights": 2}), (11, 1.5, 2.8, {"lights": 2})), kind="pointed")
    c.grid(right, (-1.5, 3, 7.5), ((1.0, 1.4, 2.6), (5.8, 1.5, 2.8, {"lights": 2}), (11, 1.4, 2.6, {"lights": 2})), kind="pointed")
    c.battlement(-42.2, -30.8, -14, 14, 16, breast=0.5, merlon=0.7, sides="rl")
    front, back, _r, _l = c.gabled(-27, -9, -25.5, -15, -14, 13, 21)
    c.roof(-27, -9, -25.5, -15, 13, 21, color=ROOF, over=0)
    c.grid(back, spread(-8, 6, 4), ((-5, 1.0, 1.8), (0.6, 1.5, 2.8, {"lights": 2}), (6.4, 1.6, 4.2, {"lights": 2})), kind="pointed")
    c.battlement(-27.2, -8.8, -25.7, -14.8, 13, breast=0.5, merlon=0.7, sides="b")
    _tower(c, -42.5, 20, 5, -16, 24.5, 39, lights=(-6, 1, 6, 11, 18), gallery=0.7)
    _tower(c, -41.5, -11, 3.4, -16, 36, 51, 8, lights=(-4, 3, 10, 17, 24, 30), gallery=0.6)
    _tower(c, -25.5, -25, 5, -16, 25.5, 40.5, lights=(-6, 1, 6, 12, 19), gallery=0.7)
    c.spirelet(-31.5, 8.8, 1.7, 2, 23, 33, corbel=2, tint=ROOF, windows=((-45, 5), (-45, 11), (-45, 17)), sides=8)
    # The keep-like stair block in the angle of the court, higher than the ranges.
    block = c.block(-37.5, -30.5, -9.5, -3.4, 0, 28)
    for face in block:
        c.light(face, 0, 23.4, 1.6, 2.8, "pointed", lights=2)
        c.corbel_table(face, -3.2, 3.2, 28, 0.4)
    c.battlement(-37.9, -30.1, -9.9, -3.0, 28)
    c.pyramid(-36.8, -31.2, -8.8, -4.1, 28.4, 35, color=ROOF)


def _court(c):
    """The court's floor with its stair to the Counts' Hall, and the watch tower at the open end of the terrace."""
    c.block(-32, 22, -5, 10, -10, 0.05, shaded(PALE, 0.8), plan=False)
    for k in range(c.pick(10, 5, 2)):
        n = c.pick(10, 5, 2)
        c.loose(LIMESTONE).box(-22 - 0.4 * (n - k), -14 + 0.4 * (n - k), 0, 1.8 * (k + 1) / n, -4, -4 + 0.35 * (n - k) + 0.6, PALE)
    faces = c.block(47, 55, -18, -10, -20, 17)
    for face in faces:
        c.grid(face, (0,), ((-8, 0.8, 1.8), (-2, 0.9, 2), (4, 1.0, 2.2), (11, 1.8, 3, {"lights": 2})), kind="pointed")
        c.corbel_table(face, -4, 4, 17, 0.6, 1.2)
    c.battlement(46.3, 55.7, -18.7, -9.3, 17)
    c.pyramid(48, 54, -17, -11, 17.4, 24, color=ROOF)
    for x in (47, 55):
        for z in (-18, -10):
            c.spirelet(x, z, 0.85, 15.5, 19.6, 24, corbel=1.5, tint=ROOF)


def hohenzollern(lod):
    c = Castle(lod, STONE, TRIM)
    # The open, eastern end of the court is its front (+z).
    with c.placed(0, 0, 0, -90):
        _south_range(c)
        _north_range(c)
        _west(c)
        _court(c)
    return c
