"""Chambord, begun in 1519 as a hunting lodge for Francis I: a French Renaissance palace in the plan of a fortress, with a
town of dormers, stacks and lanterns on its roofs.

The square keep stands on the north-western side of a walled court; the entrance is in the low south-eastern range
(+z). y = 0 is the court, and the walls to the north-west go down into the moat.

Sources: du Cerceau's plan of 1576 and Felibien's plan of the keep, photographs from the air on all sides and of the roof
terrace, and the traced keep, towers and ranges with their heights in
src/city-editor/data/references/castles/chambord.json. The carving is reduced to its masses.
"""

import math

from model import LIMESTONE
from show_kit import EAST, NORTH, SHADOW, SOUTH, WEST, Castle, shaded, spread

STONE = (0.9, 0.87, 0.79)
TRIM = (0.98, 0.95, 0.87)
ROOF = (0.95, 1.02, 1.14)
LEAD = (0.62, 0.68, 0.74)

FLOORS = (7.4, 15.2)


def _orders(c, face, half, base, top, count, floors=FLOORS, skip=()):
    """A front in bays: pilasters from ground to cornice and a window in each bay on each floor."""
    step = 2 * half / count
    for k in range(count + 1):
        if k not in skip:
            c.pilaster(face, -half + step * k, max(base, 0), top, 0.55, 0.16)
    places = [-half + step * (k + 0.5) for k in range(count) if k not in skip and k + 1 not in skip]
    for low, high in zip((0, *floors), (*floors, top)):
        c.grid(face, places, ((low + 1.3, min(1.7, step * 0.5), min(3.6, high - low - 2.9)),), bars=True)


def _round(c, x, z, radius, base, top, floors, away):
    """A round tower in the same order; `away` lists the angles that face other walls."""
    at = c.drum(x, z, radius, base, top, sides=c.pick(24, 24, 8), foot=0.5 if base < -2 else 0)
    for level in floors:
        c.ring(x, z, radius, level - 0.25, 0.5, 0.18, sides=c.pick(24, 16, 8))
    c.ring(x, z, radius, top - 0.5, 0.5, 0.35, sides=c.pick(24, 16, 8))
    for a in range(0, 360, 30):
        if any(abs((a - b + 180) % 360 - 180) < 44 for b in away):
            continue
        for low, high in zip((0, *floors), (*floors, top)):
            if high - low > 3:
                c.light(at(a), 0, low + 1.3, 1.45, min(3.5, high - low - 2.8), bars=True)
        c.pilaster(at(a + 15), 0, 0, top, 0.5, 0.14)


def _crown(c, x, z, radius, eave, shoulder, tip, turn, stacks=True):
    """A tower's roof: an attic with dormers, a truncated cone, a lantern and a dome."""
    c.drum(x, z, radius * 0.86, eave - 0.1, eave + 2.2, plan=False)
    n = c.pick(24, 16, 8)
    c.loose("roof-slate").tube(x, z, [(eave + 2.1, radius * 0.92), (eave + 2.9, radius * 0.84), (shoulder, radius * 0.2)], n, ROOF)
    if c.lod < 2:
        c.gallery(x, z, radius - 0.35, eave, 0.35, 0.9, merlons=False, corbels=False, color=TRIM, sides=c.pick(24, 16))
    for k in range(4):
        a = turn + 90 * k
        px, pz = x + radius * 0.88 * math.cos(math.radians(a)), z + radius * 0.88 * math.sin(math.radians(a))
        c.dormer(px, eave + 0.1, pz, 90 - a, 2.3, 4.3, 3.6, 2.0, ornate=True, tint=ROOF, kind="flat")
        if stacks and k % 2 == 0:
            b = math.radians(a + 45)
            c.stack(x + radius * 0.6 * math.cos(b), z + radius * 0.6 * math.sin(b), eave + 1, shoulder + 1.6, 2.1, 1.2, TRIM, True)
    c.lantern(x, z, radius * 0.18, shoulder - 0.4, shoulder + 3.6, 6)
    c.dome(x, z, radius * 0.18, shoulder + 3.6, tip, color=(1.1, 1.25, 1.5), finial=2)


