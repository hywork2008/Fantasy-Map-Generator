"""Butcher's burgage (MV family `medieval.trade-workshop.dedicated-butchery`), the late medieval form.

Designed from the record, not from any other MV model:
- York's Great Flesh Shambles, a butchers' street since Domesday: timber-framed houses of about 1350-1475 with jettied
  floors over the street, the meat set out on shelves at the shop windows and hung from hooks above them, and
  slaughterhouses behind the shops (Wikipedia "The Shambles"; York Civic Trust). The one behind 37-8 The Shambles was a
  single-storeyed timber-framed building thought to be of the 14th century (York HER MYO4557).
- The street front: an unglazed window whose lower shutter came down as a stall-board (Clark, "The Shop Within?",
  Architectural History 43, 2000; Bennell, LAMAS 40).
- Washing down ran to the street: York's butchers' water ran along the channel in the middle of the Shambles. Hence the
  paved gutter from the slaughterhouse out through the gate.
- Beasts came in on the hoof, so there is a gate wide enough to drive them and a pen for the few awaiting slaughter.
  Hides went to the tanner and fat to the chandler; salted hides folded in a lean-to and tubs for fat stand for that.
- The windlass, scalding copper, trough, scraping bench and blocks are the plain gear the work needed; their places in the yard are
  a reasoned layout, not taken from one excavated plot.

The model keeps CE's contract (opusTradeProfiles.ts `OPUS_BUTCHERY`): the 16 x 13 m plot filled exactly, the shop door
at x = -1.65 (1.1 m clear) and the stock gate at x 2.3..5.3 on the street edge (+z, z = 6.5), height under 10.2 m.
"""

import math

import bmesh

import burgage as b
import props
from burgage import BOARD, GROUND, IRON, OAK, PLASTER, PLINTH
from frame import framed_wall
from kit import _link, box, cylinder, dome, finish, log, mv, prism_z
from masonry import sharp

MODEL_ID = "trade-workshop.dedicated-butchery"
SEED = 57
LEVELS = ("low", "high")

FLAGS = {"rgb": (0.5, 0.48, 0.44), "vary": 0.14, "grime": 0.0, "freq": 7.0}
WET = {"rgb": (0.33, 0.31, 0.28), "vary": 0.12, "grime": 0.0, "freq": 9.0}
MEAT = {"rgb": (0.56, 0.3, 0.25), "vary": 0.2, "grime": 0.0, "freq": 9.0}
FAT = {"rgb": (0.88, 0.76, 0.62), "vary": 0.1, "grime": 0.0, "freq": 10.0}
HAM = {"rgb": (0.6, 0.38, 0.24), "vary": 0.14, "grime": 0.0, "freq": 9.0}
SAUSAGE = {"rgb": (0.55, 0.3, 0.22), "vary": 0.1, "grime": 0.0}
HIDE = {"rgb": (0.5, 0.36, 0.24), "vary": 0.25, "grime": 0.0, "freq": 5.0}
HIDE_PALE = {"rgb": (0.78, 0.7, 0.56), "vary": 0.12, "grime": 0.0, "freq": 6.0}
SALT = {"rgb": (0.92, 0.91, 0.88), "vary": 0.04, "grime": 0.0}
STRAW = {"rgb": (0.72, 0.61, 0.36), "vary": 0.2, "grime": 0.0, "freq": 14.0}
HAY = {"rgb": (0.56, 0.55, 0.3), "vary": 0.2, "grime": 0.0, "freq": 12.0}
DUNG = {"rgb": (0.34, 0.26, 0.17), "vary": 0.25, "grime": 0.0, "freq": 9.0}
HOT = {"rgb": (0.46, 0.5, 0.49), "vary": 0.05, "grime": 0.0, "ao": 0.4}
BRASS = {"rgb": (0.72, 0.56, 0.26), "vary": 0.08, "grime": 0.0, "ao": 0.6}

