"""Market produce stall (MV family `medieval.market-produce-stall`), the late medieval form.

Designed from the record, not from any other MV model:
- Town markets were set out with movable stalls: boards on trestles under a cover on posts, put up on market days
  and taken down after; London's fishmongers stood under the penthouses of the Stocks Market in 1345 and the Stocks
  had 25 boards or stalls for fishmongers and 18 for butchers in 1543 (Schofield, "Shop and office in medieval and
  Tudor London", LAMAS 40). Miniatures of Paris c. 1400 (the market in "Le Chevalier errant", BnF fr. 12559; the
  Champeaux market, 1403-04) and the Lendit fair at Saint-Denis show the same: a board at waist height with the
  goods in baskets and heaps on it, a cloth or plank cover on four posts sloping to the buyer, the seller behind.
- Garden produce sold this way: apples, cabbages and worts, onions and leeks in bunches, peas and beans in baskets.
- So: four posts on feet with knee braces, a linen awning of sewn widths with a short valance on the buyer's side,
  a board on two trestles with a cloth hanging in front, produce in baskets and heaps, a hand balance, and the
  seller's stock behind (sacks, a pannier, a crate).

The customer side faces +Z, as in CE's market placement; the stall keeps the size of the earlier MV model.
"""

import math
import random

import bmesh

import props
from kit import _link, box, cylinder, finish, log, mv

MODEL_ID = "market-produce-stall"
SEED = 6
LEVELS = ("low", "high")

