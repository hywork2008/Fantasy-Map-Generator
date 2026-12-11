"""Cooperage and cask yard (MV family `medieval.trade-workshop.dedicated-cooperage`), the late medieval form.

Designed from the record, not from any other MV model:
- Coopers were a town craft (organised in London by 1298; a 1420 ordinance made each mark his casks), making casks
  of riven oak staves bound with hoops of split hazel or willow; iron hoops came into general use only later. Casks
  of the period survive by the thousand, reused to line wells and cesspits (Leiden study of medieval casks in Dutch
  sites, 1300-1800; Archaeology Magazine, June 2026).
- The work, as the guild trade kept it until the 19th century (K. Kilby, "The Cooper and His Trade", 1971; the
  Nuremberg Hausbuch coopers of the 15th century): staves listed with the axe on a block and shaped with the
  drawknife on a shaving horse, their edges planed on the long jointer, an upturned plane on legs; raised inside a
  raising hoop, the open cask stood over a small fire of shavings in an iron cresset until the staves bent, trussed
  down with the truss hoops, crozed, and headed with boards pinned together and cut round; then hooped.
- So: an open-fronted work shed for the dressing and raising, the firing outside away from the stock, the seasoned
  staves stick-stacked, a rack of hoop rods, and the finished casks in the yard by the gate.

The model keeps CE's spatial contract (dedicatedCooperProfile.ts): the 16 x 13 m site with its floor raised 0.12 m
and the ramp to the street (+Z), the three gates, the stations in their reserved rectangles and every circulation
strip clear up to 2.1 m.
"""

import math
import random

import bmesh
from mathutils import Vector

import props
from frame import framed_wall
from kit import _link, box, cylinder, dome, finish, log, mv, prism, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-cooperage"
SEED = 54
LEVELS = ("low", "high")

