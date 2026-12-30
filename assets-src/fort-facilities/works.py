"""The fort's defensive works: towers and the gatehouse in stackable pieces, the drawbridge and the curtain's loops.

Towers and gates stand at any height on any slope, so each is cut into pieces the City Editor stacks: a battered foot
that runs far below the ground, storeys two metres high (one repeat of the masonry map, so the courses run through) and
a head. +z is the field side; x runs along the curtain.

Sources: the towers of Carcassonne's inner ward and Haut-Koenigsbourg (tiled cones behind a crenellated walk), the
machicolated heads of Pierrefonds and Raglan, the gate towers of Tattershall and Bodiam (portcullis, murder holes,
pairs of ledged leaves), and the turning bridges of 14th-century gatehouses hung on chains from the gate wall.
"""

import math

from model import (ASHLAR, DOOR, DRESSED, HOLLOW, IRON, OAK, OLD_OAK, PLASTER, SLATES, TILES, TIMBER, WHITE, WORN, Part)

# The size the kit's drum and square towers are drawn at; the City Editor scales the plan to the tower's radius.
RADIUS = 4.4
FOOT_TOP = 2.0
FOOT_DEPTH = 12.0
STOREY = 2.0
HEAD = 4.0
SEGMENTS = (32, 18, 10)


def _radial(part, solid, degrees, radius):
    angle = math.radians(degrees)
    return part.face(solid, radius * math.cos(angle), radius * math.sin(angle), math.cos(angle), math.sin(angle))


def _ring_blocks(part, count, inner, outer, y0, y1, share, color=WHITE, phase=0.0):
    """`count` blocks round a circle, each filling `share` of its step."""
    p = part.loose(ASHLAR)
    step = 2 * math.pi / count
    for k in range(count):
        a0, a1 = phase + step * (k + 0.5 - share / 2), phase + step * (k + 0.5 + share / 2)
        plan = [(inner * math.cos(a0), inner * math.sin(a0)), (outer * math.cos(a0), outer * math.sin(a0)),
                (outer * math.cos(a1), outer * math.sin(a1)), (inner * math.cos(a1), inner * math.sin(a1))]
        p.hull([(x, y0, z) for x, z in plan], [(x, y1, z) for x, z in plan], color)


def _ring_wall(part, segments, inner, outer, y0, y1, color=WHITE):
    _ring_blocks(part, segments, inner, outer, y0, y1, 1.0, color)


def drum_foot(lod):
    part = Part(lod)
    n = SEGMENTS[lod]
    part.solid(ASHLAR).tube(0, 0, [(-FOOT_DEPTH, RADIUS + 1.5), (0.0, RADIUS + 0.5), (FOOT_TOP - 0.3, RADIUS + 0.06),
                                   (FOOT_TOP, RADIUS + 0.06)], n)
    if lod < 2:
        part.loose(ASHLAR).tube(0, 0, [(FOOT_TOP - 0.3, RADIUS + 0.06), (FOOT_TOP - 0.22, RADIUS + 0.19),
                                       (FOOT_TOP - 0.08, RADIUS + 0.19), (FOOT_TOP, RADIUS + 0.05)], n, DRESSED)
    return part


def drum_storey(lod, loops):
    part = Part(lod)
    solid = part.solid(ASHLAR)
    solid.tube(0, 0, [(0.0, RADIUS), (STOREY, RADIUS)], SEGMENTS[lod])
    for degrees in loops:
        _radial(part, solid, degrees, RADIUS * (1.0 if lod == 0 else 0.995)).slit(0, 0.25, 1.75, cross=True)
    return part