def _keep(c):
    top, half = 23.4, 22
    faces = c.block(-half, half, -half, half, -5, top)
    front, back, right, left = faces
    for face in faces:
        _orders(c, face, 13.2, -5 if face is back else 0, top, 7)
    for y in (*FLOORS, top - 0.6):
        c.course(-half, half, -half, half, y - 0.25, 0.5, 0.2)
    c.portal(front, 0, 0, 2.6, 4.6)
    c.portal(back, 0, 0, 2.6, 4.6)
    # The balustrade of the terrace.
    c.battlement(-half - 0.2, half + 0.2, -half - 0.2, half + 0.2, top, breast=1.0, merlon=0, thickness=0.3, pitch=60, color=TRIM)
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * 22.6, sz * 22.6
            inward = math.degrees(math.atan2(-sz, -sx))
            _round(c, x, z, 9.6, -6 if sz < 0 else -1.5, top, FLOORS, (inward,))
            _crown(c, x, z, 9.6, top, 38, 44.6, inward + 45)
            # The pavilions between the arms of the terrace: steep hipped roofs behind carved dormers.
            cx, cz = sx * 12, sz * 12
            c.block(cx - 7, cx + 7, cz - 7, cz + 7, top, top + 3.6, plan=False)
            c.roof(cx - 7, cx + 7, cz - 7, cz + 7, top + 3.6, 38.4, hips=(5.2, 5.2), color=ROOF)
            for look, dx, dz in ((SOUTH, 0, 7.1), (NORTH, 0, -7.1), (EAST, 7.1, 0), (WEST, -7.1, 0)):
                c.dormer(cx + dx, top + 0.1, cz + dz, look, 2.5, 5.0, 4.4, 2.4, ornate=True, tint=ROOF, kind="flat")
            for dx, dz in ((-4.6, 4.8), (4.6, -4.8), (4.8, 4.6)):
                c.stack(cx + dx, cz + dz, top + 2, 41 + dx * 0.15, 2.3, 1.3, TRIM, True)
            c.spirelet(sx * 5.2, sz * 5.2, 1.1, top + 0.5, top + 7.5, top + 11.5, corbel=0.6, tint=ROOF, windows=((45, top + 4),))
    _great_lantern(c, top)


def _great_lantern(c, top):
    """The lantern over the double stair: arches, flying buttresses, an upper stage, and the lily of France."""
    n = c.pick(16, 8, 8)
    c.drum(0, 0, 4.7, top - 0.5, top + 1.6, TRIM, plan=False)
    c.lantern(0, 0, 4.6, top + 1.6, top + 9.6, 8)
    for k in range(8 if c.lod < 2 else 0):
        a = 2 * math.pi * (k + 0.5) / 8
        x, z = 4.9 * math.cos(a), 4.9 * math.sin(a)
        c.pinnacle(x, z, top + 1, top + 13, 0.7)
        c.loose(LIMESTONE).beam((x, top + 11, z), (2.1 * math.cos(a), top + 14.6, 2.1 * math.sin(a)), 0.4, 0.8, TRIM, side=(0, 1, 0))
    c.loose(LIMESTONE).tube(0, 0, [(top + 9.6, 3.1), (top + 10.4, 2.7)], n, TRIM)
    c.lantern(0, 0, 2.4, top + 10.4, top + 16.6, 8)
    c.loose(LIMESTONE).tube(0, 0, [(top + 16.6, 2.6), (top + 18.4, 1.5)], n, TRIM)
    c.lantern(0, 0, 1.35, top + 18.4, top + 22, 6)
    c.dome(0, 0, 1.45, top + 22, top + 24, LIMESTONE, TRIM, finial=0)
    c.lantern(0, 0, 0.6, top + 23.8, top + 25.8, 4)
    c.dome(0, 0, 0.65, top + 25.8, top + 26.8, LIMESTONE, TRIM, finial=0)
    c.finial(0, 0, top + 26.6, 3.2)


