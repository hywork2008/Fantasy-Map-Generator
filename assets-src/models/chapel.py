"""Village chapel with a bellcote (MV family `medieval.village-chapel`), the late medieval form.

Designed from the record, not from any other MV model:
- The small rural chapel (a chapel of ease to a distant parish church, or the church of a small parish) was a
  two-cell building: a nave for the people and a shorter, narrower and lower chancel for the altar. Elston Old Chapel
  (Nottinghamshire) is "two celled, the chancel shorter and slightly lower than the nave", entered by a south doorway
  (Southwell and Nottingham Church History Project).
- Walls were of local rubble with dressed stone (ashlar) at the corners and openings, and a chapel without a tower
  carried its bells in a bellcote of the wall itself ("stone rubble with ashlar dressings, with integral bellcote",
  Middleton Chapel, Historic England list entry 1383685). On the west gable it is a short wall rising above the
  apex with two arched openings for the bells and a small gabled top.
- The lights were narrow lancets with chamfered jambs, the doors plank doors with strap hinges set back in the
  wall; at Stoke Orchard (list entry 1091878) two narrow windows in the nave wall flank the south door.

The model keeps CE's contract: the west end (-x) faces the approach and has the west door (placementContract.ts
front axis -x); a second door is in the south wall (+z) at the footprint's centre, where placementEntrances puts the
outside stair on sloping ground; the plan stays within the earlier chapel's 11.4 x 6.2 m and 7.73 m.
"""

import math

import bmesh

from kit import _link, box, cut, cylinder, finish, log, mv, prism, prism_z, slab

MODEL_ID = "village-chapel"
SEED = 14
LEVELS = ("low", "high")

