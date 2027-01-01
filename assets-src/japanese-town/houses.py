"""The houses of a Japanese town and village about 1500: town houses with their lattices and shops under boarded roofs,
thatched farmhouses, a warrior's house, and the sheds and storehouses behind them.

Sources: the Rakuchu-rakugai screens (one-storeyed houses with their eaves to the street, earthen walls framed in posts
and rails, lattices, hinged shop shelves, door curtains, boarded roofs under poles and stones, party walls raised as
udatsu), the rebuilt street of Ichijodani, the Hakogi and Furui houses (low thatched eaves over almost closed earthen
walls), and the board and earthen storehouses kept beside such houses. Proportions between them are interpretive.
"""

import math

from carpentry import (BARK, BARKED, BEAM, DEEP, EARTH, HEMP, INDIGO, MADDER, PLANK, POST, RUST, SHINGLED, SILVERED, STONE, STRAW,
                       THATCHED, WALL_BOARDS, Build, scaled)
from model import ISHIGAKI, SHIKKUI, THATCH, TIMBER, WHITE

SLOPE = math.tan(math.radians(19))
GOODS = ((0.9, 0.55, 0.2), (0.35, 0.5, 0.2), (0.75, 0.68, 0.5), (0.5, 0.18, 0.1), (0.28, 0.26, 0.24), (0.8, 0.72, 0.3))


def earthen(part, x0, x1, z0, z1, eave, peak, axis="x", color=WHITE):
    """The closed body of a house under a gabled roof, its ridge along `axis`. Its four faces: front, rear, right, left."""
    solid = part.solid(EARTH)
    # Far off the timbers are left out: the wall takes their share of the dark.
    color = scaled(color, 0.78) if part.lod == 2 else color
    if axis == "x":
        mid = (z0 + z1) / 2
        profile = [(z0, 0.0), (z1, 0.0), (z1, eave), (mid, peak), (z0, eave)]
        solid.hull([(x0, y, z) for z, y in profile], [(x1, y, z) for z, y in profile], color)
    else:
        mid = (x0 + x1) / 2
        profile = [(x0, 0.0), (x1, 0.0), (x1, eave), (mid, peak), (x0, eave)]
        solid.hull([(x, y, z0) for x, y in profile], [(x, y, z1) for x, y in profile], color)
    return part.faces(solid, x0, x1, z0, z1)


def framed(part, face, half, head, bays, rails=(0.95, 1.85), boards=0.0, window=None):
    """An earthen wall between posts, tied by rails (nuki); its foot may be boarded, and one bay hold a window."""
    spots = [-half + 0.07] + [-half + 2 * half * k / bays for k in range(1, bays)] + [half - 0.07]
    if boards and part.lod < 2:
        for a, b in zip(spots, spots[1:]):
            part.boards(face, a, b, 0.1, boards, battens=False)
    part.posts(face, spots, 0.0, head)
    for y in rails:
        part.rail(face, -half, half, y, 0.1, 0.03)
    part.rail(face, -half, half, head - 0.07, 0.15, 0.05)
    part.rail(face, -half, half, 0.1, 0.15, 0.05)
    if window is not None and bays > window:
        a, b = spots[window], spots[window + 1]
        m, w = (a + b) / 2, min(0.45, (b - a) * 0.36)
        part.slats(face, m - w, m + w, 1.25, 1.95, pitch=0.11, rails=())


def gable_timbers(part, face, half, head, peak):
    """The tie beam, strut and rails of a gable over the wall head."""
    if part.lod == 2:
        return
    part.rail(face, -half, half, head, 0.17, 0.06)
    rise = peak - head
    face.box(TIMBER, -0.07, 0.07, head, peak - 0.14, -0.03, 0.045, part.tone(POST), upright=True)
    for t in (0.38,) if rise < 1.6 else (0.3, 0.6):
        part.rail(face, -half * (1 - t) * 0.96, half * (1 - t) * 0.96, head + rise * t, 0.1, 0.035)
    if part.lod == 0:
        for s in (-half * 0.5, half * 0.5):
            face.box(TIMBER, s - 0.055, s + 0.055, head, head + rise * 0.47, -0.03, 0.04, part.tone(POST), upright=True)


# A bay of a street front -------------------------------------------------------------------------------------


def bay(part, face, kind, a, b, head, cloth=INDIGO):
    """One bay between two posts, by kind."""
    lod, rng = part.lod, part.rng
    if kind == "wall":
        if lod < 2:
            part.rail(face, a, b, 0.95, 0.1)
            part.rail(face, a, b, 1.85, 0.1)
    elif kind == "boards":
        part.boards(face, a, b, 0.14, min(head - 0.1, 2.3))
    elif kind == "window":
        part.boards(face, a, b, 0.14, 0.95, battens=False)
        part.rail(face, a, b, 0.95, 0.1)
        m, w = (a + b) / 2, (b - a) * 0.4
        part.slats(face, m - w, m + w, 1.08, 1.85)
        part.rail(face, a, b, 1.95, 0.1)
    elif kind == "lattice":
        part.boards(face, a, b, 0.14, 0.55, battens=False)
        part.slats(face, a + 0.04, b - 0.04, 0.6, 2.05)
    elif kind == "fine":
        part.slats(face, a + 0.04, b - 0.04, 0.16, 2.05, pitch=0.105, width=0.042, rails=(0.35, 0.7))
    elif kind == "door":
        # The earthen-floored way in (toriniwa), its great door slid back behind a curtain.
        part.opening(face, a + 0.05, b - 0.05, 0.02, 2.05, 0.9)
        part.noren(face, a + 0.08, b - 0.08, 2.02, 0.85, cloth)
        if lod == 0:
            w = (b - a) * 0.34
            part.leaf(face, a + 0.06, a + 0.06 + w, 0.06, 2.0, out=-0.12, color=PLANK)
    elif kind == "closed":
        part.leaf(face, a + 0.05, (a + b) / 2, 0.08, 2.05, out=0.0)
        part.leaf(face, (a + b) / 2 - 0.03, b - 0.05, 0.08, 2.05, out=0.03, color=BEAM)
    elif kind == "shutters":
        # Shitomi: the lower half fixed, the upper swung up on hooks.
        part.slats(face, a + 0.04, b - 0.04, 0.3, 1.05, pitch=0.16, width=0.04, back=(0.35, 0.28, 0.2), rails=(0.25, 0.5, 0.75))
        part.opening(face, a + 0.05, b - 0.05, 1.1, 2.05, 0.6)
        if lod < 2:
            with face.local():
                p, q = face.at(a + 0.06, 2.04, 0.02), face.at(b - 0.06, 2.04, 0.02)
                r, s = face.at(b - 0.06, 1.93, 0.86), face.at(a + 0.06, 1.93, 0.86)
                part.loose(WALL_BOARDS).hull([p, q, r, s], [(x, y + 0.045, z) for x, y, z in (p, q, r, s)], (1.1, 1.1, 1.1))
    elif kind.startswith("shop"):
        # Misedana: a shelf folded down to the street, its goods on it, and the upper shutter propped as a canopy.
        part.opening(face, a + 0.05, b - 0.05, 0.62, 2.05, 0.9)
        part.boards(face, a, b, 0.14, 0.58, battens=False)
        if lod == 2:
            return
        with face.local():
            wood = part.loose(TIMBER)
            planks = 3 if lod == 0 else 1
            for k in range(planks):
                d0, d1 = 0.02 + 0.66 * k / planks, 0.02 + 0.66 * (k + 1) / planks
                face.box(TIMBER, a + 0.08, b - 0.08, 0.58, 0.63, d0, d1 - 0.008, part.tone(PLANK))
            for s in (a + 0.14, b - 0.14):
                wood.beam(face.at(s, -0.05, 0.58), face.at(s, 0.58, 0.58), 0.055, color=part.tone(BEAM))
            p, q = face.at(a + 0.06, 2.12, 0.02), face.at(b - 0.06, 2.12, 0.02)
            r, s = face.at(b - 0.06, 1.95, 0.8), face.at(a + 0.06, 1.95, 0.8)
            part.loose(WALL_BOARDS).hull([p, q, r, s], [(x, y + 0.045, z) for x, y, z in (p, q, r, s)], (1.15, 1.1, 1.05))
            if lod == 0:
                for s_ in (a + 0.12, b - 0.12):
                    wood.beam(face.at(s_, 0.62, 0.62), face.at(s_, 1.98, 0.72), 0.03, color=part.tone(SILVERED))
        goods(part, face, kind[5:], a + 0.16, b - 0.16, 0.63)


