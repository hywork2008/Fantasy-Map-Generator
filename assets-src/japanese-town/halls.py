"""The public buildings of a Japanese town and village about 1500: temples and a shrine with what stands in their
precincts, a meeting hall, an inn, a brewery and a smithy; and the well of a street.

Sources: middle-sized medieval temple halls (a square hall of three or five bays under a hipped-and-gabled or pyramid
roof, a veranda round it, a stepped canopy, panelled doors and bell-shaped windows), nagare-zukuri shrines, the roofed
earthen walls (tsuiji) and four-legged gates of temple precincts, and the inns, breweries and smithies of the
Rakuchu-rakugai screens. Proportions are interpretive.
"""

import math

import houses as h
from carpentry import (BAMBOO, BARK, BARKED, BEAM, DEEP, EARTH, HEMP, INDIGO, MADDER, PLANK, POST, ROOF_BOARDS, SHINGLED, SILVERED, STONE, THATCHED,
                       VERMILION, WALL_BOARDS, Build, scaled)
from model import IRON, ISHIGAKI, KAWARA, SHIKKUI, THATCH, TIMBER, WHITE

TILED = {"material": KAWARA, "soffit": TIMBER, "soffit_color": scaled(BEAM, 0.8), "thickness": 0.2, "sag": 0.16, "color": WHITE,
         "gable": SHIKKUI, "gable_color": (0.95, 0.94, 0.9)}
RIDGE_TILE = (0.95, 0.95, 0.97)
PAINT = (0.62, 0.10, 0.04)
ROOFS = {"bark": (BARKED, BARK, (1.1, 1.05, 1.0)), "tiles": (TILED, KAWARA, RIDGE_TILE), "boards": (SHINGLED, ROOF_BOARDS, (0.85, 0.85, 0.85)),
         "thatch": (THATCHED, THATCH, WHITE)}


def katomado(part, face, s, y, width, height):
    """A bell-shaped window in a dark frame, latticed."""
    half = width / 2
    shape = [(-1.1, 0), (1.1, 0), (0.94, 0.5), (0.74, 0.77), (0.32, 0.88), (0, 1.0), (-0.32, 0.88), (-0.74, 0.77), (-0.94, 0.5)]
    ring = [(s + q * half, y + k * height) for q, k in shape]
    face.prism(SHIKKUI, ring, -0.03, 0.03, (0.9, 0.84, 0.68))
    if part.lod == 2:
        return
    outer = [(s + q * half * 1.17, y - 0.05 + k * height * 1.11) for q, k in shape]
    for i in range(1, len(ring)):
        j = (i + 1) % len(ring)
        face.prism(TIMBER, [ring[i], outer[i], outer[j], ring[j]], -0.03, 0.075, scaled(POST, 0.55))
    face.box(TIMBER, s - half * 1.3, s + half * 1.3, y - 0.1, y, -0.03, 0.11, scaled(POST, 0.55))
    if part.lod == 0:
        for k in range(1, 5):
            q = s - half * 0.9 + width * 0.9 * k / 5
            face.box(TIMBER, q - 0.012, q + 0.012, y, y + height * 0.84, 0.02, 0.045, part.tone(PLANK), upright=True)


def panelled(part, face, a, b, y0, y1):
    """Two leaves of a panelled door (sankarado)."""
    mid = (a + b) / 2
    for s0, s1 in ((a, mid - 0.01), (mid + 0.01, b)):
        face.box(WALL_BOARDS, s0, s1, y0, y1, -0.03, 0.02, scaled(part.tone(PLANK), 1.25))
        if part.lod == 0:
            for s in (s0, s1 - 0.07):
                face.box(TIMBER, s, s + 0.07, y0, y1, 0.0, 0.055, part.tone(BEAM), upright=True)
            for t in (0.0, 0.3, 0.62, 0.95):
                y = y0 + (y1 - y0) * t
                face.box(TIMBER, s0, s1, y, y + 0.075, 0.0, 0.05, part.tone(BEAM))


def brackets(part, face, spots, y, out=0.5, color=BEAM):
    """Bearing blocks and bracket arms on the posts' heads."""
    if part.lod:
        return
    for s in spots:
        face.box(TIMBER, s - 0.14, s + 0.14, y, y + 0.16, -0.05, 0.2, part.tone(color))
        face.box(TIMBER, s - 0.42, s + 0.42, y + 0.16, y + 0.3, -0.03, 0.14, part.tone(color))
        face.box(TIMBER, s - 0.08, s + 0.08, y + 0.14, y + 0.28, 0.0, out, part.tone(color))
        for q in (-0.36, 0.0, 0.36):
            face.box(TIMBER, s + q - 0.08, s + q + 0.08, y + 0.3, y + 0.42, -0.03, 0.16, part.tone(color))


