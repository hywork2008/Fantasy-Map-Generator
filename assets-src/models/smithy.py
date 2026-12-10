"""Town smithy (MV family `medieval.trade-workshop.dedicated-smithy`), the late medieval form for CE's smiths.

Designed from the record, not from any other MV model:
- Newington, Oxfordshire: a 13th-century smithy excavated as an 8 x 5 m building on stone footings, with two hearths
  set at right angles, a stone base for the anvil and a water trough, and a small annexe thought to be the fuel store
  (SOAG Bulletin 65, pp. 35-39).
- Cromarty and the few other dug smithies were roofed with walls of daub on posts and seem to have been open at the
  front onto their yard (ScARF 9.5.1, "Metalworking").
- A forge of the time had no chimney: smoke left by a louvre on the ridge. The hearths were raised to waist height
  and blown by a pair of leather bellows worked by a lever; the anvil stood on a block, the quenching trough at hand,
  the tools hung on the wall over the bench, bar iron stood against a wall, and the slag and cinder went on a heap in
  the yard. Stone slates rather than thatch over the fire in the Oxfordshire stone country.

The model keeps CE's contract for `dedicated-smithy` (opusTradeProfiles.ts `OPUS_SMITHY`): the 10 x 8 m envelope
filled to its edges, the way in from the road at x = 0 (+Z, 1.6 m) clear through the yard and the open front to the
anvil (x -0.6..0.6, y 0.1..1.9, z -0.4..4).
"""

import math
import random

from frame import framed_wall
from kit import box, cylinder, dome, finish, log, mv, prism, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-smithy"
SEED = 53
LEVELS = ("low", "high")

