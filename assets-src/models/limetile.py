"""Lime and tile works (MV family `medieval.trade-workshop.dedicated-lime-tile-yard`), the late medieval form.

Designed from the record, not from any other MV model:
- Medieval tile works stood on the clay at the edge of a town or in its suburbs (Tyler Hill outside Canterbury, Penn in
  Buckinghamshire, Mareham le Fen in Lincolnshire). Historic England's guide to pottery and tile production
  (Introductions to Heritage Assets) gives the parts: the clay dug nearby, stored and weathered, then puddled in pits
  with water led to them; an updraught kiln of stoking pit, flue, furnace chamber and an oven on a raised floor that
  carried the stacked ware; parallel-flued kilns "mainly associated with the manufacture of bricks and tiles"; the
  superstructure partly taken down after each firing; and round them shelters, pits, a workshop and the fired stock.
  Excavated late medieval tile kilns are rectangular, built of tile and clay, with two parallel flues under arches
  opening from a stoke pit, and set into earth banked against their walls.
- Green tiles and bricks dried under open-sided thatched sheds and in hacks (bricks set in open lattices under a
  capping) before firing; peg tiles were about 10.5 by 6.5 inches.
- Lime was burnt in round kilns of rubble with a draw hole at the foot, filled from the top, often built against a
  bank or given a ramp to reach the top (Historic England, Pre-industrial lime kilns); faggots and cordwood fed both.
- So: a boundary fence with a cart gate, a two-flued tile kiln banked with earth under a stoking shelter, a round lime
  kiln with its ramp, draw hole and quicklime bin, a thatched drying shed with racks of green tiles, brick hacks, a
  moulding shelter, the clay pit with water and the weathering heap, fuel, and fired tiles and bricks by the gate.

The model keeps CE's contract (opusTradeProfiles.ts, OPUS_TOWN_TRADES["lime-tile-yard"]): the 20 x 20 m plot centred
on the origin, the 3.5 m cart gate in the middle of the +Z (road) side, the height under 3.8 m.
"""

import math
import random

import bmesh
from mathutils import Vector

import props
from frame import OAK
from kit import _link, box, cut, finish, log, mv, prism, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-lime-tile-yard"
SEED = 58
LEVELS = ("low", "high")

EARTH = {"rgb": (0.45, 0.39, 0.3), "vary": 0.16, "grime": 0.0, "freq": 4.0}
BANK = {"rgb": (0.42, 0.37, 0.27), "vary": 0.2, "grime": 0.0, "freq": 6.0}
TROD = {"rgb": (0.38, 0.32, 0.25), "vary": 0.2, "grime": 0.0, "freq": 9.0}
BRICK = {"rgb": (0.6, 0.33, 0.24), "vary": 0.14, "grime": 0.2, "freq": 9.0}
FIRED = {"rgb": (0.66, 0.37, 0.25), "vary": 0.12, "grime": 0.0, "freq": 12.0}
GREEN = {"rgb": (0.64, 0.52, 0.39), "vary": 0.08, "grime": 0.0, "freq": 10.0}
CLAY = {"rgb": (0.5, 0.41, 0.31), "vary": 0.12, "grime": 0.0, "freq": 7.0}
WET_CLAY = {"rgb": (0.4, 0.33, 0.26), "vary": 0.08, "grime": 0.0, "freq": 7.0}
STONE = {"rgb": (0.62, 0.59, 0.52), "vary": 0.14, "grime": 0.25, "freq": 6.0}
LIMESTONE = {"rgb": (0.8, 0.77, 0.68), "vary": 0.12, "grime": 0.0, "freq": 10.0}
QUICKLIME = {"rgb": (0.92, 0.91, 0.86), "vary": 0.04, "grime": 0.0}
ASH = {"rgb": (0.25, 0.24, 0.22), "vary": 0.1, "grime": 0.0, "freq": 8.0}
FLUE = {"rgb": (0.07, 0.06, 0.06), "vary": 0.0, "grime": 0.0, "ao": 0.0}
EMBER = {"rgb": (0.75, 0.3, 0.1), "vary": 0.1, "grime": 0.0, "ao": 0.2}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
THATCH = {"rgb": (0.6, 0.52, 0.34), "vary": 0.14, "streak": 0.25, "grime": 0.0, "freq": 4.0}
BRUSH = {"rgb": (0.42, 0.36, 0.25), "vary": 0.2, "grime": 0.0, "freq": 18.0}
SAND = {"rgb": (0.8, 0.72, 0.52), "vary": 0.06, "grime": 0.0}

