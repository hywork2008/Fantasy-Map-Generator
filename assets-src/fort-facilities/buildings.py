"""The buildings inside a fort (docs/plan/ce-meshless-fort-interior-facilities.md §3): the keeps, the lodgings and the
stores, at the catalogue's sizes. The origin is the middle of the plan on the ground, the entrance faces +z, and the
masonry runs two metres below the ground.

Sources: the forebuildings of Dover, Rochester and Castle Rising (stairs to a first-floor entrance), Tattershall and
Warkworth (corner turrets, machicolations), the great halls of Stokesay and Penshurst (tall traceried windows to the
court, a cross wing's chimney), the stone barrack ranges of Caernarfon and Aigues-Mortes, the raised granaries with
vented plinths of the Teutonic castles, and the chapels of Ludlow and Marburg.
"""

import math

from model import (ASHLAR, DOOR, DRESSED, HOLLOW, IRON, OAK, OLD_OAK, PLASTER, RUBBLE, SLATES, TILES, TIMBER, WHITE,
                   WORN, Part)


# Keeps --------------------------------------------------------------------------------------------------------


def keep_large(lod):
    """16 x 14 x 26 m: a square great tower with corner turrets, and a forebuilding against its front."""
    part = Part(lod)
    x0, x1, z0, z1, walk, sill = -7.9, 7.9, -6.9, 4.4, 21.0, 4.9
    solid = part.solid(ASHLAR)
    solid.box(x0, x1, -2.0, walk, z0, z1)
    faces = part.faces(solid, x0, x1, z0, z1)
    front, back, right, left = faces
    part.plinth(x0, x1, z0, z1, top=1.9, out=0.1, material=ASHLAR)
    for y in (sill - 0.05, 10.6, 16.0):
        part.band(x0, x1, z0, z1, y, y + 0.26, 0.13)
    halves = {front: 7.9, back: 7.9, right: 5.65, left: 5.65}
    # Shallow buttresses between the turrets.
    for face, half in halves.items():
        if lod == 2:
            break
        for s in ((0,) if half < 6 else (-2.2, 2.2)):
            bottom = sill if face is front else 0.0
            face.box(ASHLAR, s - 0.55, s + 0.55, bottom, 19.4, -0.05, 0.28)
            face.prism(ASHLAR, [(s - 0.55, 19.4), (s + 0.55, 19.4), (s + 0.55, 19.9), (s - 0.55, 19.9)], -0.05, 0.12, DRESSED)
    # Storage below, lit by loops; the hall, the lord's chamber and the garrison's floor above it.
    for face in (back, right, left):
        for s in ((-4.2, 0, 4.2) if face is back else (-2.6, 2.6)):
            face.slit(s, 2.4, 3.9)
    for face, half in halves.items():
        spots = (-4.3, 0.0, 4.3) if half > 6 else (-2.6, 2.6)
        for s in spots:
            if face is not front:
                face.lancets(s, 6.5, 1.25, 2.7)
            elif s > 0:
                face.lancets(s, 6.9, 1.25, 2.6)
            face.window(s, 12.2, 1.1, 1.8)
            face.slit(s, 17.2, 18.8, cross=True)
    # Turrets: clasping the corners from the ground, two metres over the battlements.
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx = x1 - 1.45 if sx > 0 else x0 + 1.45
            cz = z1 - 1.45 if sz > 0 else z0 + 1.45
            t0, t1, u0, u1 = cx - 1.5, cx + 1.5, cz - 1.5, cz + 1.5
            turret = part.solid(ASHLAR)
            turret.box(t0, t1, -2.0, 24.2, u0, u1)
            tf, tb, tr, tl = part.faces(turret, t0, t1, u0, u1)
            outer = [tf if sz > 0 else tb, tr if sx > 0 else tl]
            for face in outer:
                for y in (8.0, 14.0, 21.6):
                    if not (face is tf and y < 9):
                        face.slit(0, y, y + 1.3)
            for y in (sill - 0.05, 10.6, 16.0, 23.2):
                part.band(t0, t1, u0, u1, y, y + 0.26, 0.12)
            if sx < 0 and sz < 0:
                # The stair turret ends in a cap with a vane.
                part.hipped_roof(SLATES, t0, t1, u0, u1, 24.2, 26.0, over=0.2)
                if lod < 2:
                    part.loose(TIMBER).tube(cx, cz, [(25.8, 0.05), (27.6, 0.02)], 6, IRON)
            else:
                part.crenels(t0 - 0.1, t1 + 0.1, u0 - 0.1, u1 + 0.1, 24.2, breast=0.75, merlon=0.8, thickness=0.35, pitch=1.4)
    # Machicolated battlements between the turrets.
    for face, half in halves.items():
        part.corbels(face, -half + 3.0, half - 3.0, walk, 0.42, drop=0.9)
        if lod == 1:
            face.box(ASHLAR, -half + 3.0, half - 3.0, walk - 0.5, walk, -0.05, 0.4)
    out = 0.42
    part.crenels(x0 + 2.9, x1 - 2.9, z0 - out, z1 + out, walk, sides="fb")
    part.crenels(x0 - out, x1 + out, z0 + 2.45, z1 - 2.45, walk, sides="rl")
    part.hipped_roof(SLATES, x0 + 1.7, x1 - 1.7, z0 + 1.7, z1 - 1.7, walk + 0.35, walk + 3.9, over=0.1)
    part.chimney(2.6, -3.6, walk, walk + 4.5, 1.3, 0.8)
    # The forebuilding: a covered stair climbs from the right to a porch tower on the left.
    fz0, fz1, stop = z1, 6.95, -2.6
    porch = part.solid(ASHLAR)
    porch.box(-7.9, stop, -2.0, 10.0, fz0 - 0.1, fz1)
    pf, _pb, pr, pl = part.faces(porch, -7.9, stop, fz0 - 0.1, fz1)
    pf.lancets(0, 6.6, 1.3, 2.3)
    pf.slit(-1.4, 1.5, 3.0)
    pf.slit(1.4, 1.5, 3.0)
    pl.slit(0, 6.4, 7.9)
    pr.door(0.05, sill, 1.35, 2.5, pointed=True)
    part.band(-7.9, stop, fz0, fz1, sill - 0.05, sill + 0.21, 0.13)
    part.crenels(-7.95, stop + 0.05, fz0 + 0.02, fz1 + 0.05, 10.0, breast=0.7, merlon=0.8, thickness=0.35, pitch=1.4, sides="frl")
    steps = (24, 8, 3)[lod]
    p = part.loose(ASHLAR)
    run = 7.6 - stop
    for k in range(steps):
        a = 7.6 - run * k / steps
        b = 7.6 - run * (k + 1) / steps
        top = sill * (k + 1) / steps
        p.box(b, a + 0.02, -2.0, top, fz0, fz1 - 0.38, WORN)
    # Its outer parapet follows the flight.
    p.hull([(stop, -2.0, fz1 - 0.38), (7.6, -2.0, fz1 - 0.38), (7.6, -2.0, fz1), (stop, -2.0, fz1)],
           [(stop, sill + 1.0, fz1 - 0.38), (7.6, 1.0, fz1 - 0.38), (7.6, 1.0, fz1), (stop, sill + 1.0, fz1)])
    if lod == 0:
        p.hull([(stop, sill + 1.0, fz1 - 0.44), (7.66, 1.0, fz1 - 0.44), (7.66, 1.0, fz1 + 0.05), (stop, sill + 1.0, fz1 + 0.05)],
               [(stop, sill + 1.14, fz1 - 0.44), (7.66, 1.14, fz1 - 0.44), (7.66, 1.14, fz1 + 0.05), (stop, sill + 1.14, fz1 + 0.05)], DRESSED)
    return part