def temple(lod, width=11.4, depth=11.4, seed=3, roof="bark", bays=5, side_bays=5, floor=0.95, head=4.1, canopy=True, pyramid=False, top=None,
           plain=False):
    """A temple's hall; the walls stand back from the given plan, which its veranda fills."""
    part = Build(lod, seed)
    v = 1.15 if width > 9 else 0.8
    hx, hz, wood = width / 2 - v, depth / 2 - v, part.loose(TIMBER)
    style, ridge_material, ridge_color = ROOFS[roof]
    part.loose(ISHIGAKI).box(-width / 2 - 0.2, width / 2 + 0.2, -0.8, 0.22, -depth / 2 - 0.2, depth / 2 + 0.2, STONE)
    solid = part.solid(EARTH if plain else SHIKKUI)
    solid.box(-hx, hx, 0.2, head + 0.5, -hz, hz, WHITE if plain else (0.95, 0.93, 0.87))
    faces = part.faces(solid, -hx, hx, -hz, hz)
    for i, (face, half) in enumerate(zip(faces, (hx, hx, hz, hz))):
        count = bays if i < 2 else side_bays
        spots = [-half + 0.1] + [-half + 2 * half * k / count for k in range(1, count)] + [half - 0.1]
        for k, (a, b) in enumerate(zip(spots, spots[1:])):
            a, b = a + 0.1, b - 0.1
            centre = abs(k - (count - 1) / 2)
            lintel = floor + 2.15
            if i == 0 and centre < 0.6 or i == 0 and bays == 5 and centre < 1.1:
                panelled(part, face, a, b, floor + 0.06, lintel)
            elif i == 0 and not plain or i > 1 and k == (0 if i == 2 else count - 1) and not plain:
                katomado(part, face, (a + b) / 2, floor + 0.7, min(0.95, (b - a) * 0.72), 1.35)
            elif i == 1 and centre >= 0.6 or plain and i != 0:
                part.boards(face, a, b, floor, lintel)
            else:
                part.leaf(face, a, (a + b) / 2, floor + 0.06, lintel, out=0.0)
                part.leaf(face, (a + b) / 2 - 0.02, b, floor + 0.06, lintel, out=0.03, color=BEAM)
        part.posts(face, spots, 0.2, head, 0.24 if width > 9 else 0.18, 0.09)
        for y, t in ((floor - 0.02, 0.2), (floor + 2.25, 0.2), (head - 0.12, 0.24)):
            part.rail(face, -half - 0.05, half + 0.05, y, t, 0.11)
        brackets(part, face, spots, head, out=0.55)
    if lod < 2:
        _veranda(part, width, depth, hx, hz, floor)
    out = v + (1.5 if width > 9 else 0.95)
    eave, lift = head + 0.25, 0.34 if width > 9 and roof != "thatch" else 0.0 if roof == "thatch" else 0.2
    top = top or eave + (hz + out) * (0.78 if roof != "thatch" else 1.0)
    mid = 1.0 if pyramid or roof == "thatch" else 0.5
    ridge = 0.3 if pyramid else None
    part.hipped(hx, hz, eave, top, out, style, mid, ridge, lift=lift)
    if lod == 0:
        for sign in (-1, 1):
            part.rafters(-hx - out * 0.6, hx + out * 0.6, sign * hz, sign * (hz + out - 0.12), head + 0.42, eave - style["thickness"] + 0.02, pitch=0.42, size=0.09)
            part.rafters(-hz - out * 0.6, hz + out * 0.6, sign * hx, sign * (hx + out - 0.12), head + 0.42, eave - style["thickness"] + 0.02, axis="z", pitch=0.42, size=0.09)
    if roof != "thatch":
        part.hips(hx, hz, eave, top, out, style, mid, ridge, lift=lift, size=0.24, material=ridge_material, color=ridge_color)
    if pyramid:
        _finial(part, top, ridge_material, ridge_color)
    elif roof == "thatch":
        part.thatch_ridge(max(0.7, hx - hz) + 0.3, top)
    else:
        h._ridge_box(part, hx + 0.1, top, ridge_material, height=0.42 if width > 9 else 0.3, color=ridge_color, ends=(0.55, 0.55, 0.58))
    if canopy:
        _canopy(part, depth / 2, eave, style, ridge_material, ridge_color, 1.65, 2.5 if width > 9 else 1.7)
    return part