HALF = 10.0  # the plot: x and z -10..10, the road at +Z
GATE = 1.9  # gate posts at x +-1.9: 3.5 m clear between them
TILE_KILN = (-5.4, -5.8, 4.6, 5.0, 2.5)  # centre x, z, width, depth, wall height
LIME_KILN = (5.6, -6.3, 2.1, 3.5)  # centre x, z, foot radius, height
SHED = (-9.5, -7.0, -0.6, 8.8)  # drying shed x0, x1, z0, z1
MOULD = (6.2, 6.0)


def sharp(obj):
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def arched_wall_points(x0, x1, height, openings, segments):
    """A wall face in x/y with round-headed openings from the ground: (a, b, spring) each."""
    pts = [(x0, 0.0)]
    for a, b, spring in openings:
        r, c = (b - a) / 2, (a + b) / 2
        pts += [(a, 0.0), (a, spring)]
        pts += [(c + r * math.cos(math.pi * (1 - k / segments)), spring + r * math.sin(math.pi * (1 - k / segments)))
                for k in range(1, segments)]
        pts += [(b, spring), (b, 0.0)]
    pts += [(x1, 0.0), (x1, height), (x0, height)]
    return pts


def lathe(name, centre, profile, segments, paint, cap=True):
    """A solid of revolution round a vertical axis from (radius, y) pairs; a last radius of 0 closes it."""
    cx, cz = centre
    bm = bmesh.new()
    rings = []
    for r, y in profile:
        if r == 0:
            rings.append([bm.verts.new(mv(cx, y, cz))])
        else:
            rings.append([bm.verts.new(mv(cx + math.cos(2 * math.pi * k / segments) * r, y,
                                          cz + math.sin(2 * math.pi * k / segments) * r)) for k in range(segments)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            j = (k + 1) % segments
            if len(b) == 1:
                bm.faces.new([a[k], a[j], b[0]])
            elif len(a) == 1:
                bm.faces.new([a[0], b[j], b[k]])
            else:
                bm.faces.new([a[k], a[j], b[j], b[k]])
    if cap and len(rings[0]) > 1:
        bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint, smooth=True))