def keep_small(lod):
    """10 x 10 x 18 m: a tower house whose timber stair could be thrown down."""
    part = Part(lod)
    x0, x1, z0, z1, walk, sill = -4.6, 4.6, -4.6, 3.2, 14.6, 4.0
    solid = part.solid(ASHLAR)
    solid.box(x0, x1, -2.0, walk, z0, z1)
    front, back, right, left = part.faces(solid, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=1.6, out=0.3, material=ASHLAR)
    for y in (sill - 0.05, 9.2):
        part.band(x0, x1, z0, z1, y, y + 0.24, 0.12)
    front.door(-1.9, sill + 0.2, 1.2, 2.3, pointed=True)
    front.window(2.0, 6.0, 0.8, 1.4)
    for face in (back, right, left):
        face.slit(0, 1.9, 3.3)
        face.window(-1.7, 5.9, 0.85, 1.5)
    for face in (front, back, right, left):
        face.window(1.5 if face is front else 0, 10.6, 0.85, 1.4)
        face.slit(-2.2, 10.8, 12.2)
        half = 4.6 if face in (front, back) else 3.9
        part.corbels(face, -half, half, walk, 0.42)
        if lod == 1:
            face.box(ASHLAR, -half, half, walk - 0.5, walk, -0.05, 0.4)
    part.crenels(x0 - 0.42, x1 + 0.42, z0 - 0.42, z1 + 0.42, walk)
    part.hipped_roof(TILES, x0 + 0.9, x1 - 0.9, z0 + 0.9, z1 - 0.9, walk + 0.3, 18.0, over=0.1)
    part.chimney(2.9, -3.6, walk - 0.1, 18.2, 1.1, 0.75)
    # The stair and its landing on posts.
    wood = part.loose(TIMBER)
    wood.box(-3.1, -0.7, sill, sill + 0.16, z1, 4.85, OAK)
    for x in (-2.95, -0.85):
        wood.box(x - 0.1, x + 0.1, -0.8, sill, 4.55, 4.75, OAK)
        if lod == 0:
            wood.beam((x, sill - 1.3, 4.65), (x, sill, 3.4), 0.13, color=OLD_OAK, side=(1, 0, 0))
    if lod < 2:
        for z in (3.35, 4.7):
            wood.beam((-0.75, sill, z), (4.5, -0.05, z), 0.08, 0.3, OAK, side=(0, 0, 1))
        for k in range(16 if lod == 0 else 5):
            t = (k + 0.5) / (16 if lod == 0 else 5)
            x, y = -0.75 + 5.25 * t, sill * (1 - t)
            wood.box(x - 0.17, x + 0.17, y - 0.03, y + 0.04, 3.32, 4.74, OAK)
        wood.beam((-0.75, sill + 1.0, 4.72), (4.5, 0.95, 4.72), 0.08, color=OAK)
        wood.box(-3.05, -0.75, sill + 1.0, sill + 1.09, 4.68, 4.77, OAK)
        for x, y in ((-3.02, sill), (-0.78, sill), (1.85, sill * 0.5), (4.4, 0.0)):
            wood.box(x - 0.05, x + 0.05, y, y + 1.05, 4.67, 4.77, OAK)
    else:
        wood.beam((-0.75, sill, 4.0), (4.5, -0.05, 4.0), 1.3, 0.2, OAK, side=(0, 1, 0))
    return part


# Long ranges --------------------------------------------------------------------------------------------------


def _dormer(part, x, eave_z, wall_y, top, width, depth, roof, window=True):
    """A gabled dormer breaking a front eave: its face at `eave_z`, running `depth` back into the roof."""
    half = width / 2
    solid = part.solid(TIMBER if roof == TILES else ASHLAR)
    profile = [(x - half, wall_y), (x + half, wall_y), (x + half, top - half * 0.9), (x, top), (x - half, top - half * 0.9)]
    solid.hull([(a, y, eave_z - depth) for a, y in profile], [(a, y, eave_z) for a, y in profile], WHITE, True)
    if window:
        part.face(solid, x, eave_z, 0, 1).window(0, wall_y + 0.35, width * 0.5, max(0.6, top - wall_y - half - 0.65), cross=False)
    for sign in (-1, 1):
        q = half + 0.18
        part.slope(roof, (x + sign * q, top - q * 0.9, eave_z + 0.2), (x + sign * q, top - q * 0.9, eave_z - depth),
                   (x, top, eave_z - depth), (x, top, eave_z + 0.2), 0.1)


def _range(lod, width, depth, height, eave, walls, roof, recess=0.0):
    """A gabled range filling the plan (its front drawn in by `recess`): the part, its solid and faces."""
    part = Part(lod)
    x0, x1, z0, z1 = -width / 2 + 0.1, width / 2 - 0.1, -depth / 2 + 0.1, depth / 2 - 0.1 - recess
    solid = part.gabled_block(walls, x0, x1, z0, z1, eave, height, base=-0.2)
    part.gable_roof(roof, x0, x1, z0, z1, eave, height, over=0.36, verge=0.3)
    part.plinth(x0, x1, z0, z1, top=0.5, out=0.2)
    part.quoins(x0, x1, z0, z1, 0.5, eave)
    return part, solid, part.faces(solid, x0, x1, z0, z1), (x0, x1, z0, z1)