def _drum_head(part):
    """The last four metres under the wall walk, y = 0 at the walk: corbels, a machicolated breastwork, merlons."""
    lod, n = part.lod, SEGMENTS[part.lod]
    out = RADIUS + 0.5
    solid = part.solid(ASHLAR)
    solid.tube(0, 0, [(-HEAD, RADIUS), (-2.6, RADIUS), (-1.3, RADIUS), (0.0, RADIUS)], n)
    for degrees in (35, 90, 145, 215, 325):
        _radial(part, solid, degrees, RADIUS).slit(0, -3.2, -1.7, cross=degrees == 90)
    if lod < 2:
        part.loose(ASHLAR).tube(0, 0, [(-HEAD, RADIUS + 0.02), (-HEAD + 0.06, RADIUS + 0.12),
                                       (-HEAD + 0.2, RADIUS + 0.12), (-HEAD + 0.26, RADIUS + 0.02)], n, DRESSED)
    if lod == 0:
        for i in range(3):
            _ring_blocks(part, 26, RADIUS - 0.1, RADIUS + 0.5 * (i + 1) / 3, -0.9 + 0.3 * i, -0.6 + 0.3 * i, 0.42,
                         DRESSED if i == 2 else WHITE)
    elif lod == 1:
        part.loose(ASHLAR).tube(0, 0, [(-0.9, RADIUS), (0.0, out)], n)
    breast = 1.05 if lod < 2 else 1.5
    _ring_wall(part, n, out - 0.5, out, 0.0, breast)
    if lod < 2:
        merlons = 15
        _ring_blocks(part, merlons, out - 0.5, out, breast, breast + 0.95, 0.58)
        if lod == 0:
            _ring_blocks(part, merlons, out - 0.56, out + 0.06, breast + 0.95, breast + 1.06, 0.63, DRESSED)
            # The town-side door from the wall walk is lost in the curtain; a trap leads up to the platform.
            part.loose(TIMBER).box(-0.5, 0.5, 0.0, 0.09, -2.0, -1.0, DOOR)
    return part


def drum_head_open(lod):
    part = _drum_head(Part(lod))
    if lod == 0:
        # A brazier and stacked shot for the watch.
        part.loose(TIMBER).tube(1.6, 0.8, [(0.55, 0.22), (0.95, 0.36)], 8, IRON)
        for k in range(3):
            a = k * 2 * math.pi / 3
            part.loose(TIMBER).beam((1.6 + 0.34 * math.cos(a), 0, 0.8 + 0.34 * math.sin(a)),
                                    (1.6 + 0.2 * math.cos(a), 0.6, 0.8 + 0.2 * math.sin(a)), 0.05, color=IRON)
        part.barrel(-1.8, 0.0, -0.6)
    return part


def drum_head_roofed(lod):
    """The walk runs round a turret under a tiled cone."""
    part = _drum_head(Part(lod))
    n, r = SEGMENTS[lod], RADIUS - 1.35
    solid = part.solid(ASHLAR)
    solid.tube(0, 0, [(0.0, r), (2.5, r)], n)
    for degrees in (20, 90, 160, 270):
        _radial(part, solid, degrees, r).window(0, 0.95, 0.5, 0.75, cross=False)
    part.loose(TILES).tube(0, 0, [(2.32, r + 0.45), (2.9, r - 0.12), (6.9, 0.07)], n, bottom=True)
    if lod < 2:
        part.loose(TIMBER).tube(0, 0, [(2.26, r + 0.4), (2.36, r + 0.43)], n, OLD_OAK)
        part.loose(TIMBER).tube(0, 0, [(6.7, 0.13), (6.95, 0.1), (7.05, 0.17), (7.2, 0.17), (7.3, 0.05), (8.1, 0.02)], 8,
                                IRON)
    if lod == 0:
        # A small gabled louvre in the cone toward the court.
        wood = part.loose(TIMBER)
        wood.box(-0.38, 0.38, 3.3, 4.1, -2.35, -1.3, OAK)
        wood.box(-0.26, 0.26, 3.42, 4.0, -2.38, -2.34, HOLLOW)
        for sign in (-1, 1):
            part.slope(TILES, (sign * 0.5, 4.0, -2.5), (sign * 0.5, 4.0, -0.9), (0, 4.5, -0.9), (0, 4.5, -2.5), 0.08)
    return part


