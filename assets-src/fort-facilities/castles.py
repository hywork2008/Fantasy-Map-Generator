"""The buildings of a town's castle, at the sizes the City Editor's castle styles lay them out: a Norman great keep, a
great hall, a kitchen, the governor's house and barracks of a bastioned citadel, and the timber tower, longhouse and
stables of a motte and bailey. Same rules as buildings.py: origin on the ground, entrance at +z, two metres of footing.

Sources: Rochester, Hedingham and Castle Rising (pilaster buttresses, paired round-headed windows, a covered stair),
the great halls of Penshurst and Winchester (a storeyed porch at the low end, an oriel at the high one, a louvre), the
kitchens of Raby and Durham (square, vaulted, a lantern over the hearths), the governors' houses of Vauban's citadels,
and the timber towers and halls of the Bayeux Tapestry, Trelleborg and the tower at Hen Domen.
"""

import math

from buildings import _dormer, _range
from model import (ASHLAR, DOOR, DRESSED, HOLLOW, IRON, OAK, OLD_OAK, PLASTER, RUBBLE, SLATES, THATCH, TILES, TIMBER,
                   WORN, Part)


def _paired(face, s, y, height=1.9):
    """Two round-headed lights under one round arch."""
    lod = face.part.lod
    if lod:
        face.arch(s, y, 1.5, height + 0.4, pointed=False, hood=False)
        return
    for q in (-0.46, 0.46):
        face.arch(s + q, y, 0.62, height, pointed=False, ring=0.12, hood=False)
    outline = face.arched(s, y, 2.1, height + 0.62, False, 4)
    over = face.arched(s, y, 2.46, height + 0.8, False, 4)
    for i in range(2, len(outline) - 1):
        face.prism(ASHLAR, [outline[i], over[i], over[i + 1], outline[i + 1]], -0.05, 0.12,
                   DRESSED if i % 2 else (1.05, 1.03, 1.0))
    face.box(ASHLAR, s - 1.2, s + 1.2, y - 0.18, y, -0.05, 0.13, DRESSED)