def officers_hall(lod):
    """18 x 10 x 11 m: stores below, the great hall above, reached by an outer stair and lit by tall windows."""
    recess = 1.9
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 18, 10, 11, 6.8, ASHLAR, TILES, recess)
    floor = 2.9
    part.band(x0, x1, z0, z1, floor - 0.12, floor + 0.1, 0.1)
    for s in (-1.4, 2.0, 5.4):
        front.lancets(s, 3.6, 1.35, 2.7)
        back.lancets(s - 2.0, 3.6, 1.35, 2.7)
    front.door(-5.4, floor + 0.05, 1.4, 2.4, pointed=True)
    front.door(1.6, 0.15, 1.3, 2.05, steps=1)
    for s in (-1.6, 5.0):
        front.window(s, 1.1, 0.7, 0.8, bars=True)
    for s in (-6.0, -2.0, 2.0, 6.0):
        back.slit(s, 1.0, 2.1)
    right.lancets(0, 3.8, 2.0, 3.4, lights=3)
    right.slit(0, 8.2, 9.3)
    left.window(-1.6, 3.8, 0.9, 1.5)
    left.window(1.6, 3.8, 0.9, 1.5)
    if lod < 2:
        for s in (-4.0, 0.3, 3.7, 7.2):
            for face, sign in ((front, 1), (back, -1)):
                if face is front and s < -3:
                    continue
                face.box(ASHLAR, sign * s - 0.32, sign * s + 0.32, -1.0, 4.9, -0.05, 0.42)
                face.prism(ASHLAR, [(sign * s - 0.32, 4.9), (sign * s + 0.32, 4.9), (sign * s + 0.32, 5.5), (sign * s - 0.32, 5.5)], -0.05, 0.12, DRESSED)
    # The stair rises along the front to a landing under a tiled porch roof.
    p = part.loose(ASHLAR)
    steps = (15, 6, 2)[lod]
    a, b = -0.6 - 0.4, -4.3
    for k in range(steps):
        x = a + (b - a) * k / steps
        nx = a + (b - a) * (k + 1) / steps
        p.box(nx, x + 0.02, -1.0, floor * (k + 1) / steps, z1, z1 + 1.55, WORN)
    p.box(-6.6, b + 0.01, -1.0, floor, z1, z1 + 1.55, WHITE)
    p.box(-6.6, b, floor, floor + 0.95, z1 + 1.25, z1 + 1.55)
    p.box(-6.6, -6.3, floor, floor + 0.95, z1, z1 + 1.25)
    p.hull([(b, 0.0, z1 + 1.25), (a, -1.0, z1 + 1.25), (a, -1.0, z1 + 1.55), (b, 0.0, z1 + 1.55)],
           [(b, floor + 0.95, z1 + 1.25), (a, 0.95, z1 + 1.25), (a, 0.95, z1 + 1.55), (b, floor + 0.95, z1 + 1.55)])
    wood = part.loose(TIMBER)
    for x in (-6.45, -4.35):
        wood.box(x - 0.09, x + 0.09, floor + 0.95, 5.75, z1 + 1.3, z1 + 1.48, OAK)
    part.slope(TILES, (-6.8, 5.7, z1 + 1.8), (-4.0, 5.7, z1 + 1.8), (-4.0, 6.5, z1 - 0.02), (-6.8, 6.5, z1 - 0.02), 0.12)
    # A louvre over the open hearth, and the chamber's chimney.
    part.chimney(-7.6, -1.0, 7.0, 12.0, 1.1, 0.9)
    mid = (z0 + z1) / 2
    wood.box(0.9, 2.5, 10.3, 11.7, mid - 0.7, mid + 0.7, OAK, upright=True)
    if lod == 0:
        for k in range(4):
            y = 10.95 + 0.17 * k
            wood.box(1.0, 2.4, y, y + 0.05, mid + 0.68, mid + 0.8, OLD_OAK)
            wood.box(1.0, 2.4, y, y + 0.05, mid - 0.8, mid - 0.68, OLD_OAK)
    part.hipped_roof(TILES, 0.9, 2.5, mid - 0.7, mid + 0.7, 11.7, 12.6, over=0.22)
    return part


def barracks_small(lod):
    """14 x 7 x 7.5 m: two low floors, a door to each half."""
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 14, 7, 7.5, 4.6, RUBBLE, TILES)
    for s in (-3.4, 3.4):
        front.door(s, 0.15, 1.15, 2.05, steps=1)
    for s in (-5.7, -1.2, 1.2, 5.7):
        front.window(s, 1.05, 0.7, 0.95, shutters=abs(s) < 5, cross=False)
    for s in (-5.0, -1.8, 1.8, 5.0):
        front.window(s, 2.95, 0.75, 1.0, cross=False)
        back.window(s, 2.95, 0.65, 0.9, cross=False)
        back.slit(s, 1.0, 1.9)
    for face in (right, left):
        face.window(0, 3.0, 0.75, 1.0, cross=False)
        face.window(0, 5.1, 0.55, 0.8, cross=False)
    part.chimney(0, -0.9, 5.0, 8.4, 1.3, 0.8)
    if lod == 0:
        part.loose(TIMBER).box(-0.9, 0.9, 0.42, 0.5, z1 + 0.05, z1 + 0.4, OAK)
        for x in (-0.75, 0.75):
            part.loose(TIMBER).box(x - 0.05, x + 0.05, -0.2, 0.42, z1 + 0.1, z1 + 0.35, OAK)
    return part


def barracks_medium(lod):
    """22 x 9 x 10.5 m: an upper floor reached from a timber gallery along the court front."""
    recess = 1.5
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 22, 9, 10.5, 6.5, RUBBLE, SLATES, recess)
    floor = 3.2
    for s in (-8.0, -2.7, 2.7, 8.0):
        front.door(s, 0.15, 1.2, 2.15)
        front.door(s + (0.9 if s < 0 else -0.9), floor + 0.1, 1.05, 2.0)
    for s in (-5.4, 0.0, 5.4):
        front.window(s, 1.1, 0.8, 1.0, cross=False)
        front.window(s, floor + 0.9, 0.85, 1.15)
    for s in (-9.0, -5.4, -1.8, 1.8, 5.4, 9.0):
        back.slit(s, 1.1, 2.1)
        back.window(s, floor + 0.9, 0.75, 1.1, cross=False)
    for face in (right, left):
        face.window(-1.6, floor + 0.9, 0.8, 1.1, cross=False)
        face.window(1.6, floor + 0.9, 0.8, 1.1, cross=False)
        face.window(0, 7.5, 0.7, 1.0, cross=False)
    wood, zf = part.loose(TIMBER), z1 + 1.3
    wood.box(x0, x1, floor, floor + 0.1, z1, zf + 0.08, OAK)
    posts = 9 if lod < 2 else 3
    for k in range(posts):
        x = x0 + 0.12 + (x1 - x0 - 0.24) * k / (posts - 1)
        wood.box(x - 0.09, x + 0.09, -0.6, 5.8, zf - 0.12, zf + 0.06, OAK)
        if lod == 0:
            wood.beam((x, floor - 0.12, z1), (x, floor - 0.12, zf), 0.14, 0.2, OLD_OAK, side=(1, 0, 0))
            for sign in (-1, 1):
                if x0 < x + sign * 0.8 < x1:
                    wood.beam((x, floor - 0.85, zf - 0.03), (x + sign * 0.7, floor - 0.1, zf - 0.03), 0.1, color=OLD_OAK)
    wood.box(x0, x1, floor + 1.0, floor + 1.1, zf - 0.08, zf + 0.04, OAK)
    if lod == 0:
        for k in range(68):
            x = x0 + 0.2 + (x1 - x0 - 0.4) * k / 67
            wood.box(x - 0.025, x + 0.025, floor + 0.1, floor + 1.0, zf - 0.05, zf + 0.0, OAK)
    # The main roof stops at the wall; a pent roof carries it over the gallery.
    part.slope(SLATES, (x0 - 0.2, 5.75, zf + 0.35), (x1 + 0.2, 5.75, zf + 0.35), (x1 + 0.2, 6.5, z1), (x0 - 0.2, 6.5, z1), 0.13)
    steps = (14, 5, 2)[lod]
    for k in range(steps):
        t = (k + 0.5) / steps
        x = 3.4 * t - 1.7
        wood.box(x - 0.16, x + 0.16, floor * t - 0.04, floor * t + 0.03, z1 + 0.1, zf - 0.2, OAK)
    if lod < 2:
        for z in (z1 + 0.1, zf - 0.2):
            wood.beam((-1.7, 0, z), (1.7, floor, z), 0.07, 0.26, OLD_OAK)
    for x in (-5.4, 5.4):
        part.chimney(x, -1.2, 7.0, 11.4, 1.4, 0.85)
    return part