def drum_head_gun(lod):
    """An artillery tower's head: guns under the platform, a thick low breastwork cut by splayed embrasures over it."""
    part = Part(lod)
    n, out = SEGMENTS[lod], RADIUS + 0.12
    solid = part.solid(ASHLAR)
    solid.tube(0, 0, [(-HEAD, RADIUS), (-2.6, RADIUS), (-1.3, RADIUS), (0.0, RADIUS)], n)
    for degrees in (30, 90, 150):
        face = _radial(part, solid, degrees, RADIUS)
        # A gun port: a round throat in a wide-mouthed, dressed splay.
        face.arch(0, -2.6, 1.3, 0.85, pointed=False, ring=0.22, depth=0.7, hood=False)
        if lod == 0:
            a = math.radians(degrees)
            x, z = math.cos(a), math.sin(a)
            part.loose(TIMBER).beam((x * (RADIUS - 0.6), -2.3, z * (RADIUS - 0.6)), (x * (RADIUS + 0.15), -2.3, z * (RADIUS + 0.15)), 0.26, color=IRON)
    if lod < 2:
        part.loose(ASHLAR).tube(0, 0, [(-0.4, RADIUS + 0.02), (-0.32, RADIUS + 0.17), (-0.12, RADIUS + 0.17), (0.0, out)], n, DRESSED)
    _ring_wall(part, n, out - 1.2, out, 0.0, 0.7)
    if lod < 2:
        _ring_blocks(part, 8, out - 1.2, out, 0.7, 1.5, 0.74)
        if lod == 0:
            _ring_blocks(part, 8, out - 1.24, out + 0.05, 1.5, 1.6, 0.76, DRESSED)
            for degrees in (0, 45, 90, 135, 180):
                _gun(part, math.cos(math.radians(degrees)) * 2.3, math.sin(math.radians(degrees)) * 2.3, 90 - degrees)
    return part


def _gun(part, x, z, turn=0.0):
    """A bronze gun on a two-wheeled carriage, its muzzle toward +z before `turn` (degrees about y)."""
    wood, metal, lod = part.loose(TIMBER), part.loose(PLASTER), part.lod
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))

    def at(p):
        return (x + p[0] * c + p[2] * s, p[1], z - p[0] * s + p[2] * c)

    bronze, sides = (0.3, 0.24, 0.13), 10 if lod == 0 else 6

    def barrel(z0, r0, z1, r1):
        def ring(q, r):
            return [at((r * math.cos(2 * math.pi * k / sides), 0.78 + 0.03 * q + r * math.sin(2 * math.pi * k / sides), q)) for k in range(sides)]
        metal.hull(ring(z0, r0), ring(z1, r1), bronze)

    barrel(-0.75, 0.2, 0.1, 0.18)
    barrel(0.1, 0.165, 1.25, 0.12)
    if lod == 2:
        return
    barrel(1.25, 0.16, 1.36, 0.15)
    barrel(-0.82, 0.215, -0.72, 0.215)
    barrel(-0.98, 0.07, -0.82, 0.09)
    for side in (-1, 1):
        wood.beam(at((side * 0.24, 0.62, 0.45)), at((side * 0.18, 0.14, -1.7)), 0.1, 0.24, OAK, side=(0, 1, 0))
        # Spoked wheels.
        q, r, count = side * 0.62, 0.52, 12 if lod == 0 else 8
        rim = [(q, 0.52 + r * math.sin(2 * math.pi * k / count), 0.2 + r * math.cos(2 * math.pi * k / count)) for k in range(count)]
        for k in range(count):
            wood.beam(at(rim[k]), at(rim[(k + 1) % count]), 0.09, 0.09, OLD_OAK, side=(0, 1, 0))
            if lod == 0 and k % 2 == 0:
                wood.beam(at((q, 0.52, 0.2)), at(rim[k]), 0.05, 0.05, OAK, side=(0, 1, 0))
    wood.beam(at((-0.72, 0.52, 0.2)), at((0.72, 0.52, 0.2)), 0.11, color=IRON, side=(0, 1, 0))