OAK = {"rgb": (0.42, 0.32, 0.22), "vary": 0.14, "grime": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.5, 0.4, 0.28), "vary": 0.12, "streak": 0.2, "grime": 0.15, "freq": 5.0}
LINEN = {"rgb": (0.86, 0.82, 0.72), "vary": 0.06, "grime": 0.3, "streak": 0.15, "freq": 3.0}
DYED = {"rgb": (0.74, 0.55, 0.3), "vary": 0.06, "grime": 0.25, "streak": 0.15, "freq": 3.0}
CLOTH = {"rgb": (0.6, 0.5, 0.38), "vary": 0.08, "grime": 0.2, "freq": 4.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
BRASS = {"rgb": (0.72, 0.56, 0.26), "vary": 0.08, "grime": 0.0, "ao": 0.6}
APPLE_R = {"rgb": (0.62, 0.22, 0.15), "vary": 0.15, "grime": 0.0, "freq": 20.0}
APPLE_G = {"rgb": (0.58, 0.64, 0.28), "vary": 0.12, "grime": 0.0, "freq": 20.0}
CABBAGE = {"rgb": (0.44, 0.6, 0.32), "vary": 0.1, "grime": 0.0, "freq": 12.0}
LEEK_W = {"rgb": (0.86, 0.87, 0.76), "vary": 0.05, "grime": 0.0}
LEEK_G = {"rgb": (0.3, 0.47, 0.22), "vary": 0.1, "grime": 0.0}
ONION = {"rgb": (0.72, 0.5, 0.26), "vary": 0.12, "grime": 0.0, "freq": 20.0}
PEAS = {"rgb": (0.42, 0.56, 0.26), "vary": 0.15, "grime": 0.0, "freq": 25.0}

HX, HZ = 2.3, 1.75  # the stall's extent: x -2.3..2.3, z -1.75..1.75 (customer at +Z)
PX, PZ = 1.85, 1.25  # posts
FRONT_H, BACK_H = 2.35, 2.75
BOARD_Y = 0.86
CZ0, CZ1 = 0.65, 1.4  # the counter board


def sharp(obj):
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def ball(name, centre, r, paint, segments=8, squash=1.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(3, segments // 2), radius=r)
    for v in bm.verts:
        v.co.z *= squash
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=mv(centre[0], centre[1] + r * squash, centre[2]))
    return sharp(_link(name, bm, paint, smooth=True))


def awning_y(z):
    """The awning's line from the back rail down to the front rail and beyond (MV y at z)."""
    return BACK_H + 0.1 + (FRONT_H - BACK_H) * (z + PZ) / (2 * PZ)


def sheet(name, x0, x1, z0, z1, paint, nx, nz, sag):
    """A cloth panel laid over the rails, sagging between them, with both faces."""
    bm = bmesh.new()
    top, bottom = [], []
    for j in range(nz + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / nz
            x, z = x0 + (x1 - x0) * u, z0 + (z1 - z0) * v
            dip = sag * math.sin(math.pi * max(0.0, min(1.0, (z + PZ) / (2 * PZ)))) * (0.6 + 0.4 * math.sin(math.pi * u))
            # The cloth rests on the side rails too: no sag where it crosses them, else they show through.
            dip *= min(1.0, max(0.0, (abs(abs(x) - PX) - 0.15) / 0.4))
            y = awning_y(z) - dip
            top.append(bm.verts.new(mv(x, y, z)))
            bottom.append(bm.verts.new(mv(x, y - 0.012, z)))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            b, c, d = a + 1, a + nx + 2, a + nx + 1
            bm.faces.new([top[a], top[d], top[c], top[b]])
            bm.faces.new([bottom[a], bottom[b], bottom[c], bottom[d]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint, smooth=True))


def frame(objects, high):
    add = objects.append
    for x in (-PX, PX):
        for z in (-PZ, PZ):
            h = BACK_H if z < 0 else FRONT_H
            add(sharp(box(f"foot{x:+.0f}{z:+.0f}", (x - 0.11, 0, z - 0.11), (x + 0.11, 0.1, z + 0.11), OAK)))
            add(sharp(box(f"post{x:+.0f}{z:+.0f}", (x - 0.06, 0.1, z - 0.06), (x + 0.06, h, z + 0.06), OAK)))
            if high:
                s = -1 if x > 0 else 1
                add(sharp(log(f"brace{x:+.0f}{z:+.0f}", (x, h - 0.6, z), (x + s * 0.5, h - 0.1, z), 0.04, OAK, 6)))
        # On the awning's own slope, so the cloth lies on it along its whole length.
        ends = [(x, awning_y(z) - 0.1, z) for z in (-PZ - 0.1, PZ + 0.1)]
        add(sharp(log(f"side-rail{x:+.0f}", ends[0], ends[1], 0.05, OAK, 6)))
    for z, h in ((-PZ, BACK_H), (PZ, FRONT_H)):
        add(sharp(log(f"rail{z:+.0f}", (-PX - 0.2, h, z), (PX + 0.2, h, z), 0.05, OAK, 6)))


def awning(objects, high, dyed=None):
    # Sewn widths of linen, plain and dyed in turn, over the rails and out to the buyer; a short valance in front.
    widths = 6 if high else 2
    step = 2 * HX / widths
    zb, zf = -HZ, HZ - 0.1
    for k in range(widths):
        x0, x1 = -HX + k * step, -HX + (k + 1) * step
        paint = (dyed or DYED) if k % 2 else LINEN
        objects.append(sheet(f"awning{k}", x0, x1, zb, zf, paint, 3 if high else 1, 8 if high else 2, 0.06 if high else 0.0))
        yf = awning_y(zf) - 0.012
        bm = bmesh.new()
        n = 3 if high else 1
        pts = []
        for i in range(n + 1):
            x = x0 + (x1 - x0) * i / n
            pts.append((x, yf))
        top = [bm.verts.new(mv(x, y, zf)) for x, y in pts]
        bot = [bm.verts.new(mv(x, y - 0.28 - (0.04 if high and 0 < i < n else 0), HZ)) for i, (x, y) in enumerate(pts)]
        top2 = [bm.verts.new(v.co + mv(0, 0, -0.01)) for v in top]
        bot2 = [bm.verts.new(v.co + mv(0, 0, -0.01)) for v in bot]
        for i in range(n):
            bm.faces.new([top[i], top[i + 1], bot[i + 1], bot[i]])
            bm.faces.new([top2[i + 1], top2[i], bot2[i], bot2[i + 1]])
        objects.append(sharp(_link(f"valance{k}", bm, paint)))


def counter(objects, high):
    add = objects.append
    add(sharp(box("board", (-PX + 0.05, BOARD_Y - 0.05, CZ0), (PX - 0.05, BOARD_Y, CZ1), BOARD)))
    for x in (-1.25, 1.25):
        for s in (-1, 1):
            add(sharp(log(f"trestle-leg{x:+.0f}{s}", (x + s * 0.28, 0.035, (CZ0 + CZ1) / 2), (x + s * 0.05, BOARD_Y - 0.05, (CZ0 + CZ1) / 2),
                          0.035, OAK, 5)))
        add(sharp(box(f"trestle-head{x:+.0f}", (x - 0.12, BOARD_Y - 0.12, CZ0 + 0.05), (x + 0.12, BOARD_Y - 0.05, CZ1 - 0.05), OAK)))
    # A cloth hung over the front of the board down toward the ground.
    add(sharp(box("counter-cloth", (-PX + 0.05, 0.32, CZ1), (PX - 0.05, BOARD_Y, CZ1 + 0.015), CLOTH)))
    objects[-1]["max_edge"] = 1.0 if high else 99


def produce(objects, high):
    add = objects.append
    rng = random.Random(SEED)
    y = BOARD_Y
    # Apples heaped in a shallow basket, cabbages in a pile, onions and peas in baskets, leeks in tied bunches.
    objects.extend(props.basket("apple-basket", (-1.35, y, 1.0), 0.26, 0.32, 0.14, high, APPLE_R))
    objects.extend(props.basket("onion-basket", (-0.15, y, 1.05), 0.22, 0.27, 0.16, high, ONION))
    objects.extend(props.basket("pea-basket", (1.35, y, 0.95), 0.24, 0.29, 0.15, high, PEAS))
    if high:
        for i in range(9):
            a = rng.uniform(0, 2 * math.pi)
            r = rng.uniform(0.0, 0.2)
            add(ball(f"apple{i}", (-1.35 + math.cos(a) * r, y + 0.16 + 0.04 * (0.2 - r) * 5, 1.0 + math.sin(a) * r), 0.04,
                     APPLE_R if i % 3 else APPLE_G, 8))
        for i in range(6):
            a = rng.uniform(0, 2 * math.pi)
            r = rng.uniform(0.0, 0.15)
            add(ball(f"onion{i}", (-0.15 + math.cos(a) * r, y + 0.17, 1.05 + math.sin(a) * r), 0.035, ONION, 7, 0.85))
        # Cabbages on the board: a bottom row of four and two on top.
        for i, (cx, cz, cy) in enumerate(((-0.85, 0.8, 0), (-0.62, 0.8, 0), (-0.85, 1.05, 0), (-0.62, 1.05, 0),
                                           (-0.735, 0.92, 0.14))):
            add(ball(f"cabbage{i}", (cx, y + cy, cz), 0.11, CABBAGE, 10, 0.85))
        # Leeks in two tied bunches lying across the board, their white ends to the buyer.
        for b, bx in enumerate((0.45, 0.75)):
            for k in range(5):
                dx = (k - 2) * 0.035
                z0 = 1.3
                add(sharp(log(f"leek{b}-{k}-white", (bx + dx, y + 0.025 + (k % 2) * 0.02, z0), (bx + dx, y + 0.025 + (k % 2) * 0.02, z0 - 0.25),
                              0.017, LEEK_W, 6)))
                add(sharp(log(f"leek{b}-{k}-green", (bx + dx, y + 0.025 + (k % 2) * 0.02, z0 - 0.25),
                              (bx + dx * 1.8, y + 0.03 + (k % 2) * 0.02, z0 - 0.62), 0.014, LEEK_G, 5)))
            add(sharp(log(f"leek-tie{b}", (bx - 0.11, y + 0.04, 1.08), (bx + 0.11, y + 0.04, 1.08), 0.03, props.CORD, 6)))
        # A hand balance hung from the front rail over the board.
        hx, hz = 1.55, PZ
        add(sharp(log("balance-cord", (hx, FRONT_H - 0.05, hz), (hx, 1.55, hz), 0.006, props.CORD, 4)))
        add(sharp(log("balance-beam", (hx - 0.22, 1.55, hz), (hx + 0.22, 1.55, hz), 0.012, IRON, 6)))
        for x in (hx - 0.2, hx + 0.2):
            add(sharp(log(f"balance-chain{x:+.2f}", (x, 1.55, hz), (x, 1.25, hz), 0.004, IRON, 4)))
            add(sharp(cylinder(f"balance-pan{x:+.2f}", (x, 1.22, hz), 0.09, 0.025, BRASS, segments=10)))
    else:
        add(sharp(box("cabbages", (-0.98, y, 0.7), (-0.5, y + 0.22, 1.18), CABBAGE)))
        add(sharp(box("leeks", (0.3, y, 0.7), (0.9, y + 0.06, 1.32), LEEK_G)))
    # The seller's stock behind: sacks, a pannier of apples, a crate of cabbages.
    objects.extend(props.sack("sack0", (1.2, 0.0, -0.75), high, yaw=0.4, height=0.62, girth=0.24))
    if high:
        objects.extend(props.sack("sack1", (1.62, 0.0, -0.5), high, yaw=1.3, height=0.55, girth=0.22))
        objects.extend(props.basket("pannier", (-1.2, 0.0, -0.7), 0.22, 0.3, 0.55, high, APPLE_G))
        add(sharp(box("crate", (-0.4, 0.0, -1.05), (0.35, 0.4, -0.5), BOARD)))
        for i in range(3):
            add(ball(f"crate-cabbage{i}", (-0.25 + i * 0.25, 0.32, -0.78), 0.1, CABBAGE, 8, 0.85))
        add(sharp(cylinder("stool-seat", (0.4, 0.42, -0.1), 0.17, 0.04, BOARD, segments=10)))
        for a in (0.3, 2.4, 4.5):
            add(sharp(log(f"stool-leg{a}", (0.4 + math.cos(a) * 0.1, 0.42, -0.1 + math.sin(a) * 0.1),
                          (0.4 + math.cos(a) * 0.17, 0.02, -0.1 + math.sin(a) * 0.17), 0.02, OAK, 5)))
    else:
        objects.extend(props.basket("pannier", (-1.2, 0.0, -0.7), 0.22, 0.3, 0.55, high, APPLE_G))


def build(level="high"):
    high = level == "high"
    objects = []
    frame(objects, high)
    awning(objects, high)
    counter(objects, high)
    produce(objects, high)
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.01 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketproduce.py"}
    return objects, [], meta