def barracks_large(lod):
    """30 x 11 x 13.5 m: three floors on three stairs, each with its own door, dormers and a row of stacks."""
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 30, 11, 13.5, 8.9, RUBBLE, SLATES)
    floors = (0.0, 3.1, 6.0)
    part.band(x0, x1, z0, z1, floors[1] - 0.1, floors[1] + 0.12, 0.09)
    part.band(x0, x1, z0, z1, floors[2] - 0.1, floors[2] + 0.12, 0.09)
    bays = [-13.0 + 26.0 * k / 8 for k in range(9)]
    for k, s in enumerate(bays):
        if k % 3 == 1:
            front.door(s, 0.3, 1.45, 2.35, pointed=True, steps=1)
        else:
            front.window(s, 1.15, 0.8, 1.15, bars=True)
        for y in (floors[1] + 0.85, floors[2] + 0.75):
            front.window(s, y, 0.85, 1.3)
        if k % 2 == 0:
            back.window(s, floors[1] + 0.85, 0.8, 1.2, cross=False)
            back.window(s, floors[2] + 0.75, 0.8, 1.2, cross=False)
        back.slit(s, 1.2, 2.3)
    for face in (right, left):
        for s in (-2.6, 2.6):
            for y in (floors[1] + 0.85, floors[2] + 0.75):
                face.window(s, y, 0.8, 1.2, cross=False)
        face.window(0, 9.6, 0.85, 1.3)
        face.slit(0, 1.2, 2.3)
    if lod < 2:
        for s in (-8.13, -4.87, 4.87, 8.13):
            back.box(ASHLAR, s - 0.4, s + 0.4, -1.0, 6.4, -0.05, 0.38)
            back.prism(ASHLAR, [(s - 0.4, 6.4), (s + 0.4, 6.4), (s + 0.4, 7.0), (s - 0.4, 7.0)], -0.05, 0.12, DRESSED)
    for x in (-9.75, 0.0, 9.75):
        _dormer(part, x, z1 - 0.55, 8.9, 11.7, 1.9, 3.0, SLATES)
    for x in (-6.5, 6.5):
        part.chimney(x, -0.6, 11.5, 14.7, 1.9, 0.9)
    for x in (-13.6, 13.6):
        part.chimney(x, 0.0, 12.0, 14.7, 1.2, 0.9)
    return part


def curtain_barracks(lod, storeys):
    """An 8 m bay of a range built against the curtain (its back at -z): a pent roof falls toward the court."""
    part = Part(lod)
    x0, x1, z0, z1 = -4.0, 4.0, -3.0, 2.85
    eave, top = (5.35, 8.4) if storeys == 2 else (8.3, 11.4)
    solid = part.solid(RUBBLE)
    profile = [(z0, -2.0), (z1, -2.0), (z1, eave), (z0, top)]
    solid.hull([(x0, y, z) for z, y in profile], [(x1, y, z) for z, y in profile])
    front = part.face(solid, 0, z1, 0, 1)
    part.slope(TILES, (x0, eave - 0.18, z1 + 0.4), (x1, eave - 0.18, z1 + 0.4), (x1, top, z0), (x0, top, z0), 0.14)
    part.loose(RUBBLE).hull([(x0, -2.0, z1), (x1, -2.0, z1), (x1, -2.0, z1 + 0.22), (x0, -2.0, z1 + 0.22)],
                            [(x0, 0.5, z1), (x1, 0.5, z1), (x1, 0.5, z1 + 0.08), (x0, 0.5, z1 + 0.08)], WORN)
    front.door(-2.3, 0.15, 1.2, 2.1, steps=1)
    front.window(0.4, 1.05, 0.75, 1.0, cross=False)
    front.window(2.7, 1.05, 0.75, 1.0, cross=False)
    for k in range(1, storeys):
        for s in (-2.4, 0.0, 2.4):
            front.window(s, 2.75 * k + 0.85, 0.8, 1.15, shutters=k == 1 and lod == 0 and s == 0)
    # Loops look out where the range parts from a curving curtain.
    back = part.face(solid, 0, z0, 0, -1)
    for s in (-2.4, 2.4):
        back.slit(s, 2.75 * (storeys - 1) + 1.0, 2.75 * (storeys - 1) + 2.1)
    if lod < 2:
        for k in range(1, storeys):
            front.box(ASHLAR, -4.0, 4.0, 2.75 * k, 2.75 * k + 0.2, -0.05, 0.09, DRESSED)
        wood = part.loose(TIMBER)
        for k in range(11 if lod == 0 else 0):
            x = x0 + 0.36 + 0.728 * k
            wood.beam((x, eave - 0.24, z1 + 0.36), (x, eave + 0.06, z1 - 0.2), 0.11, 0.13, OLD_OAK, side=(1, 0, 0))
        wood.box(x0, x1, eave - 0.27, eave - 0.1, z1 + 0.36, z1 + 0.42, OAK)
    part.chimney(3.2, -1.7, eave + 0.8, top + 0.9, 0.95, 0.75)
    return part


def stables(lod):
    """18 x 8 x 6.5 m: a rubble range with wide doors and a hay loft."""
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 18, 8, 6.5, 3.5, RUBBLE, TILES)
    wood = part.loose(TIMBER)
    for s in (-4.6, 4.6):
        if lod == 0:
            front.cut([(s - 1.35, 0.0), (s + 1.35, 0.0), (s + 1.35, 2.75), (s - 1.35, 2.75)], 0.5, (0.1, 0.08, 0.06))
        else:
            front.box(TIMBER, s - 1.35, s + 1.35, 0, 2.75, -0.05, 0.05, OLD_OAK, upright=True)
        front.box(TIMBER, s - 1.65, s + 1.65, 2.75, 3.1, -0.1, 0.09, OAK)
        if lod < 2:
            # One leaf shut, one swung back against the wall.
            front.box(TIMBER, s - 1.35, s, 0.06, 2.72, -0.22, -0.12, DOOR, upright=True)
            front.box(TIMBER, s + 1.4, s + 2.72, 0.06, 2.72, 0.05, 0.14, DOOR, upright=True)
            if lod == 0:
                for y in (0.5, 2.2):
                    front.box(TIMBER, s - 1.35, s - 0.05, y - 0.07, y + 0.07, -0.12, -0.08, OLD_OAK)
                    front.box(TIMBER, s + 1.42, s + 2.7, y - 0.07, y + 0.07, 0.14, 0.18, OLD_OAK)
    for s in (-7.6, -1.6, 0.0, 1.6):
        front.window(s, 1.5, 0.75, 0.7, cross=False)
    for s in (-7.2, -4.3, -1.4, 1.4, 4.3, 7.2):
        back.slit(s, 1.5, 2.3)
    for face in (right, left):
        face.window(0, 3.7, 1.0, 1.2, cross=False, shutters=True)
        face.slit(-2.2, 1.5, 2.3)
        face.slit(2.2, 1.5, 2.3)
    _dormer(part, 0.0, z1 + 0.05, 3.2, 5.7, 1.9, 3.0, TILES, window=False)
    part.face(None, 0.0, z1 + 0.05, 0, 1).box(TIMBER, -0.5, 0.5, 3.45, 4.75, -0.02, 0.03, HOLLOW)
    wood.beam((0, 5.25, z1 - 0.5), (0, 5.25, z1 + 0.33), 0.16, color=OAK)
    if lod == 0:
        # Hay at the loft door, a trough and a hitching rail.
        part.loose(PLASTER).box(-0.42, 0.42, 3.45, 3.95, z1 - 0.2, z1 + 0.16, (0.95, 0.74, 0.32))
        stone = part.loose(ASHLAR)
        stone.box(-2.6, -0.6, 0.0, 0.55, z1 + 0.05, z1 + 0.17)
        stone.box(-2.6, -0.6, 0.0, 0.55, z1 + 0.35, z1 + 0.45)
        stone.box(-2.6, -2.48, 0.0, 0.55, z1 + 0.17, z1 + 0.35)
        stone.box(-0.72, -0.6, 0.0, 0.55, z1 + 0.17, z1 + 0.35)
        stone.box(-2.48, -0.72, 0.0, 0.4, z1 + 0.17, z1 + 0.35, (0.4, 0.5, 0.55))
        for x in (0.9, 2.3):
            wood.box(x - 0.06, x + 0.06, -0.4, 1.1, z1 + 0.28, z1 + 0.4, OAK)
        wood.box(0.8, 2.4, 0.92, 1.02, z1 + 0.29, z1 + 0.39, OAK)
    return part


