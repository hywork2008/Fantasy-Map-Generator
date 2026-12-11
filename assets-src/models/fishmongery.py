"""Fishmonger's shop and yard (MV family `medieval.trade-workshop.dedicated-fishmongery`), the late medieval form.

Designed from the record, not from any other MV model:
- London fishmongers sold from shops and fixed "fishboards" in the fish streets: in 1345 they traded under the
  penthouses of the Stocks Market on fish-days, in 1384 the Old Fishmarket held "two shops with two dwelling places
  built thereupon", in 1422 the fishboards of Old Fish Street were complained of as obstructions, and in 1543 the
  Stocks held 25 boards or stalls for fishmongers (Schofield, "Shop and office in medieval and Tudor London",
  LAMAS 40). Shop fronts were unglazed: a partition to a little above waist height, a lower shutter let down on legs
  or brackets into the street as the stall ("a falling stall of a great plank with four pair hinges", 1572), and an
  upper shutter.
- Market fish was laid on stone: the "Fish Stones" of Poulton-le-Fylde market place are a table of two stone slabs on
  stone slab legs (Historic England list entry 1072404).
- The stock was fresh fish from the coast and the river, live fish kept in tubs, eels in wicker, herring salted and
  packed in barrels, and stockfish (wind-dried cod from the north) that was stored dry and beaten before sale.
- So: a single-storey framed shop on the street with its stall-boards down and a stone fishboard inside, a side
  gateway to the yard, a fish house at the back with an open packing bay (herring barrels, salt bin, a barrel being
  packed), a splitting table, tubs, eel traps and baskets, and a stockfish rack.

The model keeps CE's contract (opusTradeProfiles.ts `OPUS_TOWN_TRADES.fishmongery`): the 14 x 12 m plot filled
exactly, the shop door centred at x = 0 on the street edge (+Z, z = 6) with 1.6 m clear, height under 5.4 m.
"""

import math
import random

import bmesh

import props
from frame import framed_wall
from kit import _link, box, cylinder, finish, log, mv, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-fishmongery"
SEED = 59
LEVELS = ("low", "high")