def cannon(lod):
    part = Part(lod)
    _gun(part, 0, 0)
    if lod == 0:
        # Shot piled beside the trail.
        for x, y, z in ((1.15, 0.09, -0.6), (1.34, 0.09, -0.6), (1.15, 0.09, -0.41), (1.34, 0.09, -0.41), (1.245, 0.23, -0.505)):
            part.loose(PLASTER).tube(x, z, [(y - 0.08, 0.04), (y, 0.095), (y + 0.08, 0.04)], 7, (0.1, 0.1, 0.11))
    return part


def sentry_box(lod):
    """A stone sentry box corbelled off a bastion's salient, y = 0 at the rampart, its door to the rear."""
    part = Part(lod)
    n, r = (12, 8, 6)[lod], 0.95
    stone = part.loose(ASHLAR)
    stone.tube(0, 0, [(-1.7, 0.12), (-1.1, 0.5), (-0.5, 0.85), (0.0, r + 0.12), (0.16, r + 0.12)], n)
    # Eight sides less the door's.
    for k in range(8):
        a0, a1 = math.pi / 4 * (k + 0.5), math.pi / 4 * (k + 1.5)
        middle = (a0 + a1) / 2
        if math.sin(middle) < -0.9:
            low = 2.0
        else:
            low = 0.16
        def quad(y, q0=r - 0.2, q1=r):
            return [(q * math.cos(a), y, q * math.sin(a)) for q, a in ((q0, a0), (q1, a0), (q1, a1), (q0, a1))]
        stone.hull(quad(low), quad(2.35))
        if low < 1 and k % 2 and lod < 2:
            face = part.face(None, r * 0.93 * math.cos(middle), r * 0.93 * math.sin(middle), math.cos(middle), math.sin(middle))
            face.box(ASHLAR, -0.08, 0.08, 1.2, 1.75, -0.05, 0.03, HOLLOW)
    stone.tube(0, 0, [(2.35, r + 0.12), (2.5, r + 0.12)], n, DRESSED)
    stone.tube(0, 0, [(2.5, r + 0.05), (2.95, 0.72), (3.25, 0.32), (3.38, 0.1)], n)
    if lod < 2:
        stone.tube(0, 0, [(3.36, 0.08), (3.5, 0.17), (3.66, 0.12), (3.74, 0.03)], 8, DRESSED)
    return part


# Square towers ------------------------------------------------------------------------------------------------


def square_foot(lod):
    part = Part(lod)
    r = RADIUS
    solid = part.solid(ASHLAR)
    ring = lambda q, y: [(-q, y, -q), (q, y, -q), (q, y, q), (-q, y, q)]  # noqa: E731
    solid.hull(ring(r + 1.3, -FOOT_DEPTH), ring(r + 0.06, FOOT_TOP), WHITE)
    part.band(-r, r, -r, r, FOOT_TOP - 0.24, FOOT_TOP, 0.18)
    return part


def square_storey(lod, loops):
    part = Part(lod)
    r = RADIUS
    solid = part.solid(ASHLAR)
    solid.box(-r, r, 0, STOREY, -r, r)
    if loops:
        front, _back, right, left = part.faces(solid, -r, r, -r, r)
        front.slit(0, 0.25, 1.75, cross=True)
        right.slit(-1.4, 0.25, 1.75)
        left.slit(1.4, 0.25, 1.75)
    return part