def granary(lod):
    """14 x 9 x 9 m: a boarded store on a vented stone base, its corn hoisted to a door in the front gablet."""
    part = Part(lod)
    x0, x1, z0, z1, base, eave, top = -6.8, 6.8, -4.3, 3.1, 1.9, 5.5, 9.0
    stone = part.solid(RUBBLE)
    stone.box(x0, x1, -2.0, base, z0, z1)
    below = part.faces(stone, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=0.4, out=0.2)
    for face in below:
        half = 6.8 if face in below[:2] else 3.7
        for k in range(int(half / 1.15)):
            for sign in (-1, 1):
                s = sign * (0.9 + 1.5 * k)
                if abs(s) < half - 0.6 and not (face is below[0] and abs(s) < 1.6):
                    if lod == 0:
                        face.cut([(s - 0.3, 0.75), (s + 0.3, 0.75), (s + 0.3, 1.3), (s - 0.3, 1.3)], 0.5)
                        face.box(ASHLAR, s - 0.42, s + 0.42, 1.3, 1.52, -0.05, 0.04, DRESSED)
                    elif lod == 1:
                        face.box(ASHLAR, s - 0.3, s + 0.3, 0.75, 1.3, -0.05, 0.03, HOLLOW)
    part.band(x0, x1, z0, z1, base - 0.18, base, 0.1)
    mid = (z0 + z1) / 2
    peak = top - 0.2
    wall = part.solid(TIMBER)
    profile = [(z0 + 0.12, base), (z1 - 0.12, base), (z1 - 0.12, eave), (mid, peak), (z0 + 0.12, eave)]
    wall.hull([(x0 + 0.12, y, z) for z, y in profile], [(x1 - 0.12, y, z) for z, y in profile], (0.95, 0.88, 0.8), True)
    front, back, right, left = part.faces(wall, x0 + 0.12, x1 - 0.12, z0 + 0.12, z1 - 0.12)
    part.gable_roof(TILES, x0, x1, z0, z1, eave, top, over=0.36, verge=0.3)
    if lod < 2:
        # The frame shows outside the boards.
        for face, half in ((front, 6.68), (back, 6.68), (right, 3.58), (left, 3.58)):
            count = round(half * 2 / 1.9)
            for k in range(count + 1):
                s = -half + 2 * half * k / count
                face.box(TIMBER, s - 0.12, s + 0.12, base, eave, -0.02, 0.1, OLD_OAK)
            for y in (base + 0.1, (base + eave) / 2, eave - 0.12):
                face.box(TIMBER, -half, half, y - 0.1, y + 0.1, -0.02, 0.085, OLD_OAK)
    for face in (right, left):
        face.window(0, 6.0, 0.9, 1.1, cross=False, shutters=True)
    for s in (-4.8, 4.8):
        front.box(TIMBER, s - 0.55, s + 0.55, 4.0, 4.9, -0.02, 0.05, HOLLOW)
        if lod == 0:
            for k in range(5):
                front.box(TIMBER, s - 0.55, s + 0.55, 4.05 + 0.18 * k, 4.13 + 0.18 * k, 0.03, 0.13, OAK)
    # The way in: a stone stair to double doors, and the hoist over them.
    front.box(TIMBER, -1.0, 1.0, base, base + 2.2, 0.0, 0.09, DOOR, upright=True)
    if lod == 0:
        front.box(TIMBER, -0.02, 0.02, base, base + 2.2, 0.08, 0.12, HOLLOW)
        for y in (base + 0.4, base + 1.75):
            for a, b in ((-0.95, -0.1), (0.1, 0.95)):
                front.box(TIMBER, a, b, y - 0.05, y + 0.05, 0.09, 0.12, IRON)
    p = part.loose(ASHLAR)
    steps = (8, 4, 2)[lod]
    for k in range(steps):
        z = 4.45 - (4.45 - z1) * k / steps * 0.62
        p.box(-1.4, 1.4, -1.0, base * (k + 1) / steps, z1 - 0.05, z, WORN)
    _dormer(part, 0.0, z1 + 0.15, 4.75, 7.5, 2.1, 2.9, TILES, window=False)
    part.face(None, 0.0, z1 + 0.15, 0, 1).box(TIMBER, -0.6, 0.6, 4.95, 6.35, -0.02, 0.04, DOOR, upright=True)
    wood = part.loose(TIMBER)
    wood.beam((0, 6.8, z1 - 0.5), (0, 6.8, z1 + 1.15), 0.2, color=OAK)
    if lod == 0:
        wood.tube(0, z1 + 0.98, [(6.4, 0.1), (6.62, 0.1)], 8, IRON)
        wood.tube(0, z1 + 0.98, [(3.1, 0.02), (6.42, 0.02)], 5, (1.0, 0.9, 0.7))
        part.loose(PLASTER).tube(0, z1 + 0.98, [(2.55, 0.22), (2.75, 0.3), (3.1, 0.27), (3.3, 0.07)], 9, (0.95, 0.85, 0.68))
        for x, z in ((2.2, 3.75), (2.95, 3.95), (2.55, 3.35)):
            part.loose(PLASTER).tube(x, z, [(0, 0.3), (0.25, 0.36), (0.6, 0.3), (0.78, 0.08)], 9, (0.9, 0.8, 0.63))
        part.barrel(-2.3, 0, 3.75)
        part.barrel(-3.05, 0, 3.8)
    return part