def great_keep(lod):
    """20 x 16 x 26 m: a Norman donjon with pilasters, corner turrets and a covered stair along its front."""
    part = Part(lod)
    x0, x1, z0, z1, walk, sill = -9.8, 9.8, -7.8, 5.2, 21.0, 5.0
    solid = part.solid(RUBBLE)
    solid.box(x0, x1, -2.0, walk, z0, z1)
    front, back, right, left = part.faces(solid, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=2.0, out=0.16, material=ASHLAR)
    for y in (sill - 0.05, 11.0, 16.2):
        part.band(x0, x1, z0, z1, y, y + 0.24, 0.12)
    halves = {front: 9.8, back: 9.8, right: 6.5, left: 6.5}
    for face, half in halves.items():
        wide = half > 7
        if lod < 2:
            for s in ((-2.45, 2.45) if wide else (0,)):
                face.box(ASHLAR, s - 0.65, s + 0.65, sill if face is front else 0.0, 20.6, -0.05, 0.26)
        spots = (-4.9, 0.0, 4.9) if wide else (-2.3, 2.3)
        for s in spots:
            if face is not front:
                face.slit(s, 2.6, 4.0)
            if face is not front or s > 0:
                _paired(face, s, 6.6)
            _paired(face, s, 12.4)
            face.arch(s, 17.4, 0.7, 1.6, pointed=False, ring=0.14, hood=False)
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx = x1 - 1.7 if sx > 0 else x0 + 1.7
            cz = z1 - 1.7 if sz > 0 else z0 + 1.7
            t0, t1, u0, u1 = cx - 1.8, cx + 1.8, cz - 1.8, cz + 1.8
            turret = part.solid(ASHLAR)
            turret.box(t0, t1, -2.0, 24.0, u0, u1)
            tf, tb, tr, tl = part.faces(turret, t0, t1, u0, u1)
            for face in (tf if sz > 0 else tb, tr if sx > 0 else tl):
                for y in (8.2, 13.6, 18.0):
                    if not (face is tf and y < 9):
                        face.slit(0, y, y + 1.3)
                face.arch(0, 21.6, 0.7, 1.5, pointed=False, ring=0.14, hood=False)
            for y in (sill - 0.05, 11.0, 16.2, 21.0):
                part.band(t0, t1, u0, u1, y, y + 0.24, 0.1)
            part.crenels(t0 - 0.05, t1 + 0.05, u0 - 0.05, u1 + 0.05, 24.0, breast=0.9, merlon=0.9, thickness=0.4, pitch=1.6)
    part.crenels(x0 + 3.5, x1 - 3.5, z0 - 0.05, z1 + 0.05, walk, sides="fb")
    part.crenels(x0 - 0.05, x1 + 0.05, z0 + 3.05, z1 - 3.05, walk, sides="rl")
    # A double-pitched roof sunk behind the battlements, a spine wall between its halves.
    mid = (z0 + z1) / 2
    part.hipped_roof(SLATES, x0 + 1.9, x1 - 1.9, z0 + 1.7, mid - 0.2, walk + 0.3, walk + 2.9, over=0.05)
    part.hipped_roof(SLATES, x0 + 1.9, x1 - 1.9, mid + 0.2, z1 - 1.7, walk + 0.3, walk + 2.9, over=0.05)
    part.chimney(3.0, mid, walk, walk + 4.2, 1.5, 0.9)
    # The forebuilding: stair, porch tower and its arched door.
    fz1, stop = 7.9, -4.0
    porch = part.solid(ASHLAR)
    porch.box(x0 - 0.05, stop, -2.0, 11.4, z1 - 0.1, fz1)
    pf, _pb, pr, pl = part.faces(porch, x0 - 0.05, stop, z1 - 0.1, fz1)
    _paired(pf, 0, 6.6)
    for s in (-1.5, 1.5):
        pf.slit(s, 1.7, 3.2)
    pl.slit(0, 6.8, 8.2)
    pr.door(0.05, sill, 1.45, 2.6)
    part.band(x0 - 0.05, stop, z1, fz1, sill - 0.05, sill + 0.2, 0.12)
    part.crenels(x0 - 0.1, stop + 0.05, z1 + 0.02, fz1 + 0.05, 11.4, breast=0.75, merlon=0.8, thickness=0.35, pitch=1.5,
                 sides="frl")
    p, steps, run = part.loose(ASHLAR), (26, 8, 3)[lod], 9.6 - stop
    for k in range(steps):
        a, b = 9.6 - run * k / steps, 9.6 - run * (k + 1) / steps
        p.box(b, a + 0.02, -2.0, sill * (k + 1) / steps, z1, fz1 - 0.4, WORN)
    for low, high, d0, d1, tone in ((-2.0, 1.0, 0.4, 0.0, (1, 1, 1)), (1.0, 1.14, 0.46, -0.05, DRESSED)):
        if low > 0 and lod:
            continue
        bottom = [(stop, (sill if low > 0 else 0) + low, 0), (9.6, low, 0)]
        p.hull([(x, y, fz1 - d) for (x, y, _), d in ((bottom[0], d0), (bottom[1], d0), (bottom[1], d1), (bottom[0], d1))],
               [(x, y, fz1 - d) for (x, y), d in (((stop, sill + high), d0), ((9.6, high), d0), ((9.6, high), d1),
                                                  ((stop, sill + high), d1))], tone)
    return part