def square_head(lod):
    part = Part(lod)
    r, out = RADIUS, 0.45
    solid = part.solid(ASHLAR)
    solid.box(-r, r, -HEAD, 0.0, -r, r)
    faces = part.faces(solid, -r, r, -r, r)
    for face in faces:
        for s in (-1.9, 1.9):
            face.slit(s, -3.2, -1.7)
        part.corbels(face, -r, r, 0.0, out)
    part.band(-r, r, -r, r, -HEAD, -HEAD + 0.24, 0.12)
    part.crenels(-r - out, r + out, -r - out, r + out, -0.02)
    q = r - 1.3
    part.solid(ASHLAR).box(-q, q, 0.0, 1.7, -q, q)
    part.hipped_roof(TILES, -q, q, -q, q, 1.7, 5.2)
    return part


# The gatehouse ------------------------------------------------------------------------------------------------

GATE_WIDTH = 4.5
GATE_HALF = 5.1
GATE_FRONT = 3.3
GATE_BACK = -3.1
PASSAGE_TOP = 6.0


def gate_passage(lod):
    """The passage storey, y = 0 at the roadway: pointed arches front and back, the portcullis half raised in its
    groove, and both leaves standing open against the walls."""
    part = Part(lod)
    half, spring, crown = GATE_WIDTH / 2, 2.6, 4.7
    for sign in (-1, 1):
        x0, x1 = sorted((sign * half, sign * GATE_HALF))
        solid = part.solid(ASHLAR)
        solid.box(x0, x1, -10.0, PASSAGE_TOP, GATE_BACK, GATE_FRONT)
        front = part.face(solid, (x0 + x1) / 2, GATE_FRONT, 0, 1)
        front.slit(0, 1.5, 3.1, cross=True)
        side = part.face(solid, sign * GATE_HALF, 0, sign, 0)
        side.slit(-sign * 1.9, 3.0, 4.5)
        # Battered buttresses at the outer corners, clear of the road.
        p = part.loose(ASHLAR)
        b0, b1 = sorted((sign * (GATE_HALF - 0.9), sign * (GATE_HALF + 0.25)))
        p.hull([(b0, -10.0, GATE_FRONT - 0.2), (b1, -10.0, GATE_FRONT - 0.2), (b1, -10.0, GATE_FRONT + 1.5),
                (b0, -10.0, GATE_FRONT + 1.5)],
               [(b0, 4.4, GATE_FRONT - 0.2), (b1, 4.4, GATE_FRONT - 0.2), (b1, 4.4, GATE_FRONT + 0.1),
                (b0, 4.4, GATE_FRONT + 0.1)])
        # A guard's doorway inside the passage.
        inner = part.face(solid, sign * half, 0, -sign, 0)
        if lod == 0:
            inner.door(sign * 1.55, 0.1, 0.95, 2.0)
            for z in (GATE_FRONT, GATE_BACK):
                p.box(x0 - 0.04, x1 + 0.04, 0.0, 0.35, z - 0.06, z + 0.08, DRESSED)
    part.loose(ASHLAR).box(-half, half, -10.0, -0.03, GATE_BACK, GATE_FRONT, WORN)
    # The vault: a pointed arch extruded through the block, in strips between the intrados and the storey above.
    steps = (7, 3, 1)[lod]
    outline = []
    for k in range(steps + 1):
        angle = math.pi / 3 * k / steps
        outline.append((GATE_WIDTH * math.cos(angle) - half, spring + (crown - spring) * math.sin(angle) / math.sin(math.pi / 3)))
    p = part.loose(ASHLAR)
    for sign in (-1, 1):
        for (xa, ya), (xb, yb) in zip(outline, outline[1:]):
            ring = [(sign * xa, ya), (sign * xb, yb), (sign * xb, PASSAGE_TOP), (sign * xa, PASSAGE_TOP)]
            p.hull([(x, y, GATE_BACK) for x, y in ring], [(x, y, GATE_FRONT) for x, y in ring])
    if lod < 2:
        # Moulded arch rings on both faces.
        for z, nz in ((GATE_FRONT, 1), (GATE_BACK, -1)):
            for sign in (-1, 1):
                for i, ((xa, ya), (xb, yb)) in enumerate(zip(outline, outline[1:])):
                    grow = lambda x, y: (x + 0.34 * x / half, y + 0.4 * (y - spring) / 2.4)  # noqa: E731
                    (oxa, oya), (oxb, oyb) = grow(xa, ya), grow(xb, yb)
                    quad = [(sign * xa, ya), (sign * oxa, oya), (sign * oxb, oyb), (sign * xb, yb)]
                    z0, z1 = sorted((z - nz * 0.05, z + nz * 0.1))
                    p.hull([(x, y, z0) for x, y in quad], [(x, y, z1) for x, y in quad],
                           DRESSED if i % 2 else (1.05, 1.03, 1.0))
    wood = part.loose(TIMBER)
    if lod < 2:
        # Portcullis: a lattice shod with iron, drawn up so that a mounted man passes under it.
        z, low = 2.2, 3.15
        for k in range(9 if lod == 0 else 5):
            x = -half + 0.2 + (GATE_WIDTH - 0.4) * k / (8 if lod == 0 else 4)
            limit = spring + (crown - spring) * math.sqrt(max(0.0, 1 - (abs(x) / half) ** 1.7))
            if limit <= low + 0.3:
                continue
            wood.box(x - 0.055, x + 0.055, low, limit, z - 0.06, z + 0.06, OLD_OAK)
            wood.hull([(x - 0.01, low - 0.24, z - 0.01), (x + 0.01, low - 0.24, z - 0.01), (x + 0.01, low - 0.24, z + 0.01),
                       (x - 0.01, low - 0.24, z + 0.01)],
                      [(x - 0.055, low, z - 0.06), (x + 0.055, low, z - 0.06), (x + 0.055, low, z + 0.06),
                       (x - 0.055, low, z + 0.06)], IRON)
        for y in (3.3, 3.75, 4.2):
            w = half * (1 - max(0.0, (y - spring) / (crown - spring)) ** 1.6) + 0.12
            wood.box(-w, w, y - 0.05, y + 0.05, z - 0.1, z + 0.1, OLD_OAK)
        # The leaves, folded back along the passage walls behind the portcullis.
        for sign in (-1, 1):
            x0, x1 = sorted((sign * (half - 0.05), sign * (half - 0.17)))
            wood.box(x0, x1, 0.12, 3.0, -2.35, -0.3, DOOR, upright=True)
            if lod == 0:
                y0, y1 = sorted((sign * (half - 0.17), sign * (half - 0.21)))
                for y in (0.5, 1.6, 2.7):
                    wood.box(y0, y1, y - 0.06, y + 0.06, -2.35, -0.35, IRON)
    return part