def armory_smithy(lod):
    """14 x 8 x 7.5 m: an open forge under the left half of the roof, the locked armoury in the right."""
    part = Part(lod)
    x0, x1, z0, z1, eave, top, wall = -6.8, 6.8, -3.8, 3.8, 4.1, 7.5, 0.2
    mid, peak = 0.0, top - 0.2
    solid = part.solid(RUBBLE)
    profile = [(z0, -0.2), (z1, -0.2), (z1, eave), (mid, peak), (z0, eave)]
    solid.hull([(wall, y, z) for z, y in profile], [(x1, y, z) for z, y in profile])
    front, back, right, inner = part.faces(solid, wall, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=0.02, out=0.12)
    part.quoins(wall, x1, z0, z1, 0.0, eave)
    part.gable_roof(SLATES, x0, x1, z0, z1, eave, top, over=0.36, verge=0.3)
    front.door(-1.4, 0.15, 1.35, 2.3, pointed=True, steps=1)
    front.window(1.4, 1.5, 0.75, 1.0, bars=True)
    for s in (-1.8, 1.8):
        back.slit(s, 1.6, 2.9)
    right.window(-1.5, 1.6, 0.7, 0.9, bars=True)
    right.window(1.5, 1.6, 0.7, 0.9, bars=True)
    right.window(0, 5.0, 0.7, 0.9, cross=False)
    # The forge: a back wall, a gable wall, posts to the court, and the hearth against the back.
    rubble = part.loose(RUBBLE)
    rubble.box(x0, wall, -0.2, eave, z0, z0 + 0.6)
    rubble.box(x0, x0 + 0.6, -0.2, eave, z0 + 0.6, 0.6)
    gable = [(z0, eave), (z1, eave), (mid, peak)]
    part.loose(TIMBER).hull([(x0, y, z) for z, y in gable], [(x0 + 0.12, y, z) for z, y in gable], OAK, True)
    wood = part.loose(TIMBER)
    for x in (x0 + 0.15, -3.4, wall - 0.12):
        wood.box(x - 0.14, x + 0.14, 0.0, eave - 0.1, z1 - 0.3, z1 - 0.02, OAK)
        if lod < 2 and x < 0:
            wood.beam((x, eave - 1.3, z1 - 0.16), (x + 0.95, eave - 0.25, z1 - 0.16), 0.13, color=OAK)
            if x > x0 + 1:
                wood.beam((x, eave - 1.3, z1 - 0.16), (x - 0.95, eave - 0.25, z1 - 0.16), 0.13, color=OAK)
    wood.box(x0, wall, eave - 0.35, eave - 0.08, z1 - 0.3, z1 - 0.02, OAK)
    if lod < 2:
        for x in (-5.0, -3.4, -1.7):
            wood.box(x - 0.11, x + 0.11, eave - 0.12, eave + 0.1, z0 + 0.3, z1 - 0.1, OLD_OAK)
        stone = part.loose(ASHLAR)
        stone.box(-4.6, -2.6, 0.0, 0.85, z0 + 0.6, z0 + 1.9)
        stone.box(-4.4, -2.8, 0.85, 0.9, z0 + 0.8, z0 + 1.7, (0.07, 0.06, 0.06))
        part.loose(PLASTER).box(-3.85, -3.3, 0.88, 0.96, z0 + 1.0, z0 + 1.45, (1.0, 0.24, 0.05))
        stone.hull([(-4.7, 2.1, z0 + 0.6), (-2.5, 2.1, z0 + 0.6), (-2.5, 2.1, z0 + 2.0), (-4.7, 2.1, z0 + 2.0)],
                   [(-4.1, 4.4, z0 + 0.6), (-3.1, 4.4, z0 + 0.6), (-3.1, 4.4, z0 + 1.4), (-4.1, 4.4, z0 + 1.4)])
        for x in (-4.6, -2.75):
            stone.box(x, x + 0.16, 0.85, 2.12, z0 + 0.6, z0 + 0.95)
    part.chimney(-3.6, z0 + 1.0, 4.2, 8.6, 1.2, 0.9)
    if lod == 0:
        # Anvil on its block, the bellows, a quenching tub, spears and shields against the wall.
        wood.tube(-3.0, 0.2, [(0, 0.3), (0.55, 0.28)], 9, OLD_OAK)
        wood.box(-3.28, -2.72, 0.75, 0.9, 0.1, 0.3, IRON)
        wood.box(-3.12, -2.88, 0.55, 0.75, 0.13, 0.27, IRON)
        wood.hull([(-2.75, 0.77, 0.12), (-2.72, 0.9, 0.12), (-2.72, 0.9, 0.28), (-2.75, 0.77, 0.28)],
                  [(-2.4, 0.86, 0.18), (-2.4, 0.9, 0.18), (-2.4, 0.9, 0.22), (-2.4, 0.86, 0.22)], IRON)
        wood.hull([(-2.55, 0.95, z0 + 0.85), (-2.55, 1.15, z0 + 0.85), (-2.55, 1.15, z0 + 1.05), (-2.55, 0.95, z0 + 1.05)],
                  [(-1.2, 0.75, z0 + 0.65), (-1.2, 1.4, z0 + 0.65), (-1.2, 1.4, z0 + 1.45), (-1.2, 0.75, z0 + 1.45)], (0.75, 0.42, 0.28))
        wood.tube(-4.9, -0.6, [(0, 0.36), (0.6, 0.42)], 11, OAK)
        wood.box(-1.0, -0.2, 0.75, 0.85, -1.6, 1.4, OAK)
        for z in (-1.4, 1.2):
            wood.box(-0.95, -0.25, 0.0, 0.75, z - 0.06, z + 0.06, OLD_OAK)
        for k in range(5):
            wood.beam((-6.0, 0.0, -2.6 + 0.4 * k), (-6.15, 2.5, -2.6 + 0.4 * k), 0.045, color=OAK)
            wood.beam((-6.15, 2.5, -2.6 + 0.4 * k), (-6.17, 2.78, -2.6 + 0.4 * k), 0.07, 0.02, IRON)
        front.prism(PLASTER, [(3.0, 2.5), (3.0, 1.9), (2.65, 1.3), (2.3, 1.9), (2.3, 2.5)], 0.0, 0.07, (0.62, 0.07, 0.05))
    return part