EARTH = {"rgb": (0.44, 0.39, 0.31), "vary": 0.18, "grime": 0.0, "freq": 6.0}
FLOOR = {"rgb": (0.3, 0.27, 0.23), "vary": 0.2, "grime": 0.0, "freq": 9.0}
RUBBLE = {"rgb": (0.62, 0.57, 0.47), "vary": 0.18, "grime": 0.5, "freq": 7.0}
STONE = {"rgb": (0.6, 0.56, 0.48), "vary": 0.12, "grime": 0.3, "freq": 6.0}
SLATE = {"rgb": (0.5, 0.47, 0.41), "vary": 0.14, "streak": 0.25, "grime": 0.0, "freq": 5.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
DARK_OAK = {"rgb": (0.27, 0.2, 0.14), "vary": 0.1, "grime": 0.1, "freq": 6.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
WATTLE = {"rgb": (0.5, 0.41, 0.28), "vary": 0.2, "grime": 0.1, "freq": 12.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.06, "grime": 0.0}
SOOTY = {"rgb": (0.12, 0.11, 0.1), "vary": 0.15, "grime": 0.0, "freq": 10.0}
EMBER = {"rgb": (1.0, 0.45, 0.12), "vary": 0.2, "grime": 0.0, "ao": 0.0, "freq": 12.0}
LEATHER = {"rgb": (0.34, 0.22, 0.14), "vary": 0.08, "grime": 0.0}
WATER = {"rgb": (0.2, 0.24, 0.23), "vary": 0.04, "grime": 0.0, "ao": 0.3}
CHARCOAL = {"rgb": (0.1, 0.09, 0.09), "vary": 0.25, "grime": 0.0, "freq": 14.0}
SLAG = {"rgb": (0.2, 0.17, 0.15), "vary": 0.3, "grime": 0.0, "freq": 11.0}
LOGS = {"rgb": (0.5, 0.38, 0.25), "vary": 0.3, "grime": 0.1, "freq": 13.0}
CASK = {"rgb": (0.5, 0.36, 0.22), "vary": 0.12, "grime": 0.2, "freq": 12.0}
GRIT = {"rgb": (0.66, 0.62, 0.55), "vary": 0.1, "grime": 0.0, "freq": 8.0}

HW, HD = 5.0, 4.0  # the envelope is x -5..5, z -4..4
GROUND = 0.04
X0, X1, Z0, Z1 = -4.7, 3.3, -3.5, 1.5  # the smithy over its footings, 8 x 5 m as at Newington
FOOT_H, FOOT_T = 0.5, 0.45
EAVE, RISE = 2.3, 2.5  # 45 degrees for stone slates
ZR = (Z0 + Z1) / 2
RIDGE_Y = EAVE + RISE
OPEN = (-3.9, 2.5)
POSTS = (-3.8, -1.2, 2.4)
STORE_DOOR = (-1.0, 0.0)
STORE_X1, STORE_Z0, STORE_Z1 = 4.85, -3.3, 0.3
HEARTH_Y = 0.75
BACK_HEARTH = (-2.6, Z0 + FOOT_T + 0.6, 1.5, 1.2)  # x, z, size x, size z
GABLE_HEARTH = (X0 + FOOT_T + 0.6, -0.75, 1.2, 1.5)
ANVIL = (-2.3, -0.9)


def sharp(obj):
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def footings(objects):
    add = objects.append
    add(box("footing-back", (X0, 0, Z0), (X1, FOOT_H, Z0 + FOOT_T), RUBBLE))
    add(box("footing-west", (X0, 0, Z0 + FOOT_T), (X0 + FOOT_T, FOOT_H, Z1), RUBBLE))
    add(box("footing-east-back", (X1 - FOOT_T, 0, Z0 + FOOT_T), (X1, FOOT_H, STORE_DOOR[0]), RUBBLE))
    add(box("footing-east-front", (X1 - FOOT_T, 0, STORE_DOOR[1]), (X1, FOOT_H, Z1), RUBBLE))
    add(box("footing-front-west", (X0 + FOOT_T, 0, Z1 - FOOT_T), (OPEN[0], FOOT_H, Z1), RUBBLE))
    add(box("footing-front-east", (OPEN[1], 0, Z1 - FOOT_T), (X1 - FOOT_T, FOOT_H, Z1), RUBBLE))


def walls(objects, high):
    add = objects.append
    mid = FOOT_T / 2
    back, west, east, front = Z0 + mid - 0.1, X0 + mid - 0.1, X1 - mid + 0.1, Z1 - mid + 0.1
    framed_wall("back", "x", X0, X1, back, -1, FOOT_H, EAVE, [], objects, high)
    framed_wall("west", "z", Z0, Z1, west, -1, FOOT_H, EAVE, [], objects, high)
    framed_wall("east", "z", Z0, Z1, east, 1, FOOT_H, EAVE, [(STORE_DOOR[0], STORE_DOOR[1], FOOT_H, 1.95, "open")],
                objects, high)
    # The doorway into the fuel store comes down to the floor through the footing.
    add(box("store-door-head", (east - 0.2, 1.95, STORE_DOOR[0] - 0.1), (east + 0.03, 2.1, STORE_DOOR[1] + 0.1), OAK))
    for a, b in ((X0, OPEN[0]), (OPEN[1], X1)):
        framed_wall(f"front{a:+.1f}", "x", a, b, front, 1, FOOT_H, EAVE, [], objects, high, studs=False)
    # The open front: posts on padstones and the wall plate.
    for x in POSTS:
        add(box(f"padstone{x:+.1f}", (x - 0.2, 0, front - 0.32), (x + 0.2, 0.16, front + 0.08), STONE))
        add(box(f"front-post{x:+.1f}", (x - 0.11, 0.16, front - 0.23), (x + 0.11, EAVE - 0.2, front - 0.01), OAK))
        if high:
            # Arch braces from the posts up to the plate.
            for s in (-1, 1):
                if OPEN[0] < x + s * 0.7 < OPEN[1]:
                    brace = log(f"brace{x:+.1f}{s}", (x + s * 0.08, EAVE - 0.75, front - 0.12),
                                (x + s * 0.6, EAVE - 0.2, front - 0.12), 0.06, OAK, 6)
                    add(sharp(brace))
    add(box("wall-plate", (X0, EAVE - 0.2, front - 0.25), (X1, EAVE, front + 0.03), OAK))
    # Gables: daub triangles with tie, collar and king strut.
    for x, out in ((west, -1), (east, 1)):
        g0, g1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(Z0, EAVE), (Z1, EAVE), (ZR, RIDGE_Y)], g0, g1,
                    {"rgb": (0.84, 0.79, 0.68), "vary": 0.07, "grime": 0.2, "streak": 0.15, "freq": 3.0}))
        t0, t1 = sorted((x - out * 0.08, x + out * 0.03))
        add(box(f"gable-tie{out}", (t0, EAVE - 0.05, Z0), (t1, EAVE + 0.15, Z1), OAK))
        cy = EAVE + RISE * 0.5
        half = (ZR - Z0) * 0.42
        add(box(f"gable-collar{out}", (t0, cy - 0.08, ZR - half), (t1, cy + 0.08, ZR + half), OAK))
        add(box(f"gable-strut{out}", (t0, EAVE + 0.15, ZR - 0.08), (t1, RIDGE_Y - 0.12, ZR + 0.08), OAK))