def gate_storey(lod):
    """Two metres of the gate tower between the passage and the head: loops only."""
    part = Part(lod)
    solid = part.solid(ASHLAR)
    solid.box(-GATE_HALF, GATE_HALF, 0.0, STOREY, GATE_BACK, GATE_FRONT)
    front, back, _right, _left = part.faces(solid, -GATE_HALF, GATE_HALF, GATE_BACK, GATE_FRONT)
    for s in (-3.4, 3.4):
        front.slit(s, 0.25, 1.75, cross=True)
    back.window(0, 0.4, 0.7, 1.1)
    return part


def gate_head(lod):
    """The gate chamber's last four metres, y = 0 at the walk: windows to the court, a coat of arms and a
    machicolation over the gate, battlements, and a hipped roof behind them."""
    part = Part(lod)
    out = 0.5
    solid = part.solid(ASHLAR)
    solid.box(-GATE_HALF, GATE_HALF, -HEAD, 0.0, GATE_BACK, GATE_FRONT)
    faces = part.faces(solid, -GATE_HALF, GATE_HALF, GATE_BACK, GATE_FRONT)
    front, back, right, left = faces
    for s in (-3.3, 3.3):
        front.slit(s, -3.2, -1.7, cross=True)
        back.window(s, -3.0, 0.85, 1.4)
    back.window(0, -3.0, 0.85, 1.4)
    right.slit(0, -3.2, -1.7)
    left.slit(0, -3.2, -1.7)
    if lod < 2:
        front.box(ASHLAR, -0.75, 0.75, -3.35, -1.55, -0.05, 0.1, DRESSED)
        shield = [(-0.42, -1.9), (-0.42, -2.5), (0.0, -3.1), (0.42, -2.5), (0.42, -1.9)]
        front.prism(PLASTER, list(reversed(shield)), 0.08, 0.17, (0.62, 0.07, 0.05))
        front.prism(PLASTER, [(-0.42, -2.2), (0.42, -2.45), (0.42, -2.25), (-0.42, -2.0)], 0.17, 0.2, (0.95, 0.68, 0.16))
    for face, s in ((front, GATE_HALF), (back, GATE_HALF), (right, 3.2), (left, 3.2)):
        part.corbels(face, -s, s, 0.0, out)
    part.band(-GATE_HALF, GATE_HALF, GATE_BACK, GATE_FRONT, -HEAD, -HEAD + 0.24, 0.12)
    part.crenels(-GATE_HALF - out, GATE_HALF + out, GATE_BACK - out, GATE_FRONT + out, -0.02)
    # The roof keeps clear of the towers that flank a gate three metres from its middle.
    x, z0, z1 = 2.7, GATE_BACK + 0.9, GATE_FRONT - 0.9
    part.solid(ASHLAR).box(-x, x, 0.0, 1.5, z0, z1)
    part.hipped_roof(SLATES, -x, x, z0, z1, 1.5, 4.2)
    if lod == 0:
        for s in (-1.1, 1.1):
            pole = part.loose(TIMBER)
            pole.tube(s, (z0 + z1) / 2, [(1.6, 0.05), (6.6, 0.03)], 6, OAK)
            part.loose(PLASTER).hull([(s + 0.03, 5.6, (z0 + z1) / 2 - 0.01), (s + 0.03, 6.5, (z0 + z1) / 2 - 0.01),
                       (s + 0.03, 6.5, (z0 + z1) / 2 + 0.01), (s + 0.03, 5.6, (z0 + z1) / 2 + 0.01)],
                      [(s + 1.4, 5.95, (z0 + z1) / 2 + 0.2), (s + 1.4, 6.2, (z0 + z1) / 2 + 0.2),
                       (s + 1.4, 6.2, (z0 + z1) / 2 + 0.22), (s + 1.4, 5.95, (z0 + z1) / 2 + 0.22)], (0.62, 0.07, 0.05))
    return part