EARTH = {"rgb": (0.46, 0.41, 0.33), "vary": 0.18, "grime": 0.0, "freq": 6.0}
COBBLE = {"rgb": (0.56, 0.53, 0.47), "vary": 0.2, "grime": 0.0, "freq": 11.0}
PLASTER = {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45, "streak": 0.15, "freq": 3.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
DARK_OAK = {"rgb": (0.27, 0.2, 0.14), "vary": 0.1, "grime": 0.1, "freq": 6.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
WET_BOARD = {"rgb": (0.36, 0.3, 0.23), "vary": 0.1, "streak": 0.25, "grime": 0.2, "freq": 5.0}
PLINTH = {"rgb": (0.6, 0.57, 0.5), "vary": 0.12, "grime": 0.5, "freq": 5.0}
SLATE = {"rgb": (0.5, 0.51, 0.5), "vary": 0.08, "grime": 0.2, "freq": 4.0}
TILE = {"rgb": (0.58, 0.32, 0.23), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.48, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
BRASS = {"rgb": (0.72, 0.56, 0.26), "vary": 0.08, "grime": 0.0, "ao": 0.6}
SALT = {"rgb": (0.92, 0.91, 0.88), "vary": 0.04, "grime": 0.0}
HERRING = {"rgb": (0.68, 0.71, 0.72), "vary": 0.08, "grime": 0.0, "ao": 0.7}
COD = {"rgb": (0.55, 0.53, 0.44), "vary": 0.1, "grime": 0.0, "ao": 0.7}
EEL = {"rgb": (0.2, 0.2, 0.15), "vary": 0.05, "grime": 0.0}
STOCKFISH = {"rgb": (0.78, 0.71, 0.56), "vary": 0.1, "grime": 0.0, "freq": 8.0}
GUTS = {"rgb": (0.5, 0.25, 0.22), "vary": 0.1, "grime": 0.0}

PX, PZ = 7.0, 6.0  # the plot is x -7..7, z -6..6
GROUND = 0.04
# The shop on the street: one storey, ridge along x, its front at z = 5.4.
SX0, SX1, SZB, SZF = -6.95, 4.4, 1.8, 5.4
SILL, EAVE, RIDGE_Y = 0.3, 2.8, 4.95
DOOR = (-0.8, 0.8)  # the entrance, 1.6 m clear, centred at x = 0
WINDOWS = ((-6.2, -1.45, 0.9, 2.3), (1.45, 4.0, 0.9, 2.3))
GATE = (4.6, 6.85)  # the side gateway to the yard
# The fish house across the back of the yard: closed store to the west, open packing bay to the east.
FX0, FX1, FZ0, FZ1 = -6.95, 1.0, -5.95, -2.8
F_EAVE, F_RIDGE = 2.5, 4.15
BAY_X = -2.2


def sharp(obj):
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def fish(name, at, length, yaw, paint, high, tilt=0.0):
    """A whole fish lying on its side: a lens-shaped body, thin top to bottom and broad across, with a forked tail
    spread flat (MV frame, `at` under its middle)."""
    x, y, z = at
    t, b = length * 0.045, length * 0.11  # vertical half-thickness, horizontal half-breadth
    bm = bmesh.new()
    ca, sa = math.cos(yaw), math.sin(yaw)

    def P(u, v, s):  # u along the fish, v up, s across
        return mv(x + u * ca - s * sa, y + t + v + u * tilt, z + u * sa + s * ca)

    if high:
        stations = [(-0.38, 0.6, 0.55), (-0.15, 1.0, 1.0), (0.12, 0.85, 0.85), (0.32, 0.45, 0.4)]
        loops = []
        for f, tv, bs in stations:
            u = f * length
            loops.append([bm.verts.new(P(u, tv * t, 0)), bm.verts.new(P(u, 0, bs * b)), bm.verts.new(P(u, -tv * t, 0)),
                          bm.verts.new(P(u, 0, -bs * b * 0.8))])
        for a, c in zip(loops, loops[1:]):
            for k in range(4):
                j = (k + 1) % 4
                bm.faces.new([a[k], a[j], c[j], c[k]])
        nose = bm.verts.new(P(-0.5 * length, 0, 0))
        first = loops[0]
        for k in range(4):
            bm.faces.new([nose, first[(k + 1) % 4], first[k]])
        last = loops[-1]
        bm.faces.new(list(reversed(last)))
        tip_a = bm.verts.new(P(0.52 * length, 0, b * 0.9))
        tip_b = bm.verts.new(P(0.52 * length, 0, -b * 0.9))
        notch = bm.verts.new(P(0.44 * length, 0, 0))
        root = bm.verts.new(P(0.3 * length, 0, 0))
        bm.faces.new([root, tip_a, notch])
        bm.faces.new([root, notch, tip_b])
    else:
        nose, tail = bm.verts.new(P(-0.5 * length, 0, 0)), bm.verts.new(P(0.5 * length, 0, 0))
        ring = [bm.verts.new(P(-0.05 * length, t, 0)), bm.verts.new(P(-0.05 * length, 0, b)),
                bm.verts.new(P(-0.05 * length, -t, 0)), bm.verts.new(P(-0.05 * length, 0, -b))]
        for k in range(4):
            j = (k + 1) % 4
            bm.faces.new([nose, ring[k], ring[j]])
            bm.faces.new([tail, ring[j], ring[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(name, bm, paint, smooth=True))
    return obj


def stockfish(name, x, y_top, z, length, paint):
    """A split, wind-dried cod hung by its tail over a pole: a flat, pale, tapering board of fish (MV frame)."""
    bm = bmesh.new()
    pts = [(-0.03, 0), (0.03, 0), (0.09, -0.12), (0.11, -0.6 * length), (0.07, -length), (-0.07, -length),
           (-0.11, -0.6 * length), (-0.09, -0.12)]
    front = [bm.verts.new(mv(x + u, y_top + v, z + 0.012)) for u, v in pts]
    back = [bm.verts.new(mv(x + u, y_top + v, z - 0.012)) for u, v in pts]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front[i], back[i], back[j], front[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint))


def eel_trap(name, x, y, z, length, yaw, objects, high):
    """A wicker eel trap lying on its side: a long tapering cylinder with a funnel mouth."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    a = (x - ca * length / 2, y + 0.16, z - sa * length / 2)
    b = (x + ca * length / 2, y + 0.12, z + sa * length / 2)
    objects.append(sharp(log(name, a, b, 0.15, props.WICKER, 10 if high else 6)))
    objects.append(sharp(log(f"{name}-tail", b, (b[0] + ca * 0.25, y + 0.1, b[2] + sa * 0.25), 0.07, props.WICKER, 6 if high else 4)))


def gabled(name, x0, x1, zb, zf, eave, ridge, over_b, over_f, verge, objects):
    zr = (zb + zf) / 2
    s = (ridge - eave) / (zr - zb)
    for side, z, over in ((-1, zb, over_b), (1, zf, over_f)):
        objects.append(slab(f"{name}-roof{side}", [(x0 - verge, ridge, zr), (x1 + verge, ridge, zr),
                                                   (x1 + verge, eave - s * over, z + side * over),
                                                   (x0 - verge, eave - s * over, z + side * over)], 0.1, TILE, up=True))
    objects.append(box(f"{name}-ridge", (x0 - verge, ridge + 0.04, zr - 0.13), (x1 + verge, ridge + 0.2, zr + 0.13), RIDGE))
    for x, out in ((x0, -1), (x1, 1)):
        g0, g1 = sorted((x, x - out * 0.16))
        objects.append(prism_z(f"{name}-gable{out}", [(zb, eave), (zf, eave), (zr, ridge)], g0, g1, PLASTER))
        f0, f1 = sorted((x - out * 0.12, x + out * 0.03))
        objects.append(sharp(box(f"{name}-gable-tie{out}", (f0, eave - 0.05, zb), (f1, eave + 0.13, zf), OAK)))
        objects.append(sharp(box(f"{name}-gable-strut{out}", (f0, eave + 0.13, zr - 0.07), (f1, ridge - 0.12, zr + 0.07), OAK)))
    return zr


def shop(objects, high):
    add = objects.append
    add(sharp(box("shop-plinth", (SX0, 0, SZB), (SX1, SILL, SZF), PLINTH)))
    door = (DOOR[0], DOOR[1], SILL, 2.4, True)  # open doorways: the way runs through the shop to the yard
    # The shop windows stand open over their stalls (no dark recess), so the fishboards inside can be seen.
    framed_wall("shop-front", "x", SX0, SX1, SZF, 1, SILL, EAVE, [*(w + (True,) for w in WINDOWS), door], objects, high)
    framed_wall("shop-back", "x", SX0, SX1, SZB, -1, SILL, EAVE, [(DOOR[0], DOOR[1], SILL, 2.3, True), (-5.0, -4.0, 1.3, 2.1)],
                objects, high)
    framed_wall("shop-west", "z", SZB, SZF, SX0, -1, SILL, EAVE, [], objects, high)
    framed_wall("shop-east", "z", SZB, SZF, SX1, 1, SILL, EAVE, [(3.0, 3.9, 1.3, 2.1)], objects, high)
    gabled("shop", SX0, SX1, SZB, SZF, EAVE, RIDGE_Y, 0.3, 0.3, 0.05, objects)
    # Inside: the floor (stone flags, washed down) and the tie beams.
    add(sharp(box("shop-floor", (SX0 + 0.16, SILL - 0.02, SZB + 0.16), (SX1 - 0.16, SILL, SZF - 0.16), SLATE)))
    for x in (-4.0, 1.6):
        add(sharp(box(f"shop-tie{x:+.1f}", (x - 0.1, EAVE - 0.22, SZB), (x + 0.1, EAVE, SZF), OAK)))
    # Door step and the leaf swung in against the wall.
    add(sharp(box("door-step", (DOOR[0] - 0.1, 0, SZF), (DOOR[1] + 0.1, SILL, SZF + 0.3), PLINTH)))
    add(sharp(box("door-leaf", (DOOR[0] - 0.95, SILL, SZF - 0.26), (DOOR[0] - 0.08, 2.35, SZF - 0.2), DARK_OAK)))
    # Shop fronts: the lower shutter let down on legs as the stall, the upper shutter propped up as a pentice.
    for i, (a, b, ya, yb) in enumerate(WINDOWS):
        add(sharp(box(f"stall{i}", (a, ya - 0.06, SZF + 0.02), (b, ya, SZF + 0.55), WET_BOARD)))
        for x in (a + 0.15, b - 0.15):
            add(sharp(box(f"stall-leg{i}{x:+.1f}", (x - 0.04, GROUND, SZF + 0.44), (x + 0.04, ya - 0.06, SZF + 0.52), OAK)))
        add(slab(f"pentice{i}", [(a, yb + 0.03, SZF + 0.02), (b, yb + 0.03, SZF + 0.02), (b, yb - 0.12, SZF + 0.5),
                                 (a, yb - 0.12, SZF + 0.5)], 0.04, BOARD, up=True))
        # The fishboard inside the window: stone slabs on stone legs, a little tilted toward the buyer.
        add(slab(f"fishboard{i}", [(a + 0.1, ya + 0.02, SZF - 0.75), (b - 0.1, ya + 0.02, SZF - 0.75),
                                   (b - 0.1, ya - 0.04, SZF - 0.16), (a + 0.1, ya - 0.04, SZF - 0.16)], 0.08, SLATE))
        for x in (a + 0.3, (a + b) / 2, b - 0.3):
            add(sharp(box(f"fishboard-leg{i}{x:+.1f}", (x - 0.05, SILL, SZF - 0.62), (x + 0.05, ya - 0.1, SZF - 0.3), SLATE)))
    rng = random.Random(SEED)
    if high:
        # Fresh fish on the stalls and fishboards: herring in rows, cod and the odd large fish, eels in a heap.
        for i, (a, b, ya, yb) in enumerate(WINDOWS):
            x = a + 0.25
            while x < b - 0.25:
                for row, (z, y) in enumerate(((SZF + 0.17, ya), (SZF + 0.36, ya), (SZF - 0.55, ya + 0.0), (SZF - 0.32, ya - 0.02))):
                    big = rng.random() < 0.2 and row >= 2  # the large cod lie inside, the stall's front row stays short
                    paint = COD if big else HERRING
                    add(fish(f"fish{i}-{row}-{x:+.2f}", (x + rng.uniform(-0.03, 0.03), y, z), 0.42 if big else 0.26,
                             math.pi / 2 + rng.uniform(-0.25, 0.25), paint, high))
                x += 0.24
        # A steelyard balance hung from the tie beam by the door.
        add(sharp(log("balance-hook", (1.6, EAVE - 0.22, 4.2), (1.6, 1.95, 4.2), 0.012, IRON, 4)))
        add(sharp(log("balance-beam", (1.2, 1.95, 4.2), (2.05, 1.95, 4.2), 0.018, IRON, 6)))
        add(sharp(log("balance-cord", (1.3, 1.95, 4.2), (1.3, 1.6, 4.2), 0.006, IRON, 4)))
        add(sharp(cylinder("balance-pan", (1.3, 1.56, 4.2), 0.16, 0.04, BRASS, segments=12)))
        add(sharp(cylinder("balance-weight", (1.95, 1.82, 4.2), 0.04, 0.1, IRON, segments=8)))
    else:
        for i, (a, b, ya, yb) in enumerate(WINDOWS):
            add(sharp(box(f"fish-row{i}", (a + 0.15, ya, SZF + 0.12), (b - 0.15, ya + 0.04, SZF + 0.46), HERRING)))
            add(sharp(box(f"fish-board-row{i}", (a + 0.2, ya + 0.04, SZF - 0.65), (b - 0.2, ya + 0.08, SZF - 0.25), HERRING)))
    # Live fish in tubs by the inner wall, eels in a basket.
    objects.extend(props.vessel("live-tub0", (-3.2, SILL, 2.5), 0.4, 0.44, 0.5, high))
    if high:
        objects.extend(props.vessel("live-tub1", (-2.2, SILL, 2.5), 0.4, 0.44, 0.5, high))
    objects.extend(props.basket("eel-basket", (2.6, SILL, 2.5), 0.28, 0.34, 0.4, high, EEL))


def gate_and_fences(objects, high):
    add = objects.append
    fence_h = 2.0
    for x in GATE:
        add(sharp(box(f"gate-post{x:+.1f}", (x - 0.1, 0, PZ - 0.2), (x + 0.1, 2.5, PZ), OAK)))
    add(sharp(box("gate-head", (GATE[0] - 0.1, 2.5, PZ - 0.2), (GATE[1] + 0.12, 2.66, PZ), OAK)))
    add(slab("gate-hood", [(GATE[0] - 0.15, 2.95, PZ - 0.62), (GATE[1] + 0.12, 2.95, PZ - 0.62), (GATE[1] + 0.12, 2.66, PZ - 0.06),
                           (GATE[0] - 0.15, 2.66, PZ - 0.06)], 0.06, TILE, up=True))
    # Leaves swung back into the passage against the shop's end and the fence.
    add(sharp(box("gate-leaf-w", (GATE[0] + 0.12, 0.06, PZ - 1.3), (GATE[0] + 0.18, 1.95, PZ - 0.22), BOARD)))
    add(sharp(box("gate-leaf-e", (GATE[1] - 0.18, 0.06, PZ - 1.3), (GATE[1] - 0.12, 1.95, PZ - 0.22), BOARD)))
    add(sharp(box("fence-west", (-PX, 0, -PZ), (-PX + 0.1, fence_h, SZB), BOARD)))
    add(sharp(box("fence-east", (PX - 0.1, 0, -PZ), (PX, fence_h, PZ - 0.2), BOARD)))
    add(sharp(box("fence-back", (FX1, 0, -PZ), (PX - 0.1, fence_h, -PZ + 0.1), BOARD)))
    for obj in objects[-3:]:
        obj["max_edge"] = 2.0 if high else 99
    if high:
        for z in range(-5, 6, 2):
            add(sharp(box(f"fence-post-e{z}", (PX - 0.18, 0, z - 0.06), (PX - 0.1, fence_h + 0.1, z + 0.06), OAK)))
        for z in (-4.5, -2.5, -0.5, 1.5):
            add(sharp(box(f"fence-post-w{z}", (-PX + 0.1, 0, z - 0.06), (-PX + 0.18, fence_h + 0.1, z + 0.06), OAK)))


def fish_house(objects, high):
    add = objects.append
    add(sharp(box("fishhouse-plinth", (FX0, 0, FZ0), (FX1, 0.25, FZ1), PLINTH)))
    framed_wall("fh-back", "x", FX0, FX1, FZ0, -1, 0.25, F_EAVE, [], objects, high)
    framed_wall("fh-west", "z", FZ0, FZ1, FX0, -1, 0.25, F_EAVE, [], objects, high)
    framed_wall("fh-front", "x", FX0, BAY_X, FZ1, 1, 0.25, F_EAVE, [(-4.4, -3.4, 0.25, 2.2), (-6.2, -5.3, 1.2, 1.9)], objects,
                high)
    framed_wall("fh-east", "z", FZ0, FZ1, FX1, 1, 0.25, F_EAVE, [(-5.0, -3.8, 1.0, 1.9)], objects, high)
    framed_wall("fh-bay-wall", "z", FZ0, FZ1, BAY_X, 1, 0.25, F_EAVE, [(-4.8, -3.6, 0.25, 2.2, True)], objects, high)
    add(sharp(box("fh-door-leaf", (-4.4, 0.25, FZ1 - 0.2), (-3.42, 2.15, FZ1 - 0.14), DARK_OAK)))
    # The open packing bay: posts and a plate on the yard side.
    for x in (BAY_X + 0.1, (BAY_X + FX1) / 2, FX1 - 0.1):
        add(sharp(box(f"bay-post{x:+.1f}", (x - 0.1, 0.25, FZ1 - 0.2), (x + 0.1, F_EAVE - 0.18, FZ1), OAK)))
    add(sharp(box("bay-plate", (BAY_X, F_EAVE - 0.18, FZ1 - 0.22), (FX1, F_EAVE, FZ1), OAK)))
    gabled("fishhouse", FX0, FX1, FZ0, FZ1, F_EAVE, F_RIDGE, -0.08, 0.35, 0.0, objects)
    # Packing bay: herring barrels, a barrel being packed in layers of fish and salt, the salt bin.
    y = 0.25
    for k, x in enumerate((-1.6, -0.9, -0.2)):
        objects.extend(props.cask(f"herring-lying{k}", (x, y + 0.06, -5.1), "barrel", high, lying="z"))
    add(sharp(box("skid-a", (-2.0, y, -5.5), (0.2, y + 0.06, -5.4), OAK)))
    add(sharp(box("skid-b", (-2.0, y, -4.8), (0.2, y + 0.06, -4.7), OAK)))
    r = props.CASK_SIZES["barrel"][2]
    rise = math.sqrt(max(0.0, (2 * r) ** 2 - 0.35 ** 2))
    for k, x in enumerate((-1.25, -0.55) if high else ()):
        objects.extend(props.cask(f"herring-top{k}", (x, y + 0.06 + rise, -5.1), "barrel", high, lying="z"))
    objects.extend(props.vessel("packing-barrel", (0.35, y, -3.55), 0.26, 0.29, 0.72, high, water=False))
    add(sharp(cylinder("packed-herring", (0.35, y + 0.55, -3.55), 0.25, 0.05, HERRING, segments=12 if high else 7)))
    add(sharp(box("salt-bin", (-2.05, y, -3.9), (-1.0, y + 0.75, -3.1), BOARD)))
    add(sharp(box("salt", (-1.98, y + 0.7, -3.83), (-1.07, y + 0.76, -3.17), SALT)))
    if high:
        add(sharp(box("salt-shovel", (-1.6, y + 0.76, -3.6), (-1.45, y + 0.79, -3.3), BOARD)))
        objects.extend(props.cask("herring-standing", (0.45, y, -4.45), "kilderkin", high))


def yard(objects, high):
    add = objects.append
    add(sharp(box("cobbles", (-PX + 0.1, GROUND - 0.02, FZ1), (PX - 0.1, GROUND + 0.012, SZB), COBBLE)))
    objects[-1]["max_edge"] = 2.0 if high else 99
    add(sharp(box("passage", (GATE[0] + 0.1, GROUND - 0.02, SZB), (PX - 0.1, GROUND + 0.012, PZ), COBBLE)))
    add(sharp(box("gutter", (5.3, GROUND, -2.8), (5.5, GROUND + 0.016, PZ - 0.2), {"rgb": (0.25, 0.24, 0.22), "vary": 0.05, "grime": 0.0})))
    # Splitting and gutting table under the open sky by the gutter, with a tub for offal and one of water.
    tx0, tx1, tz0, tz1 = 2.4, 4.6, -1.2, -0.45
    add(sharp(box("split-table", (tx0, 0.86, tz0), (tx1, 0.92, tz1), WET_BOARD)))
    for x in (tx0 + 0.15, tx1 - 0.15):
        for z in (tz0 + 0.1, tz1 - 0.1):
            add(sharp(box(f"table-leg{x:+.1f}{z:+.1f}", (x - 0.05, GROUND, z - 0.05), (x + 0.05, 0.86, z + 0.05), OAK)))
    objects.extend(props.vessel("offal-tub", (4.95, GROUND, -0.8), 0.24, 0.27, 0.38, high, water=False))
    add(sharp(cylinder("offal", (4.95, GROUND + 0.26, -0.8), 0.24, 0.04, GUTS, segments=10)))
    if high:
        objects.extend(props.vessel("wash-tub", (2.0, GROUND, -0.3), 0.3, 0.34, 0.45, high))
        rng = random.Random(SEED + 1)
        for k in range(7):
            add(fish(f"split-fish{k}", (tx0 + 0.3 + k * 0.28, 0.92, (tz0 + tz1) / 2 + rng.uniform(-0.12, 0.12)), 0.36,
                     math.pi / 2 + rng.uniform(-0.3, 0.3), COD if k % 3 == 0 else HERRING, high))
        add(sharp(box("split-knife", (3.9, 0.92, -0.75), (4.15, 0.935, -0.72), IRON)))
        # Fish pads (round baskets) brought in from the boats, and eel traps.
        objects.extend(props.basket("pad0", (5.9, GROUND, 1.0), 0.3, 0.36, 0.35, high, HERRING))
        objects.extend(props.basket("pad1", (6.25, GROUND, 0.3), 0.3, 0.36, 0.35, high, COD))
        objects.extend(props.basket("pad2", (5.8, GROUND, -0.3), 0.3, 0.36, 0.35, high))
        eel_trap("eel-trap0", 2.8, GROUND, 1.2, 1.0, 0.1, objects, high)
        eel_trap("eel-trap1", 2.9, GROUND, 0.75, 0.9, -0.15, objects, high)
    else:
        add(sharp(box("split-fish", (tx0 + 0.2, 0.92, tz0 + 0.2), (tx1 - 0.2, 0.96, tz1 - 0.2), HERRING)))
        objects.extend(props.basket("pad0", (5.9, GROUND, 0.6), 0.3, 0.36, 0.35, high, HERRING))
    # Stockfish rack: two posts with poles, the dried cod hung over them by the tail, against the east fence.
    rz = -4.3
    for x in (2.2, 6.2):
        add(sharp(box(f"rack-post{x:+.1f}", (x - 0.07, GROUND, rz - 0.07), (x + 0.07, 2.35, rz + 0.07), OAK)))
    for y in (1.75, 2.25):
        add(sharp(log(f"rack-pole{y}", (2.1, y, rz), (6.3, y, rz), 0.03, OAK, 6)))
    if high:
        rng = random.Random(SEED + 2)
        x = 2.45
        while x < 6.0:
            for y in (1.75, 2.25):
                if rng.random() < 0.85:
                    add(stockfish(f"stockfish{x:+.2f}{y}", x + rng.uniform(-0.03, 0.03), y, rz + (0.04 if y > 2 else -0.04),
                                  0.55 + rng.uniform(-0.08, 0.08), STOCKFISH))
            x += 0.26
        # A stockfish block and mallet for beating them before sale.
        add(sharp(cylinder("beating-block", (6.3, GROUND, -2.2), 0.25, 0.5, OAK, segments=10)))
        add(sharp(log("mallet-haft", (6.2, 0.55, -2.2), (6.55, 0.6, -1.95), 0.02, OAK, 5)))
    else:
        for y in (1.75, 2.25):
            add(sharp(box(f"stockfish-row{y}", (2.35, y - 0.5, rz - 0.02), (6.05, y, rz + 0.02), STOCKFISH)))


def build(level="high"):
    high = level == "high"
    objects = []
    ground = box("plot", (-PX, 0, -PZ), (PX, GROUND, PZ), EARTH)
    ground["bevel"] = False
    ground["max_edge"] = 3.0 if high else 99
    objects.append(ground)
    shop(objects, high)
    gate_and_fences(objects, high)
    fish_house(objects, high)
    yard(objects, high)
    finish(objects, max_edge=1.2 if high else 4.0, bevel_width=0.015 if high else 0.0)
    soot = []
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/fishmongery.py"}
    return objects, soot, meta