def _wings(c):
    """The ranges to the corner towers, and the tall arms down either side of the court."""
    for sign in (-1, 1):
        x0, x1 = sorted((sign * 30, sign * 60))
        front, back, _r, _l = c.block(x0, x1, -27, -15, -6, 14.6)
        _orders(c, back, 14, -6, 14.6, 6, (7.4,), (0,) if sign > 0 else (6,))
        _orders(c, front, 14, 0, 14.6, 6, (7.4,))
        c.grid(back, spread(-13, 13, 6), ((-4.4, 2.2, 3.4),), kind="round", back=SHADOW, sill=False)
        for y in (7.15, 14.1):
            c.course(x0, x1, -27, -15, y, 0.5, 0.2)
        c.battlement(x0, x1, -27.2, -14.8, 14.6, breast=0.9, merlon=0, thickness=0.3, pitch=60, sides="fb", color=TRIM)
        c.roof(x0, x1, -25.4, -16.6, 14.6, 21.6, hips=(None, None), color=ROOF, over=0)
        for x in spread(x0 + 1, x1 - 1, 4):
            c.dormer(x, 14.7, -25.6, NORTH, 2.0, 3.0, 3.4, 1.7, ornate=True, tint=ROOF, kind="flat")
            c.dormer(x, 14.7, -16.4, SOUTH, 2.0, 3.0, 3.4, 1.7, ornate=True, tint=ROOF, kind="flat")
        c.stack(sign * 45, -21, 18, 26, 2.2, 1.2, TRIM, True)
        # The arm along the court: the king's lodging on one side, the chapel on the other.
        a0, a1 = sorted((sign * 62, sign * 74))
        eave = 16.4 if sign > 0 else 14.8
        front, back, right, left = c.block(a0, a1, -16, 16, -5, eave)
        for face in (right, left):
            _orders(c, face, 15, 0, eave, 6, (7.4,))
        _orders(c, front, 5, 0, eave, 2, (7.4,))
        for y in (7.15, eave - 0.5):
            c.course(a0, a1, -16, 16, y, 0.5, 0.2)
        c.roof(a0, a1, -16, 16, eave, eave + 11, "z", (None, 5), color=ROOF)
        for z in (-5, 3, 11):
            c.dormer(a1 + 0.05, eave, z, EAST, 2.1, 3.2, 3.4, 1.8, ornate=True, tint=ROOF, kind="flat")
            c.dormer(a0 - 0.05, eave, z, WEST, 2.1, 3.2, 3.4, 1.8, ornate=True, tint=ROOF, kind="flat")
        for z in (-1, 12):
            c.stack(sign * 68, z, eave + 8, eave + 15, 1.2, 2.2, TRIM, True)
        # The open stair in the corner of the court.
        sx, sz = sign * 59, -12.4
        at = c.drum(sx, sz, 3.5, -0.5, 17.6, TRIM, sides=c.pick(16, 12, 8))
        for a in range(0, 360, 45):
            if (math.cos(math.radians(a)) * sign) < 0.5 and math.sin(math.radians(a)) > -0.5:
                for y in (0.6, 5.2, 9.8, 14.0):
                    c.light(at(a), 0, y, 1.05, 3.0, "flat", back=SHADOW, sill=False)
        for y in (4.6, 9.2, 13.6, 17.3):
            c.ring(sx, sz, 3.5, y, 0.35, 0.2)
        c.dome(sx, sz, 3.5, 17.6, 21, color=(1.0, 1.1, 1.3))
        # Corner towers: high to the north-west, never finished above one storey to the south-east.
        x, z = sign * 68.5, -24
        _round(c, x, z, 10.4, -6, 16.8, (7.4,), (90, 180 if sign > 0 else 0))
        c.drum(x, z, 9.2, 16.6, 18, plan=False)
        c.loose("roof-slate").tube(x, z, [(17.6, 10.6), (19, 9.6), (32, 2.1)], c.pick(24, 16, 8), ROOF)
        for k in range(4):
            a = math.radians(-90 + 60 * (k - 1.5))
            c.dormer(x + 9.6 * math.cos(a), 17, z + 9.6 * math.sin(a), 90 - math.degrees(a), 2, 2.8, 3, 1.6, ornate=True, tint=ROOF, kind="flat")
        c.stack(x - 4, z + 3, 20, 30.5, 2.2, 1.2, TRIM, True)
        c.stack(x + 4, z + 3, 20, 30.5, 2.2, 1.2, TRIM, True)
        c.lantern(x, z, 1.9, 31.6, 35.6, 8)
        c.dome(x, z, 1.9, 35.6, 38, color=(1.1, 1.25, 1.5), finial=2.2)