def _veranda(part, width, depth, hx, hz, floor):
    """A veranda round walls of half sizes hx, hz, its boards laid outward, on short posts; steps up its front."""
    wood, lod = part.loose(TIMBER), part.lod
    w, d = width / 2, depth / 2
    for x0, x1, z0, z1 in ((-w, w, hz + 0.05, d), (-w, w, -d, -hz - 0.05), (hx + 0.05, w, -hz, hz), (-w, -hx - 0.05, -hz, hz)):
        along = x1 - x0 > z1 - z0
        n = max(1, round(max(x1 - x0, z1 - z0) / 0.55)) if lod == 0 else 1
        for k in range(n):
            if along:
                wood.box(x0 + (x1 - x0) * k / n, x0 + (x1 - x0) * (k + 1) / n - 0.012, floor - 0.09, floor, z0, z1, part.tone(PLANK), upright=True)
            else:
                wood.box(x0, x1, floor - 0.09, floor, z0 + (z1 - z0) * k / n, z0 + (z1 - z0) * (k + 1) / n - 0.012, part.tone(PLANK))
    for half, place in ((w, lambda s, o: (s, o * (d - 0.14))), (d, lambda s, o: (o * (w - 0.14), s))):
        n = max(2, round(half * 2 / 2.1))
        for k in range(n + 1):
            for o in (-1, 1):
                x, z = place(-half + 0.14 + (2 * half - 0.28) * k / n, o)
                wood.box(x - 0.07, x + 0.07, 0.1, floor - 0.08, z - 0.07, z + 0.07, part.tone(POST), upright=True)
    # Steps up the front.
    steps = 4
    for k in range(steps):
        y = floor * (1 - (k + 1) / (steps + 1))
        wood.box(-1.35, 1.35, y - 0.1, y, d + 0.3 * k, d + 0.3 * (k + 1) + 0.04, part.tone(PLANK))


def _finial(part, top, material, color):
    """The dew basin and jewel at a pyramid roof's peak."""
    part.loose(material).box(-0.45, 0.45, top - 0.35, top + 0.22, -0.45, 0.45, color)
    if part.lod < 2:
        part.loose(TIMBER).tube(0, 0, [(top + 0.2, 0.3), (top + 0.42, 0.14), (top + 0.55, 0.3), (top + 0.78, 0.26), (top + 1.05, 0.03)], 8, (0.3, 0.34, 0.3))


def _canopy(part, z, eave, style, material, color, half, out):
    """The canopy (kohai) over the steps: two posts under a low gabled roof running out from the eaves."""
    wood = part.loose(TIMBER)
    y = eave - 0.55
    if part.lod < 2:
        for s in (-1, 1):
            x = s * half
            wood.box(x - 0.12, x + 0.12, 0.1, y, z + out - 0.62, z + out - 0.38, part.tone(POST), upright=True)
            part.loose(ISHIGAKI).box(x - 0.24, x + 0.24, -0.4, 0.14, z + out - 0.74, z + out - 0.26, STONE)
            wood.beam((x, y - 0.15, z + out - 0.5), (x, y + 0.05, z - 0.9), 0.17, 0.2, part.tone(BEAM), side=(1, 0, 0))
        wood.box(-half - 0.45, half + 0.45, y - 0.36, y - 0.08, z + out - 0.6, z + out - 0.4, part.tone(BEAM))
        if part.lod == 0:
            for s in (-0.6, 0.0, 0.6):
                wood.box(s * half - 0.16, s * half + 0.16, y - 0.08, y + 0.12, z + out - 0.6, z + out - 0.4, part.tone(BEAM))
    part.two_sided(z - 1.3, z + out + 0.2, -half - 0.85, half + 0.85, y + 0.02, y + 1.35, {**style, "sag": 0.14}, "z")
    if part.lod < 2:
        part.loose(material).beam((0, y + 1.42, z - 1.0), (0, y + 1.42, z + out + 0.25), 0.24, 0.28, color, side=(0, 1, 0))
        part.loose(WALL_BOARDS).hull([(-half, y + 0.05, z + out - 0.12), (half, y + 0.05, z + out - 0.12), (0, y + 1.05, z + out - 0.12)],
                                     [(-half, y + 0.05, z + out - 0.04), (half, y + 0.05, z + out - 0.04), (0, y + 1.05, z + out - 0.04)], (0.9, 0.9, 0.9))


# A shrine's cell (half its width, its back and front), its floor, its walls' head, its ridge and the ridge's place, how
# far its front and back slopes reach and how low they end, and the steps up to it.
ONE_BAY = {"cell": (1.55, -1.75, 0.35), "floor": 1.15, "head": 3.25, "ridge": 5.25, "middle": -0.7, "slopes": ((3.2, 2.7), (-1.85, 3.2)), "steps": 5}
THREE_BAYS = {"cell": (2.75, -2.55, 0.35), "floor": 1.45, "head": 4.0, "ridge": 6.75, "middle": -1.05, "slopes": ((4.35, 3.35), (-2.6, 3.95)), "steps": 7}


