"""Tallow chandler's burgage (MV family `medieval.trade-workshop.dedicated-chandlery`), the late medieval form.

Designed from the record, not from any other MV model:
- Tallow chandlers made the household candle from rendered beef and mutton fat; wax candles were a separate trade
  for churches and great houses (Tallow Chandlers' Company, livery 1462; Wax Chandlers' ordinance of 1358). The
  London company also searched soap, oils, vinegar and sauces, which the chandler sold from the same shop.
- Rendering stank, so chandlers were pressed to work outside the walls and away from dwellings. Outside Bishopsgate
  the Hert's Horn was a roadside property with a shop, a "melting house" and a "soap house" (The Margins of Late
  Medieval London 1430-1540, ch. 1). Hence: the shop-house on the street, the melting house in stone at the back.
- Fat was cut up and melted in a copper over a furnace, skimmed, strained through a cloth or hair sieve into tubs,
  and cast into cakes when cooled; the greaves were left behind. Candles were dipped: cotton or rush wicks were
  looped over broaches (thin rods), dipped in a trough of warm tallow and laid across a frame to set, and dipped
  again until thick enough. They were sold by the pound, tied in bunches by their wicks.
- Soft soap was boiled from tallow or oil and lye; the lye was run off wood ash leached through a barrel on a stand.
- The shop opened to the street through an unglazed window whose lower shutter came down as a stall-board and whose
  upper one was propped up as a hood; the house was timber framed and jettied.

The model keeps CE's contract (opusTradeProfiles.ts `OPUS_TOWN_TRADES.chandlery`): the 12 x 10 m plot filled exactly,
the shop door at x = -0.7 (1.0 m clear) on the street edge (+Z, z = 5), height under 10.9 m.
"""

import math
import random

import props
from frame import framed_wall
from kit import box, cut, cylinder, dome, finish, log, mv, prism, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-chandlery"
SEED = 59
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
COPPER = {"rgb": (0.55, 0.32, 0.2), "vary": 0.08, "grime": 0.0, "ao": 0.6}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
EMBER = {"rgb": (1.0, 0.5, 0.15), "vary": 0.1, "grime": 0.0, "ao": 0.0}
TALLOW = {"rgb": (0.86, 0.8, 0.6), "vary": 0.05, "grime": 0.0, "ao": 0.5}
MOLTEN = {"rgb": (0.74, 0.62, 0.36), "vary": 0.03, "grime": 0.0, "ao": 0.3}
SUET = {"rgb": (0.88, 0.78, 0.66), "vary": 0.12, "grime": 0.0, "freq": 9.0}
SOAP = {"rgb": (0.62, 0.55, 0.38), "vary": 0.06, "grime": 0.0, "ao": 0.5}
WICK = {"rgb": (0.86, 0.84, 0.76), "vary": 0.04, "grime": 0.0}
LINEN = {"rgb": (0.8, 0.77, 0.68), "vary": 0.05, "grime": 0.0}
ASH = {"rgb": (0.5, 0.49, 0.47), "vary": 0.15, "grime": 0.0, "freq": 12.0}
BRASS = {"rgb": (0.72, 0.56, 0.26), "vary": 0.08, "grime": 0.0, "ao": 0.6}

PX, PZ = 6.0, 5.0  # the plot is x -6..6, z -5..5
GROUND = 0.04
# Gable-fronted shop-house on the street: ground floor z 0.4..4.5, the upper storey jettied to 4.95; ridge along z.
HX0, HX1 = -5.7, 0.4
HZB, HZF, HZJ = 0.4, 4.5, 4.95
SILL, JOIST, UPPER, EAVE = 0.3, 2.75, 2.9, 5.2
XR = (HX0 + HX1) / 2
RISE = (HX1 - HX0) / 2 * math.tan(math.radians(52))
RIDGE_Y = EAVE + RISE
DOOR = (-1.25, -0.15)  # the entrance x = -0.7, 1.0 m clear between the door posts
SHOP = (-5.2, -2.1, 0.8, 2.15)
# Melting house at the back, east: stone, z -4.95..-1.5, ridge along x.
RX0, RX1, RZ0, RZ1, R_EAVE = 0.9, 5.95, -4.95, -1.5, 2.6
R_RIDGE = R_EAVE + (RZ1 - RZ0) / 2 * math.tan(math.radians(42))
# Dipping shed at the back, west: a lean-to on the back fence, open to the yard.
DX0, DX1, DZ0, DZ1 = -5.95, 0.3, -4.95, -2.1
GATE = (1.7, 3.9)


