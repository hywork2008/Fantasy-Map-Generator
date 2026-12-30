"""Cutler's burgage (MV family `medieval.trade-workshop.dedicated-cutlery`), the late medieval form.

Designed from the record, not from any other MV model:
- A knife passed through several crafts, each with its own guild in London: bladesmiths forged, grinders ground, hafters
  fitted the handles, sheathers made the leather, and the cutler assembled and sold (Cowgill, de Neergaard & Griffiths,
  "Knives and Scabbards", 1987, for the finds of the 12th-15th centuries).
- A bench and a small smithy hearth were enough for the work (artefact 1237, OpenEdition, on handles of hard animal
  materials): wood, bone, cattle horn and antler for the common ones, ivory and jet for the dear. Horn was softened by soaking
  and heat, pressed flat and sawn. The shop of a cutler of 1473 held four kinds of handle material and no blades or
  sheaths of his own making: he was in truth a hafter (quoted in Sheffield History, "Medieval English cutlery").
- Grinding was done wet, on a stone turning in a trough. Its crank turned by a second man is the usual late medieval form.
- The shop front, stall-board and jetty as in burgage.py.

The model keeps CE's contract (opusTradeProfiles.ts `OPUS_TOWN_TRADES.cutlery`): the 12 x 10 m plot filled exactly, the
shop door at x = -0.7 (1.0 m clear) on the street edge (+z, z = 5), height under 10.4 m.
"""

import math
import random

import bmesh
from mathutils import Matrix

import burgage as b
import props
from burgage import BOARD, GROUND, IRON, OAK, PLINTH, STONE
from kit import _link, box, cylinder, cut, dome, finish, log, mv, prism, prism_z
from masonry import sharp
from smithy import CHARCOAL, EMBER, GRIT, LEATHER, bellows_x

MODEL_ID = "trade-workshop.dedicated-cutlery"
SEED = 61
LEVELS = ("low", "high")

STEEL = {"rgb": (0.62, 0.64, 0.66), "vary": 0.05, "grime": 0.0, "ao": 0.6}
BONE = {"rgb": (0.88, 0.83, 0.7), "vary": 0.06, "grime": 0.0}
HORN = {"rgb": (0.42, 0.33, 0.23), "vary": 0.25, "grime": 0.0, "freq": 10.0}
HORN_PALE = {"rgb": (0.72, 0.62, 0.45), "vary": 0.18, "grime": 0.0, "freq": 10.0}
BOXWOOD = {"rgb": (0.72, 0.55, 0.32), "vary": 0.1, "grime": 0.0}
SHEATH = {"rgb": (0.32, 0.17, 0.1), "vary": 0.12, "grime": 0.0}
SHEATH_RED = {"rgb": (0.5, 0.2, 0.14), "vary": 0.1, "grime": 0.0}
BRASS = {"rgb": (0.72, 0.56, 0.26), "vary": 0.08, "grime": 0.0, "ao": 0.6}
FLOOR = {"rgb": (0.33, 0.29, 0.24), "vary": 0.2, "grime": 0.0, "freq": 9.0}
GRITTY = {"rgb": (0.5, 0.46, 0.4), "vary": 0.12, "grime": 0.0, "freq": 10.0}

PX, PZ = 6.0, 5.0
HX0, HX1, HZB, HZF, HZJ = -3.1, 2.5, 0.5, 4.4, 4.85
EAVE, RIDGE_Y = 5.2, 9.0
DOOR = (-1.25, -0.15)
SHOP = (0.2, 2.2, 0.85, 2.15)
GATE = (-5.55, -3.55)
# The forge at the back, west, in stone; the grinding and hafting shed beside it, open to the yard.
FX0, FX1, FZ0, FZ1, FEAVE, FRIDGE = -5.92, -1.0, -4.9, -1.75, 2.65, 4.25
GX0, GX1, GZ0, GZ1 = -0.75, 5.9, -4.9, -2.2