def goods(part, face, kind, a, b, y):
    """What a shop sells, laid on its shelf."""
    if part.lod:
        return
    rng, s = part.rng, a
    with face.local():
        while s < b - 0.1:
            w = rng.uniform(0.17, 0.32)
            m, d = min(s + w / 2, b - 0.08), rng.uniform(0.2, 0.42)
            x, _, z = face.at(m, 0, d)
            if kind == "tubs":
                part.tub(x, y, z, w * 0.45, rng.uniform(0.14, 0.3), (0.95, 0.74, 0.5))
            elif kind == "cloth":
                face.box(SHIKKUI, m - w / 2, m + w / 2, y, y + rng.uniform(0.07, 0.24), d - 0.15, d + 0.17, rng.choice((INDIGO, MADDER, HEMP, RUST, (0.25, 0.3, 0.14))))
            elif kind == "fish":
                face.box(TIMBER, m - w / 2, m + w / 2, y, y + 0.07, d - 0.16, d + 0.18, part.tone(PLANK))
                for k in range(3):
                    face.box(SHIKKUI, m - w * 0.42, m + w * 0.42, y + 0.07, y + 0.1, d - 0.12 + 0.1 * k, d - 0.06 + 0.1 * k, (0.42, 0.46, 0.5))
            elif kind == "black":
                part.loose(SHIKKUI).tube(x, z, [(y, w * 0.28), (y + 0.06, w * 0.46), (y + 0.12, w * 0.42)], 8, rng.choice(((0.03, 0.025, 0.025), (0.45, 0.05, 0.03))), bottom=False)
            else:
                # Baskets heaped with fruit, greens, beans and the like.
                part.loose(THATCH).tube(x, z, [(y, w * 0.34), (y + 0.11, w * 0.5)], 7, (1.3, 1.1, 0.7), top=False, bottom=False)
                part.loose(SHIKKUI).tube(x, z, [(y + 0.09, w * 0.46), (y + 0.17, w * 0.2)], 7, part.tone(rng.choice(GOODS), 0.2), bottom=False)
            s += w + 0.05


def street_front(part, face, half, head, kinds, cloth=INDIGO, weights=None):
    """A front of bays given by kind, between posts, under its lintel."""
    weights = weights or [0.8 if k in ("door", "closed") else 1.0 for k in kinds]
    total, s, marks = sum(weights), -half, [-half]
    for w in weights:
        s += 2 * half * w / total
        marks.append(s)
    spots = [-half + 0.08, *marks[1:-1], half - 0.08]
    for kind, a, b in zip(kinds, spots, spots[1:]):
        bay(part, face, kind, a + 0.06, b - 0.06, head, cloth)
    part.posts(face, spots, 0.0, head, 0.15, 0.06)
    part.rail(face, -half, half, 2.13, 0.14, 0.07)
    part.rail(face, -half, half, head - 0.08, 0.16, 0.07)
    part.rail(face, -half, half, 0.07, 0.13, 0.06)


# Town houses -------------------------------------------------------------------------------------------------


