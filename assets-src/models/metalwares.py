"""Pewterer's and brazier's workshop (MV family `medieval.trade-workshop.dedicated-metalwares`), the late medieval form.

Designed from the record, not from any other MV model:
- A town craftsman's burgage put the shop-house on the street with the workshop behind it across a yard. Pewterers
  sold from the shop front and cast and finished in the "workhouse" at the back (a London pewterer's stock and casting
  of over a ton of tin into flatware in 1551: Antiquaries Journal, "A London pewterer's workshop in 1551"; Hatcher and
  Barker, "A History of British Pewter").
- Pewter was melted in a pot over a small hearth and gravity-cast in two-part moulds of bronze or stone; flatware was
  then hammered in the booge and skimmed and polished on a lathe, which in a pewterer's shop was driven by a great
  wheel turned by a labourer (Revolutionary Players, "Making Pewter"; Durham thesis "The Archaeology of Pewter
  Vessels in England 1200-1700").
- The shop opened to the street through an unglazed window with a lower shutter let down as a stall-board for the
  wares and an upper shutter lifted as a hood; the house was close-studded and jettied over the street.

The model keeps CE's contract (opusTradeProfiles.ts `OPUS_TOWN_TRADES.metalwares`): the 14 x 12 m plot filled exactly,
the shop door at x = -0.85 on the street edge (+Z, z = 6), height under 10.2 m.
"""

import random

from frame import framed_wall, piece
from kit import box, cut, cylinder, dome, finish, log, mv, prism, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-metalwares"
SEED = 58
LEVELS = ("low", "high")