def wall_pieces(name, axis, u0, u1, w0, w1, y0, y1, openings, paint, objects):
    """A solid wall along `axis` from u0 to u1, w0..w1 thick, with openings (a, b, ya, yb) left open."""
    cuts = sorted({u0, u1, *[c for o in openings for c in o[:2]]})
    for a, b in zip(cuts, cuts[1:]):
        inside = [o for o in openings if o[0] <= a and b <= o[1]]
        spans = [(y0, y1)] if not inside else [(y0, inside[0][2]), (inside[0][3], y1)]
        for ya, yb in spans:
            if yb - ya > 0.01:
                lo, hi = ((a, ya, w0), (b, yb, w1)) if axis == "x" else ((w0, ya, a), (w1, yb, b))
                objects.append(box(f"{name}{a:+.2f}{ya:.1f}", lo, hi, paint))


def candle(name, x, y_top, z, length, radius, objects, high, wick=True):
    """A dipped candle hanging from y_top: thicker at the foot where the drips gather, its wick above."""
    c = cylinder(name, (x, y_top - length, z), radius, length, TALLOW, segments=6 if high else 4)
    c["max_edge"] = 99
    c["bevel"] = False
    objects.append(c)
    if high and wick:
        w = box(f"{name}-wick", (x - 0.003, y_top, z - 0.003), (x + 0.003, y_top + 0.03, z + 0.003), WICK)
        w["max_edge"] = 99
        w["bevel"] = False
        objects.append(w)


def bunch(name, x, y_top, z, objects, high, n=6, length=0.26):
    """A bunch of candles tied by their wicks, sold by the pound, hanging from a rod."""
    tie = box(f"{name}-tie", (x - 0.03, y_top - 0.02, z - 0.03), (x + 0.03, y_top + 0.05, z + 0.03), WICK)
    tie["max_edge"] = 99
    tie["bevel"] = False
    objects.append(tie)
    for k in range(n if high else 2):
        a = 2 * math.pi * k / n
        candle(f"{name}-{k}", x + 0.035 * math.cos(a), y_top - 0.02, z + 0.035 * math.sin(a),
               length - 0.02 * (k % 2), 0.011 if high else 0.03, objects, high, wick=False)


def gabled_roof_z(name, x0, x1, z0, z1, eave, ridge, over, verge_b, verge_f, objects):
    """A pitched roof with its ridge along z over x0..x1."""
    xr = (x0 + x1) / 2
    s = (ridge - eave) / (xr - x0)
    for side, x in ((-1, x0), (1, x1)):
        objects.append(slab(f"{name}-roof{side}", [(xr, ridge, z0 - verge_b), (xr, ridge, z1 + verge_f),
                                                  (x + side * over, eave - s * over, z1 + verge_f),
                                                  (x + side * over, eave - s * over, z0 - verge_b)], 0.12, TILE, up=True))
    objects.append(box(f"{name}-ridge", (xr - 0.14, ridge + 0.06, z0 - verge_b), (xr + 0.14, ridge + 0.24, z1 + verge_f),
                       RIDGE))


