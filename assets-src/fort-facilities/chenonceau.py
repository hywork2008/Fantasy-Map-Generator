"""Chenonceau: the country house a royal financier built on the piers of a mill from 1513, and the gallery Catherine de'
Medici laid over the river behind it in 1576.

y = 0 is the river's surface. The entrance front looks to +z, towards the forecourt with the old keep (the Tour des
Marques); the gallery runs out behind (-z), and the river flows across, along x.

Sources: photographs from the air on both sides and from the garden of Diane de Poitiers, and the traced house, gallery
and tower with their heights in src/city-editor/data/references/castles/chenonceau.json. Pier spacing and carving are
interpretive.
"""

from model import LIMESTONE
from show_kit import EAST, NORTH, SHADOW, SOUTH, WEST, Castle, shaded, spread

STONE = (0.94, 0.91, 0.82)
TRIM = (1.0, 0.97, 0.89)
WET = (0.7, 0.68, 0.6)
ROOF = (0.85, 0.92, 1.05)
FLOOR, EAVE = 5.2, 16.4


def _house(c):
    # The mill's two piers, with the passage for the water between them.
    base = c.block(-11.4, 11.4, -11.4, 11.4, -8, FLOOR, WET, plan=False)
    for face in base[2:]:
        face.cut(face.arched(0, -9, 6.4, 12.8, False, c.pick(6, 3, 2)), 11.6, SHADOW)
    for face in base[:2]:
        c.grid(face, (-7.5, 7.5), ((2.2, 0.9, 1.3),))
    front, back, right, left = c.block(-11, 11, -11, 11, FLOOR, EAVE)
    for y in (FLOOR - 0.15, FLOOR + 5.6, EAVE - 0.5):
        c.course(-11, 11, -11, 11, y, 0.45, 0.22)
    rows = ((FLOOR + 1.2, 1.8, 3.4), (FLOOR + 6.9, 1.8, 3.2))
    c.grid(front, (-7.2, 7.2), rows, bars=True)
    c.grid(front, (-1.9, 1.9), (rows[1],), bars=True)
    c.portal(front, 0, FLOOR, 2.4, 4.4)
    for s in (-4.6, 4.6):
        c.pilaster(front, s, FLOOR, EAVE, 0.6, 0.3)
    front.box(LIMESTONE, -4.4, 4.4, FLOOR + 5.7, FLOOR + 6.0, -0.05, 1.3, TRIM)
    front.box(LIMESTONE, -4.4, 4.4, FLOOR + 6.0, FLOOR + 6.9, 1.1, 1.3, TRIM)
    c.corbel_table(front, -4.2, 4.2, FLOOR + 5.7, 1.1, 0.9, 1.4)
    c.grid(right, (-7, -2.4, 2.4, 7), rows, bars=True)
    c.grid(left, (0,), rows, bars=True)
    c.grid(back, (-8, 8), rows, bars=True)
    c.battlement(-11.2, 11.2, -11.2, 11.2, EAVE, breast=0.8, merlon=0, thickness=0.25, pitch=60, color=TRIM)
    c.roof(-10.6, 10.6, -10.6, 10.6, EAVE, 28, hips=(6.5, 6.5), color=ROOF, over=0)
    for look, places in ((SOUTH, (-6.4, 0, 6.4)), (NORTH, (-6.4, 6.4)), (EAST, (-5.6, 0, 5.6)), (WEST, (0,))):
        with c.placed(0, 0, 0, look):
            for x in places:
                c.dormer(x, EAVE + 0.1, 10.9, SOUTH, 2.4, 4.2, 4.2, 2.6, ornate=True, tint=ROOF, kind="flat")
    for x, z in ((-7.5, -5), (7.5, -5), (7.4, 5.4), (-3, 1)):
        c.stack(x, z, EAVE + 3, 30.4 if abs(x) > 5 else 31.5, 2.4, 1.2, TRIM, True)
    # Corbelled turrets on the corners.
    for x in (-11, 11):
        for z in (-11, 11):
            a = (0 if x > 0 else 180)
            c.spirelet(x, z, 1.75, FLOOR + 3.4, EAVE + 1.4, 24.6, corbel=2.8, tint=ROOF,
                       windows=((a, FLOOR + 7.4), (90 if z > 0 else -90, FLOOR + 7.4)))
    # The chapel and the library stand out on the upstream side, each on a pier of its own.
    for z0, z1, chapel in ((2.2, 9.4, True), (-9.6, -3.4, False)):
        c.block(-16.2, -11, z0, z1, -8, FLOOR, WET, plan=False)
        front, back, _r, left = c.block(-15.6, -10.8, z0, z1, FLOOR, 13.4)
        c.course(-15.6, -10.8, z0, z1, FLOOR - 0.15, 0.45, 0.2)
        c.course(-15.6, -10.8, z0, z1, 12.9, 0.5, 0.25)
        kind = "pointed" if chapel else "flat"
        for face in (front, back):
            c.light(face, 0, FLOOR + 1.6, 1.6, 4.8 if chapel else 3.2, kind, lights=2 if chapel else 1)
        if chapel:
            z = (z0 + z1) / 2
            ring = [(-15.6, z0), (-15.6, z1), (-18.2, z + 1.8), (-18.2, z - 1.8)]
            c.prism([(x, zz) for x, zz in ring], -8, FLOOR, WET, plan=False)
            for face in c.prism(ring, FLOOR, 13.4)[1:]:
                c.light(face, 0, FLOOR + 1.6, 1.4, 4.8, kind, lights=2)
            c.loose("roof-slate").hull([(-10.8, 13.4, z0 - 0.2), (-10.8, 13.4, z1 + 0.2), (-15.7, 13.4, z1 + 0.2), (-18.5, 13.4, z + 1.9), (-18.5, 13.4, z - 1.9), (-15.7, 13.4, z0 - 0.2)],
                                       [(-10.8, 20, z - 0.1), (-10.8, 20, z + 0.1), (-15, 20, z + 0.1), (-15.2, 20, z + 0.05), (-15.2, 20, z - 0.05), (-15, 20, z - 0.1)], ROOF)
            for x, zz in ring:
                c.buttress(c.face(None, x, zz, -1, 1 if zz > z else -1), 0, FLOOR - 2, 12, 0.7, 1.0, 0.3)
                c.pinnacle(x - 0.3, zz, 12, 16, 0.5)
            c.finial(-15.2, z, 19.8, 2)
        else:
            c.light(left, 0, FLOOR + 1.6, 2.2, 3.2, bars=True)
            c.roof(-15.6, -10.8, z0, z1, 13.4, 18, hips=(3, None), color=ROOF)


