"""Churchyard keeper's cottage (MV family `medieval.stone-cottage`), the late medieval form.

Designed from the record, not from any other MV model:
- The small stone houses of the medieval countryside: at Hound Tor (Dartmoor) walls of local granite about 2 m high,
  narrow shuttered openings at the top of the walls and no glass, an open hearth in the middle of the floor, and thatch
  on oak rafters through which the smoke found its way, with no chimney (English Heritage). At Wharram Percy stone-built
  houses stood by the 13th century.
- So: one room in coursed rubble under a hipped thatch, a boarded door in the middle of the front, two small shuttered
  openings under the eaves, and the thatch darkened by smoke along the ridge.
- The keeper's things stand about the door: a spade, a mattock and a coil of rope, a bench and firewood. That a
  watchman lived in the churchyard is CE's setting (docs/plan/cultures/00_OVERVIEW_AND_TAXONOMY.md), not a recorded custom.

CE gives the cottage a plot of 6 x 5 m where the churchyard has room (cultureCemeteryLayout.ts); the thatch's eaves and the
step fill it. The door is on +z, which CE turns to the yard.
"""

import math
import random

import bmesh

import props
from cemetery_gallery import STONES
from kit import _link, box, finish, log, mv, n3
from masonry import sharp

MODEL_ID = "stone-cottage"
SEED = 7
LEVELS = ("low", "high")
AO_DISTANCE = 1.2

RUBBLE = {"rgb": (0.56, 0.52, 0.44), "vary": 0.18, "grime": 0.5, "streak": 0.2, "freq": 7.0}
THATCH = {"rgb": (0.58, 0.5, 0.33), "vary": 0.16, "streak": 0.3, "grime": 0.0, "freq": 5.0}
CAP = {"rgb": (0.52, 0.44, 0.29), "vary": 0.16, "streak": 0.3, "grime": 0.0, "freq": 6.0}
OAK = {"rgb": (0.4, 0.31, 0.22), "vary": 0.14, "grime": 0.2, "streak": 0.15, "freq": 6.0}
BOARD = {"rgb": (0.46, 0.37, 0.27), "vary": 0.13, "grime": 0.25, "streak": 0.2, "freq": 5.0}
STEP = {"rgb": (0.6, 0.57, 0.5), "vary": 0.12, "grime": 0.3, "freq": 5.0}
IRON = {"rgb": (0.2, 0.19, 0.18), "vary": 0.05, "grime": 0.0}
DARK = {"rgb": (0.08, 0.07, 0.06), "vary": 0.0, "grime": 0.0, "ao": 0.0}
CORD = {"rgb": (0.5, 0.42, 0.3), "vary": 0.05, "grime": 0.0}
HAZEL = {"rgb": (0.44, 0.36, 0.23), "vary": 0.1, "grime": 0.0}

HX, HZ = 3.0, 2.5                     # the plot
X, ZB, ZF = 2.6, -2.1, 1.65           # outer faces of the walls
T, WALL = 0.5, 2.0
DOOR = (-0.45, 0.45, 1.8)
WINDOWS = ((-1.85, -1.4), (1.3, 1.75))
WIN_Y = (1.4, 1.8)
RIDGE_Y, RIDGE_X = 4.35, 1.35
ZR = (ZB + ZF) / 2


def rubble(name, u0, u1, y0, y1, place, rng, objects):
    """Coursed rubble over a stretch of wall face; `place(ua, ub, ya, yb, proud)` gives a stone's box corners."""
    y, r = y0, 0
    while y < y1 - 0.04:
        h = rng.uniform(0.17, 0.27)
        if y1 - (y + h) < 0.12:
            h = y1 - y
        u, k = u0, 0
        while u < u1 - 0.02:
            e = u + rng.uniform(0.24, 0.55)
            if u1 - e < 0.16:
                e = u1
            c = rng.uniform(0.9, 1.07)
            paint = {"rgb": tuple(v * c for v in rng.choice(STONES)), "vary": 0.05, "grime": 0.45, "streak": 0.1, "freq": 9.0}
            lo, hi = place(u + 0.007, e - 0.007, y + 0.007, y + h - 0.007, rng.uniform(0.006, 0.025))
            objects.append(sharp(box(f"{name}{r}-{k}", tuple(map(min, lo, hi)), tuple(map(max, lo, hi)), paint)))
            u, k = e, k + 1
        y, r = y + h, r + 1