def house(objects, high):
    add = objects.append
    add(box("house-plinth", (HX0, 0, HZB), (HX1, SILL, HZF), PLINTH))
    add(box("shop-floor", (HX0 + 0.15, SILL, HZB + 0.15), (HX1 - 0.15, SILL + 0.02, HZF - 0.15), BOARD))
    a, b, ya, yb = SHOP
    shop_open = (a, b, ya, yb, True)
    door_open = (DOOR[0], DOOR[1], SILL, 2.4, True)
    framed_wall("front-ground", "x", HX0, HX1, HZF, 1, SILL, JOIST, [shop_open, door_open], objects, high)
    framed_wall("back-ground", "x", HX0, HX1, HZB, -1, SILL, JOIST, [(-1.25, -0.25, SILL, 2.3, True),
                                                                   (-4.4, -3.4, 1.2, 2.1, True)], objects, high)
    framed_wall("end-ground-1", "z", HZB, HZF, HX0, -1, SILL, JOIST, [], objects, high)
    framed_wall("end-ground1", "z", HZB, HZF, HX1, 1, SILL, JOIST, [(2.2, 3.2, 1.2, 2.1, True)], objects, high)
    # Jetty: joist ends under the overhang of the gable front, the bressumer on them.
    add(box("jetty-floor", (HX0, JOIST, HZB), (HX1, UPPER, HZJ), DARK_OAK))
    if high:
        x = HX0 + 0.2
        while x < HX1 - 0.1:
            add(box(f"joist{x:+.1f}", (x - 0.07, JOIST - 0.14, HZF), (x + 0.07, JOIST, HZJ - 0.02), OAK))
            x += 0.42
    add(box("bressumer", (HX0, UPPER - 0.2, HZJ - 0.12), (HX1, UPPER + 0.06, HZJ + 0.02), OAK))
    windows = [(-4.7, -3.5, 3.7, 4.6), (-2.0, -0.8, 3.7, 4.6)]
    framed_wall("front-upper", "x", HX0, HX1, HZJ, 1, UPPER, EAVE, windows, objects, high)
    framed_wall("back-upper", "x", HX0, HX1, HZB, -1, UPPER, EAVE, [(-2.0, -1.0, 3.8, 4.6)], objects, high)
    framed_wall("end-upper-1", "z", HZB, HZJ, HX0, -1, UPPER, EAVE, [(2.0, 3.0, 3.8, 4.6)], objects, high)
    framed_wall("end-upper1", "z", HZB, HZJ, HX1, 1, UPPER, EAVE, [], objects, high)
    if high:
        for i, (wa, wb, wya, wyb) in enumerate(windows):
            n = int((wb - wa) / 0.2)
            for k in range(1, n):
                u = wa + (wb - wa) * k / n
                add(box(f"mullion{i}-{k}", (u - 0.035, wya, HZJ - 0.2), (u + 0.035, wyb, HZJ - 0.12), OAK))
    # Gables: the street gable plastered between a tie, a collar and a king post, set a little proud.
    for z, out in ((HZJ, 1), (HZB, -1)):
        z0, z1 = sorted((z, z - out * 0.16))
        add(prism(f"gable{out}", [(HX0, EAVE), (HX1, EAVE), (XR, RIDGE_Y)], z0, z1, PLASTER))
        g0, g1 = sorted((z - out * 0.08, z + out * 0.03))
        add(box(f"gable-tie{out}", (HX0, EAVE - 0.05, g0), (HX1, EAVE + 0.15, g1), OAK))
        cy = EAVE + RISE * 0.5
        half = (XR - HX0) * 0.5
        add(box(f"gable-collar{out}", (XR - half, cy - 0.08, g0), (XR + half, cy + 0.08, g1), OAK))
        add(box(f"gable-post{out}", (XR - 0.08, EAVE + 0.15, g0), (XR + 0.08, RIDGE_Y - 0.1, g1), OAK))
        if high and out > 0:
            for s in (-1, 1):
                add(box(f"gable-strut{out}{s}", (XR + s * half * 0.5 - 0.06, EAVE + 0.15, g0),
                        (XR + s * half * 0.5 + 0.06, cy - 0.08, g1), OAK))
    gabled_roof_z("house", HX0, HX1, HZB, HZJ, EAVE, RIDGE_Y, 0.15, 0.25, 0.05, objects)
    # The hall's chimney on the back wall, rising at the ridge.
    cx0, cx1, cz0, cz1 = XR - 0.4, XR + 0.4, HZB + 0.05, HZB + 0.75
    top = RIDGE_Y + 0.8
    stack = box("house-chimney", (cx0, 0, cz0), (cx1, top, cz1), BRICK)
    cap = box("house-chimney-cap", (cx0 - 0.06, top, cz0 - 0.06), (cx1 + 0.06, top + 0.12, cz1 + 0.06), BRICK)
    for obj in (stack, cap):
        cut(obj, (cx0 + 0.2, RIDGE_Y, cz0 + 0.2), (cx1 - 0.2, top + 0.5, cz1 - 0.2))
        add(obj)
    add(box("hall-hearth", (cx0 - 0.3, SILL, cz1), (cx1 + 0.3, SILL + 0.08, cz1 + 0.6), PLINTH))

    # Shop front: the lower shutter let down on brackets as the stall-board, the upper one propped as a hood.
    add(box("stall-board", (a, ya - 0.06, HZF), (b, ya, HZF + 0.45), BOARD))
    for x in (a + 0.25, b - 0.25):
        add(box(f"stall-bracket{x:+.1f}", (x - 0.05, ya - 0.45, HZF), (x + 0.05, ya - 0.06, HZF + 0.12), OAK))
    add(slab("shop-hood", [(a, yb + 0.02, HZF), (b, yb + 0.02, HZF), (b, yb - 0.1, HZF + 0.42), (a, yb - 0.1, HZF + 0.42)],
             0.04, BOARD, up=True))
    if high:
        for x in (a + 0.3, b - 0.3):
            add(log(f"hood-prop{x:+.1f}", (x, ya, HZF + 0.4), (x, yb - 0.12, HZF + 0.38), 0.02, OAK, 6))
    # The door swung back inside against the east wall of the shop; the step is the threshold.
    add(box("door-leaf", (DOOR[1] + 0.02, SILL, HZF - 1.05), (DOOR[1] + 0.08, 2.35, HZF - 0.18), DARK_OAK))
    add(box("door-step", (DOOR[0] - 0.1, 0, HZF), (DOOR[1] + 0.1, SILL, HZF + 0.3), PLINTH))
    # Wares: candle bunches on a rod in the window, soap in small casks and cakes, a balance; a shelf behind.
    rod_y = yb - 0.15
    add(log("candle-rod", (a + 0.1, rod_y, HZF - 0.2), (b - 0.1, rod_y, HZF - 0.2), 0.02, OAK, 6))
    for i in range(8 if high else 4):
        x = a + 0.35 + i * (b - a - 0.7) / ((8 if high else 4) - 1)
        bunch(f"window-bunch{i}", x, rod_y - 0.02, HZF - 0.2, objects, high)
    if high:
        for i in range(6):
            add(box(f"soap-cake{i}", (a + 0.25 + i * 0.27, ya, HZF + 0.12 + (i % 2) * 0.12),
                    (a + 0.45 + i * 0.27, ya + 0.07, HZF + 0.24 + (i % 2) * 0.12), SOAP))
        objects.extend(props.cask("soap-firkin", (b - 0.75, ya, HZF + 0.22), "firkin", high))
        # Brass balance for selling by the pound.
        bx = b - 0.25
        add(cylinder("balance-foot", (bx, ya, HZF + 0.25), 0.05, 0.02, BRASS, segments=8))
        add(log("balance-post", (bx, ya + 0.02, HZF + 0.25), (bx, ya + 0.4, HZF + 0.25), 0.012, BRASS, 6))
        add(log("balance-beam", (bx - 0.18, ya + 0.4, HZF + 0.25), (bx + 0.18, ya + 0.4, HZF + 0.25), 0.008, BRASS, 6))
        for s in (-1, 1):
            add(cylinder(f"balance-pan{s}", (bx + s * 0.17, ya + 0.17, HZF + 0.25), 0.07, 0.015, BRASS, segments=10))
            for dz in (-0.04, 0.04):
                add(log(f"balance-cord{s}{dz:+.2f}", (bx + s * 0.17, ya + 0.4, HZF + 0.25),
                        (bx + s * 0.17, ya + 0.185, HZF + 0.25 + dz), 0.003, WICK, 4))
        # Shelf on the back wall with boxed candles, and the counter-bench.
        add(box("ware-shelf", (-5.3, 1.55, HZB + 0.18), (-2.0, 1.6, HZB + 0.48), BOARD))
        for i in range(7):
            add(box(f"candle-box{i}", (-5.2 + i * 0.46, 1.6, HZB + 0.22), (-4.85 + i * 0.46, 1.82, HZB + 0.44), BOARD))
        add(box("counter-top", (-5.0, 0.85, HZF - 1.1), (-2.4, 0.92, HZF - 0.7), OAK))
        for x in (-4.9, -2.5):
            add(box(f"counter-leg{x:+.1f}", (x - 0.05, SILL, HZF - 1.05), (x + 0.05, 0.85, HZF - 0.75), OAK))
        # Earthen jars of lamp oil and vinegar on the floor by the shelf.
        for i in range(3):
            jar = cylinder(f"oil-jar{i}", (-5.2 + i * 0.36, SILL, HZB + 0.85), 0.13, 0.42, {"rgb": (0.56, 0.4, 0.27),
                           "vary": 0.08, "grime": 0.0}, segments=10)
            jar["max_edge"] = 99
            add(jar)
    else:
        add(box("wares", (a + 0.2, ya, HZF + 0.12), (b - 0.2, ya + 0.12, HZF + 0.36), SOAP))
        add(box("counter", (-5.0, SILL, HZF - 1.1), (-2.4, 0.92, HZF - 0.7), OAK))
    # Sign: a candle on a bracket from the corner post.
    add(log("sign-arm", (HX1, 2.55, HZF + 0.05), (HX1 + 0.55, 2.55, HZF + 0.05), 0.03, IRON, 6))
    candle("sign-candle", HX1 + 0.45, 2.53, HZF + 0.05, 0.4, 0.05, objects, high, wick=False)