RUBBLE = {"rgb": (0.6, 0.56, 0.48), "vary": 0.2, "grime": 0.5, "streak": 0.25, "freq": 7.0}
ASHLAR = {"rgb": (0.72, 0.67, 0.56), "vary": 0.08, "grime": 0.4, "streak": 0.2, "freq": 4.0}
TILE = {"rgb": (0.5, 0.31, 0.24), "vary": 0.14, "streak": 0.18, "grime": 0.0, "freq": 3.0}
RIDGE = {"rgb": (0.42, 0.26, 0.2), "vary": 0.1, "grime": 0.0}
OAK = {"rgb": (0.36, 0.27, 0.19), "vary": 0.14, "grime": 0.2, "freq": 6.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
BRONZE = {"rgb": (0.42, 0.33, 0.18), "vary": 0.08, "grime": 0.0, "ao": 0.6}
GLASS = {"rgb": (0.16, 0.19, 0.2), "vary": 0.06, "grime": 0.0, "ao": 0.4}
LEAD = {"rgb": (0.3, 0.31, 0.32), "vary": 0.04, "grime": 0.0}

# Nave x -4..4, z -2.5..2.5; chancel x 4..6.9, z -2..2. Walls 0.6 m (nave) and 0.55 m (chancel).
NX0, NX1, NZ, NT = -4.0, 4.0, 2.5, 0.6
CX1, CZ, CT = 6.9, 2.0, 0.55
N_EAVE, C_EAVE = 3.4, 3.0
PITCH = math.tan(math.radians(50))
N_RIDGE = N_EAVE + NZ * PITCH
C_RIDGE = C_EAVE + CZ * PITCH
SOUTH_DOOR_X = 1.35  # the centre of the footprint, where CE puts the outside stair
BELL_Z = (-0.4, 0.4)


def arch_points(a, b, spring):
    """The outline of a pointed (equilateral) arch over a..b springing at `spring`, left to right over the apex."""
    w = b - a
    left = [(b - w * math.cos(t), spring + w * math.sin(t)) for t in (math.radians(d) for d in (0, 15, 30, 45, 60))]
    right = [(a + w * math.cos(t), spring + w * math.sin(t)) for t in (math.radians(d) for d in (60, 45, 30, 15, 0))]
    return left + right[1:]


def opening(name, wall, axis, face, out, thick, u, width, sill, spring, kind, objects, high):
    """Cut a pointed opening through `wall` and fill it: a glazed lancet or a plank door set back in the wall."""
    a, b = u - width / 2, u + width / 2
    pts = arch_points(a, b, spring)
    apex = pts[4][1]
    w0, w1 = sorted((face, face - out * thick))
    lo, hi = ((a, sill, w0 - 0.01), (b, apex, w1 + 0.01)) if axis == "x" else ((w0 - 0.01, sill, a), (w1 + 0.01, apex, b))
    cut(wall, lo, hi)
    add = objects.append

    def solid(n, points, d0, d1, paint):
        obj = prism(n, points, d0, d1, paint) if axis == "x" else prism_z(n, points, d0, d1, paint)
        obj["max_edge"] = 99
        add(obj)
        return obj

    def flat(n, u0, u1, y0, y1, d0, d1, paint):
        lo, hi = ((u0, y0, d0), (u1, y1, d1)) if axis == "x" else ((d0, y0, u0), (d1, y1, u1))
        obj = box(n, lo, hi, paint)
        obj["max_edge"] = 99
        add(obj)
        return obj

    # The spandrels above the springing, closing the rectangle down to the arch.
    solid(f"{name}-head-l", [(a, spring)] + pts[1:5] + [(a, apex)], w0, w1, ASHLAR)
    solid(f"{name}-head-r", pts[4:9] + [(b, apex)], w0, w1, ASHLAR)
    # Glass in the middle of the wall, or the door leaf a quarter of the way in from the face.
    if kind == "door":
        d0, d1 = sorted((face - out * 0.22, face - out * 0.3))
        flat(f"{name}-leaf", a, b, sill, spring, d0, d1, OAK)
        solid(f"{name}-leaf-head", pts, d0, d1, OAK)
        if high:
            e0, e1 = sorted((face - out * 0.2, face - out * 0.22))
            for k in range(1, 5):
                x = a + width * k / 5
                flat(f"{name}-plank{k}", x - 0.006, x + 0.006, sill + 0.02, spring + width * 0.4, e0, e1, {"rgb": (0.2, 0.15, 0.1), "vary": 0.0, "grime": 0.0})
            for y in (sill + 0.35, spring - 0.3):
                flat(f"{name}-strap{y:.1f}", a + 0.04, b - 0.15, y - 0.03, y + 0.03, e0, e1, IRON)
            flat(f"{name}-handle", b - 0.22, b - 0.14, sill + 0.95, sill + 1.05, *sorted((face - out * 0.2, face - out * 0.15)), IRON)
    else:
        m = face - out * thick / 2
        g0, g1 = m - 0.02, m + 0.02
        flat(f"{name}-glass", a, b, sill, spring, g0, g1, GLASS)
        solid(f"{name}-glass-head", pts, g0, g1, GLASS)
        if high:
            flat(f"{name}-saddle", a, b, (sill + spring) / 2 - 0.012, (sill + spring) / 2 + 0.012, g0 - 0.01, g1 + 0.01, LEAD)
            flat(f"{name}-cill", a - 0.08, b + 0.08, sill - 0.12, sill, *sorted((face + out * 0.06, face - out * 0.2)), ASHLAR)
    # Dressed jambs on the face.
    if high:
        j0, j1 = sorted((face, face + out * 0.025))
        for x0, x1 in ((a - 0.14, a), (b, b + 0.14)):
            y = sill
            k = 0
            while y < spring - 0.05:
                h = min(0.32 if k % 2 == 0 else 0.24, spring - y)
                flat(f"{name}-jamb{x0:+.2f}-{k}", x0, x1 + (0.06 if (k % 2 and x0 > a) else 0), y, y + h - 0.012, j0, j1, ASHLAR)
                y += h
                k += 1
        hood = [(x + (x - u) * 0.25, y + 0.12) for x, y in pts]
        h0, h1 = sorted((face, face + out * 0.05))
        solid(f"{name}-hood", hood + list(reversed([(x, y + 0.02) for x, y in pts])), h0, h1, ASHLAR)
    return apex


def quoins(name, x, z, sx, sz, top, objects):
    """Dressed corner stones, long and short in turn, standing a little proud on both faces of the corner (x, z)
    whose faces look out along sx (the x face) and sz (the z face)."""
    y, k = 0.32, 0
    while y < top - 0.1:
        h = min(0.3, top - y)
        la, lb = (0.45, 0.25) if k % 2 == 0 else (0.25, 0.45)
        objects.append(box(f"{name}-{k}a", (min(x, x + sx * 0.025), y, min(z, z - sz * la)),
                           (max(x, x + sx * 0.025), y + h - 0.012, max(z, z - sz * la)), ASHLAR))
        objects.append(box(f"{name}-{k}b", (min(x, x - sx * lb), y, min(z, z + sz * 0.025)),
                           (max(x, x - sx * lb), y + h - 0.012, max(z, z + sz * 0.025)), ASHLAR))
        y += h
        k += 1


def bell(name, x, y_top, z, height, objects, high):
    """A cast bell hanging from its crown at y_top: waist, flaring sound-bow and lip."""
    seg = 14 if high else 8
    profile = [(0.0, 0.12), (0.06, 0.28), (0.35, 0.33), (0.7, 0.42), (0.88, 0.5), (0.97, 0.52), (1.0, 0.5)]
    bm = bmesh.new()
    rings = []
    for t, r in profile:
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            ring.append(bm.verts.new(mv(x + math.cos(a) * r * height, y_top - t * height, z + math.sin(a) * r * height)))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new([r0[k], r0[j], r1[j], r1[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = _link(name, bm, BRONZE, smooth=True)
    obj["max_edge"] = 99
    obj["bevel"] = False
    obj["sharp_angle"] = 60
    objects.append(obj)


def roof(name, x0, x1, half, eave, ridge, over, objects, high):
    """A tiled roof, ridge along x, its eaves over the walls at z = +-half."""
    s = (ridge - eave) / half
    for side in (-1, 1):
        z = side * (half + over)
        objects.append(slab(f"{name}{side}", [(x0, ridge, 0), (x1, ridge, 0), (x1, eave - s * over, z), (x0, eave - s * over, z)],
                            0.1, TILE, up=True))
        if high:
            # Tile courses: a shallow step every 0.3 m down the slope.
            n = int(math.hypot(half + over, ridge - eave + s * over) / 0.3)
            for k in range(1, n):
                t = k / n
                zc, yc = side * (half + over) * t, ridge - (ridge - eave + s * over) * t
                c = slab(f"{name}{side}-course{k}", [(x0, yc + 0.1, zc - side * 0.0), (x1, yc + 0.1, zc),
                                                     (x1, yc + 0.1 - s * 0.05, zc + side * 0.05),
                                                     (x0, yc + 0.1 - s * 0.05, zc + side * 0.05)], 0.025, TILE, up=True)
                c["max_edge"] = 1.2
                c["bevel"] = False
                objects.append(c)
    objects.append(box(f"{name}-ridge", (x0, ridge + 0.05, -0.13), (x1, ridge + 0.22, 0.13), RIDGE))


def cross(name, x, y, z, objects):
    """A small stone gable cross."""
    objects.append(box(f"{name}-base", (x - 0.18, y, z - 0.2), (x + 0.18, y + 0.14, z + 0.2), ASHLAR))
    objects.append(box(f"{name}-shaft", (x - 0.07, y + 0.14, z - 0.07), (x + 0.07, y + 0.62, z + 0.07), ASHLAR))
    objects.append(box(f"{name}-arms", (x - 0.07, y + 0.36, z - 0.2), (x + 0.07, y + 0.5, z + 0.2), ASHLAR))


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    # Chamfered plinth course round both cells.
    add(box("nave-plinth", (NX0 - 0.06, 0, -NZ - 0.06), (NX1, 0.32, NZ + 0.06), ASHLAR))
    add(box("chancel-plinth", (NX1, 0, -CZ - 0.06), (CX1 + 0.06, 0.32, CZ + 0.06), ASHLAR))
    # Nave walls: long walls to the eaves, the gable walls up to the roof line.
    south = box("nave-south", (NX0, 0, NZ - NT), (NX1, N_EAVE, NZ), RUBBLE)
    north = box("nave-north", (NX0, 0, -NZ), (NX1, N_EAVE, -NZ + NT), RUBBLE)
    gable = [(-NZ, 0), (NZ, 0), (NZ, N_EAVE), (0, N_RIDGE), (-NZ, N_EAVE)]
    west = prism_z("nave-west", gable, NX0, NX0 + NT, RUBBLE)
    east = prism_z("nave-east", gable, NX1 - NT, NX1, RUBBLE)
    # Chancel walls.
    c_south = box("chancel-south", (NX1, 0, CZ - CT), (CX1, C_EAVE, CZ), RUBBLE)
    c_north = box("chancel-north", (NX1, 0, -CZ), (CX1, C_EAVE, -CZ + CT), RUBBLE)
    c_east = prism_z("chancel-east", [(-CZ, 0), (CZ, 0), (CZ, C_EAVE), (0, C_RIDGE), (-CZ, C_EAVE)], CX1 - CT, CX1, RUBBLE)
    for w in (south, north, west, east, c_south, c_north, c_east):
        w["max_edge"] = 1.0 if high else 99
    # Openings: lancets in the nave and chancel, the west and south doors, paired lancets in the east wall.
    opening("s-light", south, "x", NZ, 1, NT, -2.0, 0.5, 1.4, 2.55, "glass", objects, high)
    opening("s-door", south, "x", NZ, 1, NT, SOUTH_DOOR_X, 1.1, 0.32, 2.05, "door", objects, high)
    opening("s-light2", south, "x", NZ, 1, NT, 3.1, 0.45, 1.5, 2.6, "glass", objects, high)
    for u in (-2.0, 1.6):
        opening(f"n-light{u:+.0f}", north, "x", -NZ, -1, NT, u, 0.5, 1.4, 2.55, "glass", objects, high)
    opening("w-door", west, "z", NX0, -1, NT, 0.0, 1.2, 0.32, 2.15, "door", objects, high)
    opening("w-light", west, "z", NX0, -1, NT, 0.0, 0.4, 3.7, 4.55, "glass", objects, high)
    for name, w, face, out in (("cs-light", c_south, CZ, 1), ("cn-light", c_north, -CZ, -1)):
        opening(name, w, "x", face, out, CT, 5.45, 0.45, 1.3, 2.4, "glass", objects, high)
    for z in (-0.38, 0.38):
        opening(f"e-light{z:+.1f}", c_east, "z", CX1, 1, CT, z, 0.42, 1.2, 2.75, "glass", objects, high)
    objects.extend([south, north, west, east, c_south, c_north, c_east])
    # Clasping buttresses at the west corners, set-off at the top.
    for s in (-1, 1):
        z0, z1 = sorted((s * (NZ - 0.35), s * (NZ + 0.35)))
        add(box(f"buttress{s}", (NX0 - 0.35, 0, z0), (NX0 + 0.35, 2.2, z1), ASHLAR if not high else RUBBLE))
        add(prism(f"buttress{s}-top", [(NX0 - 0.35, 2.2), (NX0 + 0.35, 2.2), (NX0 + 0.35, 2.7)], z0, z1, ASHLAR))
    if high:
        for x, sx in ((NX1, 1), ):
            for s in (-1, 1):
                quoins(f"nave-quoin{s}", x, s * NZ, sx, s, N_EAVE, objects)
        for s in (-1, 1):
            quoins(f"chancel-quoin{s}", CX1, s * CZ, 1, s, C_EAVE, objects)
    # Eaves courses and roofs: the nave from the west gable to the east, the chancel lower against it.
    for x0, x1, half, eave in ((NX0, NX1, NZ, N_EAVE), (NX1, CX1, CZ, C_EAVE)):
        for s in (-1, 1):
            add(box(f"eaves-course{x0:+.0f}{s}", (x0, eave - 0.14, min(s * half, s * (half + 0.08))),
                    (x1, eave, max(s * half, s * (half + 0.08))), ASHLAR))
    roof("nave-roof", NX0 + 0.02, NX1 + 0.05, NZ, N_EAVE, N_RIDGE, 0.22, objects, high)
    roof("chancel-roof", NX1 - 0.1, CX1 + 0.12, CZ, C_EAVE, C_RIDGE, 0.2, objects, high)
    # Gable copings and crosses.
    # The coping lies on the gable's outer half, its underside on the roof's upper face.
    for x0, x1, half, eave, ridge in ((NX0 - 0.03, NX0 + 0.38, NZ, N_EAVE, N_RIDGE), (NX1 - 0.38, NX1 + 0.03, NZ, N_EAVE, N_RIDGE),
                                      (CX1 - 0.36, CX1 + 0.03, CZ, C_EAVE, C_RIDGE)):
        z0 = 0.85 if x0 < NX0 else 0.0  # the west coping stops at the bellcote
        for s in (-1, 1):
            y0 = ridge + 0.1 - z0 * PITCH
            add(slab(f"coping{x0:+.1f}{s}", [(x0, y0, s * z0), (x1, y0, s * z0), (x1, eave + 0.1, s * (half + 0.06)),
                                               (x0, eave + 0.1, s * (half + 0.06))], 0.12, ASHLAR, up=True))
    cross("east-cross", NX1 - NT / 2, N_RIDGE + 0.12, 0, objects)
    cross("chancel-cross", CX1 - CT / 2, C_RIDGE + 0.12, 0, objects)
    # The bellcote on the west gable: the wall carried up above the apex with two openings and a gabled top.
    bx0, bx1, bz = NX0 - 0.03, NX0 + NT, 0.85
    b_base, b_top = N_RIDGE - 1.1, N_RIDGE + 0.35
    cote = box("bellcote", (bx0, b_base, -bz), (bx1, b_top, bz), ASHLAR)
    cote["max_edge"] = 99
    for z in BELL_Z:
        cut(cote, (bx0 - 0.02, N_RIDGE - 0.55, z - 0.24), (bx1 + 0.02, b_top - 0.06, z + 0.24))
    add(cote)
    for z in BELL_Z:
        # The pointed heads: two spandrels closing the opening's top corners down to the apex.
        for s in (-1, 1):
            add(prism_z(f"bell-arch{z:+.1f}{s}", [(z + s * 0.24, b_top - 0.25), (z + s * 0.24, b_top), (z, b_top),
                                                  (z, b_top - 0.06)], bx0, bx1, ASHLAR))
    add(prism_z("bellcote-cap", [(-bz - 0.08, b_top), (bz + 0.08, b_top), (0, b_top + 0.4)], bx0 - 0.04, bx1 + 0.04, ASHLAR))
    cross("bellcote-cross", (bx0 + bx1) / 2, b_top + 0.3, 0, objects)
    for z in BELL_Z:
        bx = (bx0 + bx1) / 2
        add(log(f"bell-axle{z:+.1f}", (bx, b_top - 0.33, z - 0.24), (bx, b_top - 0.33, z + 0.24), 0.025, IRON, 6))
        bell(f"bell{z:+.1f}", bx, b_top - 0.35, z, 0.38, objects, high)
    finish(objects, max_edge=1.0 if high else 6.0, bevel_width=0.015 if high else 0.0)
    soot = []
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/chapel.py"}
    return objects, soot, meta