def shrine(lod, width=4.8, depth=4.8, seed=5, plan=ONE_BAY):
    """A nagare-zukuri sanctuary: a raised cell, the front slope of its bark roof sweeping on over the steps."""
    part = Build(lod, seed)
    wood, (hx, z0, z1), floor, head = part.loose(TIMBER), plan["cell"], plan["floor"], plan["head"]
    rise, ridge, middle = plan["steps"], plan["ridge"], plan["middle"]
    porch = z1 + 0.75 + 0.22 * rise
    part.loose(ISHIGAKI).box(-width / 2, width / 2, -0.8, 0.3, -depth / 2, depth / 2, STONE)
    solid = part.solid(WALL_BOARDS)
    solid.box(-hx, hx, floor, head, z0, z1, (1.1, 1.05, 1.0))
    faces = part.faces(solid, -hx, hx, z0, z1)
    red = VERMILION
    for i, (face, half) in enumerate(zip(faces, (hx, hx, (z1 - z0) / 2, (z1 - z0) / 2))):
        spots = (-half + 0.1, half - 0.1) if i > 1 else (-half + 0.1, -half / 3, half / 3, half - 0.1)
        if lod < 2:
            for s in spots:
                face.box(TIMBER, s - 0.09, s + 0.09, 0.28, head, -0.03, 0.08, part.tone(red, 0.08), upright=True)
            for y in (floor + 0.02, floor + 1.65, head - 0.1):
                face.box(TIMBER, -half, half, y - 0.08, y + 0.08, -0.02, 0.095, part.tone(red, 0.08))
        else:
            face.box(TIMBER, -half, half, head - 0.25, head, -0.02, 0.06, red)
        if i == 0:
            panelled(part, face, spots[1] + 0.1, spots[2] - 0.1, floor + 0.1, floor + 1.55)
            for a, b in ((spots[0], spots[1]), (spots[2], spots[3])):
                part.slats(face, a + 0.1, b - 0.1, floor + 0.1, floor + 1.55, pitch=0.12, width=0.04)
    if lod < 2:
        wood.box(-hx - 0.62, hx + 0.62, floor - 0.1, floor, z0 - 0.1, z1 + 0.75, part.tone(PLANK))
        for k in range(rise):
            y = floor * (1 - (k + 1) / (rise + 1)) + 0.1
            wood.box(-0.75, 0.75, y - 0.1, y, z1 + 0.75 + 0.22 * k, z1 + 1.0 + 0.22 * k, part.tone(PLANK))
        for s in (-1, 1):
            wood.box(s * hx - 0.1, s * hx + 0.1, 0.28, head - 0.6, porch - 0.13, porch + 0.07, part.tone(red, 0.08), upright=True)
            # The railing either side.
            for y in (floor + 0.3, floor + 0.6):
                wood.beam((s * (hx + 0.56), y, z0), (s * (hx + 0.56), y, z1 + 0.7), 0.06, color=part.tone(red, 0.08))
        wood.box(-hx - 0.3, hx + 0.3, head - 0.85, head - 0.63, porch - 0.11, porch + 0.05, part.tone(red, 0.08))
    for reach, low in plan["slopes"]:
        steps = (6, 3, 2)[lod]
        rows, uvs = [], []
        for k in range(steps + 1):
            t = k / steps
            y = low + (ridge - low) * (t - 0.2 * math.sin(math.pi * t))
            rows.append([(s * (hx + 0.8), y, middle + reach * (1 - t)) for s in (-1, 0, 1)])
            uvs.append([(s * (hx + 0.8), 4 * t) for s in (-1, 0, 1)])
        part.loose(BARK).sheet(rows, uvs, (1.25, 1.2, 1.15))
        part.loose(BARK).sheet([[(x, y - 0.24, z) for x, y, z in row] for row in rows], uvs, (0.7, 0.66, 0.6), up=False)
        if lod == 2:
            continue
        for a, b in zip(rows[0], rows[0][1:]):
            part.loose(BARK).face([a, b, (b[0], b[1] - 0.24, b[2]), (a[0], a[1] - 0.24, a[2])], (0.9, 0.85, 0.8), centre=(0, a[1], middle))
        for end in (0, 2):
            for a, b in zip(rows, rows[1:]):
                p, q = a[end], b[end]
                part.loose(BARK).face([p, q, (q[0], q[1] - 0.24, q[2]), (p[0], p[1] - 0.24, p[2])], (0.9, 0.85, 0.8), centre=(0, p[1], p[2]))
                wood.beam((p[0] * 0.99, p[1] - 0.3, p[2]), (q[0] * 0.99, q[1] - 0.3, q[2]), 0.06, 0.18, part.tone(red, 0.08), side=(1, 0, 0))
    for s in (-1, 1):
        a, b = sorted((s * (hx - 0.1), s * hx))
        part.loose(WALL_BOARDS).hull([(a, head, z0), (a, head, z1), (a, ridge - 0.3, middle)], [(b, head, z0), (b, head, z1), (b, ridge - 0.3, middle)])
    wood.box(-hx - 0.85, hx + 0.85, ridge - 0.05, ridge + 0.24, middle - 0.15, middle + 0.15, part.tone(SILVERED))
    if lod < 2:
        for s in (-1, 1):
            x = s * (hx + 0.6)
            for d in (-1, 1):
                wood.beam((x, ridge - 0.15, middle + d * 0.42), (x, ridge + 1.0, middle - d * 0.42), 0.08, 0.16, part.tone(SILVERED), side=(1, 0, 0))
        for k in range(3):
            wood.beam((-1.0 + k, ridge + 0.34, middle - 0.36), (-1.0 + k, ridge + 0.34, middle + 0.36), 0.17, color=part.tone(SILVERED))
    return part


# The precinct ------------------------------------------------------------------------------------------------