def _gallery(c):
    """Five arches over the river under two storeys and an attic."""
    z0, z1, half = -73, -10.9, 4.1
    piers = [-13.2 - 11.6 * k for k in range(6)]
    under = c.block(-half - 0.3, half + 0.3, z0, z1, -8, FLOOR, WET, plan=False)
    middle = (z0 + z1) / 2
    for a, b in zip(piers, piers[1:]):
        # Cut clean through from the downstream side: `s` runs against z there.
        under[2].cut(under[2].arched(middle - (a + b) / 2, -9, 8.4, 13, False, c.pick(7, 4, 2)), 9.2, WET)
    front, back, right, left = c.block(-half, half, z0, z1, FLOOR, 15.4)
    for y in (FLOOR - 0.15, FLOOR + 4.9, 14.9):
        c.course(-half, half, z0, z1, y, 0.45, 0.22)
    for face, sign in ((right, -1), (left, 1)):
        bays = [sign * (z - middle) for a, b in zip(piers, piers[1:]) for z in (a - 3.4, (a + b) / 2, b + 3.4)]
        c.grid(face, bays, ((FLOOR + 1.1, 1.5, 3.0), (FLOOR + 5.8, 1.5, 2.8)), bars=True)
        for s in bays:
            c.light(face, s, 13.5, 0.8, 0.8, "round", sill=False)
    c.roof(-half, half, z0, z1, 15.4, 20.8, "z", (0, None), color=ROOF)
    for k in range(9):
        z = -16 - 6.4 * k
        for look, x in ((EAST, half + 0.02), (WEST, -half - 0.02)):
            c.dormer(x, 15.4, z, look, 1.8, 1.9, 2.8, 1.1, tint=ROOF, kind="round")
    # Cutwaters below, and round bays on the piers above them.
    for z in piers[:6]:
        for sign in (-1, 1):
            tip = sign * (half + 3.4)
            c.loose(LIMESTONE).hull([(sign * half, -8, z - 1.7), (sign * half, -8, z + 1.7), (tip, -8, z)],
                                    [(sign * half, 3.4, z - 1.7), (sign * half, 3.4, z + 1.7), (tip - sign * 1.2, 2.2, z)], WET)
            at = c.drum(sign * (half + 0.15), z, 1.75, 2.6, FLOOR + 4.9, plan=False)
            c.light(at(0 if sign > 0 else 180), 0, FLOOR + 1.1, 1.0, 2.8)
            c.loose("roof-slate").tube(sign * (half + 0.15), z, [(FLOOR + 4.9, 2.0), (FLOOR + 6.4, 0.3)], c.pick(16, 10, 6), ROOF)
    gable = c.gabled(-half, half, z0 - 0.6, z0 + 0.4, FLOOR, 15.4, 21.6, "z", plan=False)
    c.portal(gable[1], 0, FLOOR, 2.2, 4)
    c.light(gable[1], 0, FLOOR + 5.8, 1.8, 2.8, bars=True)
    for sign in (-1, 1):
        c.stack(sign * 2.6, z0 + 0.9, 15, 23.5, 1.6, 1.1, TRIM, True)


