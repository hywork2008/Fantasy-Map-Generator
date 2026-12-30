"""Fish table and fish booth of a town market (MV families `medieval.market-fish-table`, `medieval.market-fish-booth`).

Designed from the record (the fishmonger of §15 in docs/plan/mv-blender-models.md), not from any other MV model:
- In London the fishmongers sold on fish days from boards in the open market and from booths under the eaves of the
  Stocks (1345); in 1543 the Stocks held 25 fishmongers' boards; complaints of 1422 name the "fishboards" in Old Fish
  Street (Schofield, "Shop and office in medieval and Tudor London", LAMAS 40). Market fish was laid out on boards and
  stone slabs (the "Fish Stones" of Poulton-le-Fylde, Historic England list entry 1072404).
- A booth that stood for the season shut with two shutters: the lower let down as the counter on brackets, the upper
  propped up as a hood (the same London record of shop fronts).
- The stock: fresh sea and river fish laid whole, live fish kept in tubs of water, eels in baskets, herring salted in
  barrels, and the stockfish (dried cod) beaten before sale.

The table is an open trestle pitch; the booth a boarded timber shelter under a plank pent roof with a back door. The
customer side faces +z. Both keep the plans of the earlier models; the dyed cloths take CE's market palette.
"""

import math
import random

import bmesh
from mathutils import Matrix

import props
from kit import _link, box, cylinder, finish, log, mv, prism_z, slab
from masonry import sharp

MODEL_ID = "market-fish-table"
SEED = 67
LEVELS = ("low", "high")
AO_DISTANCE = 0.7
CLOSED = False