def roof(objects, high, rng):
    add = objects.append
    over, verge = 0.3, 0.25
    x0, x1 = X0 - verge, X1 + verge
    for side, zb in ((-1, Z0), (1, Z1)):
        ze = zb + side * over
        ye = EAVE - over * RISE / (ZR - Z0)
        courses = 7 if high else 1
        for k in range(courses):
            # Stone slates in courses diminishing up the roof, each course lapping the one below it.
            t0 = k / courses
            t1 = min(1.0, (k + 1) / courses + (0.06 if high else 0.0))
            lift = 0.012 * k if high else 0.0
            za, ya = ze + (ZR - ze) * t0, ye + (RIDGE_Y - ye) * t0
            zb_, yb = ze + (ZR - ze) * t1, ye + (RIDGE_Y - ye) * t1
            tone = rng.uniform(0.93, 1.06)
            paint = dict(SLATE, rgb=tuple(c * tone for c in SLATE["rgb"]))
            add(slab(f"slates{side}-{k}", [(x0, ya + lift, za), (x1, ya + lift, za), (x1, yb + lift, zb_), (x0, yb + lift, zb_)],
                     0.06, paint, up=True))
    add(box("ridge", (x0, RIDGE_Y + 0.08, ZR - 0.16), (x1, RIDGE_Y + 0.28, ZR + 0.16), STONE))
    # The smoke louvre over the back hearth: a boarded turret with slatted sides and a stone-slate cap.
    lx, lw = BACK_HEARTH[0], 0.8
    add(box("louvre-base", (lx - lw / 2, RIDGE_Y - 0.2, ZR - lw / 2), (lx + lw / 2, RIDGE_Y + 0.3, ZR + lw / 2), BOARD))
    if high:
        for s in (-1, 1):
            for k in range(3):
                y = RIDGE_Y + 0.31 + k * 0.075
                add(sharp(slab(f"louvre-slat{s}{k}", [(lx - lw / 2, y + 0.08, ZR + s * (lw / 2 - 0.1)),
                                                      (lx + lw / 2, y + 0.08, ZR + s * (lw / 2 - 0.1)),
                                                      (lx + lw / 2, y, ZR + s * (lw / 2 + 0.03)),
                                                      (lx - lw / 2, y, ZR + s * (lw / 2 + 0.03))], 0.015, BOARD)))
        for x in (lx - lw / 2, lx + lw / 2 - 0.08):
            add(sharp(box(f"louvre-post{x:+.1f}", (x, RIDGE_Y + 0.3, ZR - lw / 2), (x + 0.08, RIDGE_Y + 0.55, ZR + lw / 2), OAK)))
    else:
        add(sharp(box("louvre-sides", (lx - lw / 2, RIDGE_Y + 0.3, ZR - lw / 2 + 0.05), (lx + lw / 2, RIDGE_Y + 0.55, ZR + lw / 2 - 0.05),
                      SOOTY)))
    cap = RIDGE_Y + 0.55
    for s in (-1, 1):
        add(slab(f"louvre-cap{s}", [(lx - lw / 2 - 0.1, cap + 0.12, ZR), (lx + lw / 2 + 0.1, cap + 0.12, ZR),
                                    (lx + lw / 2 + 0.1, cap, ZR + s * (lw / 2 + 0.12)),
                                    (lx - lw / 2 - 0.1, cap, ZR + s * (lw / 2 + 0.12))], 0.04, SLATE, up=True))