def town_house(lod, width, depth, kinds, row=False, seed=1, cloth=INDIGO, hood=False, tall=0.0, udatsu=False, vent=False, ridge="x", props=()):
    """A town house, its eaves to the street (`ridge` x) or its gable (`ridge` z); `row`: between party walls. `hood`: a
    pent roof over the front; `udatsu`: one party wall raised over the roof; `vent`: a louvre over the hearth."""
    part = Build(lod, seed)
    hx, hz = width / 2, depth / 2
    head = 2.75 + tall + (0.35 if hood else 0)
    over, back, verge = 0.85, 0.6, 0.0 if row else 0.3
    span = depth if ridge == "x" else width
    slope = min(SLOPE, 2.2 / (span / 2))
    peak = head + slope * span / 2
    part.sill_stones(hx - (0.13 if row else 0), hz)
    front, rear, right, left = earthen(part, -hx, hx, -hz, hz, head, peak, ridge, (1.0, 0.98, 0.95))
    street_front(part, front, hx, head, kinds, cloth)
    bays = max(2, round(width / 2.1))
    framed(part, rear, hx, head, bays, window=0)
    a = -hx + 2 * hx * (bays - 1) / bays + 0.1
    part.leaf(rear, a, a + min(1.0, 2 * hx / bays - 0.25), 0.08, 1.95, out=0.05)
    sides = max(3, round(depth / 2.0))
    for i, face in enumerate((right, left)):
        # A party wall has no boards or windows; its frame shows where the row ends.
        framed(part, face, hz, head, sides, boards=0 if row else 0.95, window=None if row else 1 if i == 0 else sides - 2)
        if ridge == "x":
            gable_timbers(part, face, hz, head, peak)
    if ridge == "z":
        gable_timbers(part, front, hx, head, peak)
        gable_timbers(part, rear, hx, head, peak)
    lift = 0.14
    if ridge == "x":
        part.board_roof(-hx - verge, hx + verge, -hz - back, hz + over, head + lift - slope * over, peak + lift, verge=not row,
                        mid=0.0, color=_bleached(part))
        for sign, wall, out in ((1, hz, over), (-1, -hz, back)):
            part.rafters(-hx, hx, wall, wall + sign * (out - 0.06), head + 0.0, head - slope * out + 0.02)
    else:
        side = 0.0 if row else 0.4
        part.board_roof(-hz - 0.35, hz + 0.6, -hx - side, hx + side, head + lift - slope * side, peak + lift, axis="z", color=_bleached(part))
    if hood:
        _pent(part, hx - 0.02, hz, 2.5, 0.95)
    if udatsu:
        # The party wall carried up through the roof under a coping of boards.
        steps = [(-hz - 0.1, head - slope * 0.1), (0.0, peak), (hz + 0.35, head - slope * 0.35)]
        for (z0, y0), (z1, y1) in zip(steps, steps[1:]):
            x0, x1 = -hx, -hx + 0.22
            part.loose(EARTH).hull([(x0, y0 - 0.1, z0), (x1, y0 - 0.1, z0), (x1, y1 - 0.1, z1), (x0, y1 - 0.1, z1)],
                                   [(x0, y0 + 0.62, z0), (x1, y0 + 0.62, z0), (x1, y1 + 0.62, z1), (x0, y1 + 0.62, z1)])
            if lod < 2:
                part.loose(WALL_BOARDS).hull([(x0 - 0.0, y0 + 0.62, z0), (x1 + 0.1, y0 + 0.6, z0), (x1 + 0.1, y1 + 0.6, z1), (x0 - 0.0, y1 + 0.62, z1)],
                                             [(x0, y0 + 0.72, z0), (x1 + 0.1, y0 + 0.65, z0), (x1 + 0.1, y1 + 0.65, z1), (x0, y1 + 0.72, z1)], (0.95, 0.95, 0.95))
    if vent:
        louvre(part, 0.0 if ridge == "z" else hx * 0.3, -hz * 0.15, peak + lift - 0.1, "x" if ridge == "x" else "z")
    for prop in props:
        PROPS[prop](part, hx, hz)
    return part


def _bleached(part):
    k = part.rng.uniform(0.9, 1.15)
    return (k, k, k)


def _pent(part, half, z, y, out, drop=0.32):
    """A pent roof of boards along a front, on brackets."""
    if part.lod == 2:
        return
    top, low = [(-half, y, z), (half, y, z)], [(-half, y - drop, z + out), (half, y - drop, z + out)]
    part.loose("itabuki").hull([low[0], low[1], top[1], top[0]], [(x, h + 0.06, d) for x, h, d in (low[0], low[1], top[1], top[0])], (1.0, 1.0, 1.0))
    wood = part.loose(TIMBER)
    count = max(2, round(half * 2 / 1.9)) + 1
    for k in range(count):
        x = -half + 0.08 + (2 * half - 0.16) * k / (count - 1)
        wood.beam((x, y - 0.42, z + 0.02), (x, y - drop * 0.8 - 0.05, z + out * 0.72), 0.06, color=part.tone(BEAM), side=(1, 0, 0))
    wood.beam((-half, y - drop - 0.04, z + out * 0.8), (half, y - drop - 0.04, z + out * 0.8), 0.08, color=part.tone(BEAM))
    wood.beam((-half, y - drop * 0.45 + 0.09, z + out * 0.45), (half, y - drop * 0.45 + 0.09, z + out * 0.45), 0.06, color=part.tone(SILVERED))
    if part.lod == 0:
        for k in range(round(half * 2 / 0.8)):
            x = -half + 0.3 + 0.8 * k
            part.stone(x, y - drop * 0.45 + 0.02, z + out * 0.52, part.rng.uniform(0.08, 0.12))


def louvre(part, x, z, y, axis="x", length=1.5, width=0.9):
    """A raised smoke vent (kemuri-dashi) astride the ridge."""
    hx, hz = (length / 2, width / 2) if axis == "x" else (width / 2, length / 2)
    wood = part.loose(TIMBER)
    wood.box(x - hx, x + hx, y - 0.35, y + 0.5, z - hz, z + hz, DEEP)
    if part.lod < 2:
        for a in (-1, 1):
            for b in (-1, 1):
                wood.box(x + a * hx - 0.05, x + a * hx + 0.05, y - 0.4, y + 0.55, z + b * hz - 0.05, z + b * hz + 0.05, part.tone(POST), upright=True)
        for k in range(3 if part.lod == 0 else 1):
            h = y + 0.06 + 0.15 * k
            wood.box(x - hx - 0.03, x + hx + 0.03, h, h + 0.05, z - hz - 0.03, z + hz + 0.03, part.tone(BEAM))
    over = 0.22
    if axis == "x":
        part.two_sided(x - hx - over, x + hx + over, z - hz - over, z + hz + over, y + 0.48, y + 0.85, LOUVRE_ROOF, "x")
    else:
        part.two_sided(z - hz - over, z + hz + over, x - hx - over, x + hx + over, y + 0.48, y + 0.85, LOUVRE_ROOF, "z")


LOUVRE_ROOF = {"material": "itabuki", "soffit": TIMBER, "soffit_color": BEAM, "thickness": 0.05, "sag": 0.0, "color": (0.95, 0.95, 0.95)}


# What stands before a house -----------------------------------------------------------------------------------


def _bench(part, hx, hz):
    part.bench(-hx + 0.3, -hx + 1.7, hz + 0.16, hz + 0.56)


def _water(part, hx, hz):
    part.tub(hx - 0.45, 0, hz + 0.38, 0.27, 0.62, filled=(0.05, 0.07, 0.08))
    if part.lod == 0:
        part.tub(hx - 0.45, 0.66, hz + 0.38, 0.12, 0.18)


def _wood(part, hx, hz):
    part.firewood(-hx + 0.2, -hx + 1.7, -hz - 0.46, 0.95)


def _tubs(part, hx, hz):
    for x, z, r, h in ((hx - 0.5, 0.45, 0.33, 0.6), (hx - 1.1, 0.4, 0.24, 0.4), (hx - 0.55, 1.0, 0.2, 0.3)):
        part.tub(x, 0, hz + z, r, h, (0.95, 0.74, 0.5))
    if part.lod == 0:
        part.tub(hx - 0.5, 0.6, hz + 0.45, 0.2, 0.28, (0.95, 0.74, 0.5))