def great_hall(lod):
    """24 x 11 x 15 m: a hall open to its roof, a two-storeyed porch at the low end, an oriel lighting the dais."""
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 24, 11, 15, 8.2, ASHLAR, TILES, 2.0)
    part.band(x0, x1, z0, z1, 2.0, 2.2, 0.1, front=False)
    bays = (-3.2, 0.2, 3.6)
    for s in bays:
        front.lancets(s, 2.7, 1.6, 4.4)
    for s in (-7.6, -4.2, -0.8, 2.6, 6.0):
        back.lancets(s, 2.7, 1.5, 4.2)
    right.lancets(0, 3.2, 2.6, 5.0, lights=3)
    right.slit(0, 10.6, 11.9)
    left.window(-1.9, 1.4, 0.9, 1.2, bars=True)
    left.window(1.9, 1.4, 0.9, 1.2, bars=True)
    left.window(0, 5.4, 1.1, 1.7)
    left.slit(0, 10.6, 11.9)
    if lod < 2:
        for face, spots in ((front, (-4.9, -1.5, 1.9, 5.3)), (back, (-9.3, -5.9, -2.5, 0.9, 4.3, 7.7))):
            for s in spots:
                face.box(ASHLAR, s - 0.35, s + 0.35, -1.0, 3.4, -0.05, 0.75)
                face.box(ASHLAR, s - 0.4, s + 0.4, 3.4, 3.54, -0.05, 0.82, DRESSED)
                face.box(ASHLAR, s - 0.35, s + 0.35, 3.54, 6.6, -0.05, 0.42)
                face.prism(ASHLAR, [(s - 0.35, 6.6), (s + 0.35, 6.6), (s + 0.35, 7.1), (s - 0.35, 7.1)], -0.05, 0.14, DRESSED)
    # The porch.
    px0, px1, pz = -9.9, -6.1, z1 + 1.9
    porch = part.solid(ASHLAR)
    top, mid = 8.6, (px0 + px1) / 2
    profile = [(px0, -2.0), (px1, -2.0), (px1, 6.0), (mid, top - 0.2), (px0, 6.0)]
    porch.hull([(x, y, z1 - 0.1) for x, y in profile], [(x, y, pz) for x, y in profile])
    pf = part.face(porch, mid, pz, 0, 1)
    pf.door(0, 0.2, 1.7, 2.9, pointed=True, steps=1)
    pf.window(0, 4.2, 1.0, 1.3)
    part.quoins(px0, px1, z1 + 0.1, pz, 0.0, 5.9)
    for sign in (-1, 1):
        x = mid + sign * 2.2
        part.slope(TILES, (x, 5.75, pz + 0.12), (x, 5.75, z1 - 2.4), (mid, top - 0.15, z1 - 2.4), (mid, top - 0.15, pz + 0.12), 0.14)
    # The oriel: three sides of an octagon from the ground, under its own roof.
    ox, r = 8.6, 1.9
    plan = [(ox - r, z1 - 0.05), (ox - r * 0.55, z1 + 1.55), (ox + r * 0.55, z1 + 1.55), (ox + r, z1 - 0.05)]
    oriel = part.solid(ASHLAR)
    oriel.hull([(x, -2.0, z) for x, z in plan], [(x, 7.4, z) for x, z in plan])
    for (ax, az), (bx, bz) in zip(plan, plan[1:]):
        part.face(oriel, (ax + bx) / 2, (az + bz) / 2, az - bz, bx - ax).lancets(
            0, 2.4, 1.15, 4.2, lights=2)
    roof = part.loose(TILES)
    grown = [(ox + (x - ox) * 1.12, z1 - 0.05 + (z - z1 + 0.05) * 1.12) for x, z in plan]
    for (ax, az), (bx, bz) in zip(grown, grown[1:]):
        roof.face([(ax, 7.35, az), (bx, 7.35, bz), (ox, 9.3, z1 - 0.6)], centre=(ox, 0, z1 - 2))
    roof.face([(x, 7.35, z) for x, z in grown], (0.35, 0.33, 0.3), centre=(ox, 9, z1))
    zc = (z0 + z1) / 2
    part.chimney(10.6, zc, 11.0, 16.2, 0.9, 1.6)
    wood = part.loose(TIMBER)
    wood.box(-1.1, 1.1, 14.0, 16.0, zc - 0.9, zc + 0.9, OAK, upright=True)
    if lod == 0:
        for k in range(5):
            y = 14.95 + 0.19 * k
            for z in (zc - 1.0, zc + 0.9):
                wood.box(-0.95, 0.95, y, y + 0.06, z, z + 0.1, OLD_OAK)
    part.hipped_roof(TILES, -1.1, 1.1, zc - 0.9, zc + 0.9, 16.0, 17.2, over=0.25)
    return part