def chapel(lod):
    """12 x 7 x 12.5 m: a buttressed nave along x with a polygonal apse at +x and a bell-cote over the west gable."""
    part = Part(lod)
    x0, x1, z0, z1, eave, top = -5.6, 3.6, -2.9, 2.9, 5.6, 9.6
    solid = part.gabled_block(ASHLAR, x0, x1, z0, z1, eave, top, base=-0.2)
    front, back, right, west = part.faces(solid, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=0.6, out=0.2, material=ASHLAR)
    part.band(x0, x1, z0, z1, 1.65, 1.85, 0.09, front=False)
    part.gable_roof(SLATES, x0 + 0.35, x1, z0, z1, eave, top, over=0.3, verge=0.05)
    bays = (-1.5, 1.05, 3.4)
    front.door(-3.0, 0.25, 1.3, 2.7, pointed=True, steps=1)
    for s in bays:
        front.lancets(s, 2.3, 1.05, 2.7)
    for s in (-3.4, -1.0, 1.4, 3.6):
        back.lancets(s, 2.3, 1.05, 2.7)
    west.lancets(0, 3.0, 1.9, 3.6, lights=3)
    for k, s in enumerate((-4.45, -2.2, -0.25, 2.2, 4.45)):
        for face, sign in ((front, 1), (back, -1)):
            if lod == 2 or (face is front and k == 1):
                continue
            q = sign * s
            face.box(ASHLAR, q - 0.28, q + 0.28, -1.0, 3.0, -0.05, 0.5)
            face.box(ASHLAR, q - 0.33, q + 0.33, 3.0, 3.12, -0.05, 0.56, DRESSED)
            face.box(ASHLAR, q - 0.28, q + 0.28, 3.12, 4.7, -0.05, 0.3)
            face.box(ASHLAR, q - 0.32, q + 0.32, 4.7, 4.84, -0.05, 0.35, DRESSED)
    # The apse: half an octagon, a little lower than the nave.
    apse = part.solid(ASHLAR)
    r, head = 2.35, 4.9
    plan = [(x1 - 0.1, -r), (x1 + 0.95, -r), (x1 + 2.1, -r * 0.45), (x1 + 2.1, r * 0.45), (x1 + 0.95, r), (x1 - 0.1, r)]
    apse.hull([(x, -2.0, z) for x, z in plan], [(x, head, z) for x, z in plan])
    for (ax, az), (bx, bz) in zip(plan[1:], plan[2:4] + plan[4:5]):
        face = part.face(apse, (ax + bx) / 2, (az + bz) / 2, bz - az, ax - bx)
        face.lancets(0, 2.3, 0.7, 2.1, lights=1)
    roof = part.loose(SLATES)
    peak = (x1 - 0.1, 8.2, 0.0)
    grown = [(x + (0.0 if i in (0, 5) else 0.22), z * 1.1) for i, (x, z) in enumerate(plan)]
    for (ax, az), (bx, bz) in zip(grown, grown[1:]):
        roof.face([(ax, head, az), (bx, head, bz), peak], centre=(x1 - 1, 0, 0))
    roof.face([(x, head, z) for x, z in grown], (0.3, 0.3, 0.3), centre=(x1, 9, 0))
    # West gable coping and the bell-cote.
    stone = part.loose(ASHLAR)
    for sign in (-1, 1):
        stone.hull([(x0 - 0.06, eave - 0.1, sign * 3.05), (x0 + 0.42, eave - 0.1, sign * 3.05), (x0 + 0.42, eave - 0.1, sign * 2.6), (x0 - 0.06, eave - 0.1, sign * 2.6)],
                   [(x0 - 0.06, top + 0.2, sign * 0.02), (x0 + 0.42, top + 0.2, sign * 0.02), (x0 + 0.42, top - 0.35, sign * 0.02), (x0 - 0.06, top - 0.35, sign * 0.02)], DRESSED)
    for a, b in ((-0.8, -0.42), (0.42, 0.8)):
        stone.box(x0 - 0.1, x0 + 0.55, 9.0, 11.2, a, b)
    stone.box(x0 - 0.1, x0 + 0.55, 9.0, 9.75, -0.42, 0.42)
    stone.box(x0 - 0.18, x0 + 0.63, 11.2, 11.36, -0.88, 0.88, DRESSED)
    ring = [(x0 - 0.12, -0.84), (x0 + 0.57, -0.84), (x0 + 0.57, 0.84), (x0 - 0.12, 0.84)]
    stone.hull([(x, 11.36, z) for x, z in ring], [(x, 12.2, z * 0.04) for x, z in ring])
    if lod < 2:
        wood = part.loose(TIMBER)
        part.loose(PLASTER).tube(x0 + 0.22, 0, [(10.0, 0.33), (10.1, 0.28), (10.45, 0.2), (10.66, 0.1)], 10, (0.45, 0.32, 0.12))
        wood.box(x0 + 0.16, x0 + 0.28, 10.66, 10.78, -0.44, 0.44, OAK)
        for x, y0 in ((x0 + 0.22, 12.15), (x1 - 0.1, 9.55)):
            wood.box(x - 0.035, x + 0.035, y0, y0 + 0.75, -0.035, 0.035, IRON)
            wood.box(x - 0.035, x + 0.035, y0 + 0.42, y0 + 0.49, -0.22, 0.22, IRON)
    return part


def infirmary(lod):
    """14 x 8 x 8 m: a limewashed ward with large windows and a small porch, set apart from the barracks."""
    part, _solid, (front, back, right, left), (x0, x1, z0, z1) = _range(lod, 14, 8, 8, 4.9, PLASTER, TILES, 0.9)
    for s in (-5.3, -2.75, 2.75, 5.3):
        front.window(s, 0.95, 0.95, 1.25, shutters=abs(s) < 5 and lod == 0)
        front.window(s, 3.1, 0.85, 1.15)
    front.window(0, 3.1, 0.85, 1.15)
    front.door(0, 0.15, 1.3, 2.15)
    for s in (-5.0, -1.7, 1.7, 5.0):
        back.window(s, 0.95, 0.9, 1.2)
        back.window(s, 3.1, 0.8, 1.05)
    for face in (right, left):
        face.window(-1.7, 3.1, 0.8, 1.05)
        face.window(1.7, 3.1, 0.8, 1.05)
        face.window(0, 5.4, 0.6, 0.85, cross=False)
    wood = part.loose(TIMBER)
    for x in (-1.15, 1.15):
        wood.box(x - 0.08, x + 0.08, 0.0, 2.45, z1 + 0.85, z1 + 1.01, OAK)
    for sign in (-1, 1):
        part.slope(TILES, (sign * 1.5, 2.4, z1 + 1.2), (sign * 1.5, 2.4, z1 - 0.02), (0, 3.0, z1 - 0.02), (0, 3.0, z1 + 1.2), 0.09)
    part.loose(ASHLAR).box(-1.35, 1.35, -1.0, 0.13, z1, z1 + 1.1, WORN)
    part.chimney(-3.4, -0.8, 5.5, 9.0, 1.2, 0.8)
    part.chimney(4.6, -0.8, 5.5, 9.0, 1.0, 0.8)
    if lod == 0:
        wood.box(1.75, 3.75, 0.42, 0.5, z1 + 0.15, z1 + 0.55, OAK)
        for x in (1.95, 3.55):
            wood.box(x - 0.05, x + 0.05, 0.0, 0.42, z1 + 0.2, z1 + 0.5, OAK)
    return part