def walls(objects, high):
    rng = random.Random(SEED)
    add = objects.append
    add(box("wall-back", (-X, 0, ZB), (X, WALL, ZB + T), RUBBLE))
    for s in (-1, 1):
        a, b = sorted((s * X, s * (X - T)))
        add(box(f"wall-end{s}", (a, 0, ZB + T), (b, WALL, ZF - T), RUBBLE))
    # The front in stretches round the door and the two openings.
    cuts = [(-X, WINDOWS[0][0], 0, WALL), (*WINDOWS[0], 0, WIN_Y[0]), (*WINDOWS[0], WIN_Y[1], WALL), (WINDOWS[0][1], DOOR[0], 0, WALL),
            (DOOR[0], DOOR[1], DOOR[2], WALL), (DOOR[1], WINDOWS[1][0], 0, WALL), (*WINDOWS[1], 0, WIN_Y[0]),
            (*WINDOWS[1], WIN_Y[1], WALL), (WINDOWS[1][1], X, 0, WALL)]
    for k, (a, b, y0, y1) in enumerate(cuts):
        add(box(f"wall-front{k}", (a, y0, ZF - T), (b, y1, ZF), RUBBLE))
    if high:
        for k, (a, b, y0, y1) in enumerate(cuts):
            rubble(f"stone-f{k}-", a, b, y0, y1, lambda ua, ub, ya, yb, p: ((ua, ya, ZF - 0.02), (ub, yb, ZF + p)), rng, objects)
        rubble("stone-b", -X, X, 0, WALL, lambda ua, ub, ya, yb, p: ((ua, ya, ZB - p), (ub, yb, ZB + 0.02)), rng, objects)
        for s in (-1, 1):
            rubble(f"stone-e{s}", ZB, ZF, 0, WALL,
                   lambda ua, ub, ya, yb, p, s=s: ((s * (X - 0.02), ya, ua), (s * (X + p), yb, ub)), rng, objects)
    # Door: oak lintel and frame, ledged boards set back in the wall, a stone step.
    add(sharp(box("lintel", (DOOR[0] - 0.22, DOOR[2], ZF - T + 0.02), (DOOR[1] + 0.22, DOOR[2] + 0.17, ZF + 0.035), OAK)))
    for s in (0, 1):
        x = DOOR[s]
        add(sharp(box(f"jamb{s}", (min(x, x + (0.08 if s == 0 else -0.08)), 0.1, ZF - 0.3), (max(x, x + (0.08 if s == 0 else -0.08)), DOOR[2], ZF - 0.16), OAK)))
    n = 5 if high else 1
    w = (DOOR[1] - DOOR[0] - 0.16) / n
    for k in range(n):
        a = DOOR[0] + 0.08 + k * w
        add(sharp(box(f"door-board{k}", (a + (0.004 if high else 0), 0.12, ZF - 0.26), (a + w - (0.004 if high else 0), DOOR[2], ZF - 0.22), BOARD)))
    for y in (0.45, 1.45):
        add(sharp(box(f"door-strap{y}", (DOOR[0] + 0.1, y - 0.025, ZF - 0.22), (DOOR[1] - 0.22, y + 0.025, ZF - 0.208), IRON)))
    add(sharp(log("door-ring", (DOOR[1] - 0.17, 1.0, ZF - 0.215), (DOOR[1] - 0.17, 1.0, ZF - 0.18), 0.035, IRON, 8)))
    add(box("door-step", (DOOR[0] - 0.1, 0, ZF - T), (DOOR[1] + 0.1, 0.12, ZF + 0.32), STEP))
    # The openings under the eaves: dark within, a shutter hung open beside each.
    for k, (a, b) in enumerate(WINDOWS):
        add(sharp(box(f"opening{k}", (a, WIN_Y[0], ZF - T), (b, WIN_Y[1], ZF - T + 0.03), DARK)))
        add(sharp(box(f"opening-sill{k}", (a - 0.06, WIN_Y[0] - 0.06, ZF - 0.3), (b + 0.06, WIN_Y[0], ZF + 0.05), OAK)))
        add(sharp(box(f"opening-head{k}", (a - 0.1, WIN_Y[1], ZF - T), (b + 0.1, WIN_Y[1] + 0.1, ZF + 0.03), OAK)))
        s0, s1 = (a - 0.46, a - 0.02) if k == 0 else (b + 0.02, b + 0.46)
        add(sharp(box(f"shutter{k}", (s0, WIN_Y[0], ZF + 0.03), (s1, WIN_Y[1], ZF + 0.06), BOARD)))
        if high:
            for y in (WIN_Y[0] + 0.08, WIN_Y[1] - 0.12):
                add(sharp(box(f"shutter-ledge{k}{y:.1f}", (s0 + 0.03, y, ZF + 0.06), (s1 - 0.03, y + 0.05, ZF + 0.075), OAK)))