def hearth(name, hx, hz, sx, sz, objects, high):
    add = objects.append
    if high:
        # Coursed blocks of the raised hearth.
        rows = 3
        for r in range(rows):
            y0, y1 = r * HEARTH_Y / rows + 0.005, (r + 1) * HEARTH_Y / rows - 0.005
            n = 3 if r % 2 else 2
            for i in range(n):
                a = hx - sx / 2 + sx * i / n + 0.006
                b = hx - sx / 2 + sx * (i + 1) / n - 0.006
                add(sharp(box(f"{name}-block{r}{i}", (a, y0, hz - sz / 2), (b, y1, hz + sz / 2), STONE)))
        add(box(f"{name}-kerb", (hx - sx / 2, HEARTH_Y, hz - sz / 2), (hx + sx / 2, HEARTH_Y + 0.1, hz - sz / 2 + 0.12), STONE))
        add(dome(f"{name}-embers", (hx, HEARTH_Y + 0.05, hz), 0.24, 0.2, 0.09, EMBER, segments=10, rings=3))
    else:
        add(box(f"{name}", (hx - sx / 2, 0, hz - sz / 2), (hx + sx / 2, HEARTH_Y, hz + sz / 2), STONE))
    add(sharp(box(f"{name}-bed", (hx - sx * 0.3, HEARTH_Y, hz - sz * 0.3), (hx + sx * 0.3, HEARTH_Y + 0.05, hz + sz * 0.3), CHARCOAL)))


def bellows_x(name, x_nozzle, x_back, z, objects, high):
    """A pair of leather bellows lying along x, the nozzle at x_nozzle pointing into the hearth."""
    add = objects.append
    s = 1 if x_back > x_nozzle else -1
    pts = [(x_nozzle + s * 0.1, 0.86), (x_back, 0.62), (x_back, 1.06)]
    if s < 0:
        pts = list(reversed(pts))
    add(prism(f"{name}-leather", pts, z - 0.28, z + 0.28, LEATHER))
    for x in (x_back - s * 0.1,):
        add(box(f"{name}-stand", (min(x, x - s * 0.15), 0, z - 0.2), (max(x, x - s * 0.15), 0.62, z + 0.2), OAK))
    add(sharp(log(f"{name}-nozzle", (x_nozzle + s * 0.15, 0.86, z), (x_nozzle - s * 0.05, 0.84, z), 0.04, IRON, 6)))
    if high:
        add(slab(f"{name}-board", [(x_nozzle + s * 0.1, 0.88, z - 0.3), (x_nozzle + s * 0.1, 0.88, z + 0.3),
                                   (x_back, 1.08, z + 0.3), (x_back, 1.08, z - 0.3)], 0.03, OAK))
        add(sharp(log(f"{name}-lever", (x_back - s * 0.05, 1.1, z), (x_back + s * 0.35, 1.65, z), 0.03, OAK, 6)))


def bellows_z(name, z_nozzle, z_back, x, objects, high):
    add = objects.append
    s = 1 if z_back > z_nozzle else -1
    pts = [(z_nozzle + s * 0.1, 0.86), (z_back, 0.62), (z_back, 1.06)]
    add(prism_z(f"{name}-leather", pts, x - 0.28, x + 0.28, LEATHER))
    zb = z_back - s * 0.1
    add(box(f"{name}-stand", (x - 0.2, 0, min(zb, zb - s * 0.15)), (x + 0.2, 0.62, max(zb, zb - s * 0.15)), OAK))
    add(sharp(log(f"{name}-nozzle", (x, 0.86, z_nozzle + s * 0.15), (x, 0.84, z_nozzle - s * 0.05), 0.04, IRON, 6)))
    if high:
        add(slab(f"{name}-board", [(x - 0.3, 0.88, z_nozzle + s * 0.1), (x + 0.3, 0.88, z_nozzle + s * 0.1),
                                   (x + 0.3, 1.08, z_back), (x - 0.3, 1.08, z_back)], 0.03, OAK))
        add(sharp(log(f"{name}-lever", (x, 1.1, z_back - s * 0.05), (x, 1.65, z_back + s * 0.3), 0.03, OAK, 6)))