def _dyer(part, hx, hz):
    """Lengths of cloth hung to dry on poles before the house, and the vat jars set in the ground."""
    if part.lod == 2:
        return
    wood = part.loose(TIMBER)
    for x in (-hx + 0.25, hx - 0.25):
        wood.beam((x, -0.1, hz + 0.95), (x, 2.9, hz + 0.95), 0.07, color=part.tone(SILVERED))
    wood.beam((-hx + 0.05, 2.82, hz + 0.95), (hx - 0.05, 2.82, hz + 0.95), 0.055, color=(1.0, 0.92, 0.62))
    face = part.face(None, 0, hz + 0.95, 0, 1)
    shades = (INDIGO, (0.13, 0.22, 0.42), (0.3, 0.42, 0.58), (0.75, 0.72, 0.62), (0.09, 0.15, 0.32))
    s, k = -hx + 0.45, 0
    while s < hx - 0.75:
        w, drop = 0.38, part.rng.uniform(1.0, 1.55)
        part.sheet_on(face, [[(s, 2.8, 0.03), (s + w, 2.8, 0.03)], [(s, 2.8 - drop * 0.5, 0.07), (s + w, 2.8 - drop * 0.5, 0.05)],
                             [(s, 2.8 - drop, 0.02), (s + w, 2.8 - drop, 0.06)]], shades[k % len(shades)])
        s, k = s + w + 0.09, k + 1


def _hides(part, hx, hz):
    """Hides laced on frames to dry, and the soaking vats."""
    if part.lod == 2:
        return
    wood = part.loose(TIMBER)
    for k, x in enumerate((-hx + 0.8, 0.0, hx - 0.8)):
        z = hz + 1.0 + 0.3 * (k % 2)
        for s in (-0.6, 0.6):
            wood.beam((x + s, -0.1, z), (x + s, 1.85, z - 0.35), 0.06, color=part.tone(SILVERED), side=(1, 0, 0))
        for y, d in ((0.35, 0.08), (1.75, 0.33)):
            wood.beam((x - 0.68, y, z - d), (x + 0.68, y, z - d), 0.05, color=part.tone(SILVERED))
        outline = [(-0.25, 0.5), (0.25, 0.5), (0.45, 0.75), (0.34, 1.1), (0.46, 1.5), (0.0, 1.66), (-0.46, 1.5), (-0.34, 1.1), (-0.45, 0.75)]
        part.loose(SHIKKUI).hull([(x + u, y, z - 0.35 * y / 1.85 - 0.02) for u, y in outline], [(x + u, y, z - 0.35 * y / 1.85 + 0.02) for u, y in outline],
                                 part.tone(((0.5, 0.33, 0.2), (0.62, 0.48, 0.34), (0.36, 0.22, 0.14))[k]))
    part.tub(hx + 0.55, 0, -0.6, 0.45, 0.6, filled=(0.13, 0.08, 0.04))
    part.tub(hx + 0.6, 0, 0.6, 0.42, 0.55, filled=(0.2, 0.17, 0.12))


def _sake(part, hx, hz):
    """Great vats and straw-wrapped casks, and a ball of cedar sprigs under the eaves."""
    for x, z, r, h in ((hx - 0.75, 0.75, 0.55, 1.15), (hx - 1.95, 0.7, 0.5, 1.0)):
        part.tub(x, 0, hz + z, r, h, (0.95, 0.72, 0.48))
    for k in range(3):
        part.bale(-hx + 0.55 + 0.52 * k, 0, hz + 0.6, 0.55, 0.25, "z")
    for k in range(2):
        part.bale(-hx + 0.81 + 0.52 * k, 0.45, hz + 0.6, 0.55, 0.25, "z")
    if part.lod == 0:
        part.loose(THATCH).tube(0.0, hz + 0.62, [(2.02, 0.07), (2.1, 0.22), (2.26, 0.29), (2.42, 0.22), (2.5, 0.07)], 10, (0.4, 0.62, 0.25))


def _charcoal(part, hx, hz):
    for k in range(3):
        part.bale(-hx + 0.5, 0.0 if k < 2 else 0.43, hz + 0.5 + (0.5 * k if k < 2 else 0.25), 0.8, 0.24, color=(0.9, 0.78, 0.5))
    part.tub(hx - 0.5, 0, hz + 0.45, 0.3, 0.45, filled=(0.05, 0.06, 0.07))


PROPS = {"bench": _bench, "water": _water, "wood": _wood, "tubs": _tubs, "dyer": _dyer, "hides": _hides, "sake": _sake, "charcoal": _charcoal}


# The village -------------------------------------------------------------------------------------------------