def torii(lod, seed=7):
    """A myojin torii, 3.2 m between its pillars, painted: in the smooth plaster's map, which has no boards' joints."""
    part = Build(lod, seed)
    wood, n = part.loose(SHIKKUI), (12, 7, 4)[lod]
    for s in (-1, 1):
        wood.tube(s * 1.6, 0, [(-0.6, 0.19), (3.9, 0.15)], n, part.tone(PAINT, 0.05))
        if lod < 2:
            part.loose(ISHIGAKI).tube(s * 1.6, 0, [(-0.6, 0.34), (0.22, 0.3)], n, STONE)
    wood.box(-2.15, 2.15, 2.95, 3.2, -0.09, 0.09, part.tone(PAINT, 0.05))
    for s in (-1, 1):
        # The lintel and its capping beam rise a little toward their ends.
        for y, t, d, reach, color in ((3.84, 0.24, 0.13, 2.35, PAINT), (4.08, 0.17, 0.18, 2.6, (0.05, 0.045, 0.04))):
            wood.hull([(0, y, -d), (0, y, d), (0, y + t, d), (0, y + t, -d)],
                      [(s * reach, y + 0.17, -d), (s * reach, y + 0.17, d), (s * (reach + 0.08), y + t + 0.19, d), (s * (reach + 0.08), y + t + 0.19, -d)], color)
    if lod < 2:
        wood.box(-0.16, 0.16, 3.2, 3.86, -0.07, 0.07, part.tone(PAINT, 0.05))
    return part


def lantern(lod, seed=9):
    """A stone lantern, 1.9 m high."""
    part = Build(lod, seed)
    if lod == 2:
        part.loose(ISHIGAKI).box(-0.22, 0.22, -0.3, 1.75, -0.22, 0.22, STONE)
        return part
    stone = part.loose(ISHIGAKI)
    stone.tube(0, 0, [(-0.4, 0.36), (0.16, 0.34), (0.17, 0.15), (0.98, 0.13), (0.99, 0.3), (1.1, 0.31)], 6, (1.2, 1.18, 1.14))
    stone.tube(0, 0, [(1.1, 0.2), (1.42, 0.2)], 6, (0.7, 0.62, 0.42))
    stone.tube(0, 0, [(1.42, 0.46), (1.54, 0.36), (1.72, 0.1), (1.74, 0.13), (1.9, 0.03)], 6, (1.2, 1.18, 1.14))
    return part


def gate(lod, seed=11):
    """A four-legged temple gate (shikyakumon), 3 m between its posts, its leaves open."""
    part = Build(lod, seed)
    wood, half = part.loose(TIMBER), 1.55
    part.loose(ISHIGAKI).box(-half - 0.5, half + 0.5, -0.8, 0.1, -1.5, 1.5, STONE)
    for s in (-1, 1):
        n = (10, 6, 4)[lod]
        wood.tube(s * half, 0, [(0.05, 0.19), (3.3, 0.18)], n, part.tone(POST))
        if lod < 2:
            for z in (-1.15, 1.15):
                wood.box(s * half - 0.12, s * half + 0.12, 0.05, 2.9, z - 0.12, z + 0.12, part.tone(POST), upright=True)
            for y in (0.55, 2.35):
                wood.box(s * half - 0.06, s * half + 0.06, y, y + 0.17, -1.3, 1.3, part.tone(BEAM))
            a, b = sorted((s * (half - 0.2), s * (half - 0.28)))
            wood.box(a, b, 0.14, 2.45, -1.25, -0.05, part.tone(PLANK), upright=True)
    if lod < 2:
        for y, t in ((2.55, 0.26), (3.1, 0.22)):
            wood.box(-half - 0.5, half + 0.5, y, y + t, -0.13, 0.13, part.tone(BEAM))
        for z in (-1.15, 1.15):
            wood.box(-half - 0.55, half + 0.55, 2.85, 3.07, z - 0.11, z + 0.11, part.tone(BEAM))
        if lod == 0:
            for x in (-half, 0, half):
                wood.hull([(x - 0.07, 3.05, -1.2), (x - 0.07, 3.05, 1.2), (x - 0.07, 3.95, 0)], [(x + 0.07, 3.05, -1.2), (x + 0.07, 3.05, 1.2), (x + 0.07, 3.95, 0)], part.tone(BEAM))
    part.two_sided(-half - 1.05, half + 1.05, -2.1, 2.1, 3.0, 4.45, TILED)
    h._ridge_box(part, half + 0.95, 4.42, KAWARA, height=0.3, width=0.15, color=RIDGE_TILE, ends=(0.55, 0.55, 0.58))
    return part