BRIDGE_LENGTH = 5.0
BRIDGE_WIDTH = 4.0


def drawbridge(lod):
    """A lowered bridge of planks on bearers, y = 0 on its deck: hinged at the gate (z = 0) and resting on a stone
    abutment at z = 5, with chains running up to the gate wall."""
    part = Part(lod)
    wood, half = part.loose(TIMBER), BRIDGE_WIDTH / 2
    if lod == 2:
        wood.box(-half, half, -0.28, 0.0, 0.0, BRIDGE_LENGTH, OAK)
    else:
        count = 20 if lod == 0 else 5
        for k in range(count):
            z0, z1 = BRIDGE_LENGTH * k / count, BRIDGE_LENGTH * (k + 1) / count
            tone = 0.9 + 0.14 * math.sin(k * 2.4)
            wood.box(-half, half, -0.09, 0.012 * math.sin(k * 5.1), z0 + 0.012, z1 - 0.012, tuple(c * tone for c in OAK))
        for x in (-half + 0.25, -0.62, 0.62, half - 0.25):
            wood.box(x - 0.12, x + 0.12, -0.36, -0.09, 0.0, BRIDGE_LENGTH, OLD_OAK)
        for x in (-half + 0.09, half - 0.09):
            wood.box(x - 0.09, x + 0.09, 0.0, 0.2, 0.0, BRIDGE_LENGTH, OLD_OAK)
        for sign in (-1, 1):
            x = sign * (half - 0.09)
            start, end = (x, 0.25, BRIDGE_LENGTH - 0.45), (sign * 1.85, 5.35, 3.42)
            links = 26 if lod == 0 else 1
            for k in range(links):
                a = [start[i] + (end[i] - start[i]) * k / links for i in range(3)]
                b = [start[i] + (end[i] - start[i]) * (k + 1) / links for i in range(3)]
                if lod == 0:
                    wood.beam(a, b, 0.12 if k % 2 else 0.035, 0.035 if k % 2 else 0.12, IRON)
                else:
                    wood.beam(a, b, 0.07, 0.07, IRON)
            wood.box(x - 0.13, x + 0.13, 0.18, 0.3, BRIDGE_LENGTH - 0.6, BRIDGE_LENGTH - 0.34, IRON)
    stone = part.loose(ASHLAR)
    w = half + 0.3
    stone.hull([(-w - 0.5, -9.0, 4.4), (w + 0.5, -9.0, 4.4), (w + 0.5, -9.0, 6.6), (-w - 0.5, -9.0, 6.6)],
               [(-w, -0.38, 4.75), (w, -0.38, 4.75), (w, -0.38, 5.9), (-w, -0.38, 5.9)])
    stone.box(-w - 0.08, w + 0.08, -0.38, -0.03, 5.02, 5.95, DRESSED)
    if lod < 2:
        for sign in (-1, 1):
            x0, x1 = sorted((sign * (half + 0.05), sign * (half + 0.45)))
            stone.box(x0, x1, -0.4, 0.95, 5.05, 5.9)
            stone.box(x0 - 0.05, x1 + 0.05, 0.95, 1.08, 5.0, 5.95, DRESSED)
    return part