def farmhouse(lod, width, depth, seed=1, gabled=False, head=2.15, top=5.4, veranda=False, entry=1):
    """A farmhouse: low eaves of thatch over earthen walls nearly closed, a great door to its earthen floor."""
    part = Build(lod, seed)
    hx, hz = width / 2, depth / 2
    part.sill_stones(hx, hz)
    solid = part.solid(EARTH)
    solid.box(-hx, hx, 0.0, head + 0.25, -hz, hz)
    front, rear, right, left = part.faces(solid, -hx, hx, -hz, hz)
    bays = max(3, round(width / 1.95))
    kinds = (["door", "window"] + ["paper" if veranda else "shut"] * (bays - 2) + ["wall"])[:bays]
    if entry < 0:
        kinds.reverse()
    spots = [-hx + 0.08] + [-hx + width * k / bays for k in range(1, bays)] + [hx - 0.08]
    for kind, a, b in zip(kinds, spots, spots[1:]):
        a, b = a + 0.07, b - 0.07
        if kind == "door":
            part.opening(front, a, b, 0.02, 1.9, 1.0)
            part.leaf(front, a, a + (b - a) * 0.5, 0.05, 1.88, out=0.03, color=PLANK)
        elif kind == "shut":
            part.leaf(front, a, (a + b) / 2 + 0.03, 0.42, 1.8, out=0.02)
            part.leaf(front, (a + b) / 2, b, 0.42, 1.8, out=-0.0, color=BEAM)
        elif kind == "paper":
            part.paper(front, a, (a + b) / 2, 0.45, 1.85)
            part.leaf(front, (a + b) / 2, b, 0.45, 1.85, out=0.03)
        elif kind == "window":
            part.slats(front, a + 0.2, b - 0.2, 1.0, 1.65, pitch=0.12, rails=())
        else:
            part.rail(front, a, b, 1.0)
    part.posts(front, spots, 0.0, head)
    part.rail(front, -hx, hx, 1.95, 0.13, 0.05)
    framed(part, rear, hx, head, bays, rails=(0.9, 1.7), window=bays - 2)
    for face, w in ((right, None), (left, 1)):
        framed(part, face, hz, head, max(2, round(depth / 2.0)), rails=(0.9, 1.7), window=w)
    if lod < 2:
        # The raised floor's edge: a bamboo-decked ledge along the living rooms.
        a, b = (spots[1] + 0.9, hx - 0.05) if entry > 0 else (-hx + 0.05, spots[-2] - 0.9)
        out = 0.95 if veranda else 0.5
        for k in range(4 if lod == 0 else 1):
            n = 4 if lod == 0 else 1
            part.loose(TIMBER).box(a, b, 0.37, 0.43, hz + 0.05 + (out - 0.05) * k / n, hz + 0.05 + (out - 0.05) * (k + 1) / n - 0.012, part.tone(PLANK))
        count = max(2, round((b - a) / 1.9)) + 1
        for k in range(count):
            x = a + 0.06 + (b - a - 0.12) * k / (count - 1)
            part.loose(TIMBER).box(x - 0.05, x + 0.05, -0.1, head - 0.02 if veranda else 0.37, hz + out - 0.11, hz + out - 0.01, part.tone(POST), upright=True)
        part.stone(a + 0.7, -0.02, hz + out + 0.3, 0.26, squash=0.45)
    out, eave = 0.85 if not veranda else 1.25, head - 0.32 if not veranda else head - 0.42
    ridge = hx - hz * 0.55 if not gabled else hx * 0.62
    mid = 0.72 if gabled else 1.0
    gable = part.hipped(hx, hz, eave + 0.42, top, out, {**THATCHED, "gable": WALL_BOARDS}, mid, max(0.7, ridge))
    part.thatch_ridge(max(0.7, ridge) + (0.06 if gabled else 0.28), top + 0.02, crossings=5 if width > 8 else 4)
    if lod == 0:
        # Poles the thatch is tied down to show at the eaves' underside.
        for z in (-hz - out * 0.55, hz + out * 0.55):
            part.loose(TIMBER).beam((-hx - 0.4, eave + 0.16, z), (hx + 0.4, eave + 0.16, z), 0.07, color=part.tone(SILVERED))
    return part


def headman_house(lod, width, depth, seed=1):
    """A village headman's house: the same, larger, its rooms behind a veranda, a smoke gable at each end."""
    part = farmhouse(lod, width, depth, seed, gabled=True, head=2.45, top=7.1, veranda=True)
    return part


def manor(lod, width, depth, seed=1):
    """A lord's man's house: rooms behind paper screens and board shutters round a veranda, under a shingled
    hipped-and-gabled roof, with a gabled entrance porch."""
    part = Build(lod, seed)
    hx, hz, floor, head = width / 2, depth / 2, 0.55, 3.15
    part.loose(ISHIGAKI).box(-hx - 0.1, hx + 0.1, -0.6, 0.1, -hz - 0.1, hz + 0.1, STONE)
    solid = part.solid(EARTH)
    solid.box(-hx, hx, 0.0, head + 0.2, -hz, hz, (1.15, 1.13, 1.1))
    faces = part.faces(solid, -hx, hx, -hz, hz)
    for i, (face, half) in enumerate(zip(faces, (hx, hx, hz, hz))):
        bays = max(3, round(half * 2 / 1.95))
        spots = [-half + 0.08] + [-half + 2 * half * k / bays for k in range(1, bays)] + [half - 0.08]
        for k, (a, b) in enumerate(zip(spots, spots[1:])):
            a, b = a + 0.07, b - 0.07
            if i == 1 and k % 2:
                part.rail(face, a, b, 1.3)
                continue
            if i == 0 and k == 1:
                part.opening(face, a, b, floor, floor + 1.85, 0.9)
            elif i in (0, 2) and k % 3 != 2:
                part.paper(face, a, (a + b) / 2, floor, floor + 1.85)
                part.leaf(face, (a + b) / 2, b, floor, floor + 1.85, out=0.04)
            else:
                part.leaf(face, a, (a + b) / 2 + 0.03, floor, floor + 1.85, out=0.0)
                part.leaf(face, (a + b) / 2, b, floor, floor + 1.85, out=0.04, color=BEAM)
        part.posts(face, spots, 0.0, head, 0.16, 0.07)
        for y, h in ((floor + 1.93, 0.13), (head - 0.1, 0.18), (floor - 0.07, 0.14)):
            part.rail(face, -half, half, y, h, 0.075)
    v, wood = 1.05, part.loose(TIMBER)
    if lod < 2:
        # The veranda on the front and the right, its boards laid along.
        for k in range(5 if lod == 0 else 1):
            n = 5 if lod == 0 else 1
            d0, d1 = 0.06 + (v - 0.06) * k / n, 0.06 + (v - 0.06) * (k + 1) / n - 0.01
            wood.box(-hx, hx + d1, floor - 0.07, floor, hz + d0, hz + d1, part.tone(PLANK))
            wood.box(hx + d0, hx + d1, floor - 0.07, floor, -hz, hz + d0, part.tone(PLANK))
        for k in range(8):
            x = -hx + 0.1 + (2 * hx + v - 0.2) * k / 7
            wood.box(x - 0.06, x + 0.06, -0.1, head - 0.1, hz + v - 0.15, hz + v - 0.03, part.tone(POST), upright=True)
        for k in range(1, 5):
            z = hz + v - 0.1 - (2 * hz + v - 0.1) * k / 4
            wood.box(hx + v - 0.15, hx + v - 0.03, -0.1, head - 0.1, z - 0.06, z + 0.06, part.tone(POST), upright=True)
    top = head + 0.2 + (hz + 1.3) * 0.62
    style = {**SHINGLED, "sag": 0.11}
    part.hipped(hx, hz, head - 0.1, top, 1.35, style, 0.46, lift=0.16)
    part.hips(hx, hz, head - 0.1, top, 1.35, style, 0.46, lift=0.16, size=0.16, material=TIMBER, color=SILVERED)
    _ridge_box(part, hx + 0.15, top, BARK)
    # The porch over the way in.
    x, w, out = -hx + width / max(3, round(width / 1.95)) * 1.5, 1.35, 2.35
    if lod < 2:
        for s in (-1, 1):
            wood.box(x + s * w - 0.08, x + s * w + 0.08, -0.1, 2.55, hz + out - 0.2, hz + out - 0.04, part.tone(POST), upright=True)
        wood.box(x - w - 0.2, x + w + 0.2, 2.45, 2.62, hz + out - 0.22, hz + out - 0.02, part.tone(BEAM))
        for k in range(2):
            wood.box(x - w + 0.1, x + w - 0.1, 0.0, 0.2 + 0.17 * (1 - k), hz + v + 0.02 + 0.34 * k, hz + v + 0.34 + 0.34 * k, part.tone(PLANK))
    part.two_sided(hz - 0.3, hz + out + 0.35, x - w - 0.55, x + w + 0.55, 2.42, 3.55, {**SHINGLED, "sag": 0.1}, "z")
    if lod < 2:
        wood.beam((x, 3.62, hz - 0.2), (x, 3.62, hz + out + 0.4), 0.2, color=part.tone(SILVERED), side=(0, 1, 0))
        part.loose(WALL_BOARDS).hull([(x - w, 2.62, hz + out - 0.12), (x + w, 2.62, hz + out - 0.12), (x, 3.38, hz + out - 0.12)],
                                     [(x - w, 2.62, hz + out - 0.06), (x + w, 2.62, hz + out - 0.06), (x, 3.38, hz + out - 0.06)])
    return part