def forge(objects, high):
    add = objects.append
    add(box("smithy-floor", (X0 + FOOT_T, GROUND, Z0 + FOOT_T), (X1 - FOOT_T, 0.08, Z1), FLOOR))
    for name, (hx, hz, sx, sz) in (("back-hearth", BACK_HEARTH), ("gable-hearth", GABLE_HEARTH)):
        hearth(name, hx, hz, sx, sz, objects, high)
    bellows_x("back-bellows", BACK_HEARTH[0] + BACK_HEARTH[2] / 2, BACK_HEARTH[0] + BACK_HEARTH[2] / 2 + 1.05,
              BACK_HEARTH[1], objects, high)
    bellows_z("gable-bellows", GABLE_HEARTH[1] + GABLE_HEARTH[3] / 2, GABLE_HEARTH[1] + GABLE_HEARTH[3] / 2 + 1.0,
              GABLE_HEARTH[0], objects, high)
    ax, az = ANVIL
    add(box("anvil-block", (ax - 0.3, 0, az - 0.3), (ax + 0.3, 0.45, az + 0.3), STONE))
    add(sharp(box("anvil-waist", (ax - 0.11, 0.45, az - 0.09), (ax + 0.11, 0.65, az + 0.09), IRON)))
    add(sharp(box("anvil-face", (ax - 0.27, 0.65, az - 0.12), (ax + 0.27, 0.77, az + 0.12), IRON)))
    add(sharp(prism("anvil-horn", [(ax + 0.27, 0.66), (ax + 0.58, 0.745), (ax + 0.27, 0.77)], az - 0.07, az + 0.07, IRON)))
    if high:
        add(sharp(box("hammerscale", (ax - 0.6, 0.08, az - 0.7), (ax + 1.1, 0.088, az + 0.75), SOOTY)))
        add(sharp(log("hand-hammer", (ax - 0.05, 0.8, az + 0.05), (ax + 0.25, 0.8, az + 0.25), 0.017, OAK, 6)))
        add(sharp(box("hammer-head", (ax - 0.11, 0.77, az + 0.02), (ax + 0.01, 0.83, az + 0.08), IRON)))
        for dz in (-0.05, 0.05):
            add(sharp(log(f"tongs{dz:+.2f}", (BACK_HEARTH[0] + 0.3, HEARTH_Y + 0.06, BACK_HEARTH[1] + 0.62 + dz),
                          (BACK_HEARTH[0] + 0.95, HEARTH_Y + 0.06, BACK_HEARTH[1] + 0.62), 0.012, IRON, 5)))
        add(sharp(log("poker", (GABLE_HEARTH[0] + 0.62, HEARTH_Y + 0.06, GABLE_HEARTH[1] - 0.3),
                      (GABLE_HEARTH[0] + 0.62, HEARTH_Y + 0.06, GABLE_HEARTH[1] + 0.45), 0.015, IRON, 5)))
    # Quenching trough of stone in the corner between the hearths.
    tx, tz = X0 + FOOT_T + 0.4, -2.3
    add(box("trough", (tx - 0.25, 0, tz - 0.5), (tx + 0.25, 0.55, tz + 0.5), STONE))
    add(sharp(box("trough-water", (tx - 0.18, 0.5, tz - 0.43), (tx + 0.18, 0.52, tz + 0.43), WATER)))
    basket = cylinder("charcoal-basket", (-1.3, 0.08, -1.5), 0.28, 0.4, WATTLE, segments=12 if high else 6)
    add(sharp(basket))
    add(dome("basket-charcoal", (-1.3, 0.44, -1.5), 0.24, 0.24, 0.08, CHARCOAL, segments=10 if high else 6, rings=2))