def kitchen(lod):
    """8 x 10 x 10 m: a square stone kitchen, a hearth in each side wall and a lantern to clear the smoke."""
    part = Part(lod)
    x0, x1, z0, z1, eave = -3.8, 3.8, -4.7, 4.5, 5.2
    solid = part.solid(RUBBLE)
    solid.box(x0, x1, -0.2, eave, z0, z1)
    front, back, right, left = part.faces(solid, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=0.5, out=0.18)
    part.quoins(x0, x1, z0, z1, 0.5, eave)
    front.door(-0.9, 0.15, 1.5, 2.5, steps=1)
    front.window(1.9, 1.5, 0.9, 1.2, bars=True)
    back.window(-1.6, 2.0, 0.9, 1.3)
    back.window(1.6, 2.0, 0.9, 1.3)
    for face in (right, left):
        face.window(-3.0, 2.0, 0.8, 1.2, cross=False)
        face.window(3.0, 2.0, 0.8, 1.2, cross=False)
    part.hipped_roof(TILES, x0, x1, z0, z1, eave, 8.4, over=0.35)
    for x in (x0 + 0.5, x1 - 0.5):
        part.chimney(x, -0.1, 0.0, 8.8, 0.9, 1.7)
    wood, zc = part.loose(TIMBER), (z0 + z1) / 2
    wood.box(-0.85, 0.85, 7.4, 9.0, zc - 0.85, zc + 0.85, OAK, upright=True)
    if lod == 0:
        for k in range(4):
            y = 8.3 + 0.18 * k
            for z in (zc - 0.94, zc + 0.86):
                wood.box(-0.7, 0.7, y, y + 0.05, z, z + 0.08, OLD_OAK)
        part.barrel(2.9, 0.0, 4.75, 0.28, 0.75)
        for k in range(12):
            wood.tube(-3.3 + 0.21 * (k % 4) + 0.1 * (k // 4 % 2), 4.75, [(0.0 + 0.17 * (k // 4), 0.09), (0.16 + 0.17 * (k // 4), 0.09)], 6, OLD_OAK)
    part.hipped_roof(TILES, -0.85, 0.85, zc - 0.85, zc + 0.85, 9.0, 10.0, over=0.25)
    return part


def governor(lod):
    """16 x 9 x 13 m: the governor's house: three even floors, dressed windows and a steep hipped roof."""
    part = Part(lod)
    x0, x1, z0, z1, eave = -7.8, 7.8, -4.3, 3.9, 8.4
    solid = part.solid(PLASTER)
    solid.box(x0, x1, -0.2, eave, z0, z1)
    front, back, right, left = part.faces(solid, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=0.7, out=0.16, material=ASHLAR)
    part.quoins(x0, x1, z0, z1, 0.7, eave)
    for y in (3.3, 6.0):
        part.band(x0, x1, z0, z1, y - 0.1, y + 0.1, 0.09)
    part.band(x0, x1, z0, z1, eave - 0.3, eave, 0.24)
    for s in (-6.2, -3.6, 0.0, 3.6, 6.2):
        if s:
            front.window(s, 1.1, 1.0, 1.6, bars=lod == 0)
        front.window(s, 3.9, 1.0, 1.6, shutters=lod == 0 and abs(s) > 4)
        front.window(s, 6.35, 0.9, 1.1, cross=False)
        back.window(s, 3.9, 1.0, 1.6)
        back.window(s, 1.2, 0.9, 1.4)
        back.window(s, 6.35, 0.9, 1.1, cross=False)
    for face in (right, left):
        for s in (-2.0, 2.0):
            face.window(s, 1.2, 0.9, 1.4)
            face.window(s, 3.9, 0.9, 1.5)
            face.window(s, 6.35, 0.8, 1.0, cross=False)
    front.door(0, 0.36, 1.5, 2.5, steps=2)
    if lod < 2:
        # A pediment on pilasters frames the door.
        for s in (-1.35, 1.1):
            front.box(ASHLAR, s, s + 0.25, 0.3, 3.1, -0.05, 0.2, DRESSED)
        front.prism(ASHLAR, [(-1.6, 3.1), (1.6, 3.1), (0.0, 3.8)], -0.05, 0.28, DRESSED)
        front.prism(PLASTER, [(-0.32, 3.38), (0.0, 3.2), (0.32, 3.38), (0.2, 3.58), (-0.2, 3.58)], 0.27, 0.32, (0.62, 0.07, 0.05))
    part.hipped_roof(SLATES, x0, x1, z0, z1, eave, 13.0, over=0.4)
    for x in (-4.6, 0.0, 4.6):
        _dormer(part, x, z1 - 0.5, eave + 0.2, 11.0, 1.7, 2.4, SLATES)
    for x in (-5.2, 5.2):
        part.chimney(x, -0.6, 9.5, 14.2, 1.7, 0.9)
    return part


def barracks_range(lod):
    """18 x 7 x 8.5 m: a gunpowder-age barrack: paired doors and rooms back to back, a stack between each pair."""
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 18, 7, 8.5, 5.4, PLASTER, TILES)
    part.band(x0, x1, z0, z1, 2.75, 2.95, 0.07)
    for s in (-6.0, -1.9, 1.9, 6.0):
        front.door(s, 0.15, 1.15, 2.1, steps=1)
        front.window(s, 3.45, 0.85, 1.15, cross=False)
    for s in (-7.6, -4.0, 4.0, 7.6):
        front.window(s, 1.0, 0.8, 1.15, cross=False, shutters=lod == 0 and abs(s) < 5)
        front.window(s, 3.45, 0.85, 1.15, cross=False)
    for s in (-7.2, -4.3, -1.4, 1.4, 4.3, 7.2):
        back.window(s, 1.2, 0.75, 1.0, cross=False)
        back.window(s, 3.45, 0.75, 1.05, cross=False)
    for face in (right, left):
        face.window(0, 3.45, 0.8, 1.1, cross=False)
        face.window(0, 6.1, 0.55, 0.8, cross=False)
    for x in (-5.3, 0.0, 5.3):
        part.chimney(x, 0.0, 7.4, 9.5, 1.5, 0.8)
    if lod == 0:
        for x in (-3.0, 3.0):
            part.loose(TIMBER).box(x - 0.55, x + 0.55, 0.42, 0.5, z1 + 0.05, z1 + 0.4, OAK)
            for q in (-0.45, 0.45):
                part.loose(TIMBER).box(x + q - 0.05, x + q + 0.05, -0.2, 0.42, z1 + 0.1, z1 + 0.35, OAK)
    return part


# Timber -------------------------------------------------------------------------------------------------------


def timber_keep(lod):
    """8 x 8 x 14 m: a motte's tower: a boarded frame on sill beams, a jettied fighting gallery, a shingled cap."""
    part = Part(lod)
    wood, h, deck = part.loose(TIMBER), 3.35, 9.0
    part.plinth(-h, h, -h, h, top=0.35, out=0.15)
    walls = part.solid(TIMBER)
    walls.box(-h, h, 0.0, deck, -h, h, (0.86, 0.78, 0.7), upright=True)
    faces = part.faces(walls, -h, h, -h, h)
    if lod < 2:
        for face in faces:
            for s in (-h + 0.15, -1.15, 1.15, h - 0.15):
                face.box(TIMBER, s - 0.17, s + 0.17, 0.0, deck, -0.02, 0.14, OLD_OAK)
            for y in (0.2, 3.2, 6.2):
                face.box(TIMBER, -h, h, y - 0.15, y + 0.15, -0.02, 0.12, OLD_OAK)
            if lod == 0:
                for sign in (-1, 1):
                    a, b = face.at(sign * 1.3, 3.4, 0.08), face.at(sign * (h - 0.35), 6.0, 0.08)
                    wood.beam(a, b, 0.18, 0.1, OLD_OAK, side=(face.nx, 0, face.nz))
    front, *others = faces
    front.box(TIMBER, -0.62, 0.62, 3.35, 5.35, 0.0, 0.17, DOOR, upright=True)
    front.box(TIMBER, -0.85, 0.85, 5.35, 5.6, 0.0, 0.24, OAK)
    for face in others:
        face.box(TIMBER, -0.35, 0.35, 4.3, 5.2, -0.02, 0.05, HOLLOW)
        if lod == 0:
            face.box(TIMBER, -0.42, 0.42, 5.18, 5.28, 0.02, 0.45, OAK)
    # The gallery oversails on joists; its breastwork is breached by crenels under the eaves.
    g = h + 0.62
    wood.box(-g, g, deck, deck + 0.18, -g, g, OAK)
    if lod == 0:
        for k in range(9):
            q = -h + 2 * h * k / 8
            for a0, a1, b0, b1 in ((q - 0.09, q + 0.09, -g, g), (-g, g, q - 0.09, q + 0.09)):
                wood.box(a0, a1, deck - 0.2, deck, b0, b1, OLD_OAK)
        for face in faces:
            for s in (-h + 0.15, -1.15, 1.15, h - 0.15):
                wood.beam(face.at(s, deck - 1.1, 0.1), face.at(s, deck - 0.1, 0.55), 0.13, color=OLD_OAK)
    for face in part.faces(None, -g, g, -g, g):
        face.box(TIMBER, -g, g, deck + 0.18, deck + 1.15, -0.12, 0.0, (0.8, 0.72, 0.64), upright=True)
        for s in (-g + 0.1, -g / 3, g / 3, g - 0.1):
            face.box(TIMBER, s - 0.1, s + 0.1, deck + 0.18, deck + 2.35, -0.2, -0.02, OAK)
        if lod < 2:
            for s in (-2 * g / 3, 0, 2 * g / 3):
                face.box(TIMBER, s - 0.42, s + 0.42, deck + 1.15, deck + 1.75, -0.12, 0.0, (0.8, 0.72, 0.64), upright=True)
        face.box(TIMBER, -g, g, deck + 2.25, deck + 2.42, -0.22, 0.0, OAK)
    part.hipped_roof(THATCH, -g, g, -g, g, deck + 2.4, 14.0, over=0.18, inset=99)
    # The ladder stair to its first floor, in front.
    if lod < 2:
        for x in (-0.55, 0.55):
            wood.beam((x, 3.35, h + 0.1), (x, 0.0, h + 0.75), 0.09, 0.16, OAK)
        for k in range(11 if lod == 0 else 0):
            t = (k + 0.5) / 11
            wood.box(-0.55, 0.55, 3.35 * (1 - t) - 0.03, 3.35 * (1 - t) + 0.03, h + 0.02 + 0.65 * t, h + 0.2 + 0.65 * t, OAK)
    return part


def _timber_range(lod, width, depth, top, eave, doors, windows, smoke):
    """An aisled timber house: earth-fast posts, upright boards, a steep thatch."""
    part = Part(lod)
    x0, x1, z0, z1 = -width / 2 + 0.35, width / 2 - 0.35, -depth / 2 + 0.45, depth / 2 - 0.45
    mid, peak = 0.0, top - 0.42
    walls = part.solid(TIMBER)
    profile = [(z0, -0.2), (z1, -0.2), (z1, eave), (mid, peak), (z0, eave)]
    walls.hull([(x0, y, z) for z, y in profile], [(x1, y, z) for z, y in profile], (0.88, 0.8, 0.7), True)
    part.plinth(x0, x1, z0, z1, top=0.22, out=0.12)
    faces = part.faces(walls, x0, x1, z0, z1)
    wood = part.loose(TIMBER)
    for face, half in zip(faces, (x1, x1, z1, z1)):
        count = max(2, round(2 * half / 1.9))
        if lod == 2:
            break
        for k in range(count + 1):
            s = -half + 2 * half * k / count
            face.box(TIMBER, s - 0.13, s + 0.13, -0.4, eave, -0.02, 0.13, OLD_OAK)
        face.box(TIMBER, -half, half, eave - 0.22, eave, -0.02, 0.12, OLD_OAK)
        if lod == 0 and face in faces[:2]:
            # Raking props take the thrust of the roof, as at Trelleborg.
            for k in range(1, count):
                s = -half + 2 * half * k / count
                wood.beam(face.at(s, 0.0, 0.42), face.at(s, eave - 0.35, 0.08), 0.13, color=OLD_OAK)
    for s, w, h in doors:
        faces[0].box(TIMBER, s - w / 2, s + w / 2, 0.05, h, 0.0, 0.16, DOOR, upright=True)
        faces[0].box(TIMBER, s - w / 2 - 0.2, s + w / 2 + 0.2, h, h + 0.22, 0.0, 0.22, OAK)
        for q in (s - w / 2 - 0.2, s + w / 2):
            faces[0].box(TIMBER, q, q + 0.2, -0.3, h, 0.0, 0.2, OAK)
        if lod == 0:
            for y in (0.5, h - 0.45):
                faces[0].box(TIMBER, s - w / 2 + 0.05, s + w / 2 - 0.1, y - 0.05, y + 0.05, 0.16, 0.19, IRON)
    for s in windows:
        for face in faces[:2]:
            face.box(TIMBER, s - 0.32, s + 0.32, 1.45, 2.05, -0.02, 0.05, HOLLOW)
            if lod == 0:
                face.box(TIMBER, s - 0.4, s + 0.4, 2.05, 2.15, 0.0, 0.4, OAK)
    thickness, over = 0.34, 0.42
    drop = (peak - eave) * over / z1
    for sign in (-1, 1):
        part.slope(THATCH, (x0 - 0.32, eave - drop, sign * (z1 + over)), (x1 + 0.32, eave - drop, sign * (z1 + over)),
                   (x1 + 0.32, peak, 0), (x0 - 0.32, peak, 0), thickness)
        if lod < 2:
            for x in (x0 - 0.36, x1 + 0.36):
                # Barge boards cross over the ridge.
                a, b = (x, eave - drop - 0.05, sign * (z1 + over)), (x, peak + 0.62, -sign * 0.42)
                wood.beam(a, b, 0.07, 0.26, OAK, side=(1.0, 0.0, 0.0))
    thatch = part.loose(THATCH)
    rows = [(-0.62, -0.28), (0.62, -0.28), (0.3, 0.42), (-0.3, 0.42)]
    thatch.hull([(x0 - 0.3, peak + y + 0.08, z) for z, y in rows], [(x1 + 0.3, peak + y + 0.08, z) for z, y in rows], (0.85, 0.82, 0.75))
    if smoke:
        wood.box(-0.8, 0.8, peak + 0.2, peak + 0.95, -0.45, 0.45, OLD_OAK, upright=True)
        for sign in (-1, 1):
            part.slope(THATCH, (-1.05, peak + 0.85, sign * 0.75), (1.05, peak + 0.85, sign * 0.75), (1.05, peak + 1.4, 0), (-1.05, peak + 1.4, 0), 0.16)
    return part


def timber_hall(lod):
    return _timber_range(lod, 18, 8, 8.5, 2.9, ((-3.8, 1.5, 2.35),), (-6.8, 0.6, 3.6, 6.6), True)


def timber_stables(lod):
    part = _timber_range(lod, 15, 7, 7.0, 2.7, ((-3.6, 2.2, 2.3), (3.6, 2.2, 2.3)), (0.0,), False)
    if lod == 0:
        wood = part.loose(TIMBER)
        for x in (-0.9, 0.9):
            wood.box(x - 0.06, x + 0.06, -0.4, 1.1, 3.3, 3.42, OAK)
        wood.box(-1.1, 1.1, 0.92, 1.02, 3.31, 3.41, OAK)
        part.loose(PLASTER).box(5.4, 6.7, 0.0, 0.55, 3.0, 3.5, (0.95, 0.74, 0.32))
    return part


CASTLE_BUILDINGS = {
    "castle.great-keep": (great_keep, (20, 26, 16)),
    "castle.great-hall": (great_hall, (24, 15, 11)),
    "castle.kitchen": (kitchen, (8, 10, 10)),
    "castle.governors-house": (governor, (16, 13, 9)),
    "castle.barracks": (barracks_range, (18, 8.5, 7)),
    "castle.timber-keep": (timber_keep, (8, 14, 8)),
    "castle.timber-hall": (timber_hall, (18, 8.5, 8)),
    "castle.timber-stables": (timber_stables, (15, 7, 7)),
}