def mansion_hall(lod, width, depth, seed=1):
    """The main hall of a great house of the capital (shinden): latticed shutters, their upper halves swung up, and paper
    screens behind round posts, a railed veranda on every side and a wide stair, under a hipped-and-gabled roof of bark."""
    part = Build(lod, seed)
    hx, hz, floor, head, v = width / 2, depth / 2, 0.9, 3.95, 1.5
    wood = part.loose(TIMBER)
    part.loose(ISHIGAKI).box(-hx - 0.15, hx + 0.15, -0.8, 0.08, -hz - 0.15, hz + 0.15, STONE)
    solid = part.solid(EARTH)
    solid.box(-hx, hx, 0.0, head + 0.25, -hz, hz, (1.2, 1.18, 1.12))
    for i, (face, half) in enumerate(zip(part.faces(solid, -hx, hx, -hz, hz), (hx, hx, hz, hz))):
        bays = max(3, round(half * 2 / 2.4))
        spots = [-half + 0.1] + [-half + 2 * half * k / bays for k in range(1, bays)] + [half - 0.1]
        for k, (a, b) in enumerate(zip(spots, spots[1:])):
            a, b, sill, top = a + 0.1, b - 0.1, floor + 0.05, floor + 2.3
            if i == 0 and k == bays // 2:
                part.opening(face, a, b, floor, top, 0.9)
            elif i == 1 or k in (0, bays - 1):
                part.leaf(face, a, (a + b) / 2 + 0.03, sill, top, out=0.0)
                part.leaf(face, (a + b) / 2, b, sill, top, out=0.04, color=BEAM)
            else:
                mid = floor + 1.0
                part.paper(face, a, b, mid, top, foot=0.0)
                part.slats(face, a, b, sill, mid, pitch=0.24, width=0.05, rails=(0.35, 0.68))
                if lod == 0:
                    # The upper shutter, hooked up under the eaves.
                    with face.local():
                        for j in range(7):
                            q = a + (b - a) * j / 6
                            wood.beam(face.at(q, top + 0.02, 0.05), face.at(q, top + 0.32, 1.15), 0.05, color=part.tone(PLANK))
                        for t in (0.0, 0.33, 0.66, 1.0):
                            wood.beam(face.at(a, top + 0.02 + 0.3 * t, 0.05 + 1.1 * t), face.at(b, top + 0.02 + 0.3 * t, 0.05 + 1.1 * t), 0.05, color=part.tone(PLANK), side=(0, 1, 0))
        part.posts(face, spots, 0.0, head, 0.22, 0.1)
        for y, size in ((floor + 2.4, 0.17), (head - 0.12, 0.22), (floor - 0.1, 0.18)):
            part.rail(face, -half, half, y, size, 0.085)
    out_x, out_z, stair = hx + v, hz + v, 2.1
    if lod < 2:
        boards = 4 if lod == 0 else 1
        for k in range(boards):
            d0, d1 = 0.05 + (v - 0.05) * k / boards, 0.05 + (v - 0.05) * (k + 1) / boards - 0.01
            for s in (-1, 1):
                a, b = sorted((s * (hz + d0), s * (hz + d1)))
                wood.box(-hx - d1, hx + d1, floor - 0.09, floor, a, b, part.tone(PLANK))
                a, b = sorted((s * (hx + d0), s * (hx + d1)))
                wood.box(a, b, floor - 0.09, floor, -hz - d0, hz + d0, part.tone(PLANK))
        for reach, half, along_x in ((out_z, out_x, True), (out_x, out_z, False)):
            count = round(half / 1.3)
            for s in (-1, 1):
                for k in range(count + 1):
                    q = (-half + 2 * half * k / count) * (1 - 0.06 / half)
                    x, z = (q, s * (reach - 0.08)) if along_x else (s * (reach - 0.08), q)
                    gap = along_x and s > 0 and abs(q) < stair
                    wood.box(x - 0.06, x + 0.06, -0.2, floor - 0.09 if gap else floor + 0.62, z - 0.06, z + 0.06, part.tone(POST), upright=True)
                for y in (floor + 0.3, floor + 0.6):
                    for a, b in (((-half, -stair), (stair, half)) if along_x and s > 0 else ((-half, half),)):
                        p, q = ((a, y, s * (reach - 0.08)), (b, y, s * (reach - 0.08))) if along_x else ((s * (reach - 0.08), y, a), (s * (reach - 0.08), y, b))
                        wood.beam(p, q, 0.07, color=part.tone(BEAM), side=(0, 1, 0))
        for k in range(4):
            wood.box(-stair, stair, -0.1, floor * (1 - (k + 1) / 5), out_z + 0.3 * k, out_z + 0.3 * (k + 1), part.tone(PLANK))
    top, eave, out = head + 0.1 + (hz + 2.0) * 0.72, head - 0.05, 2.0
    style = {**BARKED, "sag": 0.15}
    part.hipped(hx, hz, eave, top, out, style, 0.48, lift=0.28)
    part.hips(hx, hz, eave, top, out, style, 0.48, lift=0.28, size=0.17, material=BARK, color=(1.1, 1.05, 1.0))
    _ridge_box(part, hx + 0.2, top, BARK, height=0.42, width=0.26)
    return part