def bench(objects, high):
    add = objects.append
    x0, x1, z = 0.2, 2.6, Z0 + FOOT_T + 0.35
    add(box("bench-top", (x0, 0.76, z - 0.3), (x1, 0.84, z + 0.3), OAK))
    for x in (x0 + 0.15, x1 - 0.15):
        add(box(f"bench-leg{x:+.1f}", (x - 0.05, 0.08, z - 0.25), (x + 0.05, 0.76, z + 0.25), OAK))
    add(sharp(box("swage-block", (x0 + 0.35, 0.84, z - 0.15), (x0 + 0.65, 1.0, z + 0.15), IRON)))
    rail_z = Z0 + FOOT_T / 2 + 0.05
    add(sharp(box("tool-rail", (x0 + 0.1, 1.72, rail_z - 0.03), (x1 - 0.1, 1.8, rail_z + 0.04), OAK)))
    for i in range(6):
        x = x0 + 0.35 + i * 0.36
        if i % 2:
            add(sharp(log(f"hung-hammer{i}", (x, 1.72, rail_z + 0.08), (x, 1.32, rail_z + 0.08), 0.018, OAK, 5)))
            add(sharp(box(f"hung-head{i}", (x - 0.07, 1.27, rail_z + 0.05), (x + 0.07, 1.33, rail_z + 0.11), IRON)))
        else:
            for dx in (-0.04, 0.04):
                add(sharp(log(f"hung-tongs{i}{dx:+.2f}", (x, 1.72, rail_z + 0.07), (x + dx * 2, 1.17, rail_z + 0.07), 0.011,
                              IRON, 4)))
    if high:
        for i in range(5):
            add(sharp(box(f"nail-rod{i}", (1.3 + i * 0.12, 0.84, z - 0.1), (1.312 + i * 0.12, 0.852, z + 0.3), IRON)))
        add(sharp(box("nail-header", (2.05, 0.84, z - 0.04), (2.35, 0.9, z + 0.04), IRON)))
    # Bar iron stood against the east gable.
    inx1 = X1 - FOOT_T
    for i in range(5 if high else 3):
        zz = -1.9 + i * 0.2
        add(sharp(log(f"bar-iron{i}", (inx1 - 0.45, 0.1, zz), (inx1 - 0.08, 1.7, zz), 0.022, IRON, 4)))


def fuel_store(objects, high):
    add = objects.append
    add(box("store-floor", (X1, GROUND, STORE_Z0), (STORE_X1, 0.07, STORE_Z1), EARTH))
    add(box("store-back", (X1, 0, STORE_Z0), (STORE_X1, 1.6, STORE_Z0 + 0.08), BOARD))
    add(box("store-end", (STORE_X1 - 0.08, 0, STORE_Z0), (STORE_X1, 1.6, STORE_Z1), BOARD))
    add(box("store-post", (STORE_X1 - 0.16, 0, STORE_Z1 - 0.16), (STORE_X1, 1.6, STORE_Z1), OAK))
    add(slab("store-roof", [(X1, 2.05, STORE_Z0 - 0.1), (X1, 2.05, STORE_Z1 + 0.1), (STORE_X1 + 0.1, 1.6, STORE_Z1 + 0.1),
                            (STORE_X1 + 0.1, 1.6, STORE_Z0 - 0.1)], 0.06, BOARD, up=True))
    add(dome("charcoal-heap", (4.05, 0.07, -2.3), 0.65, 0.85, 0.6, CHARCOAL, segments=12 if high else 8, rings=4 if high else 2))
    if high:
        rng = random.Random(SEED)
        for layer in range(4):
            for i in range(4):
                z = -1.2 + i * 0.28 + (0.14 if layer % 2 else 0.0)
                y = 0.15 + layer * 0.18
                b = log(f"billet{layer}{i}", (3.55, y, z), (4.65, y, z), 0.085 + rng.uniform(-0.01, 0.01), LOGS, 5)
                add(sharp(b))
    else:
        add(box("woodstack", (3.5, 0.07, -1.3), (4.7, 0.8, -0.1), LOGS))