OAK = {"rgb": (0.42, 0.32, 0.22), "vary": 0.14, "grime": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.5, 0.4, 0.28), "vary": 0.12, "streak": 0.15, "grime": 0.2, "freq": 5.0}
WET = {"rgb": (0.36, 0.3, 0.23), "vary": 0.12, "grime": 0.0, "freq": 6.0}
SLAB = {"rgb": (0.56, 0.55, 0.52), "vary": 0.1, "grime": 0.2, "freq": 5.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
CLOTH = {"rgb": (0xB5 / 255, 0x9B / 255, 0x62 / 255), "vary": 0.06, "grime": 0.2, "freq": 4.0, "tint": True}
SILVER = {"rgb": (0.66, 0.68, 0.68), "vary": 0.05, "grime": 0.0, "ao": 0.6}
BACK = {"rgb": (0.28, 0.32, 0.33), "vary": 0.08, "grime": 0.0, "ao": 0.6}
COD = {"rgb": (0.55, 0.5, 0.4), "vary": 0.08, "grime": 0.0, "ao": 0.6}
EEL = {"rgb": (0.18, 0.17, 0.12), "vary": 0.06, "grime": 0.0}
STOCKFISH = {"rgb": (0.74, 0.66, 0.5), "vary": 0.1, "grime": 0.0, "freq": 8.0}
SALT = {"rgb": (0.86, 0.85, 0.8), "vary": 0.05, "grime": 0.0, "freq": 20.0}


def configure(model_id):
    global MODEL_ID, SEED
    MODEL_ID = model_id
    SEED = 67 if model_id == "market-fish-table" else 68
    globals()["LEVELS"] = ("low", "high") if model_id == "market-fish-table" else ("low", "high", "closed-low", "closed-high")


def fish(name, x, y, z, length, objects, high, yaw=0.0, paint=SILVER, back=BACK):
    """A whole fish lying on its side: a flattened spindle body, its darker back, the forked tail."""
    seg, rings = (10, 6) if high else (6, 3)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        u = v.co.x  # along the body
        taper = 1.0 - 0.35 * max(0.0, -u)  # slimmer toward the tail
        v.co.x, v.co.y, v.co.z = u * length * 0.42, v.co.y * length * 0.11 * taper, v.co.z * length * 0.055 * taper
    bm.transform(Matrix.Translation(mv(x, y + length * 0.05, z)) @ Matrix.Rotation(yaw, 4, "Z"))
    body = sharp(_link(name, bm, paint, smooth=True))
    body["sharp_angle"] = 80
    objects.append(body)
    if high:
        c = math.cos(yaw)
        s = math.sin(yaw)
        bx, bz = x - length * 0.05 * s, z - length * 0.05 * c
        objects.append(sharp(box(f"{name}-back", (bx - 0.01, y + length * 0.07, bz - 0.01), (bx + 0.01, y + length * 0.09, bz + 0.01), back)))
    # The tail: a thin fan beyond the body's end.
    tx, tz = x - length * 0.45 * math.cos(yaw), z + length * 0.45 * math.sin(yaw)
    bm2 = bmesh.new()
    pts = [(0.0, 0.0), (-length * 0.14, length * 0.09), (-length * 0.1, 0.0), (-length * 0.14, -length * 0.09)]
    vs = [bm2.verts.new(mv(tx + px * math.cos(yaw), y + length * 0.05, tz - px * math.sin(yaw)) + mv(0, 0, 0)) for px, _ in pts]
    for v, (px, pz) in zip(vs, pts):
        v.co += mv(pz * math.sin(yaw), 0, pz * math.cos(yaw))
    bm2.faces.new(vs)
    bmesh.ops.solidify(bm2, geom=bm2.faces[:], thickness=0.008)
    objects.append(sharp(_link(f"{name}-tail", bm2, back)))


def tray(name, x0, x1, z0, z1, y, objects):
    """A shallow board tray with low sides."""
    objects.append(sharp(box(f"{name}-bottom", (x0, y, z0), (x1, y + 0.02, z1), WET)))
    for part, lo, hi in (("front", (x0, y, z1 - 0.02), (x1, y + 0.07, z1)), ("back", (x0, y, z0), (x1, y + 0.07, z0 + 0.02)),
                         ("left", (x0, y, z0), (x0 + 0.02, y + 0.07, z1)), ("right", (x1 - 0.02, y, z0), (x1, y + 0.07, z1))):
        objects.append(sharp(box(f"{name}-{part}", lo, hi, BOARD)))
    return y + 0.02


def front_cloth(name, x0, x1, y_top, z, objects, high, foot=0.26):
    """A dyed cloth hung in folds before a board, its colour from the market palette."""
    n = 12 if high else 4
    bm = bmesh.new()
    xs = [x0 + (x1 - x0) * k / n for k in range(n + 1)]
    dz = [(-0.025 if k % 2 else 0.0) if high else 0.0 for k in range(n + 1)]
    top = [bm.verts.new(mv(xx, y_top, z + d)) for xx, d in zip(xs, dz)]
    bottom = [bm.verts.new(mv(xx, foot, z + d)) for xx, d in zip(xs, dz)]
    top2 = [bm.verts.new(v.co + mv(0, 0, -0.008)) for v in top]
    bottom2 = [bm.verts.new(v.co + mv(0, 0, -0.008)) for v in bottom]
    for k in range(n):
        bm.faces.new([top[k], bottom[k], bottom[k + 1], top[k + 1]])
        bm.faces.new([top2[k + 1], bottom2[k + 1], bottom2[k], top2[k]])
        bm.faces.new([bottom[k], bottom2[k], bottom2[k + 1], bottom[k + 1]])
        bm.faces.new([top[k + 1], top2[k + 1], top2[k], top[k]])
    objects.append(sharp(_link(name, bm, CLOTH)))


def eel_basket(name, at, objects, high):
    objects.extend(props.basket(name, at, 0.16, 0.22, 0.3, high, contents=EEL))


def herring_tub(name, at, objects, high):
    """A tub of salted herring, opened: salt, and the herring laid head to tail in rings."""
    x, y, z = at
    objects.extend(props.vessel(name, at, 0.3, 0.33, 0.5, high, water=False))
    objects.append(sharp(cylinder(f"{name}-salt", (x, y + 0.44, z), 0.3, 0.02, SALT, segments=12 if high else 6)))
    for k in range(6 if high else 3):
        a = 2 * math.pi * k / (6 if high else 3)
        fish(f"{name}-herring{k}", x + 0.15 * math.cos(a), y + 0.45, z + 0.15 * math.sin(a), 0.24, objects, high, yaw=a + math.pi / 2)


def live_tub(name, at, objects, high):
    """A tub of water with live fish showing at the surface."""
    x, y, z = at
    objects.extend(props.vessel(name, at, 0.36, 0.4, 0.45, high, water=True))
    for k in range(2):
        fish(f"{name}-fish{k}", x - 0.12 + k * 0.22, y + 0.36, z + 0.05 - k * 0.1, 0.3, objects, high, yaw=0.6 + k * 2.2, paint=BACK)


def stockfish_bundle(name, x0, x1, y, z, objects, high):
    """Dried cod, flat and stiff, tied in a bundle by the tails."""
    for k in range(5 if high else 3):
        xx = x0 + (x1 - x0) * k / 4 if high else x0 + (x1 - x0) * k / 2
        objects.append(sharp(box(f"{name}{k}", (xx - 0.07, y, z - 0.3), (xx + 0.07, y + 0.03, z + 0.3), STOCKFISH)))


def table(objects, high):
    """The open fish table: plan x -1.815..1.775, z -1.0103..1.4625 (the earlier model's)."""
    add = objects.append
    X0, X1, Z0, Z1 = -1.815, 1.775, -1.0103, 1.4625
    Y = 0.86
    bz0 = 0.5
    for k in range(3):
        w = (Z1 - 0.01 - bz0) / 3
        add(sharp(box(f"board{k}", (X0, Y - 0.045, bz0 + k * w + 0.003), (X1, Y, bz0 + (k + 1) * w - 0.003), BOARD)))
    for x in (-1.25, 1.2):
        add(sharp(box(f"trestle-head{x:+.0f}", (x - 0.05, Y - 0.14, bz0 + 0.04), (x + 0.05, Y - 0.045, Z1 - 0.06), OAK)))
        for s in (-1, 1):
            for zz in (bz0 + 0.12, Z1 - 0.16):
                add(sharp(log(f"trestle-leg{x:+.0f}{s}{zz:.1f}", (x + s * 0.26, 0.02, zz), (x + s * 0.03, Y - 0.1, zz), 0.03, OAK, 6)))
    front_cloth("front-cloth", X0, X1, Y + 0.004, Z1, objects, high)
    # On the board: a stone slab with the large fish, a tray of herring, a tray of smaller fish, the eels.
    add(sharp(box("slab", (-1.7, Y, 0.62), (-0.55, Y + 0.05, 1.32), SLAB)))
    for k in range(3):
        fish(f"cod{k}", -1.12, Y + 0.05, 0.75 + k * 0.22, 0.62 - 0.04 * k, objects, high, paint=COD)
    yt = tray("herring-tray", -0.45, 0.4, 0.65, 1.3, Y, objects)
    for r in range(3):
        for c in range(4):
            fish(f"herring{r}{c}", -0.33 + c * 0.21, yt, 0.78 + r * 0.2, 0.2, objects, high)
    yt2 = tray("fish-tray", 0.5, 1.2, 0.65, 1.3, Y, objects)
    for k in range(4):
        fish(f"bream{k}", 0.85, yt2, 0.76 + k * 0.14, 0.34, objects, high, yaw=0.08 * (k - 1.5))
    eel_basket("eels", (1.47, Y, 0.95), objects, high)
    # Behind the board, on the duckboard: a tub of live fish, the herring tub, stockfish and the beating block.
    for k in range(7):
        z = Z0 + 0.08 + k * 0.205
        add(sharp(box(f"duckboard{k}", (X0, 0.0, z - 0.08), (X1, 0.03, z + 0.08), WET)))
    for x in (X0 + 0.1, X1 - 0.1):
        add(sharp(box(f"duckboard-bearer{x:+.1f}", (x - 0.04, 0.0, Z0), (x + 0.04, 0.025, 0.3), OAK)))
    live_tub("live-tub", (-1.2, 0.03, -0.35), objects, high)
    herring_tub("herring-tub", (-0.35, 0.03, -0.5), objects, high)
    add(sharp(cylinder("beating-block", (0.55, 0.03, -0.45), 0.22, 0.45, OAK, segments=10 if high else 6)))
    add(sharp(log("mallet-handle", (0.5, 0.49, -0.45), (0.85, 0.49, -0.3), 0.018, OAK, 6)))
    add(sharp(log("mallet-head", (0.47, 0.49, -0.52), (0.47, 0.49, -0.36), 0.05, OAK, 8)))
    stockfish_bundle("stockfish", 1.0, 1.55, 0.03, -0.45, objects, high)


def booth(objects, high, closed):
    """The timber fish booth: plan x -2.02..2.0, z -1.6238..1.6238 (the earlier model's)."""
    add = objects.append
    X0, X1, ZB, ZF = -1.85, 1.83, -1.3, 1.3
    EF, EB = 2.95, 2.4  # the pent roof's eaves, high at the front
    for x in (X0, X1):
        for z in (ZB, ZF):
            top = EF if z > 0 else EB
            add(box(f"post{x:+.1f}{z:+.1f}", (x - 0.07, 0, z - 0.07), (x + 0.07, top, z + 0.07), OAK))
    add(box("floor", (X0, 0, ZB), (X1, 0.06, ZF), WET))
    # Back: boards with a door at the east end (open on market days, shut when closed); sides boarded.
    door = (0.75, 1.55)
    for a, b in ((X0 + 0.07, door[0]), (door[1], X1 - 0.07)):
        add(box(f"back{a:+.1f}", (a, 0.06, ZB - 0.03), (b, EB, ZB + 0.03), BOARD))
    add(box("back-over-door", (door[0], 2.05, ZB - 0.03), (door[1], EB, ZB + 0.03), BOARD))
    if closed:
        add(box("back-door", (door[0], 0.06, ZB - 0.06), (door[1], 2.05, ZB - 0.03), BOARD))
    else:
        add(box("back-door", (door[1] - 0.05, 0.06, ZB + 0.05), (door[1], 2.05, ZB + 0.85), BOARD))
    s = (EF - EB) / (ZF - ZB)
    for x in (X0, X1):
        add(prism_z(f"side{x:+.1f}", [(ZB, 0.06), (ZF, 0.06), (ZF, EF), (ZB, EB)], x - 0.03 if x < 0 else x - 0.0,
                    x + 0.0 if x < 0 else x + 0.03, BOARD))
    if high:
        for x in (X0 - 0.035, X1 + 0.035):
            n = 10
            for k in range(1, n):
                z = ZB + (ZF - ZB) * k / n
                top = EB + s * (z - ZB)
                add(sharp(box(f"side-joint{x:+.1f}{k}", (x - 0.006, 0.06, z - 0.012), (x + 0.006, top, z + 0.012), OAK)))
    add(box("front-plate", (X0 - 0.07, EF - 0.18, ZF - 0.07), (X1 + 0.07, EF, ZF + 0.07), OAK))
    add(box("back-plate", (X0 - 0.07, EB - 0.18, ZB - 0.07), (X1 + 0.07, EB, ZB + 0.07), OAK))
    # The pent roof of planks, past the posts at the back and over the hood at the front.
    over_b = 0.3113  # the plank roof's lower edge then reaches the plan's back line
    roof = slab("roof", [(-2.02, EB - s * over_b, ZB - over_b), (2.0, EB - s * over_b, ZB - over_b), (2.0, EF + 0.02, ZF + 0.08),
                         (-2.02, EF + 0.02, ZF + 0.08)], 0.06, BOARD, up=True)
    roof["max_edge"] = 99
    add(roof)
    if high:
        for k in range(1, 16):
            x = -2.02 + 4.02 * k / 16
            add(sharp(box(f"roof-batten{k}", (x - 0.03, EB - s * over_b + 0.06, ZB - over_b),
                          (x + 0.03, EB - s * over_b + 0.1, ZB - over_b + 0.2), OAK)))
    # The buyers' step along the front, the plan's front line whether the booth is open or shut.
    add(box("front-step", (X0 - 0.07, 0, ZF + 0.07), (X1 + 0.07, 0.12, 1.6238), SLAB))
    # Front: the counter (the lower shutter let down on brackets) and the upper shutter propped up as a hood.
    Y = 0.92
    if closed:
        add(box("lower-shutter", (X0 + 0.07, 0.06, ZF - 0.02), (X1 - 0.07, Y, ZF + 0.04), BOARD))
        add(box("upper-shutter", (X0 + 0.07, Y, ZF - 0.02), (X1 - 0.07, EF - 0.18, ZF + 0.04), BOARD))
        for x in (-1.1, 1.1):
            add(sharp(box(f"shutter-bar{x:+.1f}", (x - 0.03, 0.6, ZF + 0.04), (x + 0.03, 2.2, ZF + 0.07), IRON)))
    else:
        add(box("sill-board", (X0 + 0.07, 0.06, ZF - 0.04), (X1 - 0.07, Y - 0.05, ZF + 0.02), BOARD))
        add(box("counter", (X0 + 0.07, Y - 0.05, ZF), (X1 - 0.07, Y, 1.6238), BOARD))
        for x in (-1.4, 0.0, 1.4):
            add(sharp(box(f"counter-bracket{x:+.1f}", (x - 0.04, Y - 0.4, ZF), (x + 0.04, Y - 0.05, ZF + 0.25), OAK)))
        hood = slab("hood", [(X0 + 0.07, EF - 0.2, ZF + 0.04), (X1 - 0.07, EF - 0.2, ZF + 0.04), (X1 - 0.07, EF - 0.45, 1.596),
                             (X0 + 0.07, EF - 0.45, 1.596)], 0.04, BOARD, up=True)
        hood["max_edge"] = 99
        add(hood)
        for x in (-1.5, 1.5):
            add(sharp(log(f"hood-prop{x:+.1f}", (x, Y, ZF + 0.25), (x, EF - 0.46, 1.5), 0.025, OAK, 6)))
        front_cloth("hood-valance", X0 + 0.07, X1 - 0.07, EF - 0.47, 1.598, objects, high, foot=EF - 0.85)
        # On the counter: fish on boards; inside: the stone slab, tubs and the herring barrel; fish hung from the plate.
        yt = tray("counter-tray-a", -1.6, -0.3, 1.33, 1.6, Y, objects)
        for k in range(5):
            fish(f"counter-fish{k}", -1.45 + k * 0.26, yt, 1.46, 0.22, objects, high)
        yt = tray("counter-tray-b", -0.2, 1.1, 1.33, 1.6, Y, objects)
        for k in range(3):
            fish(f"counter-cod{k}", 0.1 + k * 0.4, yt, 1.46, 0.36, objects, high, paint=COD)
        eel_basket("counter-eels", (1.5, Y, 1.35), objects, high)
        # Fish stones: a stone slab on two upright stone legs.
        add(box("slab-top", (-1.6, 0.77, 0.1), (0.6, 0.85, 0.75), SLAB))
        for x in (-1.35, 0.35):
            add(box(f"slab-leg{x:+.1f}", (x - 0.06, 0.06, 0.18), (x + 0.06, 0.77, 0.67), SLAB))
        for k in range(3):
            fish(f"slab-fish{k}", -1.2 + k * 0.6, 0.85, 0.42, 0.5, objects, high, paint=COD if k % 2 else SILVER)
        live_tub("live-tub", (1.2, 0.06, 0.4), objects, high)
        herring_tub("herring-tub", (-1.3, 0.06, -0.75), objects, high)
        objects.extend(props.cask("herring-barrel", (-0.55, 0.06, -0.8), "barrel", high))
        stockfish_bundle("stockfish", 0.1, 0.55, 0.06, -0.7, objects, high)
        add(log("hanging-rail", (X0, EF - 0.35, ZF - 0.12), (X1, EF - 0.35, ZF - 0.12), 0.025, OAK, 6))
        for k in range(6 if high else 3):
            x = -1.5 + k * (0.6 if high else 1.2)
            add(sharp(log(f"hook{k}", (x, EF - 0.35, ZF - 0.12), (x, EF - 0.5, ZF - 0.12), 0.008, IRON, 4)))
            stock = box(f"hung-stockfish{k}", (x - 0.06, EF - 1.15, ZF - 0.14), (x + 0.06, EF - 0.5, ZF - 0.1), STOCKFISH)
            add(sharp(stock))


def build(level="high"):
    closed = level.startswith("closed")
    high = level.endswith("high")
    objects = []
    if MODEL_ID == "market-fish-table":
        table(objects, high)
    else:
        booth(objects, high, closed)
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketfish.py"}
    return objects, [], meta