def curtain_loop(lod):
    """A dressed arrow loop set against a curtain's field face (z = 0): its stones stand a hand proud of the wall."""
    part = Part(lod)
    p = part.loose(ASHLAR)
    if lod == 2:
        p.box(-0.1, 0.1, -0.8, 0.8, -0.05, 0.02, HOLLOW)
        return part
    w, slot, h = 0.52, 0.09, 0.8
    for sign in (-1, 1):
        for k in range(4):
            y0, y1 = -h + 2 * h * k / 4, -h + 2 * h * (k + 1) / 4
            inner = 0.3 if k == 2 else slot
            a, b = sorted((sign * inner, sign * (w if k % 2 else w - 0.12)))
            p.box(a, b, y0 + 0.01, y1 - 0.01, -0.1, 0.16, DRESSED)
    p.box(-w - 0.08, w + 0.08, h, h + 0.26, -0.1, 0.2, DRESSED)
    p.box(-w - 0.08, w + 0.08, -h - 0.22, -h, -0.1, 0.22, DRESSED)
    p.box(-0.32, 0.32, -h, h, -0.1, 0.004, HOLLOW)
    return part


# Part id: its LOD builder.
WORKS = {
    "fort.drum-tower.foot": lambda lod: drum_foot(lod),
    "fort.drum-tower.storey": lambda lod: drum_storey(lod, ()),
    "fort.drum-tower.storey-loops": lambda lod: drum_storey(lod, (30, 90, 150)),
    "fort.drum-tower.head-open": drum_head_open,
    "fort.drum-tower.head-roofed": drum_head_roofed,
    "fort.drum-tower.head-gun": drum_head_gun,
    "castle.cannon": cannon,
    "castle.sentry-box": sentry_box,
    "fort.square-tower.foot": square_foot,
    "fort.square-tower.storey": lambda lod: square_storey(lod, False),
    "fort.square-tower.storey-loops": lambda lod: square_storey(lod, True),
    "fort.square-tower.head": square_head,
    "fort.gatehouse.passage": gate_passage,
    "fort.gatehouse.storey": gate_storey,
    "fort.gatehouse.head": gate_head,
    "fort.drawbridge-span": drawbridge,
    "fort.curtain-loop": curtain_loop,
}