def hurdle(name, x, z0, z1, objects, high):
    add = objects.append
    n = max(1, round((z1 - z0) / 1.8))
    for k in range(n + 1):
        z = z0 + (z1 - z0) * k / n
        add(sharp(cylinder(f"{name}-stake{k}", (x, 0, z), 0.045, 1.25, OAK, segments=6)))
    if high:
        # Hazel rods woven close between the stakes.
        for r in range(13):
            y = 0.14 + r * 0.082
            off = 0.025 if r % 2 else -0.025
            rod = log(f"{name}-rod{r}", (x + off, y, z0), (x - off, y, z1), 0.04, WATTLE, 5)
            add(sharp(rod))
    else:
        add(sharp(box(f"{name}-panel", (x - 0.04, 0.12, z0), (x + 0.04, 1.2, z1), WATTLE)))


def yard(objects, high):
    add = objects.append
    hurdle("hurdle-west", -HW + 0.1, Z1 + 0.2, HD - 0.1, objects, high)
    hurdle("hurdle-east", HW - 0.1, STORE_Z1 + 0.3, HD - 0.1, objects, high)
    add(dome("slag-heap", (-3.7, GROUND, 3.0), 0.75, 0.6, 0.35, SLAG, segments=12 if high else 8, rings=3 if high else 2))
    butt = cylinder("water-butt", (3.1, GROUND, 2.2), 0.32, 0.85, CASK, segments=12 if high else 8)
    add(sharp(butt))
    add(sharp(cylinder("butt-water", (3.1, 0.84, 2.2), 0.29, 0.02, WATER, segments=12 if high else 8)))
    if high:
        for t in (0.12, 0.72):
            add(sharp(cylinder(f"butt-hoop{t}", (3.1, GROUND + t * 0.85, 2.2), 0.328, 0.04, IRON, segments=12)))
    gx, gz = -1.9, 2.9
    for dx in (-0.25, 0.25):
        add(box(f"grind-frame{dx:+.2f}", (gx + dx - 0.04, GROUND, gz - 0.45), (gx + dx + 0.04, 0.62, gz + 0.45), OAK))
    add(sharp(log("grindstone", (gx - 0.07, 0.62, gz), (gx + 0.07, 0.62, gz), 0.42, GRIT, 16 if high else 8)))
    add(sharp(log("grind-axle", (gx - 0.35, 0.62, gz), (gx + 0.45, 0.62, gz), 0.025, IRON, 6)))
    if high:
        add(sharp(log("grind-crank", (gx + 0.45, 0.62, gz), (gx + 0.45, 0.85, gz + 0.1), 0.02, IRON, 5)))
        add(box("grind-trough", (gx - 0.15, GROUND, gz - 0.47), (gx + 0.15, 0.27, gz + 0.47), BOARD))


def build(level="high"):
    high = level == "high"
    rng = random.Random(SEED)
    objects = []
    ground = box("plot", (-HW, 0, -HD), (HW, GROUND, HD), EARTH)
    ground["bevel"] = False
    objects.append(ground)
    footings(objects)
    walls(objects, high)
    roof(objects, high, rng)
    forge(objects, high)
    bench(objects, high)
    fuel_store(objects, high)
    yard(objects, high)
    for obj in objects:
        if obj.name.startswith(("plot", "slates")):
            obj["max_edge"] = 1.6 if high else 99
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.02 if high else 0.0)
    soot = [(mv(BACK_HEARTH[0], HEARTH_Y + 0.3, BACK_HEARTH[1]), 2.2, 0.75),
            (mv(GABLE_HEARTH[0], HEARTH_Y + 0.3, GABLE_HEARTH[1]), 2.0, 0.65),
            (mv(BACK_HEARTH[0], RIDGE_Y, ZR), 1.6, 0.8)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/smithy.py"}
    return objects, soot, meta