def lump(name, at, size, paint, rng):
    """A rough stone lump (an icosahedron, squashed and turned)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    sx, sy, sz = size
    a = rng.uniform(0, math.pi)
    for v in bm.verts:
        x, y, z = v.co.x * sx, v.co.y * sz, v.co.z * sy
        v.co = (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z)
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=mv(at[0], at[1] + sy, at[2]))
    return sharp(_link(name, bm, paint))


def heap(name, centre, rx, rz, height, paint, segments=12):
    """A low heap on the ground: a squashed dome."""
    cx, cz = centre
    prof = [(1.0, 0.0), (0.92, 0.3), (0.72, 0.62), (0.42, 0.88), (0.0, 1.0)]
    bm = bmesh.new()
    rings = []
    for f, h in prof:
        if f == 0:
            rings.append([bm.verts.new(mv(cx, height * h, cz))])
        else:
            rings.append([bm.verts.new(mv(cx + math.cos(2 * math.pi * k / segments) * rx * f, height * h,
                                          cz + math.sin(2 * math.pi * k / segments) * rz * f)) for k in range(segments)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            j = (k + 1) % segments
            if len(b) == 1:
                bm.faces.new([a[k], a[j], b[0]])
            else:
                bm.faces.new([a[k], a[j], b[j], b[k]])
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint, smooth=True))


def thatched_roof(objects, name, ridge_axis, along, across, eave, ridge, thick, over):
    """A plain two-slope thatched roof over posts: `along` the ridge, `across` it (eave to eave)."""
    a0, a1 = along[0] - over, along[1] + over
    c0, c1 = across
    mid = (c0 + c1) / 2
    slope = (ridge - eave) / (mid - c0)
    e0, e1 = c0 - over, c1 + over
    ye = eave - slope * over

    def p(a, c, y):
        return (a, y, c) if ridge_axis == "x" else (c, y, a)

    for lo, name2 in ((e0, "a"), (e1, "b")):
        objects.append(sharp(slab(f"{name}-{name2}", [p(a0, lo, ye), p(a1, lo, ye), p(a1, mid, ridge), p(a0, mid, ridge)],
                                  thick, THATCH, up=True)))
    objects.append(sharp(log(f"{name}-ridge", p(a0, mid, ridge + thick * 0.6), p(a1, mid, ridge + thick * 0.6),
                             thick * 0.9, THATCH, 6)))


def ground(objects, high):
    add = objects.append
    add(sharp(box("yard", (-HALF, 0.0, -HALF), (HALF, 0.04, HALF), EARTH)))
    add(sharp(box("cart-track", (-1.8, 0.04, 0.2), (1.8, 0.05, HALF), TROD)))
    # Boundary fence: posts and rails, the cart gate in the middle of the road side, its leaves swung in.
    e = HALF - 0.07

    def fence(a, b):
        (x0, z0), (x1, z1) = a, b
        length = math.hypot(x1 - x0, z1 - z0)
        n = max(1, round(length / 2.4))
        for i in range(n + 1):
            t = i / n
            x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
            add(sharp(box("fence-post", (x - 0.07, 0.0, z - 0.07), (x + 0.07, 1.3, z + 0.07), OAK)))
        for y in ((0.55, 1.1) if high else (0.9,)):
            if x0 == x1:
                add(sharp(box("fence-rail", (x0 - 0.04, y - 0.05, min(z0, z1)), (x0 + 0.04, y + 0.05, max(z0, z1)), BOARD)))
            else:
                add(sharp(box("fence-rail", (min(x0, x1), y - 0.05, z0 - 0.04), (max(x0, x1), y + 0.05, z0 + 0.04), BOARD)))

    fence((-e, e), (-GATE - 0.12, e))
    fence((GATE + 0.12, e), (e, e))
    fence((-e, -e), (e, -e))
    fence((-e, -e), (-e, e))
    fence((e, -e), (e, e))
    for s in (-1, 1):
        x = s * GATE
        add(sharp(box("gate-post", (x - 0.12, 0.0, e - 0.12), (x + 0.12, 2.2, e + 0.07), OAK)))
        # The leaf swung in against the fence line's return, clear of the way.
        lx = x + s * 0.2
        add(sharp(box("gate-leaf-stile", (lx - 0.05, 0.15, e - 1.75), (lx + 0.05, 1.35, e - 0.15), BOARD)))
        for y in (0.3, 0.8, 1.25):
            add(sharp(box("gate-leaf-rail", (lx - 0.04, y - 0.06, e - 1.75), (lx + 0.04, y + 0.06, e - 0.15), BOARD)))
    if high:
        add(sharp(box("gate-head", (-GATE - 0.3, 2.2, e - 0.12), (GATE + 0.3, 2.42, e + 0.07), OAK)))


def tile_kiln(objects, soot, high):
    add = objects.append
    kx, kz, kw, kd, kh = TILE_KILN
    x0, x1, z0, z1 = kx - kw / 2, kx + kw / 2, kz - kd / 2, kz + kd / 2
    t = 0.6
    flues = [(kx - 1.35, kx - 0.65, 0.55), (kx + 0.65, kx + 1.35, 0.55)]
    # The front wall with the two arched flue mouths, the back and side walls, all of tile and brick.
    add(sharp(prism("kiln-front", arched_wall_points(x0, x1, kh, flues, 6 if high else 3), z1 - t, z1, BRICK)))
    add(sharp(box("kiln-back", (x0, 0.0, z0), (x1, kh, z0 + t), BRICK)))
    for xa, xb in ((x0, x0 + t), (x1 - t, x1)):
        add(sharp(box("kiln-side", (xa, 0.0, z0 + t), (xb, kh, z1 - t), BRICK)))
    # The flues run dark into the kiln under the oven floor; the fire glows at their mouths.
    for i, (a, b, s) in enumerate(flues):
        add(sharp(box(f"flue{i}", (a, 0.0, z0 + t), (b, s + (b - a) / 2, z1 - t + 0.02), FLUE)))
        add(sharp(box(f"flue-fire{i}", (a + 0.08, 0.0, z1 - t - 0.3), (b - 0.08, 0.12, z1 - t), EMBER)))
        if high:
            # A ring of tiles on edge round each arch.
            r0, r1, c = (b - a) / 2, (b - a) / 2 + 0.2, (a + b) / 2
            pts = [(c + r1 * math.cos(math.pi * k / 8), s + r1 * math.sin(math.pi * k / 8)) for k in range(9)]
            pts += [(c + r0 * math.cos(math.pi * (8 - k) / 8), s + r0 * math.sin(math.pi * (8 - k) / 8)) for k in range(9)]
            add(sharp(prism(f"flue-arch{i}", pts, z1, z1 + 0.04, FIRED)))
        soot.append((mv((a + b) / 2, 1.0, z1 + 0.2), 1.4, 0.7))
    # The oven floor over the flues, carrying the charge of green tiles set on edge, capped with waster sherds.
    add(sharp(box("oven-floor", (x0 + t, 0.0, z0 + t), (x1 - t, 0.95, z1 - t), BRICK)))
    top = kh - 0.3
    if high:
        for r in range(5):
            zc = z0 + t + 0.35 + r * 0.6
            for i in range(12):
                xc = x0 + t + 0.25 + i * 0.255
                add(sharp(box("charge-tile", (xc - 0.015, 0.95, zc - 0.26), (xc + 0.015, top, zc + 0.26), GREEN)))
    else:
        add(sharp(box("charge", (x0 + t, 0.95, z0 + t), (x1 - t, top, z1 - t), GREEN)))
    # Half the top already closed with a layer of waster sherds for the firing.
    add(sharp(box("waster-cover", (x0 + t, top, z0 + t), (x1 - t, top + 0.08, kz + 0.2), FIRED)))
    # Earth banked against the sides and the back.
    bank_h, run = 1.4, 1.5
    side = [(0.0, 0.0), (0.0, bank_h), (0.55, bank_h - 0.25), (1.05, 0.55), (run, 0.0)]
    add(sharp(prism("bank-west", [(x0 - d, y) for d, y in side], z0 - run, z1 - 0.3, BANK)))
    add(sharp(prism("bank-east", [(x1 + d, y) for d, y in side], z0 - run, z1 - 0.3, BANK)))
    add(sharp(prism_z("bank-back", [(z0 - d, y) for d, y in side], x0, x1, BANK)))
    # The stoke pit before the arches, edged with brick and grey with ash, under a boarded stoking shelter.
    add(sharp(box("stoke-ash", (x0 + 0.4, 0.04, z1), (x1 - 0.4, 0.07, z1 + 1.6), ASH)))
    for xa, xb in ((x0 + 0.2, x0 + 0.4), (x1 - 0.4, x1 - 0.2)):
        add(sharp(box("stoke-kerb", (xa, 0.0, z1), (xb, 0.35, z1 + 1.8), BRICK)))
    fz = z1 + 2.2
    for x in (x0 + 0.1, x1 - 0.1):
        add(sharp(box("shelter-post", (x - 0.08, 0.0, fz - 0.16), (x + 0.08, 2.05, fz), OAK)))
    add(sharp(box("shelter-plate", (x0 - 0.1, 2.05, fz - 0.18), (x1 + 0.1, 2.2, fz + 0.02), OAK)))
    add(sharp(slab("shelter-roof", [(x0 - 0.2, kh + 0.05, z1 - 0.05), (x1 + 0.2, kh + 0.05, z1 - 0.05),
                                    (x1 + 0.2, 2.2, fz + 0.3), (x0 - 0.2, 2.2, fz + 0.3)], 0.05, BOARD, up=True)))
    if high:
        # A rake and a long fire-iron leant against the shelter post.
        add(sharp(log("fire-iron", (x1 + 0.05, 0.03, fz + 0.15), (x1 + 0.12, 1.9, fz - 0.1), 0.02, ASH, 5)))


def lime_kiln(objects, soot, high, rng):
    add = objects.append
    lx, lz, lr, lh = LIME_KILN
    seg = 20 if high else 10
    pot = 1.3
    kiln = lathe("lime-kiln", (lx, lz), [(lr, 0.0), (lr * 0.9, lh), (pot, lh), (pot, lh - 0.25), (0, lh - 0.25)], seg, STONE)
    # The recess of the draw hole, back to the dark eye under the burning charge.
    cut(kiln, (lx - 0.35, -0.1, lz + lr * 0.97 - 0.45), (lx + 0.35, 1.35, lz + lr + 0.5))
    add(kiln)
    # The charge of limestone heaped in the pot, burning down.
    add(lathe("lime-charge", (lx, lz), [(pot - 0.02, lh - 0.25), (pot - 0.15, lh - 0.12), (0.5, lh - 0.05), (0, lh - 0.02)],
              seg, LIMESTONE, cap=False))
    if high:
        for i in range(10):
            a = i * 2.4
            r = 0.25 + (i % 4) * 0.25
            add(lump(f"charge-lump{i}", (lx + math.cos(a) * r, lh - 0.12, lz + math.sin(a) * r), (0.14, 0.08, 0.12),
                     LIMESTONE, rng))
    # The draw hole at the foot on the yard side: cheeks, a lintel stone and the dark arch, ash and lime drawn out.
    fz = lz + lr * 0.97
    for s in (-1, 1):
        add(sharp(box("draw-cheek", (lx + s * 0.55 - 0.2, 0.0, fz - 0.4), (lx + s * 0.55 + 0.2, 1.35, fz + 0.5), STONE)))
    add(sharp(box("draw-lintel", (lx - 0.85, 1.35, fz - 0.4), (lx + 0.85, 1.6, fz + 0.55), STONE)))
    hole = [(lx - 0.35, 0.0), (lx + 0.35, 0.0), (lx + 0.35, 0.95)]
    hole += [(lx + 0.35 * math.cos(math.pi * k / 6), 0.95 + 0.35 * math.sin(math.pi * k / 6)) for k in range(1, 6)]
    hole += [(lx - 0.35, 0.95)]
    add(sharp(prism("draw-hole", hole, fz - 0.45, fz - 0.3, FLUE)))
    add(sharp(box("drawn-lime", (lx - 0.5, 0.04, fz - 0.3), (lx + 0.5, 0.1, fz + 0.6), QUICKLIME)))
    soot.append((mv(lx, 3.5, lz), 1.8, 0.5))
    # The earth ramp up the west side to the top, with planks for the barrows.
    foot = lx - lr - 3.0
    # An earth bank: a 1.8 m roadway on top, its sides running out to the ground.
    top_x, hw = lx - lr + 0.35, 0.9
    bm = bmesh.new()
    f1, f2 = bm.verts.new(mv(foot, 0.0, lz - hw)), bm.verts.new(mv(foot, 0.0, lz + hw))
    t1, t2 = bm.verts.new(mv(top_x, lh - 0.1, lz - hw)), bm.verts.new(mv(top_x, lh - 0.1, lz + hw))
    b1, b2 = bm.verts.new(mv(top_x, 0.0, lz - hw - 1.6)), bm.verts.new(mv(top_x, 0.0, lz + hw + 1.6))
    for face in ((f1, f2, t2, t1), (f1, t1, b1), (f2, b2, t2), (t1, t2, b2, b1), (f1, b1, b2, f2)):
        bm.faces.new(face)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    add(sharp(_link("ramp", bm, BANK)))
    if high:
        top = lx - lr + 0.35
        slope = (lh - 0.1) / (top - foot)
        for dz in (-0.35, 0.0, 0.35):
            a, b = foot + 0.3, top - 0.05
            add(sharp(slab("ramp-plank", [(a, slope * (a - foot), lz + dz - 0.14), (b, slope * (b - foot), lz + dz - 0.14),
                                          (b, slope * (b - foot), lz + dz + 0.14), (a, slope * (a - foot), lz + dz + 0.14)],
                           0.04, BOARD)))
    # Limestone waiting at the foot of the ramp.
    add(heap("limestone-heap", (foot + 0.2, lz + 2.3), 1.0, 0.8, 0.7, LIMESTONE))
    if high:
        for i in range(6):
            a = i * 1.1
            add(lump(f"limestone{i}", (foot + 0.2 + math.cos(a) * 1.1, 0.0, lz + 2.3 + math.sin(a) * 0.9), (0.16, 0.1, 0.13),
                     LIMESTONE, rng))
    # Quicklime kept dry in a boarded bin under a lean-to.
    bx0, bx1, bz0, bz1 = 7.1, 9.5, -2.6, -1.0
    add(sharp(box("lime-bin", (bx0, 0.0, bz0), (bx1, 0.9, bz1), BOARD)))
    add(sharp(box("quicklime", (bx0 + 0.06, 0.9, bz0 + 0.06), (bx1 - 0.06, 0.93, bz1 - 0.06), QUICKLIME)))
    for x in (bx0 - 0.05, bx1 + 0.05):
        add(sharp(box("bin-post", (x - 0.07, 0.0, bz1 + 0.35), (x + 0.07, 1.5, bz1 + 0.49), OAK)))
        add(sharp(box("bin-post", (x - 0.07, 0.0, bz0 - 0.3), (x + 0.07, 1.9, bz0 - 0.16), OAK)))
    add(sharp(slab("bin-roof", [(bx0 - 0.25, 1.9, bz0 - 0.4), (bx1 + 0.25, 1.9, bz0 - 0.4), (bx1 + 0.25, 1.5, bz1 + 0.6),
                                (bx0 - 0.25, 1.5, bz1 + 0.6)], 0.05, BOARD, up=True)))


def drying_shed(objects, high):
    add = objects.append
    x0, x1, z0, z1 = SHED
    n = 5
    for i in range(n):
        z = z0 + 0.1 + (z1 - z0 - 0.2) * i / (n - 1)
        for x in (x0 + 0.1, x1 - 0.1):
            add(sharp(box("shed-post", (x - 0.08, 0.0, z - 0.08), (x + 0.08, 1.95, z + 0.08), OAK)))
    for x in (x0 + 0.1, x1 - 0.1):
        add(sharp(box("shed-plate", (x - 0.09, 1.95, z0), (x + 0.09, 2.1, z1), OAK)))
    thatched_roof(objects, "shed-roof", "z", (z0, z1), (x0, x1), 2.1, 3.25, 0.22, 0.3)
    # Three tiers of racks, each with a row of green tiles on edge drying.
    cx = (x0 + x1) / 2
    for k, y in enumerate((0.35, 0.85, 1.35)):
        add(sharp(box(f"rack{k}", (x0 + 0.3, y - 0.03, z0 + 0.3), (x1 - 0.3, y, z1 - 0.3), BOARD)))
        if high:
            for i in range(26):
                z = z0 + 0.55 + i * 0.335
                for dx in (-0.45, 0.0, 0.45):
                    add(sharp(box("green-tile", (cx + dx - 0.13, y, z - 0.008), (cx + dx + 0.13, y + 0.17, z + 0.008), GREEN)))
        else:
            add(sharp(box(f"green-tiles{k}", (x0 + 0.4, y, z0 + 0.5), (x1 - 0.4, y + 0.17, z1 - 0.5), GREEN)))


def brick_hack(objects, name, x0, x1, z, high):
    """Green bricks set in an open lattice to dry, under a capping of boards."""
    add = objects.append
    w, h = 0.5, 0.9
    if not high:
        add(sharp(box(name, (x0, 0.04, z - w / 2), (x1, h, z + w / 2), GREEN)))
    else:
        course = 0.075
        for c in range(int((h - 0.04) / course)):
            y = 0.04 + c * course
            if c % 2 == 0:
                for s in (-1, 1):
                    zc = z + s * (w / 2 - 0.055)
                    add(sharp(box(f"{name}-stretchers", (x0, y, zc - 0.055), (x1, y + 0.06, zc + 0.055), GREEN)))
            else:
                n = int((x1 - x0) / 0.3)
                for i in range(n):
                    xc = x0 + 0.15 + i * (x1 - x0 - 0.3) / max(1, n - 1)
                    add(sharp(box(f"{name}-header", (xc - 0.055, y, z - w / 2), (xc + 0.055, y + 0.06, z + w / 2), GREEN)))
    add(sharp(slab(f"{name}-capping", [(x0 - 0.1, h + 0.12, z - 0.4), (x1 + 0.1, h + 0.12, z - 0.4), (x1 + 0.1, h + 0.02, z + 0.4),
                                       (x0 - 0.1, h + 0.02, z + 0.4)], 0.04, BOARD, up=True)))


def clay_and_moulding(objects, high):
    add = objects.append
    # The puddling pit, edged with a low bank, half full of worked clay and water, with the weathering heap beside.
    px, pz, pw, pd = 3.6, 1.4, 2.8, 2.2
    for lo, hi in (((px - pw / 2, 0.0, pz - pd / 2), (px + pw / 2, 0.3, pz - pd / 2 + 0.25)),
                   ((px - pw / 2, 0.0, pz + pd / 2 - 0.25), (px + pw / 2, 0.3, pz + pd / 2)),
                   ((px - pw / 2, 0.0, pz - pd / 2 + 0.25), (px - pw / 2 + 0.25, 0.3, pz + pd / 2 - 0.25)),
                   ((px + pw / 2 - 0.25, 0.0, pz - pd / 2 + 0.25), (px + pw / 2, 0.3, pz + pd / 2 - 0.25))):
        add(sharp(box("pit-bank", lo, hi, BANK)))
    add(sharp(box("puddled-clay", (px - pw / 2 + 0.25, 0.0, pz - pd / 2 + 0.25), (px + pw / 2 - 0.25, 0.22, pz + pd / 2 - 0.25), WET_CLAY)))
    add(sharp(box("pit-water", (px - pw / 2 + 0.25, 0.22, pz - pd / 2 + 0.25), (px - 0.1, 0.24, pz + 0.3), props.WATER)))
    add(heap("clay-heap", (7.4, 1.6), 1.6, 1.3, 1.0, CLAY))
    objects.extend(props.vessel("water-tub", (px + 1.9, 0.0, pz + 1.3), 0.35, 0.42, 0.5, high))
    # The moulding shelter: a bench with the sand tray, the mould and its strike, and green tiles stacked to go out.
    mx, mz = MOULD
    for x in (mx - 1.9, mx + 1.9):
        for z in (mz - 1.4, mz + 1.4):
            add(sharp(box("mould-post", (x - 0.08, 0.0, z - 0.08), (x + 0.08, 2.2, z + 0.08), OAK)))
    for z in (mz - 1.4, mz + 1.4):
        add(sharp(box("mould-plate", (mx - 2.0, 2.2, z - 0.09), (mx + 2.0, 2.35, z + 0.09), OAK)))
    thatched_roof(objects, "mould-roof", "x", (mx - 2.0, mx + 2.0), (mz - 1.5, mz + 1.5), 2.35, 3.4, 0.2, 0.25)
    add(sharp(box("bench-top", (mx - 1.3, 0.82, mz - 0.45), (mx + 1.3, 0.88, mz + 0.45), BOARD)))
    for x in (mx - 1.1, mx + 1.1):
        add(sharp(box("bench-leg", (x - 0.06, 0.0, mz - 0.35), (x + 0.06, 0.82, mz + 0.35), OAK)))
    add(sharp(box("sand-tray", (mx - 1.15, 0.88, mz - 0.3), (mx - 0.55, 0.92, mz + 0.3), SAND)))
    add(sharp(box("clay-lump", (mx - 0.45, 0.88, mz - 0.2), (mx - 0.1, 1.02, mz + 0.2), WET_CLAY)))
    add(sharp(box("tile-mould", (mx + 0.0, 0.88, mz - 0.2), (mx + 0.34, 0.91, mz + 0.2), OAK)))
    if high:
        for i in range(8):
            add(sharp(box("pallet-tile", (mx + 0.55, 0.88 + i * 0.018, mz - 0.19), (mx + 0.85, 0.895 + i * 0.018, mz + 0.19), GREEN)))
        add(sharp(log("strike", (mx + 0.05, 0.93, mz + 0.3), (mx + 0.45, 0.93, mz + 0.3), 0.015, OAK, 5)))
    else:
        add(sharp(box("pallet-tiles", (mx + 0.55, 0.88, mz - 0.19), (mx + 0.85, 1.02, mz + 0.19), GREEN)))


def fuel_and_stock(objects, high):
    add = objects.append
    # Cordwood and brushwood faggots behind, between the kilns.
    objects.extend(props.woodpile("cordwood", -1.3, 1.7, -9.7, -8.9, 1.1, high, base=0.04, along="x", seed=5, stakes=True))
    # Faggots in a stack: four, three on them, two on top (one course in Low).
    courses = ((-1.5, -0.5, 0.5, 1.5), (-1.0, 0.0, 1.0), (-0.5, 0.5)) if high else ((-1.0, 0.0, 1.0),)
    for r, xs in enumerate(courses):
        for i, x in enumerate(xs):
            y = 0.22 + r * 0.38
            add(sharp(log(f"faggot{r}-{i}", (x * 0.44, y, -8.4), (x * 0.44, y, -7.2), 0.22, BRUSH, 7 if high else 5)))
    # Fired roof tiles stacked on edge and bricks in squared stacks by the gate, and the handcart.
    for i in range(5 if high else 2):
        x = -6.4 + i * 0.75
        if high:
            for k in range(6):
                z = 6.3 + k * 0.1
                add(sharp(box("fired-tiles", (x - 0.14, 0.04, z), (x + 0.14, 0.94, z + 0.07), FIRED)))
        else:
            add(sharp(box("fired-tiles", (x - 0.14, 0.04, 6.3), (x + 0.14, 0.94, 6.9), FIRED)))
    for i in range(2):
        x = -6.0 + i * 1.3
        add(sharp(box("fired-bricks", (x - 0.5, 0.04, 7.8), (x + 0.5, 1.0, 8.8), BRICK)))
    objects.extend(props.handcart("handcart", (-3.6, 0.0, 4.6), high, yaw=math.pi / 2))


def build(level="high"):
    high = level == "high"
    rng = random.Random(SEED)
    objects, soot = [], []
    ground(objects, high)
    tile_kiln(objects, soot, high)
    lime_kiln(objects, soot, high, rng)
    drying_shed(objects, high)
    brick_hack(objects, "hack0", -6.2, -2.4, 0.7, high)
    brick_hack(objects, "hack1", -6.2, -2.4, 2.3, high)
    clay_and_moulding(objects, high)
    fuel_and_stock(objects, high)
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.01 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/limetile.py"}
    return objects, soot, meta