def thatch(objects, high):
    """A hipped thatch: thick eaves, the slopes rising to a short ridge, softened by hand in the detailed form."""
    def ring(t, grow=0.0):
        # t = 0 at the eaves' line, 1 at the ridge.
        x = (HX - 0.02) * (1 - t) + RIDGE_X * t + grow
        half = (ZF - ZB) / 2 + 0.36
        z = half * (1 - t) + 0.1 * t + grow
        return x, z

    levels = []
    steps = 9 if high else 2
    levels.append((1.72, 0.0, -0.16))
    levels.append((1.82, 0.0, 0.0))
    for k in range(steps + 1):
        t = k / steps
        levels.append((2.0 + (RIDGE_Y - 2.0) * t, t, 0.0))
    nx, nz = (12, 7) if high else (1, 1)
    bm = bmesh.new()
    rings = []
    for y, t, g in levels:
        x, z = ring(t, g)
        pts = [(-x + 2 * x * i / nx, z) for i in range(nx)] + [(x, z - 2 * z * i / nz) for i in range(nz)]
        pts += [(x - 2 * x * i / nx, -z) for i in range(nx)] + [(-x, -z + 2 * z * i / nz) for i in range(nz)]
        verts = []
        for px, pz in pts:
            p = mv(px, y, pz + ZR)
            if high and 0.02 < t < 0.98:
                d = 0.05 * n3(p, 1.7, SEED) + 0.02 * n3(p, 6.0, SEED + 3)
                p = p + mv(0, d, 0)
            verts.append(bm.verts.new(p))
        rings.append(verts)
    m = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(m):
            j = (k + 1) % m
            bm.faces.new([a[k], a[j], b[j], b[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    roof = _link("thatch", bm, THATCH, smooth=True)
    roof["bevel"] = False
    roof["max_edge"] = 0.7 if high else 99
    roof["sharp_angle"] = 38
    objects.append(roof)
    # The ridge: a thick saddle of straw pinned with hazel rods.
    objects.append(sharp(log("ridge-roll", (-RIDGE_X - 0.12, RIDGE_Y, ZR), (RIDGE_X + 0.12, RIDGE_Y, ZR), 0.17, CAP, 8)))
    if high:
        slope = (RIDGE_Y - 2.0) / ((ZF - ZB) / 2 + 0.26)
        for s in (-1, 1):
            for r, d in enumerate((0.3, 0.52)):
                y, z = RIDGE_Y - slope * (d - 0.1) + 0.05, ZR + s * d
                objects.append(sharp(log(f"hazel{s}{r}", (-RIDGE_X - 0.1, y, z), (RIDGE_X + 0.1, y, z), 0.018, HAZEL, 5)))
            for k in range(8):
                x = -RIDGE_X + 2 * RIDGE_X * k / 8
                y0, y1 = RIDGE_Y - slope * 0.2 + 0.055, RIDGE_Y - slope * 0.42 + 0.055
                a, b = (x, x + RIDGE_X / 4) if k % 2 else (x + RIDGE_X / 4, x)
                objects.append(sharp(log(f"spar{s}{k}", (a, y0, ZR + s * 0.3), (b, y1, ZR + s * 0.52), 0.012, HAZEL, 4)))


def yard(objects, high):
    add = objects.append
    # The plot's corners are marked by the drip stones laid under the eaves, front and back.
    for s in (-1, 1):
        n = 7 if high else 1
        for k in range(n):
            a, b = -HX + 2 * HX * k / n, -HX + 2 * HX * (k + 1) / n
            z0, z1 = sorted((s * HZ, s * (HZ - 0.34)))
            j = 0.012 if high else 0.0
            add(sharp(box(f"drip{s}{k}", (a + (j if k else 0), 0, z0), (b - (j if k < n - 1 else 0), 0.035, z1), STEP)))
    # Bench under one opening, the firewood under the other, the digging tools against the wall by the door.
    add(box("bench", (-2.45, 0.4, ZF + 0.08), (-1.3, 0.46, ZF + 0.42), BOARD))
    for x in (-2.3, -1.45):
        add(sharp(box(f"bench-leg{x}", (x - 0.05, 0, ZF + 0.12), (x + 0.05, 0.4, ZF + 0.38), OAK)))
    objects.extend(props.woodpile("firewood", 1.35, 2.45, ZF + 0.05, ZF + 0.5, 0.6, high, base=0.01, along="z", seed=5, stakes=True))
    # A spade shod with iron and a mattock.
    add(sharp(log("spade-shaft", (-0.86, 0.32, ZF + 0.2), (-0.8, 1.3, ZF + 0.05), 0.018, OAK, 6)))
    add(sharp(log("spade-grip", (-0.87, 1.3, ZF + 0.05), (-0.73, 1.3, ZF + 0.05), 0.016, OAK, 6)))
    add(sharp(box("spade-blade", (-0.96, 0.04, ZF + 0.19), (-0.77, 0.34, ZF + 0.215), OAK)))
    add(sharp(box("spade-shoe", (-0.97, 0.0, ZF + 0.185), (-0.76, 0.12, ZF + 0.22), IRON)))
    add(sharp(log("mattock-shaft", (-1.12, 0.02, ZF + 0.24), (-1.08, 1.0, ZF + 0.06), 0.02, OAK, 6)))
    add(sharp(box("mattock-head", (-1.27, 0.93, ZF + 0.04), (-0.9, 1.0, ZF + 0.09), IRON)))
    if high:
        # A coil of rope on a peg.
        c = (0.86, 1.28)
        add(sharp(log("peg", (c[0], c[1] + 0.15, ZF), (c[0], c[1] + 0.15, ZF + 0.12), 0.015, OAK, 6)))
        for r in range(3):
            for k in range(12):
                a0, a1 = 2 * math.pi * k / 12, 2 * math.pi * (k + 1) / 12
                q = 0.15 + 0.012 * r
                add(sharp(log(f"rope{r}{k}", (c[0] + q * 0.7 * math.cos(a0), c[1] + q * math.sin(a0), ZF + 0.045 + 0.02 * r),
                              (c[0] + q * 0.7 * math.cos(a1), c[1] + q * math.sin(a1), ZF + 0.045 + 0.02 * r), 0.011, CORD, 4)))


def build(level="high"):
    high = level == "high"
    objects = []
    walls(objects, high)
    thatch(objects, high)
    yard(objects, high)
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.012 if high else 0.0)
    soot = [(mv(x, RIDGE_Y + 0.1, ZR), 0.9, 0.45) for x in (-0.6, 0.0, 0.6)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/stonecottage.py"}
    return objects, soot, meta