EARTH = {"rgb": (0.46, 0.41, 0.33), "vary": 0.18, "grime": 0.0, "freq": 6.0}
COBBLE = {"rgb": (0.56, 0.53, 0.47), "vary": 0.2, "grime": 0.0, "freq": 11.0}
PLASTER = {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45, "streak": 0.15, "freq": 3.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
DARK_OAK = {"rgb": (0.27, 0.2, 0.14), "vary": 0.1, "grime": 0.1, "freq": 6.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
STONE = {"rgb": (0.64, 0.6, 0.52), "vary": 0.14, "grime": 0.45, "streak": 0.2, "freq": 3.0}
PLINTH = {"rgb": (0.6, 0.57, 0.5), "vary": 0.12, "grime": 0.5, "freq": 5.0}
BRICK = {"rgb": (0.55, 0.31, 0.22), "vary": 0.14, "grime": 0.2, "freq": 7.0}
TILE = {"rgb": (0.58, 0.32, 0.23), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.48, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
VOID = {"rgb": (0.07, 0.06, 0.05), "vary": 0.0, "grime": 0.0, "ao": 0.0}
PEWTER = {"rgb": (0.64, 0.65, 0.64), "vary": 0.06, "grime": 0.0, "ao": 0.6}
BRASS = {"rgb": (0.72, 0.56, 0.26), "vary": 0.08, "grime": 0.0, "ao": 0.6}
COPPER = {"rgb": (0.62, 0.36, 0.22), "vary": 0.08, "grime": 0.0, "ao": 0.6}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
EMBER = {"rgb": (1.0, 0.5, 0.15), "vary": 0.1, "grime": 0.0, "ao": 0.0}
CLAY = {"rgb": (0.6, 0.45, 0.32), "vary": 0.1, "grime": 0.0}
LEATHER = {"rgb": (0.34, 0.22, 0.14), "vary": 0.08, "grime": 0.0}
CHARCOAL = {"rgb": (0.1, 0.09, 0.09), "vary": 0.2, "grime": 0.0, "freq": 14.0}
WATER = {"rgb": (0.2, 0.24, 0.23), "vary": 0.04, "grime": 0.0, "ao": 0.3}

PX, PZ = 7.0, 6.0  # the plot is x -7..7, z -6..6
GROUND = 0.04
# Shop-house on the street: ground floor z 1.6..5.4, the upper floor jettied to 5.85; ridge along x.
HX0, HX1 = -6.95, 0.2
HZB, HZF, HZJ = 1.6, 5.4, 5.85
SILL, JOIST, UPPER, EAVE = 0.3, 2.85, 3.0, 5.5
PITCH_RISE = 2.5  # about 50 degrees on the 2.1 m half span
DOOR = (-1.4, -0.3)  # the entrance x = -0.85, 1.1 m clear
SHOP = (-5.9, -2.2, 0.85, 2.25)
# Workhouse range at the back: z -5.95..-2.4, closed finishing shop west of x = -1, open casting bay east of it.
RZ0, RZ1, R_EAVE, R_RIDGE = -5.88, -2.4, 2.7, 4.45
BAY_X = -1.0
GATE = (0.55, 2.85)


def gabled_roof(name, x0, x1, zb, zf, eave, ridge, over_b, over_f, verge, objects, high):
    zr = (zb + zf) / 2
    sb = (ridge - eave) / (zr - zb)
    for side, z, over in ((-1, zb, over_b), (1, zf, over_f)):
        objects.append(slab(f"{name}-roof{side}", [(x0 - verge, ridge, zr), (x1 + verge, ridge, zr),
                                                   (x1 + verge, eave - sb * over, z + side * over),
                                                   (x0 - verge, eave - sb * over, z + side * over)],
                            0.12, TILE, up=True))
    objects.append(box(f"{name}-ridge", (x0 - verge, ridge + 0.06, zr - 0.14), (x1 + verge, ridge + 0.24, zr + 0.14),
                       RIDGE))
    return zr


def disc(name, centre, radius, thick, paint, objects, axis="y", segments=12):
    x, y, z = centre
    if axis == "y":
        obj = cylinder(name, (x, y, z), radius, thick, paint, segments=segments)
    else:
        obj = log(name, (x, y, z - thick / 2), (x, y, z + thick / 2), radius, paint, segments)
    obj["max_edge"] = 99
    obj["bevel"] = False
    objects.append(obj)
    return obj


def flagon(name, x, y, z, h, paint, objects, segments=10):
    for k, (r, y0, y1) in enumerate(((0.07 * h / 0.3, 0.0, 0.55), (0.05 * h / 0.3, 0.55, 0.85), (0.06 * h / 0.3, 0.85, 1.0))):
        disc(f"{name}-{k}", (x, y + y0 * h, z), r, (y1 - y0) * h, paint, objects, segments=segments)


def house(objects, high):
    add = objects.append
    # Stone plinth under the sills.
    add(box("house-plinth", (HX0, 0, HZB), (HX1, SILL, HZF), PLINTH))
    shop_open = (SHOP[0], SHOP[1], SHOP[2], SHOP[3])
    door_open = (DOOR[0], DOOR[1], SILL, 2.45)  # down to the sill: the step is the threshold
    framed_wall("front-ground", "x", HX0, HX1, HZF, 1, SILL, JOIST, [shop_open, door_open], objects, high)
    framed_wall("back-ground", "x", HX0, HX1, HZB, -1, SILL, JOIST, [(-1.4, -0.4, SILL, 2.3), (-4.6, -3.6, 1.2, 2.1)],
                objects, high)
    for x, out in ((HX0, -1), (HX1, 1)):
        openings = [(3.0, 4.0, 1.2, 2.2)] if out > 0 else []
        framed_wall(f"end-ground{out}", "z", HZB, HZF, x, out, SILL, JOIST, openings, objects, high)
    # Jetty: joist ends under the overhang, the bressumer on them, the upper storey set out to HZJ.
    add(box("jetty-floor", (HX0, JOIST, HZB), (HX1, UPPER, HZJ), DARK_OAK))
    if high:
        x = HX0 + 0.2
        while x < HX1 - 0.1:
            add(box(f"joist{x:+.1f}", (x - 0.07, JOIST - 0.14, HZF), (x + 0.07, JOIST, HZJ - 0.02), OAK))
            x += 0.42
    add(box("bressumer", (HX0, UPPER - 0.2, HZJ - 0.12), (HX1, UPPER + 0.06, HZJ + 0.02), OAK))
    windows = [(-5.9, -4.5, 3.9, 4.9), (-3.4, -2.0, 3.9, 4.9), (-1.2, -0.2, 3.9, 4.9)]
    framed_wall("front-upper", "x", HX0, HX1, HZJ, 1, UPPER, EAVE, windows, objects, high)
    framed_wall("back-upper", "x", HX0, HX1, HZB, -1, UPPER, EAVE, [(-3.0, -2.0, 3.9, 4.8)], objects, high)
    for x, out in ((HX0, -1), (HX1, 1)):
        framed_wall(f"end-upper{out}", "z", HZB, HZJ, x, out, UPPER, EAVE, [(3.2, 4.2, 3.9, 4.8)] if out > 0 else [],
                    objects, high)
    if high:
        for i, (a, b, ya, yb) in enumerate(windows):
            n = int((b - a) / 0.2)
            for k in range(1, n):
                u = a + (b - a) * k / n
                add(box(f"mullion{i}-{k}", (u - 0.035, ya, HZJ - 0.2), (u + 0.035, yb, HZJ - 0.12), OAK))
    # Gables: plastered triangles with a collar and king strut, the gable on the yard side a little proud.
    zr = (HZB + HZJ) / 2
    ridge = EAVE + PITCH_RISE
    for x, out in ((HX0, -1), (HX1, 1)):
        add(prism_z(f"gable{out}", [(HZB, EAVE), (HZJ, EAVE), (zr, ridge)], min(x, x - out * 0.16),
                    max(x, x - out * 0.16), PLASTER))
        g0, g1 = sorted((x - out * 0.08, x + out * 0.03))
        add(box(f"gable-tie{out}", (g0, EAVE - 0.05, HZB), (g1, EAVE + 0.15, HZJ), OAK))
        cy = EAVE + PITCH_RISE * 0.55
        half = (zr - HZB) * 0.36
        add(box(f"gable-collar{out}", (g0, cy - 0.08, zr - half), (g1, cy + 0.08, zr + half), OAK))
        add(box(f"gable-strut{out}", (g0, EAVE + 0.15, zr - 0.08), (g1, ridge - 0.1, zr + 0.08), OAK))
    gabled_roof("house", HX0, HX1, HZB, HZJ, EAVE, ridge, 0.3, 0.05, 0.03, objects, high)
    # Chimney stack against the back wall inside, west end: the shop's hearth.
    cx0, cx1, cz0, cz1 = -6.2, -5.4, HZB + 0.05, HZB + 0.75
    stack = box("house-chimney", (cx0, 0, cz0), (cx1, ridge + 0.75, cz1), BRICK)
    cap = box("house-chimney-cap", (cx0 - 0.06, ridge + 0.75, cz0 - 0.06), (cx1 + 0.06, ridge + 0.87, cz1 + 0.06), BRICK)
    for obj in (stack, cap):
        cut(obj, (cx0 + 0.2, ridge, cz0 + 0.2), (cx1 - 0.2, ridge + 1.2, cz1 - 0.2))
        add(obj)
    # Shop front: the lower shutter let down on brackets as the stall-board, the upper one lifted as a hood.
    a, b, ya, yb = SHOP
    add(box("stall-board", (a, ya - 0.06, HZF), (b, ya, HZF + 0.5), BOARD))
    for x in (a + 0.25, b - 0.25):
        add(box(f"stall-bracket{x:+.1f}", (x - 0.05, ya - 0.45, HZF), (x + 0.05, ya - 0.06, HZF + 0.12), OAK))
    add(slab("shop-hood", [(a, yb + 0.02, HZF), (b, yb + 0.02, HZF), (b, yb - 0.1, HZF + 0.42), (a, yb - 0.1, HZF + 0.42)],
             0.04, BOARD, up=True))
    add(box("door-leaf", (DOOR[0], SILL, HZF - 0.3), (DOOR[1], 2.45, HZF - 0.24), DARK_OAK))
    add(box("door-step", (DOOR[0] - 0.1, 0, HZF), (DOOR[1] + 0.1, SILL, HZF + 0.3), PLINTH))
    # Wares on the stall-board: pewter chargers and dishes, flagons, brass candlesticks; a shelf of plates behind.
    if high:
        for i, x in enumerate((-5.65, -5.25, -4.85)):
            disc(f"charger{i}", (x, ya, HZF + 0.25), 0.2, 0.02, PEWTER, objects, segments=14)
        for i, x in enumerate((-4.4, -4.05, -3.7)):
            flagon(f"flagon{i}", x, ya, HZF + 0.3, 0.3, PEWTER if i != 1 else BRASS, objects)
        for i, x in enumerate((-3.25, -2.95, -2.65)):
            disc(f"candle-base{i}", (x, ya, HZF + 0.28), 0.06, 0.03, BRASS, objects, segments=8)
            disc(f"candle-stem{i}", (x, ya + 0.03, HZF + 0.28), 0.018, 0.24, BRASS, objects, segments=6)
            disc(f"candle-pan{i}", (x, ya + 0.27, HZF + 0.28), 0.045, 0.02, BRASS, objects, segments=8)
        add(box("ware-shelf", (a + 0.1, 1.55, HZF - 0.4), (b - 0.1, 1.6, HZF - 0.2), BOARD))
        for i in range(9):
            x = a + 0.35 + i * 0.38
            disc(f"shelf-plate{i}", (x, 1.78, HZF - 0.3), 0.17, 0.02, PEWTER if i % 3 else BRASS, objects, axis="z",
                 segments=12)
    else:
        add(box("wares", (a + 0.2, ya, HZF + 0.12), (b - 0.2, ya + 0.22, HZF + 0.4), PEWTER))
    return ridge


def workhouse(objects, high, rng):
    add = objects.append
    # Stone back and end walls (fire risk at the hearth), a framed front to the finishing shop, an open casting bay.
    add(box("range-back", (-PX + 0.05, 0, RZ0), (PX - 0.05, R_EAVE, RZ0 + 0.5), STONE))
    zr = (RZ0 + RZ1) / 2
    for x0, x1 in ((-PX + 0.05, -PX + 0.55), (PX - 0.55, PX - 0.05)):
        add(prism_z(f"range-gable{x0:+.0f}", [(RZ0, 0), (RZ1, 0), (RZ1, R_EAVE), (zr, R_RIDGE), (RZ0, R_EAVE)], x0, x1, STONE))
    framed_wall("range-front", "x", -PX + 0.55, BAY_X, RZ1, 1, GROUND, R_EAVE,
                [(-5.6, -4.4, 1.0, 2.0), (-3.6, -2.6, 1.0, 2.0), (-2.2, -1.2, GROUND, 2.1)], objects, high)
    add(box("range-door", (-2.2, GROUND, RZ1 - 0.3), (-1.2, 2.1, RZ1 - 0.24), DARK_OAK))
    framed_wall("range-partition", "z", RZ0 + 0.5, RZ1, BAY_X, 1, GROUND, R_EAVE, [], objects, high, studs=False)
    for x in (2.0, 4.6):
        post = cylinder(f"bay-post{x:+.1f}", (x, GROUND, RZ1 - 0.12), 0.12, R_EAVE - GROUND, OAK, segments=8)
        post["max_edge"] = 99
        add(post)
    add(box("bay-plate", (BAY_X, R_EAVE - 0.2, RZ1 - 0.24), (PX - 0.55, R_EAVE, RZ1), OAK))
    gabled_roof("range", -PX + 0.05, PX - 0.05, RZ0, RZ1, R_EAVE, R_RIDGE, 0.03, 0.3, 0.0, objects, high)
    add(box("range-floor", (BAY_X, 0, RZ0 + 0.5), (PX - 0.55, GROUND + 0.02, RZ1), EARTH))

    # Melting hearth with the pot of pewter, its stack through the roof, and bellows.
    fx0, fx1, fz0, fz1 = 4.7, 6.3, RZ0 + 0.5, RZ0 + 1.7
    add(box("hearth", (fx0, 0, fz0), (fx1, 0.95, fz1), BRICK))
    add(box("hearth-mouth", (fx0 + 0.45, 0.25, fz1), (fx1 - 0.45, 0.6, fz1 + 0.02), VOID))
    pot = cylinder("melting-pot", ((fx0 + fx1) / 2, 0.95, (fz0 + fz1) / 2 + 0.1), 0.26, 0.32, IRON if high else CLAY,
                   segments=12 if high else 6)
    pot["max_edge"] = 99
    add(pot)
    disc("molten-pewter", ((fx0 + fx1) / 2, 1.27, (fz0 + fz1) / 2 + 0.1), 0.22, 0.015, EMBER, objects,
         segments=12 if high else 6)
    sx0, sx1 = 5.15, 5.85
    stack = box("hearth-stack", (sx0, 0.95, fz0), (sx1, R_RIDGE + 0.9, fz0 + 0.7), BRICK)
    cut(stack, (sx0 + 0.18, R_RIDGE - 0.5, fz0 + 0.18), (sx1 - 0.18, R_RIDGE + 1.2, fz0 + 0.52))
    add(stack)
    add(prism("bellows", [(3.4, 0.62), (4.65, 0.78), (3.4, 0.98)], fz0 + 0.3, fz0 + 0.9, LEATHER))
    add(box("bellows-stand", (3.45, 0, fz0 + 0.4), (3.65, 0.62, fz0 + 0.8), OAK))
    if high:
        add(box("bellows-board", (3.3, 0.98, fz0 + 0.28), (4.4, 1.02, fz0 + 0.92), OAK))
        add(log("bellows-lever", (3.3, 1.02, fz0 + 0.6), (2.7, 1.6, fz0 + 0.6), 0.035, OAK))

    # Casting bench with two-part moulds, ingots and a basket of scrap for the pot.
    bx0, bx1, bz = 2.3, 4.3, RZ1 - 0.75
    add(box("bench-top", (bx0, 0.82, bz - 0.35), (bx1, 0.9, bz + 0.35), OAK))
    for x in (bx0 + 0.1, bx1 - 0.1):
        for z in (bz - 0.28, bz + 0.28):
            add(box(f"bench-leg{x:+.1f}{z:+.1f}", (x - 0.05, 0, z - 0.05), (x + 0.05, 0.82, z + 0.05), OAK))
    if high:
        for i in range(4):
            x = bx0 + 0.3 + i * 0.47
            add(box(f"mould-lower{i}", (x - 0.18, 0.9, bz - 0.18), (x + 0.18, 0.98, bz + 0.18), BRASS if i % 2 else STONE))
            if i % 2 == 0:
                add(box(f"mould-upper{i}", (x - 0.18, 0.98, bz - 0.18), (x + 0.18, 1.06, bz + 0.18), BRASS if i else STONE))
            else:
                disc(f"cast-dish{i}", (x + 0.0, 0.98, bz), 0.15, 0.01, PEWTER, objects, segments=12)
        for i in range(8):
            add(box(f"ingot{i}", (6.0 - 0.0, GROUND + (i // 2) * 0.07, RZ1 - 1.0 + (i % 2) * 0.22),
                    (6.4, GROUND + 0.06 + (i // 2) * 0.07, RZ1 - 0.84 + (i % 2) * 0.22), PEWTER))
        basket = cylinder("scrap-basket", (3.9, GROUND, RZ0 + 1.15), 0.28, 0.4, BOARD, segments=10)
        basket["max_edge"] = 99
        add(basket)
        for i in range(5):
            add(box(f"scrap{i}", (3.75 + (i % 3) * 0.1, 0.38, RZ0 + 1.05 + (i % 2) * 0.12),
                    (3.95 + (i % 3) * 0.1, 0.47, RZ0 + 1.15 + (i % 2) * 0.12), PEWTER))
    else:
        add(box("moulds", (bx0 + 0.1, 0.9, bz - 0.2), (bx1 - 0.1, 1.04, bz + 0.2), STONE))
        add(box("ingots", (6.0, GROUND, RZ1 - 1.0), (6.4, GROUND + 0.28, RZ1 - 0.6), PEWTER))

    # The great wheel and the lathe it drives, for skimming and burnishing the cast ware.
    wx, wy, wz, wr = -0.1, 1.05, RZ0 + 1.0, 0.85
    for x in (wx - 0.3, wx + 0.3):
        add(box(f"wheel-stand{x:+.1f}", (x - 0.06, 0, wz - 0.08), (x + 0.06, wy + 0.1, wz + 0.08), OAK))
    if high:
        n = 16
        import math
        for k in range(n):
            a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            p0 = (wx + wr * math.cos(a0), wy + wr * math.sin(a0), wz)
            p1 = (wx + wr * math.cos(a1), wy + wr * math.sin(a1), wz)
            rim = log(f"wheel-rim{k}", p0, p1, 0.04, OAK, 6)
            rim["max_edge"] = 99
            rim["bevel"] = False
            add(rim)
        for k in range(4):
            a = math.pi * k / 4
            spoke = log(f"wheel-spoke{k}", (wx - wr * math.cos(a), wy - wr * math.sin(a), wz),
                        (wx + wr * math.cos(a), wy + wr * math.sin(a), wz), 0.025, OAK, 6)
            spoke["max_edge"] = 99
            add(spoke)
        disc("wheel-hub", (wx, wy, wz), 0.1, 0.3, OAK, objects, axis="z", segments=8)
        crank = log("wheel-crank", (wx + 0.25, wy - 0.2, wz + 0.2), (wx + 0.25, wy - 0.2, wz + 0.5), 0.03, IRON, 6)
        add(crank)
    else:
        disc("wheel", (wx, wy, wz), wr, 0.08, OAK, objects, axis="z", segments=10)
    # Lathe: a bed on legs east of the wheel, headstock with the pulley, a dish on the mandrel.
    lx0, lx1, lz = 0.9, 2.1, wz
    for z in (lz - 0.12, lz + 0.12):
        add(box(f"lathe-bed{z:+.2f}", (lx0, 0.85, z - 0.05), (lx1, 0.95, z + 0.05), OAK))
        for x in (lx0 + 0.08, lx1 - 0.08):
            add(box(f"lathe-leg{x:+.1f}{z:+.2f}", (x - 0.05, 0, z - 0.05), (x + 0.05, 0.85, z + 0.05), OAK))
    add(box("lathe-head", (lx0 + 0.1, 0.95, lz - 0.15), (lx0 + 0.35, 1.3, lz + 0.15), OAK))
    disc("lathe-pulley", (lx0 + 0.22, wy, lz), 0.1, 0.12, OAK, objects, axis="z", segments=10)
    if high:
        for dy in (-0.1, 0.1):
            # The drive band runs from the wheel's rim to the pulley.
            band = log(f"lathe-band{dy:+.1f}", (wx + 0.1, wy + dy * 8.3, wz), (lx0 + 0.22, wy + dy, lz), 0.008, LEATHER, 4)
            band["max_edge"] = 99
            add(band)
        disc("lathe-dish", (lx0 + 0.5, 1.12, lz), 0.17, 0.02, PEWTER, objects, axis="z", segments=12)
        add(box("lathe-rest", (lx0 + 0.6, 0.95, lz - 0.2), (lx0 + 0.7, 1.08, lz + 0.2), IRON))

    # Finishing shop (closed): hammering block and a shelf of finished ware, seen through the windows.
    if high:
        add(box("booge-block", (-4.2, 0, -4.3), (-3.8, 0.6, -3.9), OAK))
        add(box("finish-shelf", (-6.0, 1.5, RZ0 + 0.55), (-1.6, 1.55, RZ0 + 0.85), BOARD))
        for i in range(8):
            disc(f"finished-dish{i}", (-5.7 + i * 0.5, 1.72, RZ0 + 0.7), 0.16, 0.02, PEWTER, objects, axis="z", segments=10)


def yard(objects, high, rng):
    add = objects.append
    add(box("cobbles", (GATE[0], GROUND - 0.02, RZ1), (PX - 0.15, GROUND + 0.015, PZ), COBBLE))
    # Front: the gateway beside the house, its leaves swung back, then a boarded fence to the plot's east edge.
    for x in GATE:
        post = box(f"gate-post{x:+.1f}", (x - 0.1 if x > 1 else x - 0.1, 0, PZ - 0.2), (x + 0.1, 2.45, PZ), OAK)
        add(post)
    add(box("gate-head", (GATE[0] - 0.1, 2.45, PZ - 0.2), (GATE[1] + 0.1, 2.62, PZ), OAK))
    add(slab("gate-hood", [(GATE[0] - 0.2, 2.9, PZ - 0.6), (GATE[1] + 0.2, 2.9, PZ - 0.6), (GATE[1] + 0.2, 2.62, PZ - 0.05),
                           (GATE[0] - 0.2, 2.62, PZ - 0.05)], 0.06, TILE, up=True))
    for x, s in ((GATE[0] + 0.12, 1), (GATE[1] - 0.12, -1)):
        add(box(f"gate-leaf{s}", (min(x, x + s * 0.06), 0.08, PZ - 1.35), (max(x, x + s * 0.06), 2.0, PZ - 0.22), BOARD))
    fence_h = 1.9
    add(box("fence-front", (GATE[1] + 0.1, 0, PZ - 0.1), (PX, fence_h, PZ), BOARD))
    add(box("fence-east", (PX - 0.1, 0, RZ1), (PX, fence_h, PZ - 0.1), BOARD))
    add(box("fence-west", (-PX, 0, RZ1), (-PX + 0.1, fence_h, HZB), BOARD))
    if high:
        for x0, x1, z0, z1, axis in ((GATE[1] + 0.1, PX, PZ - 0.14, PZ - 0.1, "x"), (PX - 0.14, PX - 0.1, RZ1, PZ - 0.1, "z"),
                                     (-PX + 0.1, -PX + 0.14, RZ1, HZB, "z")):
            n = int(((x1 - x0) if axis == "x" else (z1 - z0)) / 1.8)
            for k in range(n + 1):
                t = k / max(n, 1)
                if axis == "x":
                    x = x0 + 0.1 + (x1 - x0 - 0.2) * t
                    add(box(f"fence-post{x:+.1f}", (x - 0.06, 0, z0 - 0.08), (x + 0.06, fence_h + 0.1, z0), OAK))
                else:
                    z = z0 + 0.1 + (z1 - z0 - 0.2) * t
                    xa = x0 - 0.08 if x0 > 0 else x1
                    add(box(f"fence-post{x0:+.0f}{z:+.1f}", (xa, 0, z - 0.06), (xa + 0.08, fence_h + 0.1, z + 0.06), OAK))
    # Yard: a water tub for quenching, charcoal under a lean-to against the east fence, a fuel heap.
    tub = cylinder("water-tub", (3.4, GROUND, -1.6), 0.4, 0.55, BOARD, segments=12 if high else 8)
    tub["max_edge"] = 99
    add(tub)
    disc("tub-water", (3.4, GROUND + 0.5, -1.6), 0.36, 0.03, WATER, objects, segments=12 if high else 8)
    lz0, lz1 = -1.8, 1.4
    for z in (lz0 + 0.1, lz1 - 0.1):
        post = cylinder(f"lean-post{z:+.1f}", (5.6, GROUND, z), 0.08, 1.95, OAK, segments=8)
        post["max_edge"] = 99
        add(post)
    add(box("lean-plate", (5.5, 1.95, lz0), (5.7, 2.1, lz1), OAK))
    add(slab("lean-roof", [(PX - 0.1, 2.5, lz0 - 0.15), (PX - 0.1, 2.5, lz1 + 0.15), (5.35, 2.05, lz1 + 0.15),
                           (5.35, 2.05, lz0 - 0.15)], 0.06, BOARD, up=True))
    add(dome("charcoal", (6.3, GROUND, -0.2), 0.6, 1.2, 0.7, CHARCOAL, segments=12 if high else 8, rings=4 if high else 2))
    if high:
        for i, z in enumerate((-1.3, 0.9)):
            sack = cylinder(f"charcoal-sack{i}", (5.9, GROUND, z), 0.22, 0.6, {"rgb": (0.55, 0.48, 0.36), "vary": 0.1,
                                                                                "grime": 0.2}, segments=8)
            add(sack)
        # A handcart for tin pigs and fuel, parked by the gateway.
        add(box("cart-bed", (3.2, 0.55, 3.0), (4.1, 0.65, 4.6), BOARD))
        for z in (3.0, 4.6):
            add(box(f"cart-side{z:+.1f}", (3.2, 0.65, z - 0.04), (4.1, 0.85, z + 0.04), BOARD))
        for x in (3.15, 4.15):
            wheel = log(f"cart-wheel{x:+.1f}", (x - 0.03, 0.42, 3.6), (x + 0.03, 0.42, 3.6), 0.42, DARK_OAK, 12)
            wheel["max_edge"] = 99
            add(wheel)
        add(log("cart-handle", (3.65, 0.6, 4.6), (3.65, 0.75, 5.4), 0.04, OAK, 6))
        for i in range(3):
            add(box(f"tin-pig{i}", (3.35 + i * 0.25, 0.65, 3.3), (3.55 + i * 0.25, 0.8, 4.0), PEWTER))


def build(level="high"):
    high = level == "high"
    rng = random.Random(SEED)
    objects = []
    ground = box("plot", (-PX, 0, -PZ), (PX, GROUND, PZ), EARTH)
    ground["bevel"] = False
    objects.append(ground)
    ridge = house(objects, high)
    workhouse(objects, high, rng)
    yard(objects, high, rng)
    for obj in objects:
        if obj.name.startswith(("fence", "range-back", "plot", "cobbles")):
            obj["max_edge"] = 2.0 if high else 99
    finish(objects, max_edge=1.2 if high else 4.0, bevel_width=0.02 if high else 0.0)
    soot = [(mv(5.5, R_RIDGE + 1.0, RZ0 + 0.85), 1.2, 0.8), (mv(5.5, 1.2, RZ0 + 1.1), 1.4, 0.6),
            (mv(-5.8, ridge + 0.9, HZB + 0.4), 0.9, 0.6)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/metalwares.py"}
    return objects, soot, meta