def _ridge_box(part, half, y, material, axis="x", height=0.3, width=0.2, x=0.0, z=0.0, color=WHITE, ends=(0.3, 0.3, 0.32)):
    """A box ridge with capping boards and end boards."""
    def box(a0, a1, y0, y1, w, tint, pieces):
        if axis == "x":
            pieces.box(x + a0, x + a1, y0, y1, z - w, z + w, tint)
        else:
            pieces.box(x - w, x + w, y0, y1, z + a0, z + a1, tint)
    p = part.loose(material)
    box(-half, half, y - 0.15, y + height, width, color, p)
    if part.lod < 2:
        box(-half - 0.05, half + 0.05, y + height, y + height + 0.07, width + 0.09, scaled(color, 0.8), p)
        for s in (-1, 1):
            a, b = sorted((s * half, s * (half + 0.12)))
            box(a, b, y - 0.3, y + height + 0.2, width + 0.1, ends if material != BARK else scaled(SILVERED, 0.8), p if material != BARK else part.loose(TIMBER))


# Outbuildings -------------------------------------------------------------------------------------------------


def shed(lod, width=4.4, depth=3.1, seed=1, roof="thatch"):
    """A naya: an open-fronted shed for tools, fuel and straw."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 2.1
    t = 0.12
    wall = part.loose(WALL_BOARDS if roof == "boards" else EARTH)
    wall.box(-hx, hx, 0, head, -hz, -hz + t)
    wall.box(-hx, -hx + t, 0, head, -hz + t, hz)
    wall.box(hx - t, hx, 0, head, -hz + t, hz)
    # The closed third, with its door; the rest stands open.
    split = hx * 0.3
    wall.box(split, hx - t, 0, head, hz - t, hz)
    front, rear, right, left = part.faces(None, -hx, hx, -hz, hz)
    part.leaf(front, split + 0.2, hx - 0.3, 0.08, 1.85, out=0.03)
    for face, half in ((rear, hx), (right, hz), (left, hz)):
        framed(part, face, half, head, 2, rails=(1.0,))
    part.posts(front, (-hx + 0.08, split, hx - 0.08), 0, head)
    part.rail(front, -hx, hx, head - 0.07, 0.15, 0.05)
    part.loose(TIMBER).box(-hx + t, split, -0.02, 0.02, -hz + t, hz - 0.1, (0.35, 0.28, 0.2))
    if lod < 2:
        part.firewood(-hx + 0.2, -hx + 1.3, -hz + 0.2, 1.1, 0.45)
        for k in range(2):
            part.bale(split - 0.55, 0.47 * k, -hz + 0.75, 0.8, 0.25, "z")
        part.bale(split - 1.08, 0, -hz + 0.75, 0.8, 0.25, "z")
        if lod == 0:
            part.loose(TIMBER).beam((-hx + 0.15, 0, hz + 0.18), (-hx + 0.1, 1.75, hz + 0.04), 0.045, color=part.tone(SILVERED))
            part.loose(TIMBER).beam((-hx + 0.32, 0, hz + 0.2), (-hx + 0.3, 1.6, hz + 0.04), 0.045, color=part.tone(SILVERED))
    if roof == "thatch":
        style = {**THATCHED, "thickness": 0.3}
        part.two_sided(-hx - 0.35, hx + 0.35, -hz - 0.5, hz + 0.6, head - 0.05, head + 1.75, style)
        part.thatch_ridge(hx + 0.37, head + 1.74, z=0.05, crossings=3)
        for s in (-1, 1):
            a, b = sorted((s * (hx - 0.14), s * hx))
            part.loose(EARTH).hull([(a, head, -hz), (a, head, hz), (a, head + 1.4, 0)], [(b, head, -hz), (b, head, hz), (b, head + 1.4, 0)])
    else:
        part.board_roof(-hx - 0.25, hx + 0.25, -hz - 0.35, hz + 0.6, head + 0.0, head + 0.95)
        for s in (-1, 1):
            a, b = sorted((s * (hx - 0.14), s * hx))
            part.loose(WALL_BOARDS).hull([(a, head, -hz), (a, head, hz), (a, head + 0.75, 0.1)], [(b, head, -hz), (b, head, hz), (b, head + 0.75, 0.1)])
    return part


def board_store(lod, width=4.2, depth=3.2, seed=1):
    """An itakura: a granary of planks dropped between posts, raised clear of the damp, under thatch."""
    part = Build(lod, seed)
    hx, hz, floor, head = width / 2, depth / 2, 0.55, 2.75
    solid = part.solid(WALL_BOARDS)
    solid.box(-hx, hx, floor, head, -hz, hz, (1.05, 1.0, 0.95))
    faces = part.faces(solid, -hx, hx, -hz, hz)
    for face, half in zip(faces, (hx, hx, hz, hz)):
        spots = [-half + 0.1, 0.0, half - 0.1]
        part.posts(face, spots, 0.05, head, 0.17, 0.06)
        if lod == 0:
            count = 7
            for k in range(count):
                y = floor + (head - floor) * k / count
                face.box(TIMBER, -half, half, y + 0.012, y + (head - floor) / count - 0.012, -0.03, 0.03, part.tone(PLANK, 0.25))
        part.rail(face, -half - 0.06, half + 0.06, floor, 0.18, 0.08)
        part.rail(face, -half, half, head - 0.08, 0.16, 0.07)
    part.leaf(faces[0], -hx * 0.42, hx * 0.12, floor + 0.1, floor + 1.65, out=0.07, color=PLANK)
    if lod < 2:
        for x in (-hx + 0.1, 0, hx - 0.1):
            for z in (-hz + 0.1, hz - 0.1):
                part.stone(x, -0.06, z, 0.2, squash=0.5)
        part.loose(ISHIGAKI).box(-hx * 0.5, hx * 0.1, -0.1, 0.28, hz + 0.1, hz + 0.5, STONE)
    style = {**THATCHED, "thickness": 0.34}
    part.two_sided(-hx - 0.55, hx + 0.55, -hz - 0.65, hz + 0.75, head - 0.1, head + 2.0, style)
    part.thatch_ridge(hx + 0.57, head + 1.98, z=0.05, crossings=3)
    for s in (-1, 1):
        a, b = sorted((s * (hx - 0.14), s * hx))
        part.loose(WALL_BOARDS).hull([(a, head, -hz), (a, head, hz), (a, head + 1.6, 0)], [(b, head, -hz), (b, head, hz), (b, head + 1.6, 0)])
    return part


def earthen_store(lod, width=4.4, depth=4.2, seed=1, white=True):
    """A dozo: a storehouse in thick earth, plastered over, its boarded roof laid clear of the walls."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 3.5
    peak = head + 1.15
    part.loose(ISHIGAKI).box(-hx - 0.12, hx + 0.12, -0.6, 0.35, -hz - 0.12, hz + 0.12, STONE)
    material = SHIKKUI if white else EARTH
    solid = part.solid(material)
    profile = [(-hz, 0.35), (hz, 0.35), (hz, head), (0, peak), (-hz, head)]
    solid.hull([(-hx, y, z) for z, y in profile], [(hx, y, z) for z, y in profile], (0.93, 0.9, 0.84) if white else (1.1, 1.08, 1.05))
    front, rear, right, left = part.faces(solid, -hx, hx, -hz, hz)
    for face, half in zip((front, rear, right, left), (hx, hx, hz, hz)):
        # Weatherboards over the foot of the wall, hung on pegs; at the front they stop at the door.
        for a, b in ((-half - 0.03, -0.55), (0.55, half + 0.03)) if face is front else ((-half - 0.03, half + 0.03),):
            part.boards(face, a, b, 0.4, 1.55)
        if lod < 2:
            part.rail(face, -half - 0.05, half + 0.05, 1.6, 0.09, 0.06)
    part.opening(front, -0.55, 0.55, 0.4, 2.15, 0.45)
    part.slats(part.face(None, 0, hz - 0.3, 0, 1), -0.5, 0.5, 0.45, 2.1, pitch=0.16, width=0.06, rails=(0.35, 0.7))
    front.box(material, -0.85, 0.85, 2.15, 2.42, -0.02, 0.2, (0.98, 0.95, 0.9))
    if lod < 2:
        for s in (-1, 1):
            a, b = sorted((s * 0.58, s * 1.12))
            front.box(material, a, b, 0.48, 2.13, 0.03, 0.2, (0.9, 0.87, 0.82))
        front.box(ISHIGAKI, -0.75, 0.75, -0.3, 0.32, 0.0, 0.6, STONE)
        for face in (right, left):
            part.slats(face, -0.3, 0.3, 2.35, 2.85, pitch=0.12, rails=())
            face.box(material, -0.42, 0.42, 2.87, 2.99, -0.02, 0.12, (0.95, 0.92, 0.87))
    part.board_roof(-hx - 0.4, hx + 0.4, -hz - 0.5, hz + 0.6, head - 0.05, peak + 0.32)
    return part