def well_cistern(lod, roof=TILES):
    """5 x 5 x 4.5 m: a draw well under a tiled roof on four posts, in a paved square that drains to a sink."""
    part = Part(lod)
    stone, wood = part.loose(ASHLAR), part.loose(TIMBER)
    if lod == 0:
        for i in range(6):
            for j in range(6):
                a, b = -2.4 + 0.8 * i, -2.4 + 0.8 * j
                tone = 0.86 + 0.1 * math.sin(i * 3.1 + j * 5.7)
                if abs(a + 0.4) < 0.9 and abs(b + 0.4) < 0.9:
                    continue
                stone.box(a + 0.015, a + 0.785, -0.4, 0.17 + 0.012 * math.sin(i * 7 + j * 3), b + 0.015, b + 0.785, (tone, tone, tone * 0.97))
    stone.box(-2.45, 2.45, -2.0, 0.14, -2.45, -0.8, WORN)
    stone.box(-2.45, 2.45, -2.0, 0.14, 0.8, 2.45, WORN)
    stone.box(-2.45, -0.8, -2.0, 0.14, -0.8, 0.8, WORN)
    stone.box(0.8, 2.45, -2.0, 0.14, -0.8, 0.8, WORN)
    # An octagonal curb round an open shaft, its water two metres down.
    n = 8
    for k in range(n):
        a0, a1 = 2 * math.pi * (k - 0.5) / n, 2 * math.pi * (k + 0.5) / n
        def quad(r0, r1, y):
            return [(r * math.cos(a), y, r * math.sin(a)) for r, a in ((r0, a0), (r1, a0), (r1, a1), (r0, a1))]
        stone.hull(quad(0.78, 1.2, -1.9), quad(0.78, 1.12, 0.85))
        if lod < 2:
            stone.hull(quad(0.72, 1.2, 0.85), quad(0.72, 1.2, 1.0), DRESSED)
    stone.face([(0.9 * math.cos(2 * math.pi * k / 8), -1.6, 0.9 * math.sin(2 * math.pi * k / 8)) for k in range(8)],
               (0.1, 0.16, 0.19), centre=(0, -5, 0))
    for x in (-1.75, 1.75):
        for z in (-1.75, 1.75):
            wood.box(x - 0.1, x + 0.1, 0.0, 3.05, z - 0.1, z + 0.1, OAK)
            if lod < 2:
                stone.box(x - 0.2, x + 0.2, 0.0, 0.36, z - 0.2, z + 0.2, DRESSED)
                wood.beam((x, 2.2, z), (x * 0.55, 2.98, z), 0.09, color=OLD_OAK)
                wood.beam((x, 2.2, z), (x, 2.98, z * 0.55), 0.09, color=OLD_OAK, side=(1, 0, 0))
    for q in (-1.75, 1.75):
        wood.box(-1.95, 1.95, 2.95, 3.12, q - 0.09, q + 0.09, OAK)
        wood.box(q - 0.09, q + 0.09, 2.95, 3.12, -1.95, 1.95, OAK)
    part.hipped_roof(roof, -1.95, 1.95, -1.95, 1.95, 3.1, 4.4, over=0.3)
    if lod < 2:
        # Windlass, rope and bucket.
        for x in (-1.28, 1.28):
            wood.box(x - 0.08, x + 0.08, 0.0, 1.95, -0.09, 0.09, OAK)
        sides = 10 if lod == 0 else 6
        for k in range(sides):
            a0, a1 = 2 * math.pi * k / sides, 2 * math.pi * (k + 1) / sides
            wood.hull([(-1.3, 1.78, 0), (-1.3, 1.78 + 0.14 * math.sin(a0), 0.14 * math.cos(a0)), (-1.3, 1.78 + 0.14 * math.sin(a1), 0.14 * math.cos(a1))],
                      [(1.3, 1.78, 0), (1.3, 1.78 + 0.14 * math.sin(a0), 0.14 * math.cos(a0)), (1.3, 1.78 + 0.14 * math.sin(a1), 0.14 * math.cos(a1))], OAK)
        wood.box(1.36, 1.41, 1.45, 1.8, -0.03, 0.03, IRON)
        wood.box(1.36, 1.7, 1.43, 1.48, -0.03, 0.03, IRON)
        wood.tube(0, 0.14, [(1.1, 0.02), (1.75, 0.02)], 5, (1.0, 0.9, 0.7))
        wood.tube(0, 0.14, [(0.72, 0.15), (1.08, 0.19)], 10, OAK)
    if lod == 0:
        part.barrel(-1.1, 0.17, 1.75, 0.28, 0.6)
        for k in range(2):
            wood.tube(1.0 + 0.45 * k, 1.9, [(0.17, 0.14), (0.52, 0.18)], 10, OAK)
    return part


def guard_post(lod):
    """5 x 5 x 5 m: the watch's lodge by the gate, one room and a pyramid of tiles."""
    part = Part(lod)
    x0, x1, z0, z1, eave = -2.35, 2.35, -2.35, 1.6, 2.75
    solid = part.solid(RUBBLE)
    solid.box(x0, x1, -0.2, eave, z0, z1)
    front, back, right, left = part.faces(solid, x0, x1, z0, z1)
    part.plinth(x0, x1, z0, z1, top=0.4, out=0.12)
    part.quoins(x0, x1, z0, z1, 0.4, eave)
    front.door(-0.9, 0.12, 1.05, 2.05)
    front.window(1.15, 1.05, 0.7, 0.9, cross=False, shutters=False)
    right.window(0, 1.05, 0.65, 0.85, cross=False)
    left.window(0, 1.05, 0.65, 0.85, cross=False)
    back.slit(0, 1.2, 2.2)
    part.hipped_roof(TILES, x0, x1, z0, z1, eave, 4.95, over=0.35)
    part.chimney(1.3, -1.35, 3.0, 5.2, 0.7, 0.6)
    wood = part.loose(TIMBER)
    # A pent roof over the bench where the watch sits.
    part.slope(TILES, (x0 - 0.1, 2.05, 2.75), (x1 + 0.1, 2.05, 2.75), (x1 + 0.1, 2.62, z1), (x0 - 0.1, 2.62, z1), 0.09)
    for x in (x0 + 0.1, x1 - 0.1):
        wood.box(x - 0.07, x + 0.07, 0.0, 2.05, 2.42, 2.56, OAK)
    if lod == 0:
        wood.box(0.35, 2.0, 0.42, 0.5, z1 + 0.1, z1 + 0.45, OAK)
        for x in (0.5, 1.85):
            wood.box(x - 0.05, x + 0.05, 0.0, 0.42, z1 + 0.14, z1 + 0.41, OAK)
        for k in range(3):
            x = -2.2 + 0.18 * k
            wood.beam((x, 0.0, z1 + 0.45), (x, 1.95, z1 + 0.08), 0.045, color=OAK)
    return part


BUILDINGS = {
    "fort.keep-tower.large": (keep_large, (16, 26, 14)),
    "fort.keep-tower.small": (keep_small, (10, 18, 10)),
    "fort.officers-hall": (officers_hall, (18, 11, 10)),
    "fort.barracks.small": (barracks_small, (14, 7.5, 7)),
    "fort.barracks.medium": (barracks_medium, (22, 10.5, 9)),
    "fort.barracks.large": (barracks_large, (30, 13.5, 11)),
    "fort.curtain-barracks.module": (lambda lod: curtain_barracks(lod, 2), (8, 8.5, 6)),
    "fort.curtain-barracks.module-3": (lambda lod: curtain_barracks(lod, 3), (8, 11.5, 6)),
    "fort.stables": (stables, (18, 6.5, 8)),
    "fort.granary": (granary, (14, 9, 9)),
    "fort.armory-smithy": (armory_smithy, (14, 7.5, 8)),
    "fort.chapel": (chapel, (12, 12.5, 7)),
    "fort.infirmary": (infirmary, (14, 8, 8)),
    "fort.well-cistern": (well_cistern, (5, 4.5, 5)),
    "fort.guard-post": (guard_post, (5, 5, 5)),
}