def knife(name, at, length, objects, handle, high, yaw=0.0, upright=False):
    """A knife lying on a board (flat, along x turned by yaw) or hanging point down: a tapering blade, a scale-tang
    handle and, in the detailed form, a brass bolster."""
    x, y, z = at
    ca, sa = math.cos(yaw), math.sin(yaw)
    grip = length * 0.42
    blade = length - grip

    def P(u, v, w):  # u along the knife from the bolster to the point, v across, w thickness
        if upright:
            return mv(x + v * ca, y - u, z + w + v * sa)
        return mv(x + u * ca - v * sa, y + w, z + u * sa + v * ca)

    bm = bmesh.new()
    out = [(0, -0.011), (blade * 0.8, -0.012), (blade, 0.004), (blade * 0.6, 0.011), (0, 0.011)]
    lo = [bm.verts.new(P(u, v, 0.004)) for u, v in out]
    hi = [bm.verts.new(P(u, v, 0.009)) for u, v in out]
    bm.faces.new(lo)
    bm.faces.new(list(reversed(hi)))
    for k in range(5):
        j = (k + 1) % 5
        bm.faces.new([lo[k], hi[k], hi[j], lo[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects.append(sharp(_link(f"{name}-blade", bm, STEEL)))
    parts = [("grip", -grip, -0.008, 0.0125, handle)] + ([("bolster", -0.008, 0.004, 0.014, BRASS)] if high else [])
    for part, u0, u1, h, paint in parts:
        bm = bmesh.new()
        vs = {}
        for i, u in enumerate((u0, u1)):
            for j, v in enumerate((-h, h)):
                for k, w in enumerate((0.0, 0.016)):
                    vs[i, j, k] = bm.verts.new(P(u, v, w))
        for f in (((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)), ((1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)),
                  ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)), ((0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)),
                  ((0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)), ((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1))):
            bm.faces.new([vs[c] for c in f])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        objects.append(sharp(_link(f"{name}-{part}", bm, paint)))


def sheath(name, x, y, z, length, objects, paint):
    objects.append(sharp(prism(name, [(x - 0.024, y), (x + 0.024, y), (x + 0.02, y - length * 0.6), (x + 0.004, y - length),
                                      (x - 0.008, y - length), (x - 0.018, y - length * 0.5)], z - 0.008, z + 0.008, paint)))


def horn(name, at, length, yaw, objects, high, paint=HORN):
    """A cattle horn lying on the ground: a cone bent along its length."""
    x, y, z = at
    n, seg = (5, 7) if high else (2, 5)
    bm = bmesh.new()
    rings = []
    a, u, v = yaw, 0.0, 0.0
    for i in range(n + 1):
        r = 0.045 * (1 - i / n) + 0.004
        cx, cz = x + u, z + v
        ring = []
        for k in range(seg):
            t = 2 * math.pi * k / seg
            ring.append(bm.verts.new(mv(cx - math.sin(a) * math.cos(t) * r, y + 0.045 + math.sin(t) * r + 0.05 * (i / n) ** 2,
                                        cz + math.cos(a) * math.cos(t) * r)))
        rings.append(ring)
        u += math.cos(a) * length / n
        v += math.sin(a) * length / n
        a += 0.28
    for p, q in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new([p[k], p[j], q[j], q[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 60
    objects.append(obj)


def shop(objects, high):
    add = objects.append
    b.shop_house(objects, high, ridge_axis="z", x0=HX0, x1=HX1, zb=HZB, zf=HZF, zj=HZJ, eave=EAVE, ridge=RIDGE_Y, door=DOOR,
                 shops=(SHOP,), back_door=(-1.25, -0.25), chimney=0.9, windows=((-2.3, -0.9, 3.7, 4.65), (0.3, 1.7, 3.7, 4.65)),
                 ground_windows=((-2.7, -1.75, 1.2, 2.1),))
    x0, x1, ya, yb = SHOP
    # A sloping rack of knives on the board, sheaths and blades hung from a rod in the window.
    add(sharp(prism_z("knife-rack", [(HZF + 0.06, ya), (HZF + 0.42, ya), (HZF + 0.42, ya + 0.03), (HZF + 0.06, ya + 0.16)], x0 + 0.1, x1 - 0.1, BOARD)))
    grips = (BONE, HORN, BOXWOOD, HORN, SHEATH)
    n = 13 if high else 6
    for k in range(n):
        x = x0 + 0.2 + (x1 - x0 - 0.4) * k / (n - 1)
        objects_before = len(objects)
        knife(f"rack-knife{k}", (x, 0, 0), 0.24 + 0.05 * (k % 3), objects, grips[k % 5], high, yaw=math.pi / 2)
        # Lay it on the slope, the handle to the buyer.
        slope = math.atan2(0.13, 0.36)
        m = Matrix.Translation(mv(x, ya + 0.099, HZF + 0.24)) @ Matrix.Rotation(slope, 4, "X") @ Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Translation(-mv(x, 0, 0))
        for obj in objects[objects_before:]:
            obj.data.transform(m)
    add(sharp(log("ware-rod", (x0 + 0.05, yb - 0.1, HZF - 0.14), (x1 - 0.05, yb - 0.1, HZF - 0.14), 0.016, IRON, 6)))
    for k in range(12 if high else 5):
        m = 12 if high else 5
        x = x0 + 0.15 + (x1 - x0 - 0.3) * k / (m - 1)
        if k % 3 == 2:
            knife(f"hung-knife{k}", (x, yb - 0.24, HZF - 0.14), 0.36, objects, BONE, high, upright=True)
        else:
            sheath(f"hung-sheath{k}", x, yb - 0.11, HZF - 0.14, 0.26 + 0.05 * (k % 2), objects, SHEATH_RED if k % 2 else SHEATH)
    # The cutler's bench stands behind the window, a chest of dearer wares by the wall.
    add(box("shop-bench", (x0 + 0.05, 0.98, HZF - 1.05), (x1 + 0.1, 1.05, HZF - 0.55), OAK))
    for x in (x0 + 0.15, x1):
        add(sharp(box(f"shop-bench-leg{x:+.1f}", (x - 0.05, 0.32, HZF - 1.0), (x + 0.05, 0.98, HZF - 0.6), OAK)))
    if high:
        add(box("chest", (-2.85, 0.32, HZB + 0.25), (-1.9, 0.8, HZB + 0.75), BOARD))
        for x in (-2.65, -2.1):
            add(sharp(box(f"chest-band{x}", (x - 0.03, 0.31, HZB + 0.24), (x + 0.03, 0.815, HZB + 0.765), IRON)))
        add(box("ware-shelf", (0.2, 1.7, HZB + 0.18), (2.2, 1.74, HZB + 0.42), BOARD))
        for k in range(8):
            sheath(f"shelf-sheath{k}", 0.35 + k * 0.24, 1.68, HZB + 0.4, 0.3, objects, SHEATH if k % 2 else SHEATH_RED)
    # The sign: a great knife on its bracket.
    sx = HX0 + 0.06
    add(sharp(log("sign-arm", (sx, 2.62, HZF + 0.03), (sx, 2.62, HZF + 0.56), 0.025, IRON, 6)))
    add(sharp(prism_z("sign-blade", [(HZF + 0.24, 2.55), (HZF + 0.38, 2.55), (HZF + 0.38, 1.98), (HZF + 0.33, 1.85), (HZF + 0.24, 2.05)],
                      sx - 0.012, sx + 0.012, STEEL)))
    add(sharp(box("sign-grip", (sx - 0.022, 2.33, HZF + 0.22), (sx + 0.022, 2.6, HZF + 0.4), HORN_PALE)))


def forge(objects, high):
    add = objects.append
    t = 0.42
    zr = (FZ0 + FZ1) / 2
    add(box("forge-floor", (FX0 + t, 0, FZ0 + t), (FX1 - t, GROUND + 0.03, FZ1), FLOOR))
    add(box("forge-back", (FX0, 0, FZ0), (FX1, FEAVE, FZ0 + t), STONE))
    door, window = (-4.7, -3.0, 0, 2.2), (-2.45, -1.55, 1.1, 2.0)
    b.wall_pieces("forge-front", "x", FX0, FX1, FZ1 - t, FZ1, 0, FEAVE, [door, window], STONE, objects)
    for x0, x1, out in ((FX0, FX0 + t, -1), (FX1 - t, FX1, 1)):
        b.wall_pieces(f"forge-end{out}", "z", FZ0 + t, FZ1 - t, x0, x1, 0, FEAVE, [], STONE, objects)
        add(prism_z(f"forge-gable{out}", [(FZ0, FEAVE), (FZ1, FEAVE), (zr, FRIDGE)], x0, x1, STONE))
    for o in (door, window):
        add(sharp(box(f"forge-lintel{o[0]:+.1f}", (o[0] - 0.18, o[3], FZ1 - t - 0.01), (o[1] + 0.18, o[3] + 0.2, FZ1 + 0.015), OAK)))
    b.roof("forge", "x", FX0, FX1, FZ0, FZ1, FEAVE, FRIDGE, 0.0, 0.03, objects, high)
    # The hearth against the back wall with its hood and stack; bellows to the west, the anvil before it.
    hx0, hx1, hz0, hz1 = -4.3, -3.2, FZ0 + t, FZ0 + t + 0.95
    hx = (hx0 + hx1) / 2
    add(box("hearth", (hx0, 0, hz0), (hx1, 0.78, hz1), b.BRICK))
    add(sharp(box("hearth-bed", (hx0 + 0.15, 0.78, hz0 + 0.1), (hx1 - 0.15, 0.82, hz1 - 0.12), CHARCOAL)))
    add(sharp(dome("hearth-embers", (hx, 0.81, hz0 + 0.45), 0.24, 0.2, 0.09, EMBER, segments=10 if high else 6, rings=3 if high else 2)))
    add(sharp(prism("hearth-hood", [(hx0, 1.75), (hx1, 1.75), (hx1 - 0.25, 2.45), (hx0 + 0.25, 2.45)], hz0, hz0 + 0.85, b.PLASTER)))
    stack = box("forge-stack", (hx - 0.32, 2.4, hz0), (hx + 0.32, FRIDGE + 0.95, hz0 + 0.55), b.BRICK)
    cut(stack, (hx - 0.15, FRIDGE + 0.4, hz0 + 0.13), (hx + 0.15, FRIDGE + 1.2, hz0 + 0.42))
    add(stack)
    bellows_x("bellows", hx0, hx0 - 0.95, hz0 + 0.45, objects, high)
    ax, az = -3.55, -2.95
    add(sharp(cylinder("anvil-block", (ax, 0, az), 0.24, 0.5, props.BARK, segments=10 if high else 6)))
    add(sharp(box("anvil-foot", (ax - 0.12, 0.5, az - 0.08), (ax + 0.12, 0.62, az + 0.08), IRON)))
    add(sharp(box("anvil-face", (ax - 0.2, 0.62, az - 0.075), (ax + 0.2, 0.74, az + 0.075), IRON)))
    objects.extend(props.vessel("quench-tub", (-2.35, GROUND + 0.03, -3.9), 0.24, 0.28, 0.5, high))
    if high:
        add(sharp(log("hammer-haft", (ax - 0.05, 0.765, az + 0.02), (ax + 0.22, 0.765, az + 0.12), 0.013, OAK, 6)))
        add(sharp(box("hammer-head", (ax - 0.09, 0.74, az - 0.02), (ax - 0.02, 0.79, az + 0.07), IRON)))
        for k in range(5):
            # Forged blades cooling on the hearth's edge, bar stock behind them.
            add(sharp(box(f"rough-blade{k}", (hx0 + 0.08 + k * 0.2, 0.78, hz1 - 0.1), (hx0 + 0.1 + k * 0.2, 0.79, hz1 + 0.12), IRON)))
        for k in range(6):
            z = FZ0 + t + 0.12 + k * 0.05
            add(sharp(log(f"bar{k}", (FX1 - t - 0.08, 0.08, z + 0.5), (FX1 - t - 0.05, 1.9, z + 0.25), 0.011, IRON, 4)))
        objects.extend(props.basket("charcoal-basket", (-2.45, GROUND + 0.03, -3.05), 0.22, 0.28, 0.32, high, CHARCOAL))


def work_shed(objects, high):
    add = objects.append
    rng = random.Random(SEED)
    add(box("shed-floor", (GX0, 0, GZ0), (GX1, GROUND + 0.02, GZ1), GRITTY))
    b.lean_to("shed", GX0, GX1, GZ0, GZ1, 3.15, 2.45, objects, (GX0 + 0.12, 1.45, 3.7, GX1 - 0.12))
    add(box("shed-back", (GX0, 0, GZ0), (GX1, 3.1, GZ0 + 0.08), BOARD))
    add(sharp(prism_z("shed-end", [(GZ0, 0), (GZ1 - 0.2, 0), (GZ1 - 0.2, 2.45), (GZ0, 3.12)], GX1 - 0.08, GX1, BOARD)))
    # The great grindstone in its trough: the grinder's plank over it, the crank for the lad who turns it.
    gx, gz, R = 4.75, -3.65, 0.5
    seg = 24 if high else 10
    for dx in (-0.3, 0.3):
        add(sharp(box(f"grind-post{dx}", (gx + dx - 0.06, 0.05, gz - 0.12), (gx + dx + 0.06, 0.78, gz + 0.12), OAK)))
    for n, lo, hi in (("a", (gx - 0.2, 0.05, gz - 0.7), (gx - 0.15, 0.45, gz + 0.7)), ("b", (gx + 0.15, 0.05, gz - 0.7), (gx + 0.2, 0.45, gz + 0.7)),
                      ("c", (gx - 0.15, 0.05, gz - 0.7), (gx + 0.15, 0.45, gz - 0.65)), ("d", (gx - 0.15, 0.05, gz + 0.65), (gx + 0.15, 0.45, gz + 0.7))):
        add(sharp(box(f"grind-trough-{n}", lo, hi, BOARD)))
    add(sharp(box("grind-water", (gx - 0.15, 0.05, gz - 0.65), (gx + 0.15, 0.36, gz + 0.65), props.WATER)))
    wheel = log("grindstone", (gx - 0.085, 0.72, gz), (gx + 0.085, 0.72, gz), R, GRIT, seg)
    add(sharp(wheel))
    add(sharp(log("grind-axle", (gx - 0.4, 0.72, gz), (gx + 0.5, 0.72, gz), 0.028, IRON, 6)))
    add(sharp(log("grind-crank", (gx + 0.48, 0.72, gz), (gx + 0.48, 0.98, gz + 0.16), 0.02, IRON, 5)))
    add(sharp(log("grind-handle", (gx + 0.46, 0.98, gz + 0.16), (gx + 0.72, 0.98, gz + 0.16), 0.022, OAK, 6)))
    add(sharp(box("grind-seat", (gx - 0.14, 0.86, gz + 0.72), (gx + 0.14, 0.92, gz + 1.15), BOARD)))
    for z in (gz + 0.8, gz + 1.08):
        add(sharp(box(f"grind-seat-leg{z:.2f}", (gx - 0.1, 0.05, z - 0.03), (gx + 0.1, 0.86, z + 0.03), OAK)))
    # A smaller stone for the edge.
    add(sharp(log("whetstone", (3.0, 0.62, -4.3), (3.1, 0.62, -4.3), 0.26, GRIT, 16 if high else 8)))
    for dx in (-0.09, 0.19):
        add(sharp(box(f"whet-post{dx}", (3.0 + dx - 0.03, 0.05, -4.4), (3.0 + dx + 0.03, 0.68, -4.2), OAK)))
    # The hafting bench along the open front of the west bays: a clamp, bow drill, handle blanks and half-made knives.
    bx0, bx1, bz0, bz1, by = -0.35, 2.3, -4.05, -3.45, 0.86
    add(box("haft-bench", (bx0, by - 0.07, bz0), (bx1, by, bz1), OAK))
    for x in (bx0 + 0.12, bx1 - 0.12):
        add(sharp(box(f"haft-leg{x:+.1f}", (x - 0.05, 0.05, bz0 + 0.05), (x + 0.05, by - 0.07, bz1 - 0.05), OAK)))
    paints = (BONE, HORN, BOXWOOD, HORN_PALE)
    for k in range(10 if high else 4):
        m = 10 if high else 4
        x = bx0 + 0.25 + (bx1 - bx0 - 0.9) * k / (m - 1)
        knife(f"bench-knife{k}", (x, by, bz1 - 0.3), 0.27, objects, paints[k % 4], high, yaw=math.pi / 2 + rng.uniform(-0.15, 0.15))
    if high:
        for k in range(12):
            p = paints[k % 4]
            x, z = bx1 - 0.55 + (k % 4) * 0.11, bz0 + 0.1 + (k // 4) * 0.05
            add(sharp(box(f"blank{k}", (x, by + (k // 8) * 0.03, z), (x + 0.1, by + 0.028 + (k // 8) * 0.03, z + 0.035), p)))
        add(sharp(box("clamp", (bx0 + 0.08, by, bz1 - 0.2), (bx0 + 0.2, by + 0.16, bz1 - 0.08), OAK)))
        add(sharp(log("drill", (bx0 + 0.55, by + 0.01, bz0 + 0.12), (bx0 + 0.55, by + 0.3, bz0 + 0.12), 0.01, IRON, 5)))
        add(sharp(cylinder("drill-bobbin", (bx0 + 0.55, by + 0.12, bz0 + 0.12), 0.025, 0.08, OAK, segments=8)))
        add(sharp(log("drill-bow", (bx0 + 0.35, by + 0.16, bz0 + 0.16), (bx0 + 0.85, by + 0.16, bz0 + 0.16), 0.009, OAK, 5)))
        add(sharp(cylinder("rivet-dish", (bx0 + 0.95, by, bz0 + 0.12), 0.07, 0.025, BRASS, segments=10)))
        add(sharp(cylinder("bench-stool", (0.7, 0.45, bz1 + 0.35), 0.17, 0.05, BOARD, segments=10)))
        for a in (0.4, 2.5, 4.6):
            add(sharp(log(f"stool-leg{a}", (0.7 + math.cos(a) * 0.1, 0.45, bz1 + 0.35 + math.sin(a) * 0.1),
                          (0.7 + math.cos(a) * 0.17, 0.06, bz1 + 0.35 + math.sin(a) * 0.17), 0.02, OAK, 5)))
    # On the back wall: saws and files on a rail, finished blades, sheaths drying on pegs.
    add(sharp(box("tool-rail", (GX0 + 0.3, 1.72, GZ0 + 0.08), (2.6, 1.79, GZ0 + 0.13), OAK)))
    for k in range(14 if high else 6):
        m = 14 if high else 6
        x = GX0 + 0.45 + 3.0 * k / (m - 1)
        if k % 3 == 0:
            sheath(f"peg-sheath{k}", x, 1.74, GZ0 + 0.15, 0.32, objects, SHEATH)
        else:
            add(sharp(box(f"hung-blade{k}", (x - 0.014, 1.4, GZ0 + 0.135), (x + 0.014, 1.72, GZ0 + 0.142), STEEL if k % 3 == 1 else IRON)))


def yard(objects, high):
    add = objects.append
    rng = random.Random(SEED + 1)
    add(box("cobbles", (GATE[0] - 0.2, GROUND - 0.02, FZ1), (GATE[1] + 0.15, GROUND + 0.015, PZ), b.COBBLE))
    add(box("yard-path", (GATE[1] + 0.15, GROUND - 0.02, GZ1 + 0.15), (2.6, GROUND + 0.015, HZB), b.COBBLE))
    b.cart_gate(GATE[0], GATE[1], PZ, objects, high, height=2.35)
    b.fence("fence-front-e", (HX1, PZ - 0.1), (PX, PZ), objects, high)
    b.fence("fence-front-m", (GATE[1] + 0.2, PZ - 0.1), (HX0, PZ), objects, False)
    b.fence("fence-front-w", (-PX, PZ - 0.1), (GATE[0] - 0.2, PZ), objects, False)
    b.fence("fence-east", (PX - 0.1, -PZ), (PX, PZ - 0.1), objects, high)
    b.fence("fence-west", (-PX, FZ1 + 0.02), (-PX + 0.1, PZ - 0.1), objects, high)
    # Horns heaped as they came from the butcher, the tub they soak in, pressed plates drying on a rack.
    hx, hz = 4.6, 0.9
    add(dome("horn-heap-core", (hx, GROUND, hz), 0.55, 0.5, 0.26, HORN, segments=10 if high else 6, rings=3 if high else 2))
    for k in range(26 if high else 7):
        a, r = rng.uniform(0, 2 * math.pi), rng.uniform(0.05, 0.62)
        y = GROUND + max(0.0, 0.25 * (1 - (r / 0.55) ** 2)) - 0.02
        horn(f"horn{k}", (hx + math.cos(a) * r, max(GROUND, y), hz + math.sin(a) * r), rng.uniform(0.26, 0.4), rng.uniform(0, 6.28), objects, high,
             HORN if k % 3 else HORN_PALE)
    objects.extend(props.vessel("soak-tub", (3.55, GROUND, 0.75), 0.36, 0.42, 0.5, high))
    rx0, rx1, rz = 3.3, 5.3, 2.7
    for x in (rx0, rx1):
        add(sharp(box(f"rack-post{x}", (x - 0.04, 0, rz - 0.04), (x + 0.04, 1.45, rz + 0.04), OAK)))
    for y in (0.75, 1.35):
        add(sharp(log(f"rack-rail{y}", (rx0, y, rz), (rx1, y, rz), 0.022, OAK, 6)))
        for k in range(9 if high else 3):
            x = rx0 + 0.2 + (rx1 - rx0 - 0.4) * k / (8 if high else 2)
            w = 0.075 if high else 0.2
            add(sharp(box(f"horn-plate{y}{k}", (x - w, y - 0.36, rz + 0.022), (x + w, y - 0.02, rz + 0.032), HORN_PALE if k % 2 else HORN)))
    objects.extend(props.woodpile("firewood", 5.1, 5.8, -1.7, -0.3, 0.9, high, base=GROUND, along="x", seed=4, stakes=True))
    objects.extend(props.cask("water-butt", (1.9, GROUND, 0.02), "hogshead", high))
    if high:
        for k, (x, z) in enumerate(((-5.6, -1.2), (-5.5, -0.65))):
            objects.extend(props.sack(f"charcoal-sack{k}", (x, GROUND, z), high, yaw=0.7 * k, height=0.66, girth=0.24))
        objects.extend(props.vessel("bucket", (2.45, GROUND, -0.1), 0.13, 0.15, 0.3, high, ears=True))


def build(level="high"):
    high = level == "high"
    objects = []
    ground = box("plot", (-PX, 0, -PZ), (PX, GROUND, PZ), b.EARTH)
    ground["bevel"] = False
    objects.append(ground)
    shop(objects, high)
    forge(objects, high)
    work_shed(objects, high)
    yard(objects, high)
    for obj in objects:
        if obj.name.startswith(("plot", "cobbles", "yard-path", "shed-floor", "shed-back")):
            obj["max_edge"] = 2.0 if high else 99
    finish(objects, max_edge=1.2 if high else 5.0, bevel_width=0.018 if high else 0.0)
    soot = [(mv(-3.75, FRIDGE + 0.95, FZ0 + 0.7), 1.1, 0.8), (mv(-3.75, 1.7, FZ0 + 0.9), 1.6, 0.7), (mv(0.9, RIDGE_Y + 0.85, HZB + 0.4), 0.9, 0.6)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level, "source": "assets-src/models/cutlery.py"}
    return objects, soot, meta