EARTH = {"rgb": (0.46, 0.4, 0.31), "vary": 0.18, "grime": 0.0, "freq": 6.0}
SHAVINGS = {"rgb": (0.72, 0.6, 0.42), "vary": 0.15, "grime": 0.0, "freq": 14.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
STAVE = {"rgb": (0.6, 0.47, 0.32), "vary": 0.14, "grime": 0.1, "freq": 9.0}
SEASONED = {"rgb": (0.52, 0.45, 0.36), "vary": 0.16, "streak": 0.2, "grime": 0.1, "freq": 7.0}
CASK = {"rgb": (0.55, 0.41, 0.26), "vary": 0.12, "grime": 0.15, "freq": 12.0}
HOOP = {"rgb": (0.42, 0.33, 0.2), "vary": 0.12, "grime": 0.0, "freq": 10.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
TILE = {"rgb": (0.58, 0.32, 0.23), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.48, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.06, "grime": 0.0}
EMBER = {"rgb": (1.0, 0.45, 0.12), "vary": 0.2, "grime": 0.0, "ao": 0.0, "freq": 12.0}
ASH = {"rgb": (0.3, 0.28, 0.26), "vary": 0.2, "grime": 0.0, "freq": 10.0}
STONE = {"rgb": (0.6, 0.56, 0.48), "vary": 0.12, "grime": 0.3, "freq": 6.0}
WATER = {"rgb": (0.2, 0.24, 0.23), "vary": 0.04, "grime": 0.0, "ao": 0.3}

X0, X1, Z0, Z1 = -8.0, 8.0, -6.0, 7.0
FLOOR = 0.12  # the yard floor; the ramp falls to the street over z 5..7
# The work shed: open to the yard (+Z) on posts placed between the circulation strips.
SX0, SX1, SZ0, SZ1 = -8.0, 1.6, -6.0, -1.05
S_EAVE, S_RIDGE = 2.5, 4.4
S_POSTS = (-7.85, -5.6, -3.4, 1.45)
GATES = ((-7.4, -6.2), (-2.3, -1.1), (1.0, 3.4))


def sharp(obj):
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def cask(name, base, axis, length, r_end, r_mid, paint, segments=12, rings=4):
    """A bellied cask from the centre of one head (`base`) along `axis` (MV frame)."""
    a = Vector(axis).normalized()
    helper = Vector((0, 1, 0)) if abs(a.y) < 0.9 else Vector((1, 0, 0))
    u = a.cross(helper).normalized()
    v = a.cross(u).normalized()
    bm = bmesh.new()
    loops = []
    for i in range(rings + 1):
        t = i / rings
        r = r_end + (r_mid - r_end) * math.sin(math.pi * t)
        c = Vector(base) + a * (length * t)
        loops.append([bm.verts.new(mv(*(c + (u * math.cos(2 * math.pi * k / segments) + v * math.sin(2 * math.pi * k / segments)) * r)))
                      for k in range(segments)])
    for i in range(rings):
        for k in range(segments):
            j = (k + 1) % segments
            bm.faces.new([loops[i][k], loops[i][j], loops[i + 1][j], loops[i + 1][k]])
    bm.faces.new(loops[0])
    bm.faces.new(list(reversed(loops[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = _link(name, bm, paint, smooth=True)
    return sharp(obj)


def hooped_cask(name, base, axis, length, r_end, r_mid, objects, high, bands=(0.08, 0.16, 0.24, 0.76, 0.84, 0.92)):
    objects.append(cask(name, base, axis, length, r_end, r_mid, CASK, 12 if high else 8, 4 if high else 2))
    if high:
        a = Vector(axis).normalized()
        for t in bands:
            r = r_end + (r_mid - r_end) * math.sin(math.pi * t) + 0.012
            c = Vector(base) + a * (length * t)
            objects.append(cask(f"{name}-hoop{t}", tuple(c - a * 0.022), axis, 0.044, r, r, HOOP, 12, 1))


def floor(objects):
    add = objects.append
    add(sharp(box("yard", (X0, 0, Z0), (X1, FLOOR, 5.0), EARTH)))
    objects[-1]["max_edge"] = 2.0
    add(prism_z("ramp", [(5.0, 0), (Z1, 0), (Z1, 0.002), (5.0, FLOOR)], X0, X1, EARTH))


def fences(objects, high):
    add = objects.append
    h = 1.6
    # Street front, broken at the three gates; gate posts carry a head beam over the main gate only.
    cuts = [X0] + [c for g in GATES for c in g] + [X1]
    for a, b in zip(cuts[::2], cuts[1::2]):
        if b - a > 0.05:
            add(box(f"fence-front{a:+.1f}", (a, 0, Z1 - 0.1), (b, h, Z1), BOARD))
    for g in GATES:
        for x in g:
            add(box(f"gate-post{x:+.1f}", (x - 0.1 if x == g[0] else x, 0, Z1 - 0.2), (x if x == g[0] else x + 0.1, 2.0, Z1), OAK))
    add(box("fence-west", (X0, 0, SZ1), (X0 + 0.1, h, Z1 - 0.1), BOARD))
    add(box("fence-east", (X1 - 0.1, 0, Z0), (X1, h, Z1 - 0.1), BOARD))
    add(box("fence-back", (SX1, 0, Z0), (X1 - 0.1, h, Z0 + 0.1), BOARD))
    if high:
        for x0, x1, z0, z1 in ((X0 + 0.1, X0 + 0.16, SZ1, Z1 - 0.1), (X1 - 0.16, X1 - 0.1, Z0, Z1 - 0.1)):
            n = int((z1 - z0) / 2.0)
            for k in range(n + 1):
                z = z0 + 0.1 + (z1 - z0 - 0.2) * k / n
                add(box(f"fence-post{x0:+.0f}{z:+.1f}", (x0, 0, z - 0.06), (x1 + 0.02, h + 0.1, z + 0.06), OAK))


def shed(objects, high):
    add = objects.append
    framed_wall("shed-back", "x", SX0, SX1, SZ0 + 0.16, -1, FLOOR, S_EAVE, [(-4.6, -3.6, 1.2, 2.0, True), (-1.2, -0.2, 1.2, 2.0, True)],
                objects, high)
    framed_wall("shed-west", "z", SZ0, SZ1, SX0 + 0.16, -1, FLOOR, S_EAVE, [], objects, high)
    framed_wall("shed-east", "z", SZ0, SZ1, SX1, 1, FLOOR, S_EAVE, [(-3.8, -2.6, 1.2, 2.0, True)], objects, high)
    for x in S_POSTS:
        add(box(f"shed-post{x:+.1f}", (x - 0.1, FLOOR, SZ1 - 0.2), (x + 0.1, S_EAVE - 0.18, SZ1), OAK))
    add(box("shed-plate", (SX0, S_EAVE - 0.18, SZ1 - 0.22), (SX1, S_EAVE, SZ1), OAK))
    zr = (SZ0 + SZ1) / 2
    for x, out in ((SX0 + 0.16, -1), (SX1, 1)):
        g0, g1 = sorted((x, x - out * 0.16))
        add(prism_z(f"shed-gable{out}", [(SZ0, S_EAVE), (SZ1, S_EAVE), (zr, S_RIDGE)], g0, g1, BOARD))
    over_f, over_b, verge = 0.3, -0.08, 0.0  # the back eave stays inside the site with the slab's thickness
    slope = (S_RIDGE - S_EAVE) / (zr - SZ0)
    for side, z, over in ((-1, SZ0, over_b), (1, SZ1, over_f)):
        add(slab(f"shed-roof{side}", [(SX0 - verge, S_RIDGE, zr), (SX1 + verge, S_RIDGE, zr),
                                      (SX1 + verge, S_EAVE - slope * over, z + side * over),
                                      (SX0 - verge, S_EAVE - slope * over, z + side * over)], 0.1, TILE, up=True))
    add(box("shed-ridge", (SX0, S_RIDGE + 0.04, zr - 0.13), (SX1, S_RIDGE + 0.2, zr + 0.13), RIDGE))
    # Shavings on the floor of the shed.
    add(sharp(box("shavings", (-6.2, FLOOR, -3.6), (-3.0, FLOOR + 0.02, -1.6), SHAVINGS)))


def shaping(objects, high, rng):
    """The shaving horse and the listing block, and the jointer, in the shaping rectangle."""
    add = objects.append
    y = FLOOR
    # Shaving horse along x: a bench on splayed legs with the bridge and the pivoting head.
    hx0, hx1, hz = -5.75, -4.35, -2.45
    add(box("horse-bench", (hx0, y + 0.5, hz - 0.12), (hx1, y + 0.58, hz + 0.12), OAK))
    for x in (hx0 + 0.12, hx1 - 0.12):
        for s in (-1, 1):
            add(sharp(log(f"horse-leg{x:+.1f}{s}", (x, y + 0.52, hz + s * 0.06), (x, y, hz + s * 0.2), 0.03, OAK, 5)))
    add(slab("horse-bridge", [(hx1 - 0.55, y + 0.6, hz - 0.1), (hx1 - 0.55, y + 0.6, hz + 0.1), (hx1, y + 0.78, hz + 0.1),
                              (hx1, y + 0.78, hz - 0.1)], 0.05, OAK))
    add(box("horse-head", (hx1 - 0.6, y + 0.8, hz - 0.05), (hx1 - 0.5, y + 1.1, hz + 0.05), OAK))
    add(sharp(log("stave-on-horse", (hx1 - 0.7, y + 0.79, hz), (hx1 + 0.1, y + 0.83, hz), 0.035, STAVE, 4)))
    # Listing block (a stump) with the side axe in it.
    add(cylinder("listing-block", (-3.45, y, -2.55), 0.3, 0.55, OAK, segments=10 if high else 6))
    if high:
        add(sharp(log("axe-haft", (-3.45, y + 0.6, -2.55), (-3.2, y + 0.95, -2.35), 0.02, OAK, 5)))
        add(sharp(box("axe-head", (-3.52, y + 0.53, -2.62), (-3.38, y + 0.66, -2.48), IRON)))
    # The jointer: a long upturned plane on legs, sloping to the ground at its far end.
    jx0, jx1, jz = -5.8, -3.75, -3.25
    add(slab("jointer", [(jx0, y + 0.25, jz - 0.1), (jx0, y + 0.25, jz + 0.1), (jx1, y + 0.82, jz + 0.1),
                         (jx1, y + 0.82, jz - 0.1)], 0.1, OAK))
    for s in (-1, 1):
        add(sharp(log(f"jointer-leg{s}", (jx1 - 0.15, y + 0.75, jz + s * 0.05), (jx1 - 0.05, y, jz + s * 0.18), 0.03, OAK, 5)))
    if high:
        add(sharp(box("jointer-iron", (jx0 + 1.0, y + 0.55, jz - 0.03), (jx0 + 1.06, y + 0.62, jz + 0.03), IRON)))
        # Listed staves leaning on the back wall behind the horse.
        for i in range(8):
            x = -5.85 + i * 0.12
            add(sharp(log(f"dressed-stave{i}", (x, y, SZ0 + 0.55), (x + 0.03, y + 0.9, SZ0 + 0.24), 0.03, STAVE, 4)))


def raising(objects, high):
    """A cask being raised in the assembly rectangle: staves set inside the raising hoop at the top, splayed below."""
    add = objects.append
    cx, cz, y = -0.7, -2.6, FLOOR
    n = 18 if high else 8
    for k in range(n):
        a = 2 * math.pi * k / n
        top = (cx + math.cos(a) * 0.3, y + 0.92, cz + math.sin(a) * 0.3)
        bot = (cx + math.cos(a) * 0.46, y, cz + math.sin(a) * 0.46)
        add(sharp(log(f"raised-stave{k}", bot, top, 0.045 if high else 0.08, STAVE, 4)))
    objects.append(cask("raising-hoop", (cx, y + 0.78, cz), (0, 1, 0), 0.06, 0.34, 0.34, IRON if high else HOOP, 14 if high else 8, 1))
    if high:
        objects.append(cask("truss-hoop", (cx, y + 0.4, cz), (0, 1, 0), 0.07, 0.42, 0.42, OAK, 14, 1))
        # Mallet and driver on the floor.
        add(sharp(log("mallet-haft", (cx + 0.55, y + 0.05, cz + 0.4), (cx + 0.85, y + 0.05, cz + 0.6), 0.018, OAK, 5)))
        add(sharp(log("mallet-head", (cx + 0.5, y + 0.07, cz + 0.32), (cx + 0.6, y + 0.07, cz + 0.48), 0.06, OAK, 8)))


def hoops(objects, high):
    """Hoop rods of split hazel coiled and hung on the back wall, in the hoops rectangle."""
    add = objects.append
    hz = SZ0 + 0.35
    add(sharp(box("hoop-peg-rail", (0.1, 1.9, SZ0 + 0.16), (1.3, 1.98, SZ0 + 0.24), OAK)))
    for i, (x, r) in enumerate(((0.35, 0.36), (0.7, 0.42), (1.05, 0.33))):
        objects.append(cask(f"hoop-coil{i}", (x, 1.95 - r, SZ0 + 0.26), (0, 0, 1), 0.06, r, r, HOOP, 14 if high else 8, 1))
    if high:
        for i in range(6):
            add(sharp(log(f"hoop-rod{i}", (0.15 + i * 0.18, FLOOR, -4.7), (0.25 + i * 0.18, FLOOR + 1.6, SZ0 + 0.25), 0.015, HOOP, 4)))


def heading(objects, high):
    """The heading bench in its rectangle: boards dowelled into heads, the croze and a stack of cut heads."""
    add = objects.append
    y = FLOOR
    add(box("heading-bench", (-5.85, y + 0.6, 1.0), (-3.75, y + 0.68, 1.6), OAK))
    for x in (-5.7, -3.9):
        add(box(f"heading-leg{x:+.1f}", (x - 0.05, y, 1.05), (x + 0.05, y + 0.6, 1.55), OAK))
    add(cylinder("head-on-bench", (-4.8, y + 0.68, 1.3), 0.3, 0.03, STAVE, segments=14 if high else 8))
    for i in range(5 if high else 2):
        add(cylinder(f"head-stack{i}", (-5.4, y + i * 0.035, 1.9), 0.28, 0.03, STAVE, segments=12 if high else 6))
    if high:
        add(sharp(box("croze", (-4.3, y + 0.68, 1.15), (-4.0, y + 0.76, 1.45), OAK)))
        add(sharp(log("drawknife", (-5.4, y + 0.69, 1.2), (-5.0, y + 0.69, 1.2), 0.015, IRON, 4)))


def stock(objects, high, rng):
    """Seasoned staves stick-stacked along the west fence; a pent roof over the part outside the shed."""
    add = objects.append
    x0, x1 = -7.75, -6.45
    for i, (z0, z1) in enumerate(((-4.7, -2.4), (-0.6, 1.4), (1.7, 3.7))):
        if high:
            layers = 7
            for k in range(layers):
                y = FLOOR + k * 0.17
                if k % 2:
                    for j in range(3):
                        z = z0 + 0.15 + j * (z1 - z0 - 0.3) / 2
                        add(sharp(box(f"stick{i}-{k}-{j}", (x0, y, z - 0.03), (x1, y + 0.04, z + 0.03), OAK)))
                else:
                    n = int((x1 - x0) / 0.14)
                    for j in range(n):
                        x = x0 + 0.07 + j * 0.14
                        add(sharp(box(f"stave{i}-{k}-{j}", (x - 0.055, y, z0), (x + 0.055, y + 0.13, z1), SEASONED)))
        else:
            add(sharp(box(f"stave-stack{i}", (x0, FLOOR, z0), (x1, FLOOR + 1.15, z1), SEASONED)))
    # Pent roof over the outside stacks against the west fence.
    pz0, pz1 = SZ1, 3.85
    for z in (pz0 + 0.3, pz1 - 0.15):
        add(sharp(cylinder(f"pent-post{z:+.1f}", (-6.3, FLOOR, z), 0.08, 2.15 - FLOOR, OAK, segments=8)))
    add(box("pent-plate", (-6.4, 2.15, pz0), (-6.2, 2.3, pz1), OAK))
    add(slab("pent-roof", [(X0 + 0.1, 2.75, pz0), (X0 + 0.1, 2.75, pz1), (-6.1, 2.3, pz1), (-6.1, 2.3, pz0)], 0.08, BOARD,
             up=True))


def finished(objects, high):
    """Finished casks by the cask gate: a row lying on skids and casks stood on end, in their rectangle."""
    add = objects.append
    y = FLOOR
    # Hogsheads lying on two skids, one bedded on the pair below it, and casks stood on end (shared props).
    zc = 4.15
    for z in (zc - 0.3, zc + 0.3):
        add(sharp(box(f"skid{z:+.1f}", (3.7, y, z - 0.06), (5.95, y + 0.08, z + 0.06), OAK)))
    r = props.CASK_SIZES["hogshead"][2]
    for i, x in enumerate((4.1, 4.85, 5.6)):
        objects.extend(props.cask(f"cask-lying{i}", (x, y + 0.08, zc), "hogshead", high, lying="z"))
    rise = math.sqrt((2 * r) ** 2 - 0.375 ** 2)
    objects.extend(props.cask("cask-top", (4.475, y + 0.08 + rise, zc), "hogshead", high, lying="z"))
    objects.extend(props.cask("cask-standing", (6.5, y, 4.6), "barrel", high))
    objects.extend(props.cask("kilderkin", (6.5, y, 3.7), "kilderkin", high))


def firing(objects, high):
    """Outside, in the heat-bending rectangle: an iron cresset of burning shavings under a cask being fired, the
    trussed cask beside it, a water tub, on a hearth of flags."""
    add = objects.append
    y = FLOOR
    add(sharp(box("firing-flags", (4.3, y, -4.3), (6.7, y + 0.03, -1.7), STONE)))
    cx, cz = 5.0, -3.0
    # The cresset: an iron basket on three legs with the fire in it.
    for k in range(3):
        a = 2 * math.pi * k / 3
        add(sharp(log(f"cresset-leg{k}", (cx + math.cos(a) * 0.22, y, cz + math.sin(a) * 0.22),
                      (cx + math.cos(a) * 0.14, y + 0.3, cz + math.sin(a) * 0.14), 0.015, IRON, 4)))
    objects.append(cask("cresset", (cx, y + 0.28, cz), (0, 1, 0), 0.14, 0.13, 0.17, IRON, 10 if high else 6, 2))
    add(dome("fire", (cx, y + 0.4, cz), 0.15, 0.15, 0.12, EMBER, segments=8, rings=2))
    # The open cask over it: staves trussed at the top, splayed at the bottom, sooted inside.
    n = 16 if high else 8
    for k in range(n):
        a = 2 * math.pi * k / n
        add(sharp(log(f"fired-stave{k}", (cx + math.cos(a) * 0.45, y + 0.03, cz + math.sin(a) * 0.45),
                      (cx + math.cos(a) * 0.3, y + 0.95, cz + math.sin(a) * 0.3), 0.045 if high else 0.08, STAVE, 4)))
    objects.append(cask("fired-truss", (cx, y + 0.8, cz), (0, 1, 0), 0.07, 0.35, 0.35, OAK, 14 if high else 8, 1))
    # A trussed cask cooling, its hoops driven down.
    objects.extend(props.cask("trussed", (6.15, y + 0.03, -2.3), "barrel", high))
    objects.extend(props.vessel("water-tub", (6.2, y + 0.03, -3.75), 0.32, 0.36, 0.45, high))
    add(dome("ash", (4.6, y + 0.03, -2.0), 0.3, 0.25, 0.08, ASH, segments=8, rings=2))


def build(level="high"):
    high = level == "high"
    rng = random.Random(SEED)
    objects = []
    floor(objects)
    fences(objects, high)
    shed(objects, high)
    shaping(objects, high, rng)
    raising(objects, high)
    hoops(objects, high)
    heading(objects, high)
    stock(objects, high, rng)
    finished(objects, high)
    firing(objects, high)
    finish(objects, max_edge=1.2 if high else 4.0, bevel_width=0.015 if high else 0.0)
    soot = [(mv(5.0, 1.0, -3.0), 1.0, 0.7)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/cooperage.py"}
    return objects, soot, meta