PX, PZ = 8.0, 6.5
# Shop-house on the street, eaves to the front.
HX0, HX1, HZB, HZF, HZJ = -7.75, 1.75, 0.9, 5.85, 6.3
EAVE, RIDGE_Y = 5.25, 8.5
DOOR = (-2.25, -1.05)
SHOPS = ((-7.2, -5.15, 0.85, 2.2), (-4.75, -2.7, 0.85, 2.2))
GATE = (2.3, 5.3)
# Slaughterhouse along the back of the plot, west; its east bays open to the yard.
SX0, SX1, SZ0, SZ1, SEAVE, SRIDGE = -7.85, 2.0, -6.4, -2.55, 2.6, 4.45
OPEN_X = -3.2
GUTTER_X = -0.55


def lathe(name, x, z, profile, paint, seg, flat=1.0, yaw=0.0):
    """A body of revolution about a vertical line through (x, z): profile [(y, r), ...] downward; `flat` narrows it."""
    bm = bmesh.new()
    ca, sa = math.cos(yaw), math.sin(yaw)
    rings = []
    for y, r in profile:
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            u, v = math.cos(a) * r, math.sin(a) * r * flat
            ring.append(bm.verts.new(mv(x + u * ca - v * sa, y, z + u * sa + v * ca)))
        rings.append(ring)
    for p, q in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new([p[k], p[j], q[j], q[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 70
    return obj


def side(name, x, y, z, length, objects, high, yaw=0.0):
    """A dressed side of meat hung by the shank from a hook at y."""
    s = length
    prof = [(y - 0.07, 0.03), (y - 0.16 * s, 0.05), (y - 0.3 * s, 0.12), (y - 0.5 * s, 0.13), (y - 0.75 * s, 0.17), (y - 0.92 * s, 0.13),
            (y - s, 0.06)]
    seg = 9 if high else 5
    if not high:
        prof = [prof[0], prof[2], prof[4], prof[6]]
    objects.append(lathe(f"{name}-side", x, z, prof, MEAT, seg, flat=0.55, yaw=yaw))
    if high:
        # The fat of the back lies along one face.
        fat = [(yy, r * 0.93) for yy, r in prof[2:]]
        objects.append(lathe(f"{name}-fat", x + 0.022 * math.sin(yaw), z - 0.022 * math.cos(yaw), fat, FAT, seg, flat=0.55, yaw=yaw))
        objects.append(sharp(log(f"{name}-hook", (x, y + 0.05, z), (x, y - 0.1, z), 0.009, IRON, 5)))


def ham(name, x, y, z, objects, high):
    prof = [(y, 0.02), (y - 0.1, 0.03), (y - 0.2, 0.08), (y - 0.32, 0.1), (y - 0.4, 0.05)]
    objects.append(lathe(name, x, z, prof if high else prof[::2], HAM, 8 if high else 5, flat=0.7))


def joint(name, x, y, z, rx, ry, rz, paint, objects, high):
    """A cut joint lying on a board."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=8 if high else 5, v_segments=5 if high else 3, radius=1.0)
    for v in bm.verts:
        v.co = mv(x + v.co.x * rx, y + ry * 0.85 + max(v.co.z, -0.85) * ry, z + v.co.y * rz)
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 60
    objects.append(obj)


def block(name, x, z, objects, high, r=0.3, h=0.72):
    """A chopping block: a round of a trunk on three legs."""
    seg = 12 if high else 7
    objects.append(sharp(cylinder(f"{name}-top", (x, h - 0.34, z), r, 0.34, props.END_GRAIN, segments=seg)))
    objects.append(sharp(cylinder(f"{name}-bark", (x, h - 0.33, z), r + 0.012, 0.29, props.BARK, segments=seg)))
    for k in range(3):
        a = 0.4 + 2 * math.pi * k / 3
        objects.append(sharp(log(f"{name}-leg{k}", (x + math.cos(a) * r * 0.6, h - 0.3, z + math.sin(a) * r * 0.6),
                                 (x + math.cos(a) * r * 1.0, 0.04, z + math.sin(a) * r * 1.0), 0.04, OAK, 6 if high else 4)))


def cleaver(name, x, y, z, objects):
    objects.append(sharp(box(f"{name}-blade", (x, y, z - 0.004), (x + 0.2, y + 0.1, z + 0.004), IRON)))
    objects.append(sharp(box(f"{name}-handle", (x + 0.2, y + 0.055, z - 0.012), (x + 0.33, y + 0.085, z + 0.012), OAK)))


def shop(objects, high):
    add = objects.append
    b.shop_house(objects, high, ridge_axis="x", x0=HX0, x1=HX1, zb=HZB, zf=HZF, zj=HZJ, eave=EAVE, ridge=RIDGE_Y, door=DOOR,
                 shops=SHOPS, back_door=(-2.2, -1.1), chimney=-0.35,
                 windows=((-6.9, -5.4, 3.7, 4.6), (-3.9, -2.4, 3.7, 4.6), (-0.6, 0.7, 3.7, 4.6)),
                 ground_windows=((-0.3, 1.0, 1.3, 2.1),))
    for i, (x0, x1, ya, yb) in enumerate(SHOPS):
        # The hook rail under the head of the window and the meat on it; joints on the board.
        zr = HZF + 0.12
        add(sharp(log(f"hook-rail{i}", (x0 + 0.05, yb - 0.09, zr), (x1 - 0.05, yb - 0.09, zr), 0.022, IRON, 6)))
        n = 5 if high else 3
        for k in range(n):
            x = x0 + 0.25 + (x1 - x0 - 0.5) * k / (n - 1)
            if (k + i) % 2 == 0:
                side(f"shop-side{i}{k}", x, yb - 0.1, zr, 0.78, objects, high, yaw=0.3 * (k - 2))
            else:
                ham(f"shop-ham{i}{k}", x, yb - 0.1, zr, objects, high)
        m = 4 if high else 2
        for k in range(m):
            x = x0 + 0.3 + (x1 - x0 - 0.6) * k / (m - 1)
            joint(f"shop-joint{i}{k}", x, ya, HZF + 0.26, 0.15, 0.065, 0.11, FAT if (k + i) % 3 == 0 else MEAT, objects, high)
    if high:
        # Links of sausage looped along the second window's rail, a counter block with its cleaver, a balance.
        x0, x1, ya, yb = SHOPS[1]
        for k in range(10):
            x = x0 + 0.65 + k * 0.075
            y = yb - 0.14 - 0.2 * math.sin(math.pi * (k + 0.5) / 10)
            y2 = yb - 0.14 - 0.2 * math.sin(math.pi * (k + 1.3) / 10)
            add(sharp(log(f"sausage{k}", (x, y, HZF + 0.2), (x + 0.066, y2, HZF + 0.2), 0.018, SAUSAGE, 6)))
        block("shop-block", -5.9, HZF - 1.2, objects, high, h=1.05)
        cleaver("shop-cleaver", -6.0, 1.05, HZF - 1.2, objects)
        block("shop-block2", -3.6, HZF - 1.2, objects, high, h=1.05)
        add(box("shop-shelf", (-7.4, 1.6, HZB + 0.18), (-3.0, 1.65, HZB + 0.5), BOARD))
        for k in range(6):
            joint(f"shelf-joint{k}", -7.1 + k * 0.72, 1.65, HZB + 0.34, 0.16, 0.08, 0.11, HAM if k % 2 else FAT, objects, high)
    # The sign: a cleaver of board on a bracket.
    sx = HX1 - 0.05
    add(sharp(log("sign-arm", (sx, 2.62, HZF + 0.03), (sx, 2.62, HZF + 0.6), 0.025, IRON, 6)))
    add(sharp(box("sign-blade", (sx - 0.015, 2.2, HZF + 0.2), (sx + 0.015, 2.5, HZF + 0.55), IRON)))
    add(sharp(box("sign-grip", (sx - 0.02, 2.4, HZF + 0.05), (sx + 0.02, 2.47, HZF + 0.2), OAK)))


def slaughterhouse(objects, high):
    add = objects.append
    zr = (SZ0 + SZ1) / 2
    add(box("killing-floor", (OPEN_X, 0, SZ0 + 0.16), (SX1, 0.09, SZ1), FLAGS))
    add(box("hanging-floor", (SX0, 0, SZ0), (OPEN_X, 0.12, SZ1), PLINTH))
    if high:
        # Joints of the paving, and a ring in the floor to hold a beast's halter.
        for k in range(1, 7):
            x = OPEN_X + (SX1 - OPEN_X) * k / 7
            add(sharp(box(f"flag-joint-x{k}", (x - 0.008, 0.09, SZ0 + 0.2), (x + 0.008, 0.092, SZ1), WET)))
        for k in range(1, 5):
            z = SZ0 + (SZ1 - SZ0) * k / 5
            add(sharp(box(f"flag-joint-z{k}", (OPEN_X, 0.09, z - 0.008), (SX1, 0.092, z + 0.008), WET)))
        ring = [(1.0 + 0.09 * math.cos(math.pi * k / 4), 0.11, -3.9 + 0.09 * math.sin(math.pi * k / 4)) for k in range(9)]
        for k in range(8):
            add(sharp(log(f"floor-ring{k}", ring[k], ring[k + 1], 0.012, IRON, 5)))
    framed_wall("s-back", "x", SX0, SX1, SZ0, -1, 0.12, SEAVE, [(-6.6, -5.6, 1.5, 2.2, True)], objects, high)
    framed_wall("s-west", "z", SZ0, SZ1, SX0, -1, 0.12, SEAVE, [], objects, high)
    framed_wall("s-east", "z", SZ0, SZ1, SX1, 1, 0.12, SEAVE, [(-4.4, -3.2, 0.12, 2.15, True)], objects, high)
    framed_wall("s-front", "x", SX0, OPEN_X, SZ1, 1, 0.12, SEAVE, [(-7.2, -6.0, 1.1, 2.1, True), (-4.9, -3.9, 0.12, 2.15, True)], objects, high)
    if high:
        # The hanging room's windows are slatted for the draught.
        for k in range(1, 6):
            x = -7.2 + 1.2 * k / 6
            add(sharp(box(f"slat{k}", (x - 0.03, 1.1, SZ1 - 0.1), (x + 0.03, 2.1, SZ1 - 0.04), OAK)))
    for x in (-0.75, SX1 - 0.11):
        # The corner post stands a little proud of the end of the east wall.
        d = 0.0 if x < 0 else 0.04
        add(box(f"bay-post{x:+.1f}", (x - 0.11 - d, 0.05, SZ1 - 0.22), (x + 0.11 + d, SEAVE - 0.2, SZ1 + d / 2), OAK))
        if high:
            for s in (-1, 1):
                if x + s * 0.7 < SX1:
                    add(sharp(log(f"bay-brace{x:+.1f}{s}", (x + s * 0.08, SEAVE - 0.8, SZ1 - 0.11), (x + s * 0.62, SEAVE - 0.2, SZ1 - 0.11), 0.05, OAK, 6)))
    add(box("bay-plate", (OPEN_X, SEAVE - 0.2, SZ1 - 0.22), (SX1, SEAVE, SZ1 + 0.02), OAK))
    for x, out in ((SX0, -1), (SX1, 1)):
        x0, x1 = sorted((x, x - out * 0.12))
        add(prism_z(f"s-gable{out}", [(SZ0, SEAVE), (SZ1, SEAVE), (zr, SRIDGE)], x0, x1, BOARD if out > 0 else PLASTER))
        t0, t1 = sorted((x - out * 0.08, x + out * 0.03))
        add(sharp(box(f"s-tie{out}", (t0, SEAVE - 0.05, SZ0), (t1, SEAVE + 0.13, SZ1), OAK)))
    b.roof("slaughter", "x", SX0, SX1, SZ0, SZ1, SEAVE, SRIDGE, 0.03, 0.08, objects, high)
    # Open trusses over the bays: ties seen from the yard.
    for x in (OPEN_X, -0.75):
        add(sharp(box(f"bay-tie{x:+.1f}", (x - 0.09, SEAVE - 0.18, SZ0), (x + 0.09, SEAVE + 0.02, SZ1), OAK)))
    # The windlass: a roller between two posts, its rope over the beam above to a spreader with a dressed side.
    wx0, wx1, wz = -2.7, -1.0, -5.4
    for x in (wx0, wx1):
        add(sharp(box(f"windlass-post{x:+.1f}", (x - 0.07, 0.09, wz - 0.07), (x + 0.07, 2.95, wz + 0.07), OAK)))
    add(sharp(log("windlass-beam", (wx0 - 0.1, 2.9, wz), (wx1 + 0.1, 2.9, wz), 0.08, OAK, 8 if high else 5)))
    add(sharp(log("windlass-roller", (wx0 - 0.25, 1.05, wz + 0.12), (wx1 + 0.12, 1.05, wz + 0.12), 0.085, OAK, 10 if high else 6)))
    for a in (0.3, 1.87):
        add(sharp(log(f"windlass-bar{a}", (wx0 - 0.2, 1.05 + math.cos(a) * 0.4, wz + 0.12 + math.sin(a) * 0.4),
                      (wx0 - 0.2, 1.05 - math.cos(a) * 0.4, wz + 0.12 - math.sin(a) * 0.4), 0.025, OAK, 5)))
    add(sharp(log("windlass-rope", (-1.55, 1.1, wz + 0.2), (-1.55, 2.95, wz + 0.09), 0.014, props.CORD, 5)))
    add(sharp(log("hoist-rope", (-1.9, 2.95, wz - 0.09), (-1.9, 2.55, wz - 0.02), 0.014, props.CORD, 5)))
    add(sharp(log("spreader", (-2.3, 2.52, wz - 0.02), (-1.5, 2.52, wz - 0.02), 0.03, OAK, 6)))
    for s in (-1, 1):
        side(f"hoisted{s}", -1.9 + s * 0.26, 2.52, wz - 0.02, 1.5, objects, high, yaw=0.5 * s)
    # Sides hanging in the closed room, seen through its door and slats.
    add(sharp(log("hang-rail", (SX0 + 0.2, 2.35, -4.3), (OPEN_X - 0.1, 2.35, -4.3), 0.035, OAK, 6)))
    for k in range(6 if high else 3):
        side(f"hung{k}", -7.2 + k * (0.7 if high else 1.4), 2.32, -4.3, 1.35, objects, high, yaw=1.2)
    # Blocks, tubs and pails on the killing floor, clear of the way from the yard.
    block("floor-block", 1.2, -5.3, objects, high, r=0.33)
    cleaver("floor-cleaver", 1.05, 0.72, -5.3, objects)
    for k, (x, z) in enumerate(((0.35, -5.75), (-0.35, -5.85))):
        objects.extend(props.vessel(f"offal-tub{k}", (x, 0.09, z), 0.27, 0.32, 0.4, high, water=False))
        joint(f"tub-fat{k}", x, 0.3, z, 0.24, 0.09, 0.24, FAT if k else MEAT, objects, high)
    objects.extend(props.vessel("floor-pail", (-0.15, 0.09, -5.2), 0.13, 0.15, 0.28, high, ears=True))
    if high:
        add(sharp(log("poleaxe", (1.75, 0.1, -5.9), (1.8, 1.45, -6.15), 0.02, OAK, 6)))
        add(sharp(box("poleaxe-head", (1.72, 1.36, -6.2), (1.88, 1.46, -6.08), IRON)))
        add(sharp(log("knife-rail", (0.2, 1.65, SZ0 + 0.22), (1.6, 1.65, SZ0 + 0.22), 0.02, OAK, 5)))
        for k in range(5):
            x = 0.4 + k * 0.25
            add(sharp(box(f"rail-knife{k}", (x - 0.012, 1.3, SZ0 + 0.21), (x + 0.012, 1.5, SZ0 + 0.216), IRON)))
            add(sharp(box(f"rail-grip{k}", (x - 0.014, 1.5, SZ0 + 0.2), (x + 0.014, 1.63, SZ0 + 0.225), OAK)))


def scalding(objects, high):
    """The scalding shed in the back corner: the copper on its furnace, the long trough and the scraping bench."""
    add = objects.append
    x0, x1, z0, z1 = 3.7, 7.9, -6.4, -4.1
    b.lean_to("scald", x0, x1, z0, z1, 3.05, 2.4, objects, (x0 + 0.12, x1 - 0.12))
    add(box("scald-floor", (x0, 0, z0), (x1, 0.07, z1), FLAGS))
    b.furnace("scald-furnace", 6.3, 7.75, -6.3, -4.95, 4.4, objects, high, HOT)
    add(sharp(box("scald-trough-base", (4.0, 0.07, -6.0), (5.7, 0.3, -5.3), BOARD)))
    for n, lo, hi in (("a", (3.95, 0.3, -6.05), (5.75, 0.72, -5.99)), ("b", (3.95, 0.3, -5.31), (5.75, 0.72, -5.25)),
                      ("c", (3.95, 0.3, -5.99), (4.01, 0.72, -5.31)), ("d", (5.69, 0.3, -5.99), (5.75, 0.72, -5.31))):
        add(sharp(box(f"scald-trough-{n}", lo, hi, BOARD)))
    add(sharp(box("scald-water", (4.01, 0.3, -5.99), (5.69, 0.6, -5.31), HOT)))
    add(box("scrape-bench", (4.0, 0.52, -4.95), (5.5, 0.6, -4.45), BOARD))
    for x in (4.12, 5.38):
        add(sharp(box(f"scrape-leg{x}", (x - 0.05, 0.07, -4.9), (x + 0.05, 0.52, -4.5), OAK)))
    objects.extend(props.woodpile("firewood", 2.35, 3.05, -6.2, -4.7, 0.95, high, base=GROUND, along="x", seed=11, stakes=True))
    if high:
        objects.extend(props.vessel("scald-pail", (5.95, 0.07, -4.55), 0.13, 0.15, 0.28, high, ears=True))


def yard(objects, high):
    add = objects.append
    add(box("cobbles", (GATE[0] - 0.25, GROUND - 0.02, -4.1), (GATE[1] + 0.25, GROUND + 0.015, PZ), b.COBBLE))
    add(box("cobbles-back", (-5.6, GROUND - 0.02, SZ1), (GATE[0] - 0.25, GROUND + 0.015, HZB), b.COBBLE))
    # The gutter: from the killing floor across the yard and out under the gate, between low kerbs.
    gz, gx = -0.55, 3.0
    for n, lo, hi in (("a", (GUTTER_X - 0.14, 0.0, gz - 0.14), (GUTTER_X + 0.14, GROUND + 0.02, SZ1 + 0.02)),
                      ("b", (GUTTER_X - 0.14, 0.0, gz - 0.14), (gx + 0.14, GROUND + 0.02, gz + 0.14)),
                      ("c", (gx - 0.14, 0.0, gz - 0.14), (gx + 0.14, GROUND + 0.02, PZ))):
        lo2, hi2 = tuple(map(min, lo, hi)), tuple(map(max, lo, hi))
        add(sharp(box(f"gutter-{n}", lo2, hi2, WET)))
    b.cart_gate(GATE[0], GATE[1], PZ, objects, high, height=2.75)
    b.roof("gate", "x", GATE[0] - 0.3, GATE[1] + 0.3, PZ - 0.5, PZ - 0.12, 2.93, 3.2, 0.03, 0.05, objects, False)
    b.fence("fence-front", (GATE[1] + 0.2, PZ - 0.1), (PX, PZ), objects, high)
    b.fence("fence-front-w", (HX1, PZ - 0.55), (GATE[0] - 0.2, PZ - 0.45), objects, False)
    b.fence("fence-east", (PX - 0.1, -PZ), (PX, PZ - 0.1), objects, high)
    b.fence("fence-back", (SX1 + 0.05, -PZ), (PX - 0.1, -PZ + 0.1), objects, high)
    b.fence("fence-west", (-PX, SZ1 + 0.05), (-PX + 0.1, HZB), objects, high)
    # The pen for beasts awaiting slaughter, with straw, a trough and a rack of hay.
    p0, p1, q0, q1 = 5.75, 7.8, -3.5, 0.3
    b.hurdle("pen-w", (p0, q0), (p0, q1 - 1.2), objects, high)
    b.hurdle("pen-s", (p0, q0), (p1, q0), objects, high)
    b.hurdle("pen-n", (p0, q1), (p1, q1), objects, high)
    # Its hurdle gate stands ajar.
    b.hurdle("pen-gate", (p0, q1), (p0 - 0.35, q1 - 1.05), objects, high)
    add(box("pen-straw", (p0, GROUND - 0.02, q0), (p1, GROUND + 0.03, q1), STRAW))
    add(box("pen-trough", (7.2, GROUND, -2.6), (7.65, 0.45, -1.3), PLINTH))
    add(sharp(box("pen-water", (7.27, 0.4, -2.53), (7.58, 0.456, -1.37), props.WATER)))
    add(dome("pen-hay", (7.3, GROUND, -0.35), 0.5, 0.45, 0.6, HAY, segments=10 if high else 6, rings=4 if high else 2))
    add(dome("dung-heap", (7.0, GROUND, 1.45), 0.75, 0.65, 0.55, DUNG, segments=12 if high else 7, rings=4 if high else 2))
    # Salted hides folded under a lean-to on the west fence, a salt tub, and tubs of fat for the chandler.
    hx0, hx1, hz0, hz1 = -7.9, -5.9, -1.95, 0.35
    for z in (hz0 + 0.1, hz1 - 0.1):
        add(sharp(cylinder(f"hide-post{z:+.1f}", (hx1 - 0.1, GROUND, z), 0.075, 2.0, OAK, segments=8)))
    from kit import slab
    add(slab("hide-roof", [(hx0, 2.65, hz0), (hx0, 2.65, hz1), (hx1 + 0.1, 2.0, hz1), (hx1 + 0.1, 2.0, hz0)], 0.07, b.TILE, up=True))
    add(sharp(box("hide-plate", (hx1 - 0.17, 1.92, hz0), (hx1 - 0.03, 2.04, hz1), OAK)))
    add(box("hide-pallet", (-7.75, GROUND, -1.75), (-6.5, 0.16, -0.65), BOARD))
    for k in range(7 if high else 2):
        t = 0.075 if high else 0.26
        o = 0.05 * ((k * 7) % 3 - 1)
        add(box(f"hide{k}", (-7.65 + o, 0.16 + k * t, -1.65 - o), (-6.6 + o, 0.16 + (k + 1) * t - 0.006, -0.75 - o),
                HIDE if k % 3 else HIDE_PALE))
    objects.extend(props.vessel("salt-tub", (-7.2, GROUND, -0.15), 0.3, 0.34, 0.45, high, water=False))
    add(sharp(dome("salt", (-7.2, 0.36, -0.15), 0.3, 0.3, 0.14, SALT, segments=10 if high else 6, rings=2)))
    objects.extend(props.cask("fat-cask", (-5.5, GROUND, 0.5), "kilderkin", high))
    objects.extend(props.cask("fat-cask2", (-4.95, GROUND, 0.55), "kilderkin", high))
    objects.extend(props.cask("water-butt", (1.25, GROUND, 0.45), "hogshead", high))
    objects.extend(props.handcart("handcart", (6.7, GROUND, 4.3), high, yaw=0.15))


def build(level="high"):
    high = level == "high"
    objects = []
    ground = box("plot", (-PX, 0, -PZ), (PX, GROUND, PZ), b.EARTH)
    ground["bevel"] = False
    objects.append(ground)
    shop(objects, high)
    slaughterhouse(objects, high)
    scalding(objects, high)
    yard(objects, high)
    for obj in objects:
        if obj.name.startswith(("plot", "cobbles", "pen-straw", "killing-floor", "hanging-floor")):
            obj["max_edge"] = 2.0 if high else 99
    finish(objects, max_edge=1.3 if high else 5.0, bevel_width=0.018 if high else 0.0)
    soot = [(mv(7.0, 4.4, -6.1), 1.1, 0.8), (mv(7.0, 1.4, -5.9), 1.2, 0.5), (mv(-0.35, RIDGE_Y + 0.85, HZB + 0.4), 0.9, 0.6)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level, "source": "assets-src/models/butchery.py"}
    return objects, soot, meta