def belfry(lod, seed=13):
    """A bell tower: four splayed posts on a stone base under a tiled roof, and its bronze bell and beam."""
    part = Build(lod, seed)
    wood = part.loose(TIMBER)
    part.loose(ISHIGAKI).hull([(a * 2.15, -0.8, b * 2.15) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))],
                              [(a * 1.9, 0.75, b * 1.9) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], STONE)
    for a in (-1, 1):
        for b in (-1, 1):
            wood.beam((a * 1.45, 0.7, b * 1.45), (a * 1.22, 3.7, b * 1.22), 0.24 if lod < 2 else 0.3, color=part.tone(POST))
    if lod < 2:
        for y, r in ((1.35, 1.4), (3.05, 1.27), (3.6, 1.24)):
            for s in (-1, 1):
                wood.box(-r - 0.3, r + 0.3, y, y + 0.17, s * r - 0.07, s * r + 0.07, part.tone(BEAM))
                wood.box(s * r - 0.07, s * r + 0.07, y, y + 0.17, -r - 0.3, r + 0.3, part.tone(BEAM))
        wood.beam((0.95, 1.95, -0.9), (0.95, 1.95, 1.1), 0.14, color=part.tone(SILVERED))
    wood.tube(0, 0, [(1.72, 0.44), (1.82, 0.42), (2.5, 0.38), (2.78, 0.28), (2.88, 0.05)], (14, 8, 5)[lod], (0.22, 0.3, 0.25))
    part.hipped(1.3, 1.3, 3.55, 5.75, 1.15, {**TILED, "gable": WALL_BOARDS, "gable_color": WHITE}, 0.5, lift=0.24)
    part.hips(1.3, 1.3, 3.55, 5.75, 1.15, TILED, 0.5, lift=0.24, size=0.19, material=KAWARA, color=RIDGE_TILE)
    h._ridge_box(part, 1.4, 5.75, KAWARA, height=0.28, width=0.14, color=RIDGE_TILE, ends=(0.55, 0.55, 0.58))
    return part


def precinct_wall(lod, seed=15, length=2.0):
    """Two metres of a temple's roofed earthen wall (tsuiji), to be laid end to end along x."""
    part = Build(lod, seed)
    half = length / 2
    part.loose(ISHIGAKI).box(-half, half, -1.2, 0.28, -0.42, 0.42, STONE)
    part.loose(EARTH).hull([(-half, 0.28, -0.36), (half, 0.28, -0.36), (half, 0.28, 0.36), (-half, 0.28, 0.36)],
                           [(-half, 1.75, -0.25), (half, 1.75, -0.25), (half, 1.75, 0.25), (-half, 1.75, 0.25)], (1.12, 1.1, 1.06))
    if lod == 0:
        for s in (-1, 1):
            part.loose(TIMBER).beam((-half, 0.28, s * 0.37), (-half, 1.75, s * 0.26), 0.11, 0.05, part.tone(POST), side=(0, 0, 1))
            for y, z in ((0.72, 0.335), (1.05, 0.31), (1.38, 0.285)):
                part.loose(SHIKKUI).box(-half, half, y, y + 0.035, min(s * (z - 0.03), s * z), max(s * (z - 0.03), s * z), (0.9, 0.88, 0.8))
    part.two_sided(-half, half, -0.62, 0.62, 1.72, 2.12, {**TILED, "thickness": 0.1, "sag": 0.0})
    if lod < 2:
        part.loose(KAWARA).box(-half, half, 2.08, 2.24, -0.09, 0.09, RIDGE_TILE)
    return part


def shrine_fence(lod, seed=17, length=2.0):
    """Two metres of a shrine's picket fence (tamagaki), to be laid end to end along x."""
    part = Build(lod, seed)
    half, wood = length / 2, part.loose(TIMBER)
    if lod == 2:
        wood.box(-half, half, 0.1, 1.1, -0.03, 0.03, scaled(SILVERED, 0.8))
        return part
    n = 9 if lod == 0 else 5
    for k in range(n):
        x = -half + length * (k + 0.5) / n
        wood.box(x - 0.045, x + 0.045, -0.3, 1.2, -0.025, 0.025, part.tone(SILVERED, 0.2), upright=True)
    wood.box(-half - 0.06, -half + 0.06, -0.6, 1.35, -0.06, 0.06, part.tone(POST), upright=True)
    for y in (0.35, 0.95):
        wood.box(-half, half, y, y + 0.08, 0.025, 0.07, part.tone(BEAM))
    return part