def _enceinte(c):
    """The low ranges round the court: one storey under a flat leaded roof, with the gate in the middle."""
    def low(x0, x1, z0, z1, along):
        front, back, right, left = c.block(x0, x1, z0, z1, -3, 6.6)
        c.course(x0, x1, z0, z1, 6.1, 0.5, 0.25)
        c.loose(LIMESTONE).box(x0 + 0.6, x1 - 0.6, 6.5, 7.0, z0 + 0.6, z1 - 0.6, LEAD)
        length = (x1 - x0) if along == "x" else (z1 - z0)
        for face in ((front, back) if along == "x" else (right, left)):
            count = round(length / 5.2)
            places = [s for s in spread(-length / 2 + 1, length / 2 - 1, count) if along == "z" or abs(s) > 4]
            c.grid(face, places, ((1.4, 1.5, 3.0),), bars=True)
            for s in places:
                c.pilaster(face, s + 2.6, 0, 6.1, 0.5, 0.14)
        return front, back
    front, back = low(-62, 62, 62.5, 72, "x")
    for sign in (-1, 1):
        low(*sorted((sign * 63.5, sign * 73)), 15.5, 62, "z")
        x, z = sign * 68.2, 67.5
        at = c.drum(x, z, 9.9, -4, 7.4, sides=c.pick(24, 24, 8))
        c.ring(x, z, 9.9, 6.9, 0.5, 0.25)
        for a in range(0, 360, 30):
            if math.cos(math.radians(a)) * sign > -0.3 and math.sin(math.radians(a)) > -0.6:
                c.light(at(a), 0, 1.5, 1.4, 3.0, bars=True)
        c.loose(LIMESTONE).tube(x, z, [(7.3, 9.4), (8.5, 0.4)], c.pick(24, 16, 8), LEAD)
    gate = c.block(-5, 5, 61.8, 72.8, -2, 8.6, TRIM, plan=False)
    for face in gate[:2]:
        face.cut(face.arched(0, -2.2, 3.4, 7.2, False, c.pick(5, 3, 2)), 5.6, SHADOW)
        for s in (-4.2, -2.7, 2.7, 4.2):
            c.pilaster(face, s, 0, 7.6, 0.5, 0.25)
        for s in (-3.45, 3.45):
            c.light(face, s, 1.6, 0.9, 2.2, "round", back=shaded(STONE, 0.6))
    c.course(-5, 5, 61.8, 72.8, 7.6, 0.6, 0.35)
    c.loose(LIMESTONE).box(-3, 3, 8.6, 9.6, 71.8, 72.6, TRIM)


def chambord(lod):
    c = Castle(lod, STONE, TRIM)
    _keep(c)
    _wings(c)
    _enceinte(c)
    return c