def melting_house(objects, high):
    add = objects.append
    t = 0.45
    zr = (RZ0 + RZ1) / 2
    add(box("melt-floor", (RX0 + t, 0, RZ0 + t), (RX1 - t, GROUND + 0.03, RZ1 - t), PLINTH))
    add(box("melt-back", (RX0, 0, RZ0), (RX1, R_EAVE, RZ0 + t), STONE))
    door, window = (1.55, 2.75, 0, 2.1), (3.5, 4.5, 1.0, 1.85)
    wall_pieces("melt-front", "x", RX0, RX1, RZ1 - t, RZ1, 0, R_EAVE, [door, window], STONE, objects)
    for x0, x1, out in ((RX0, RX0 + t, -1), (RX1 - t, RX1, 1)):
        openings = [(-3.7, -2.7, 1.0, 1.85)] if out > 0 else []
        wall_pieces(f"melt-end{out}", "z", RZ0 + t, RZ1 - t, x0, x1, 0, R_EAVE, openings, STONE, objects)
        add(prism_z(f"melt-gable{out}", [(RZ0, R_EAVE), (RZ1, R_EAVE), (zr, R_RIDGE)], x0, x1, STONE))
    for o, axis in ((door, "x"), (window, "x")):
        add(box(f"melt-lintel{o[0]:+.1f}", (o[0] - 0.15, o[3], RZ1 - t - 0.01), (o[1] + 0.15, o[3] + 0.18, RZ1 + 0.01),
                PLINTH))
    if high:
        add(box("melt-door-leaf", (door[0] - 0.02, 0.05, RZ1 + 0.01), (door[0] + 0.04, 2.05, RZ1 + 1.1), DARK_OAK))
    # Roof, ridge along x.
    s = (R_RIDGE - R_EAVE) / (zr - RZ0)
    over = 0.25
    for side, z in ((-1, RZ0), (1, RZ1)):
        zo = z + (over if side > 0 else 0.05)
        add(slab(f"melt-roof{side}", [(RX0 - 0.04, R_RIDGE, zr), (RX1 + 0.04, R_RIDGE, zr),
                                       (RX1 + 0.04, R_EAVE - s * abs(zo - z), zo), (RX0 - 0.04, R_EAVE - s * abs(zo - z), zo)],
                 0.12, TILE, up=True))
    add(box("melt-ridge", (RX0 - 0.04, R_RIDGE + 0.06, zr - 0.14), (RX1 + 0.04, R_RIDGE + 0.24, zr + 0.14), RIDGE))

    # Furnace with the tallow copper against the back wall at the east end, its flue through the roof.
    fx0, fx1, fz0, fz1 = 3.9, 5.4, RZ0 + t, RZ0 + t + 1.4
    furnace = box("furnace", (fx0, 0, fz0), (fx1, 0.85, fz1), BRICK)
    add(furnace)
    add(box("furnace-mouth", (4.4, 0.15, fz1), (4.9, 0.5, fz1 + 0.02), {"rgb": (0.08, 0.06, 0.05), "vary": 0.0,
                                                                       "grime": 0.0, "ao": 0.0}))
    add(box("furnace-embers", (4.45, 0.16, fz1 - 0.1), (4.85, 0.24, fz1 + 0.025), EMBER))
    cx, cz = (fx0 + fx1) / 2, (fz0 + fz1) / 2 + 0.1
    seg = 14 if high else 7
    copper = cylinder("copper", (cx, 0.85, cz), 0.5, 0.42, COPPER, segments=seg)
    cut(copper, (cx - 0.46, 1.0, cz - 0.46), (cx + 0.46, 1.4, cz + 0.46))
    copper["max_edge"] = 99
    add(copper)
    molten = cylinder("molten-tallow", (cx, 1.0, cz), 0.47, 0.2, MOLTEN, segments=seg)
    molten["max_edge"] = 99
    add(molten)
    sx0, sx1 = cx - 0.35, cx + 0.35
    stack = box("melt-stack", (sx0, 0.85, fz0), (sx1, R_RIDGE + 1.0, fz0 + 0.6), BRICK)
    cut(stack, (sx0 + 0.18, R_RIDGE - 0.4, fz0 + 0.17), (sx1 - 0.18, R_RIDGE + 1.3, fz0 + 0.43))
    add(stack)
    add(box("furnace-hood", (fx0 + 0.05, 1.75, fz0), (fx1 - 0.05, 1.95, fz0 + 0.9), BRICK))
    # Straining: a hair sieve on two bars over a tub; tubs of cooling tallow; cakes on a board; suet waiting.
    objects.extend(props.vessel("strain-tub", (2.9, GROUND, RZ0 + 1.1), 0.36, 0.42, 0.55, high, water=False))
    add(cylinder("strain-tub-tallow", (2.9, 0.4, RZ0 + 1.1), 0.39, 0.06, TALLOW, segments=seg))
    for dz in (-0.18, 0.18):
        add(box(f"sieve-bar{dz:+.2f}", (2.4, 0.56, RZ0 + 1.1 + dz - 0.03), (3.4, 0.6, RZ0 + 1.1 + dz + 0.03), OAK))
    sieve = cylinder("hair-sieve", (2.9, 0.6, RZ0 + 1.1), 0.26, 0.1, BOARD, segments=seg)
    cut(sieve, (2.68, 0.63, RZ0 + 0.88), (3.12, 0.8, RZ0 + 1.32))
    sieve["max_edge"] = 99
    add(sieve)
    add(box("tallow-board", (RX0 + t + 0.05, 0.75, RZ0 + t + 0.05), (RX0 + t + 0.95, 0.8, RZ0 + t + 1.55), BOARD))
    for z in (RZ0 + t + 0.15, RZ0 + t + 1.45):
        add(box(f"tallow-board-leg{z:+.1f}", (RX0 + t + 0.1, 0, z - 0.05), (RX0 + t + 0.9, 0.75, z + 0.05), OAK))
    if high:
        for i in range(6):
            c = cylinder(f"tallow-cake{i}", (RX0 + t + 0.28 + (i % 2) * 0.42, 0.8 + (i // 2 % 2) * 0.0,
                                             RZ0 + t + 0.35 + (i // 2) * 0.45), 0.18, 0.12, TALLOW, segments=10)
            c["max_edge"] = 99
            add(c)
        for i, (x, z) in enumerate(((2.15, RZ1 - t - 0.5), (3.4, RZ1 - t - 0.45))):
            objects.extend(props.vessel(f"cooling-tub{i}", (x, GROUND, z), 0.3, 0.36, 0.42, high, water=False))
            add(cylinder(f"cooling-tallow{i}", (x, 0.32, z), 0.33, 0.04, TALLOW, segments=seg))
        objects.extend(props.vessel("suet-tub", (5.2, GROUND, RZ1 - t - 0.5), 0.34, 0.4, 0.5, high, water=False))
        for i in range(5):
            add(box(f"suet{i}", (5.0 + (i % 3) * 0.12, 0.42 + (i // 3) * 0.06, RZ1 - t - 0.6 + (i % 2) * 0.12),
                    (5.14 + (i % 3) * 0.12, 0.54 + (i // 3) * 0.06, RZ1 - t - 0.48 + (i % 2) * 0.12), SUET))
        add(log("skimmer", (cx + 0.35, 1.05, cz), (cx + 0.75, 1.75, cz + 0.2), 0.02, IRON, 6))
        add(cylinder("skimmer-bowl", (cx + 0.3, 1.02, cz - 0.02), 0.09, 0.03, IRON, segments=8))
    else:
        add(box("tallow-cakes", (RX0 + t + 0.1, 0.8, RZ0 + t + 0.15), (RX0 + t + 0.9, 0.92, RZ0 + t + 1.45), TALLOW))


def dipping_shed(objects, high):
    """The dipping room: a lean-to on the back fence, open to the yard, with the warm trough and two setting frames."""
    add = objects.append
    back_y, front_y = 3.1, 2.35
    add(box("dip-back", (DX0, 0, DZ0), (DX1, back_y, DZ0 + 0.1), BOARD))
    add(box("dip-end", (DX0, 0, DZ0 + 0.1), (DX0 + 0.1, front_y, DZ1), BOARD))
    add(prism_z("dip-end-top", [(DZ0 + 0.1, front_y), (DZ1, front_y), (DZ0 + 0.1, back_y)], DX0, DX0 + 0.1, BOARD))
    for x in (DX0 + 0.15, -2.9, DX1 - 0.1):
        post = cylinder(f"dip-post{x:+.1f}", (x, GROUND, DZ1 - 0.1), 0.09, front_y - GROUND, OAK, segments=8)
        post["max_edge"] = 99
        add(post)
    add(box("dip-plate", (DX0, front_y - 0.15, DZ1 - 0.2), (DX1, front_y, DZ1), OAK))
    add(slab("dip-roof", [(DX0, back_y, DZ0), (DX1 + 0.05, back_y, DZ0), (DX1 + 0.05, front_y - 0.1, DZ1 + 0.3),
                          (DX0, front_y - 0.1, DZ1 + 0.3)], 0.08, TILE, up=True))
    add(box("dip-floor", (DX0 + 0.1, 0, DZ0 + 0.1), (DX1, GROUND + 0.02, DZ1), EARTH))
    # The trough of warm tallow on a low brick stove in the middle, a little fire under it.
    tx0, tx1, tz0, tz1 = -3.35, -2.3, -4.35, -3.25
    add(box("dip-stove", (tx0, 0, tz0), (tx1, 0.45, tz1), BRICK))
    add(box("dip-stove-mouth", (tx0 + 0.3, 0.06, tz1), (tx1 - 0.3, 0.3, tz1 + 0.02), EMBER))
    trough = box("dip-trough", (tx0 + 0.05, 0.45, tz0 + 0.1), (tx1 - 0.05, 0.85, tz1 - 0.1), COPPER)
    cut(trough, (tx0 + 0.1, 0.55, tz0 + 0.15), (tx1 - 0.1, 0.95, tz1 - 0.15))
    add(trough)
    add(box("dip-trough-tallow", (tx0 + 0.1, 0.55, tz0 + 0.15), (tx1 - 0.1, 0.77, tz1 - 0.15), MOLTEN))
    # A broach being dipped: held over the trough, its candles half drawn.
    if high:
        add(log("dipping-broach", (tx0 - 0.05, 1.15, (tz0 + tz1) / 2), (tx1 + 0.05, 1.15, (tz0 + tz1) / 2), 0.012, OAK, 6))
        for k in range(7):
            candle(f"dipping-candle{k}", tx0 + 0.15 + k * 0.125, 1.14, (tz0 + tz1) / 2, 0.24, 0.009, objects, high)
    # Setting frames: two rails on trestles each side of the trough, broaches laid across them, candles hanging.
    for f, (x0, x1) in enumerate(((-5.6, -3.65), (-2.0, 0.0))):
        za, zb = -4.55, -3.05
        for z in (za, zb):
            add(box(f"frame{f}-rail{z:+.1f}", (x0, 1.45, z - 0.04), (x1, 1.53, z + 0.04), OAK))
            for x in (x0 + 0.08, x1 - 0.08):
                add(box(f"frame{f}-leg{x:+.1f}{z:+.1f}", (x - 0.04, 0, z - 0.04), (x + 0.04, 1.45, z + 0.04), OAK))
        n = 10 if high else 4
        for i in range(n):
            x = x0 + 0.15 + i * (x1 - x0 - 0.3) / (n - 1)
            if high:
                br = log(f"frame{f}-broach{i}", (x, 1.545, za - 0.06), (x, 1.545, zb + 0.06), 0.012, OAK, 6)
                br["max_edge"] = 99
                add(br)
                for k in range(8):
                    z = za + 0.15 + k * (zb - za - 0.3) / 7
                    candle(f"frame{f}-candle{i}-{k}", x, 1.53, z, 0.27 - 0.03 * ((i + f) % 3 == 0), 0.011, objects, high)
            else:
                add(box(f"frame{f}-row{i}", (x - 0.02, 1.2, za + 0.12), (x + 0.02, 1.55, zb - 0.12), TALLOW))
    # The wick bench at the open front: a reel of cotton wick, cut lengths, a knife.
    if high:
        add(box("wick-bench", (-1.9, 0.7, DZ1 - 0.75), (-0.3, 0.76, DZ1 - 0.35), OAK))
        for x in (-1.8, -0.4):
            add(box(f"wick-bench-leg{x:+.1f}", (x - 0.04, 0, DZ1 - 0.72), (x + 0.04, 0.7, DZ1 - 0.38), OAK))
        add(log("wick-reel", (-1.6, 0.86, DZ1 - 0.65), (-1.6, 0.86, DZ1 - 0.45), 0.1, WICK, 10))
        for i in range(6):
            add(box(f"wick-length{i}", (-1.3 + i * 0.12, 0.76, DZ1 - 0.62), (-1.28 + i * 0.12, 0.77, DZ1 - 0.42), WICK))
        add(box("wick-knife", (-0.6, 0.76, DZ1 - 0.6), (-0.4, 0.775, DZ1 - 0.57), IRON))


def yard(objects, high):
    add = objects.append
    add(box("cobbles", (HX1 + 0.05, GROUND - 0.02, RZ1), (PX - 0.15, GROUND + 0.015, PZ), COBBLE))
    add(box("yard-path", (DOOR[0] - 0.1, GROUND - 0.02, DZ1), (DOOR[1] + 0.1, GROUND + 0.015, HZB), COBBLE))
    # Street side: the cart gate east of the house, its leaves swung back, then fence; side and back fences.
    for x in GATE:
        add(box(f"gate-post{x:+.1f}", (x - 0.1, 0, PZ - 0.2), (x + 0.1, 2.35, PZ), OAK))
    add(box("gate-head", (GATE[0] - 0.1, 2.35, PZ - 0.2), (GATE[1] + 0.1, 2.5, PZ), OAK))
    for x, s in ((GATE[0] + 0.12, 1), (GATE[1] - 0.12, -1)):
        add(box(f"gate-leaf{s}", (min(x, x + s * 0.06), 0.08, PZ - 1.25), (max(x, x + s * 0.06), 1.9, PZ - 0.22), BOARD))
    fence_h = 1.9
    add(box("fence-front-a", (HX1 + 0.05, 0, PZ - 0.1), (GATE[0] - 0.1, fence_h, PZ), BOARD))
    add(box("fence-front-b", (GATE[1] + 0.1, 0, PZ - 0.1), (PX, fence_h, PZ), BOARD))
    add(box("fence-east", (PX - 0.1, 0, RZ1), (PX, fence_h, PZ - 0.1), BOARD))
    add(box("fence-west", (-PX, 0, DZ1), (-PX + 0.1, fence_h, HZB), BOARD))
    add(box("fence-back", (DX1, 0, -PZ), (RX0, fence_h, -PZ + 0.1), BOARD))
    if high:
        for x0, x1, z, axis in ((GATE[1] + 0.1, PX, PZ - 0.14, "x"), (HX1 + 0.05, GATE[0] - 0.1, PZ - 0.14, "x")):
            n = max(1, int((x1 - x0) / 1.6))
            for k in range(n + 1):
                x = x0 + 0.1 + (x1 - x0 - 0.2) * k / n
                add(box(f"fence-post{x:+.1f}", (x - 0.06, 0, z - 0.08), (x + 0.06, fence_h + 0.1, z), OAK))
        for z0, z1, x in ((RZ1, PZ - 0.1, PX - 0.14), (DZ1, HZB, -PX + 0.1)):
            n = max(1, int((z1 - z0) / 1.6))
            for k in range(n + 1):
                z = z0 + 0.1 + (z1 - z0 - 0.2) * k / n
                xa = x - 0.08 if x > 0 else x
                add(box(f"fence-post{x:+.0f}{z:+.1f}", (xa, 0, z - 0.06), (xa + 0.08, fence_h + 0.1, z + 0.06), OAK))
    # Lye for soft soap: wood ash leached through a barrel on a stand into a tub, the ash heap beside it.
    lx, lz = 5.15, 1.7
    add(box("lye-stand", (lx - 0.4, 0, lz - 0.4), (lx + 0.4, 0.7, lz + 0.4), OAK))
    objects.extend(props.cask("lye-barrel", (lx, 0.7, lz), "barrel", high))
    objects.extend(props.vessel("lye-tub", (lx - 0.85, GROUND, lz + 0.05), 0.28, 0.34, 0.38, high, water=False))
    add(cylinder("lye", (lx - 0.85, 0.28, lz + 0.05), 0.31, 0.04, {"rgb": (0.32, 0.25, 0.14), "vary": 0.04,
                                                                  "grime": 0.0, "ao": 0.3}, segments=12))
    if high:
        add(log("lye-spout", (lx - 0.25, 0.85, lz), (lx - 0.7, 0.62, lz + 0.05), 0.025, OAK, 6))
    add(dome("ash-heap", (lx + 0.05, GROUND, lz - 1.25), 0.55, 0.45, 0.35, ASH, segments=12 if high else 7,
             rings=4 if high else 2))
    # Tallow come in casks from the butchers, laid on skids by the gate; one stood up and opened.
    for z in (2.6, 3.5):
        add(box(f"skid{z:+.1f}", (4.1, 0, z - 0.06), (5.75, 0.1, z + 0.06), OAK))
    for i, x in enumerate((4.5, 5.2)):
        objects.extend(props.cask(f"tallow-cask{i}", (x, 0.1, 3.05), "barrel", high, lying="z"))
    objects.extend(props.cask("tallow-cask-open", (4.4, GROUND, -0.5), "barrel", high))
    # Firewood for the furnace, held by stakes along the east fence behind the melting house door.
    objects.extend(props.woodpile("firewood", 5.2, 5.85, -1.3, 0.2, 0.95, high, base=GROUND, along="x", seed=7,
                                  stakes=True))
    objects.extend(props.vessel("bucket", (3.1, GROUND, -0.9), 0.13, 0.15, 0.3, high, ears=True))
    if high:
        for i, (x, z) in enumerate(((1.0, -1.0), (1.35, -0.75))):
            objects.extend(props.sack(f"ash-sack{i}", (x, GROUND, z), high, yaw=0.5 * i, height=0.55, girth=0.21))


def build(level="high"):
    high = level == "high"
    random.seed(SEED)
    objects = []
    ground = box("plot", (-PX, 0, -PZ), (PX, GROUND, PZ), EARTH)
    ground["bevel"] = False
    objects.append(ground)
    house(objects, high)
    melting_house(objects, high)
    dipping_shed(objects, high)
    yard(objects, high)
    for obj in objects:
        if obj.name.startswith(("fence", "melt-back", "dip-back", "plot", "cobbles")):
            obj["max_edge"] = 2.0 if high else 99
    finish(objects, max_edge=1.2 if high else 4.0, bevel_width=0.02 if high else 0.0)
    cx = (3.9 + 5.4) / 2
    soot = [(mv(cx, R_RIDGE + 1.0, RZ0 + 0.75), 1.2, 0.8), (mv(cx, 1.6, RZ0 + 0.9), 1.4, 0.6),
            (mv(XR, RIDGE_Y + 0.9, HZB + 0.4), 0.9, 0.6), (mv(-2.8, 0.9, -3.8), 1.0, 0.4)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/chandlery.py"}
    return objects, soot, meta