def well(lod, seed=19):
    """A street well: a crib of planks under a small boarded roof, its bucket on a pulley."""
    part = Build(lod, seed)
    wood = part.loose(TIMBER)
    part.loose(ISHIGAKI).box(-1.35, 1.35, -0.5, 0.06, -1.25, 1.25, STONE)
    for k in range(3 if lod == 0 else 1):
        n = 3 if lod == 0 else 1
        y0, y1 = 0.72 * k / n, 0.72 * (k + 1) / n - 0.008
        for s in (-1, 1):
            wood.box(-0.78, 0.78, y0, y1, s * 0.56 - 0.045, s * 0.56 + 0.045, part.tone(SILVERED))
            wood.box(s * 0.56 - 0.045, s * 0.56 + 0.045, y0 + 0.03, y1 + 0.03, -0.78, 0.78, part.tone(SILVERED))
    wood.box(-0.52, 0.52, 0.05, 0.4, -0.52, 0.52, (0.03, 0.04, 0.045))
    for s in (-1, 1):
        wood.box(s * 0.98 - 0.065, s * 0.98 + 0.065, -0.2, 2.45, -0.065, 0.065, part.tone(POST), upright=True)
    if lod < 2:
        wood.box(-1.1, 1.1, 2.25, 2.38, -0.06, 0.06, part.tone(BEAM))
        wood.beam((0, 2.25, 0), (0, 0.95, 0), 0.025, color=(1.1, 0.95, 0.65))
        part.tub(0, 0.74, 0, 0.15, 0.24, filled=(0.1, 0.14, 0.15))
        part.tub(1.0, 0.06, 0.75, 0.24, 0.34, filled=(0.1, 0.14, 0.15))
    part.board_roof(-1.3, 1.3, -0.85, 0.85, 2.35, 2.9, stones=False)
    return part


# The town's larger houses -------------------------------------------------------------------------------------


def meeting_hall(lod, width=7.6, depth=11.4, seed=21):
    """A kaisho: an assembly room behind half-raised shutters on a veranda, under a shingled hipped-and-gabled roof."""
    part = Build(lod, seed)
    v, floor, head, wood = 1.1, 0.6, 3.3, part.loose(TIMBER)
    hx, hz = width / 2 - 0.1, (depth - v) / 2
    part.oz = -v / 2
    part.loose(ISHIGAKI).box(-hx - 0.15, hx + 0.15, -0.6, 0.12, -depth / 2, depth / 2, STONE)
    solid = part.solid(EARTH)
    solid.box(-hx, hx, 0.1, head + 0.25, -hz + part.oz, hz + part.oz, (1.1, 1.08, 1.05))
    faces = part.faces(solid, -hx, hx, -hz + part.oz, hz + part.oz)
    for i, (face, half) in enumerate(zip(faces, (hx, hx, hz, hz))):
        bays = max(3, round(half * 2 / 2.1))
        spots = [-half + 0.09] + [-half + 2 * half * k / bays for k in range(1, bays)] + [half - 0.09]
        for k, (a, b) in enumerate(zip(spots, spots[1:])):
            a, b = a + 0.08, b - 0.08
            if i == 0:
                part.opening(face, a, b, floor, floor + 2.0, 1.0) if k == 1 else part.paper(face, a, b, floor, floor + 2.0)
                if lod < 2:
                    p, q, r, s = face.at(a, floor + 2.02, 0.03), face.at(b, floor + 2.02, 0.03), face.at(b, floor + 1.95, 0.85), face.at(a, floor + 1.95, 0.85)
                    part.loose(WALL_BOARDS).hull([p, q, r, s], [(x, y + 0.045, z) for x, y, z in (p, q, r, s)])
            elif i > 1 and k % 2:
                part.leaf(face, a, (a + b) / 2, floor, floor + 1.95)
                part.leaf(face, (a + b) / 2, b, floor, floor + 1.95, out=0.03, color=BEAM)
            else:
                part.rail(face, a, b, 1.35)
        part.posts(face, spots, 0.1, head, 0.17, 0.07)
        for y, t in ((floor - 0.05, 0.15), (floor + 2.1, 0.14), (head - 0.1, 0.18)):
            part.rail(face, -half, half, y, t, 0.08)
    if lod < 2:
        z0 = hz + part.oz
        for k in range(5 if lod == 0 else 1):
            n = 5 if lod == 0 else 1
            wood.box(-hx, hx, floor - 0.07, floor, z0 + 0.06 + (v - 0.06) * k / n, z0 + 0.06 + (v - 0.06) * (k + 1) / n - 0.01, part.tone(PLANK))
        for k in range(4):
            x = -hx + 0.1 + (2 * hx - 0.2) * k / 3
            wood.box(x - 0.07, x + 0.07, -0.1, head - 0.15, z0 + v - 0.17, z0 + v - 0.03, part.tone(POST), upright=True)
        for k in range(2):
            wood.box(-0.8, 0.8, 0.0, 0.2 * (2 - k), z0 + v + 0.3 * k, z0 + v + 0.3 * (k + 1), part.tone(PLANK))
    part.oz = 0.0
    top = head + 3.2
    style = {**SHINGLED, "sag": 0.11}
    part.hipped(hx, depth / 2, head - 0.05, top, 0.85, style, 0.46, axis="z", lift=0.14)
    part.hips(hx, depth / 2, head - 0.05, top, 0.85, style, 0.46, axis="z", lift=0.14, size=0.15, material=TIMBER, color=SILVERED)
    h._ridge_box(part, depth / 2 + 0.1, top, BARK, axis="z")
    return part