def stable(lod, width=6.0, depth=4.2, seed=1):
    """An umaya: two stalls behind their bars and a groom's room."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 2.6
    peak = head + SLOPE * hz
    part.sill_stones(hx, hz)
    front, rear, right, left = earthen(part, -hx, hx, -hz, hz, head, peak)
    third = width / 3
    for k in range(2):
        a, b = -hx + third * k + 0.1, -hx + third * (k + 1) - 0.1
        part.opening(front, a, b, 0.05, 2.1, 1.1)
        for y in (0.55, 0.95, 1.3) if lod < 2 else ():
            front.box(TIMBER, a - 0.1, b + 0.1, y, y + 0.1, 0.0, 0.08, part.tone(SILVERED))
    bay(part, front, "closed", hx - third + 0.1, hx - 0.15, head)
    part.posts(front, [-hx + 0.08, -hx + third, -hx + 2 * third, hx - 0.08], 0, head, 0.17, 0.06)
    part.rail(front, -hx, hx, head - 0.1, 0.18, 0.07)
    framed(part, rear, hx, head, 3, boards=1.0)
    for face in (right, left):
        framed(part, face, hz, head, 2, boards=1.0)
        gable_timbers(part, face, hz, head, peak)
    part.board_roof(-hx - 0.35, hx + 0.35, -hz - 0.5, hz + 0.9, head + 0.14 - SLOPE * 0.7, peak + 0.16)
    if lod < 2:
        part.bale(-hx - 0.5, 0, 0.3, 0.8, 0.27, "z")
        part.tub(-hx + third, 0, hz + 0.4, 0.3, 0.42, filled=(0.05, 0.07, 0.08))
    return part


def long_house(lod, width=7.4, depth=4.2, seed=1):
    """A nagaya: lodgings for servants, a door and a window to each."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 2.6
    peak = head + SLOPE * hz
    part.sill_stones(hx, hz)
    front, rear, right, left = earthen(part, -hx, hx, -hz, hz, head, peak)
    street_front(part, front, hx, head, ("closed", "window", "closed", "window"))
    framed(part, rear, hx, head, 4, boards=0.95, window=1)
    for face in (right, left):
        framed(part, face, hz, head, 2, boards=0.95)
        gable_timbers(part, face, hz, head, peak)
    part.board_roof(-hx - 0.3, hx + 0.3, -hz - 0.5, hz + 0.8, head + 0.14 - SLOPE * 0.65, peak + 0.16)
    part.firewood(hx + 0.08, hx + 0.5, -0.9, 0.9, 1.4)
    return part


def tenement(lod, width, depth, homes, seed=1, cloth=INDIGO):
    """A long house of the town's tenants (ura-nagaya): `homes` of one room side by side, each with its door, its window
    and the earthen wall between it and the next, under one low boarded roof."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 2.35
    peak = head + SLOPE * hz
    part.sill_stones(hx, hz)
    front, rear, right, left = earthen(part, -hx, hx, -hz, hz, head, peak)
    home = width / homes
    kinds, weights = [], []
    for k in range(homes):
        pair = [("door" if (k + seed) % 3 == 0 else "closed", 0.9), (("window", "boards", "shutters")[(k * 2 + seed) % 3], 1.3)]
        # Two neighbours' doors stand side by side.
        for kind, weight in pair if k % 2 else reversed(pair):
            kinds.append(kind)
            weights.append(weight)
    street_front(part, front, hx, head, kinds, cloth, weights)
    framed(part, rear, hx, head, homes * 2, boards=0.95, window=1)
    for face in (right, left):
        framed(part, face, hz, head, 2, boards=0.95)
        gable_timbers(part, face, hz, head, peak)
    part.board_roof(-hx - 0.18, hx + 0.18, -hz - 0.35, hz + 0.7, head + 0.14 - SLOPE * 0.55, peak + 0.16)
    if lod < 2:
        # What a home keeps at its door: a water tub, firewood under the eaves.
        for k in range(homes):
            x = -hx + home * (k + 0.5)
            if (k + seed) % 2:
                part.tub(x, 0.02, hz + 0.34, 0.24, 0.5)
            else:
                part.firewood(x - 0.3, x + 0.3, hz + 0.1, 0.55, 0.3)
    return part