def _approach(c):
    """The bridge from the forecourt, and the keep left standing from the older castle."""
    n = c.pick(14, 6, 3)
    deck = c.block(-2.2, 2.2, 10.8, 27, -8, FLOOR - 0.1, STONE, plan=False)
    for face in deck[2:]:
        face.cut(face.arched(0.2, -9, 7.4, 12.6, False, c.pick(5, 3, 2)), 4.8, WET)
    for sign in (-1, 1):
        c.loose(LIMESTONE).box(sign * 2.2 - 0.18, sign * 2.2 + 0.18, FLOOR - 0.2, FLOOR + 0.9, 11, 27, TRIM)
    for k in range(n):
        c.loose(LIMESTONE).box(-2.2, 2.2, -8, FLOOR - 0.1 - (FLOOR - 0.8) * (k + 1) / n, 27 + 7 * k / n, 27 + 7 * (k + 1) / n, STONE)
    x, z = 13.6, 44
    at = c.drum(x, z, 5.1, -5, 15.8, foot=0.7)
    for a, y in ((-90, 2.5), (-90, 7.5), (-90, 12), (0, 7.5), (0, 12), (180, 7.5), (180, 12), (90, 12)):
        c.light(at(a), 0, y, 1.3, 2.4, bars=True)
    c.portal(at(180), 0, 0.6, 1.5, 3)
    c.gallery(x, z, 5.1, 15.8, 0.7, 1.5, merlons=False)
    c.cone(x, z, 5.3, 17.2, 26, color=ROOF, finial=2)
    for a in (-90, 0, 180):
        with c.placed(x, 0, z, 90 - a if a != 180 else -90):
            c.dormer(0, 16.6, 5.1, SOUTH, 1.8, 2.4, 3, 1.5, ornate=True, tint=ROOF, kind="flat")
    at = c.drum(x - 4.2, z + 3.8, 1.8, -4, 18.6)
    for y in (3, 8, 13):
        c.light(at(135), 0, y, 0.6, 1.5)
    c.cone(x - 4.2, z + 3.8, 1.8, 18.6, 24.6, color=ROOF)
    c.stack(x + 2.8, z + 2.6, 18, 25.5, 1.8, 1.0, shaded(TRIM, 0.95), True)


def chenonceau(lod):
    c = Castle(lod, STONE, TRIM)
    _house(c)
    _gallery(c)
    _approach(c)
    return c