def inn(lod, width=7.6, depth=13.0, seed=23):
    """A hatago: a deep house open to the street over a raised floor, a low loft above, a hitching rail before it."""
    part = h.town_house(lod, width, depth, ("door", "shutters", "fine", "shutters"), seed=seed, cloth=(0.45, 0.16, 0.07), hood=True, tall=0.7, vent=True, props=("water",))
    hx, hz, wood = width / 2, depth / 2, part.loose(TIMBER)
    front = part.face(None, 0, hz, 0, 1)
    # The loft's row of low lattices under the eaves.
    for k in range(3):
        m = -hx + width * (k + 0.5) / 3
        part.slats(front, m - 0.85, m + 0.85, 2.72, 3.22, pitch=0.12, rails=())
    if lod < 2:
        part.bench(-hx + 2.1, hx - 1.2, hz + 0.1, hz + 0.6)
        for x in (-hx + 0.3, -hx + 1.75):
            wood.box(x - 0.05, x + 0.05, -0.2, 0.95, hz + 1.25, hz + 1.35, part.tone(SILVERED), upright=True)
        wood.beam((-hx + 0.1, 0.88, hz + 1.3), (-hx + 1.95, 0.88, hz + 1.3), 0.07, color=part.tone(SILVERED))
        # Its signboard, hung from the eaves.
        wood.box(hx - 0.55, hx - 0.47, 1.65, 2.42, hz + 0.35, hz + 0.85, part.tone(PLANK))
    return part


def brewery(lod, width=8.0, depth=11.0, seed=25):
    """A sake brewer's: a tall boarded house, a louvre over its kettles, vats and casks before the door."""
    return h.town_house(lod, width, depth, ("fine", "door", "shop", "boards"), seed=seed, hood=True, tall=0.45, vent=True, props=("sake",))


def forge(lod, width=5.4, depth=8.0, seed=27):
    """A smithy: open at the front to its earthen floor, the hearth, bellows and anvil within, a great louvre above."""
    part = Build(lod, seed)
    hx, hz, head, t = width / 2, depth / 2, 2.95, 0.13
    slope = h.SLOPE
    peak = head + slope * hx
    part.sill_stones(hx, hz)
    wall = part.loose(EARTH)
    wall.box(-hx, hx, 0, head, -hz, -hz + t)
    for a, b in ((-hx, -hx + t), (hx - t, hx)):
        wall.box(a, b, 0, head, -hz + t, hz)
    wall.box(hx * 0.35, hx - t, 0, head, hz - t, hz)
    for z0, z1 in ((-hz, -hz + t), (hz - t, hz)):
        wall.hull([(-hx, head, z0), (hx, head, z0), (0, peak, z0)], [(-hx, head, z1), (hx, head, z1), (0, peak, z1)], (0.8, 0.76, 0.72))
    front, rear, right, left = part.faces(None, -hx, hx, -hz, hz)
    h.framed(part, rear, hx, head, 3, boards=0.95)
    for face in (right, left):
        h.framed(part, face, hz, head, 4, boards=0.95)
    h.gable_timbers(part, front, hx, head, peak)
    h.gable_timbers(part, rear, hx, head, peak)
    part.posts(front, (-hx + 0.09, hx * 0.35, hx - 0.09), 0, head, 0.18, 0.06)
    part.rail(front, -hx, hx, 2.3, 0.16, 0.07)
    part.slats(front, hx * 0.35 + 0.15, hx - 0.2, 0.9, 1.9, rails=())
    part.loose(TIMBER).box(-hx + t, hx - t, -0.02, 0.02, -hz + t, hz - t, (0.16, 0.13, 0.11))
    if lod < 2:
        z = hz - 2.6
        # The hearth, its coals, the box bellows, anvil and quenching tub.
        part.loose(EARTH).box(-0.6, 0.7, 0, 0.42, z - 0.5, z + 0.4, (0.7, 0.66, 0.62))
        part.loose(SHIKKUI).box(-0.3, 0.4, 0.42, 0.47, z - 0.3, z + 0.2, (1.6, 0.32, 0.04))
        part.loose(TIMBER).box(-1.75, -0.7, 0.02, 0.62, z - 0.35, z + 0.15, part.tone(PLANK))
        part.loose(TIMBER).box(-0.3, 0.05, 0, 0.3, z + 0.95, z + 1.35, IRON)
        part.tub(0.95, 0, z + 1.1, 0.3, 0.45, filled=(0.05, 0.07, 0.08))
        part.loose(TIMBER).box(-hx + t, -hx + t + 0.35, 1.3, 1.35, z - 0.6, z + 1.7, part.tone(PLANK))
    side = 0.4
    part.board_roof(-hz - 0.35, hz + 0.75, -hx - side, hx + side, head + 0.14 - slope * side, peak + 0.14, axis="z")
    h.louvre(part, 0, hz - 2.6, peak + 0.1, "z", 2.2, 1.1)
    h.PROPS["charcoal"](part, hx, hz)
    return part


def tannery(lod, width=6.0, depth=9.0, seed=29):
    """A hide yard's shed, hides on their frames before it."""
    return h.town_house(lod, width, depth, ("boards", "door", "boards"), seed=seed, cloth=HEMP, ridge="z", props=("hides",))
