"""Grain and cheese table of a town market (MV family `medieval.market-grain-table`), the late medieval form.

Designed from the record, not from any other MV model:
- Corn was sold by measure, not by weight: the bushel of eight gallons and its quarter, the peck. Medieval measures
  were kept to one standard by the town (the assize of measures; the Winchester standard was set in 1495-96), and
  everyday ones were wooden vessels checked against the town's. The later statute bushel was a low cylinder 18.5 inches
  across and 8.5 deep inside (Romsey Town Council, "The Romsey dry measure"), the proportion used here.
- The measure was struck level with a straight stick, the strike, or sold heaped; the buyer looked into open sacks.
- Hard cheeses in wheels kept and travelled; they were cut from the wheel on the board.
- The table itself is the trestle board of the period's market pictures (see marketproduce.py); this pitch has no cover.

The customer side faces +z. The table keeps the size of the earlier model; the cloth before it takes CE's market palette.
"""

import math
import random

import bmesh
from mathutils import Matrix

import props
from kit import _link, box, cylinder, finish, log, mv
from masonry import sharp

MODEL_ID = "market-grain-table"
SEED = 66
LEVELS = ("low", "high")
AO_DISTANCE = 0.7

OAK = {"rgb": (0.42, 0.32, 0.22), "vary": 0.14, "grime": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.52, 0.41, 0.28), "vary": 0.12, "streak": 0.15, "grime": 0.15, "freq": 5.0}
STAVE = {"rgb": (0.6, 0.47, 0.31), "vary": 0.12, "grime": 0.0, "freq": 14.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
CLOTH = {"rgb": (0xB5 / 255, 0x9B / 255, 0x62 / 255), "vary": 0.06, "grime": 0.2, "freq": 4.0, "tint": True}
LINEN = {"rgb": (0.86, 0.82, 0.72), "vary": 0.05, "grime": 0.0, "freq": 5.0}
WHEAT = {"rgb": (0.78, 0.6, 0.31), "vary": 0.2, "grime": 0.0, "freq": 40.0}
RYE = {"rgb": (0.58, 0.49, 0.33), "vary": 0.2, "grime": 0.0, "freq": 40.0}
OATS = {"rgb": (0.82, 0.74, 0.52), "vary": 0.18, "grime": 0.0, "freq": 40.0}
RIND = {"rgb": (0.76, 0.59, 0.31), "vary": 0.12, "grime": 0.0, "freq": 9.0}
RIND_DARK = {"rgb": (0.56, 0.42, 0.25), "vary": 0.14, "grime": 0.0, "freq": 9.0}
PASTE = {"rgb": (0.93, 0.84, 0.58), "vary": 0.05, "grime": 0.0, "freq": 9.0}

HX, HZ = 1.795, 1.21625
Y = 0.84
Z0, Z1 = 0.3, 1.19


def heap(name, centre, rx, rz, h, paint, high, power=1.4):
    """A smooth heap of grain, steeper at its foot than at the top."""
    seg, rings = (16, 4) if high else (8, 2)
    bm = bmesh.new()
    loops = []
    for i in range(rings):
        t = i / rings
        y = centre[1] + h * (1 - (1 - t) ** power)
        loops.append([bm.verts.new(mv(centre[0] + math.cos(2 * math.pi * k / seg) * rx * (1 - t), y,
                                      centre[2] + math.sin(2 * math.pi * k / seg) * rz * (1 - t))) for k in range(seg)])
    top = bm.verts.new(mv(centre[0], centre[1] + h, centre[2]))
    for a, b in zip(loops, loops[1:]):
        for k in range(seg):
            bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
    for k in range(seg):
        bm.faces.new([loops[-1][k], loops[-1][(k + 1) % seg], top])
    bm.faces.new(loops[0])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 70
    return obj


def bin_box(name, x0, x1, z0, z1, grain, objects, high):
    """A shallow boarded bin on the table, heaped with grain."""
    h, t = 0.2, 0.022
    for part, lo, hi in (("front", (x0, Y, z1 - t), (x1, Y + h * 0.8, z1)), ("back", (x0, Y, z0), (x1, Y + h, z0 + t)),
                         ("left", (x0, Y, z0 + t), (x0 + t, Y + h * 0.9, z1 - t)), ("right", (x1 - t, Y, z0 + t), (x1, Y + h * 0.9, z1 - t))):
        objects.append(sharp(box(f"{name}-{part}", lo, hi, BOARD)))
    objects.append(sharp(box(f"{name}-grain", (x0 + t, Y, z0 + t), (x1 - t, Y + 0.115, z1 - t), grain)))
    objects.append(heap(f"{name}-heap", ((x0 + x1) / 2, Y + 0.11, (z0 + z1) / 2), (x1 - x0) / 2 - t - 0.01, (z1 - z0) / 2 - t - 0.01, 0.13,
                        grain, high))


def measure(name, at, r, h, grain, objects, high):
    """A round wooden measure: a bent board bound with iron, filled level with grain."""
    seg = 16 if high else 8
    x, y, z = at
    bm = bmesh.new()
    rings = []
    for rr, yy in ((r, 0), (r, h), (r - 0.014, h), (r - 0.014, h - 0.03)):
        rings.append([bm.verts.new(mv(x + math.cos(2 * math.pi * k / seg) * rr, y + yy, z + math.sin(2 * math.pi * k / seg) * rr))
                      for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
    bm.faces.new(rings[0])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects.append(sharp(_link(f"{name}-wall", bm, STAVE, smooth=True)))
    objects.append(sharp(cylinder(f"{name}-grain", (x, y + h - 0.03, z), r - 0.014, 0.018, grain, segments=seg)))
    for yy in ((0.02, h - 0.045) if high else (h - 0.045,)):
        objects.append(sharp(cylinder(f"{name}-hoop{yy:.2f}", (x, y + yy, z), r + 0.005, 0.025, IRON, segments=seg)))
    if high:
        for s in (-1, 1):
            objects.append(sharp(box(f"{name}-lug{s}", (x + s * r - 0.03, y + h * 0.5, z - 0.05), (x + s * r + 0.03, y + h * 0.5 + 0.03, z + 0.05), STAVE)))


def cheese(name, at, r, h, objects, high, cut=False, paint=RIND):
    """A wheel of hard cheese with a rounded rim; `cut` takes out a wedge and shows the paste."""
    seg = 18 if high else 9
    x, y, z = at
    a0, span = (math.radians(35), math.radians(290)) if cut else (0.0, 2 * math.pi)
    n = seg if not cut else seg - 3
    angles = [a0 + span * k / n for k in range(n + (1 if cut else 0))]
    prof = [(r * 0.93, 0), (r, h * 0.18), (r, h * 0.82), (r * 0.93, h)] if high else [(r, 0), (r, h)]
    bm = bmesh.new()
    rings = [[bm.verts.new(mv(x + math.cos(a) * rr, y + yy, z + math.sin(a) * rr)) for a in angles] for rr, yy in prof]
    c0, c1 = bm.verts.new(mv(x, y, z)), bm.verts.new(mv(x, y + h, z))
    m = len(angles)
    for a, b in zip(rings, rings[1:]):
        for k in range(m if not cut else m - 1):
            bm.faces.new([a[k], a[(k + 1) % m], b[(k + 1) % m], b[k]])
    for k in range(m if not cut else m - 1):
        bm.faces.new([rings[0][k], c0, rings[0][(k + 1) % m]])
        bm.faces.new([rings[-1][k], rings[-1][(k + 1) % m], c1])
    if cut:
        for k in (0, m - 1):
            bm.faces.new([c0] + [ring[k] for ring in rings] + [c1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects.append(sharp(_link(f"{name}", bm, paint, smooth=True)))
    if cut:
        # The cut faces in the colour of the paste, a hair in front of the wheel's own.
        for k, a in enumerate((angles[0], angles[-1])):
            nx, nz = (math.sin(a), -math.cos(a)) if k == 0 else (-math.sin(a), math.cos(a))
            bm2 = bmesh.new()
            pts = [(0.004, 0.006), (r * 0.95, 0.006), (r * 0.95, h - 0.006), (0.004, h - 0.006)]
            vs = [bm2.verts.new(mv(x + math.cos(a) * u + nx * 0.003, y + v, z + math.sin(a) * u + nz * 0.003)) for u, v in pts]
            f = bm2.faces.new(vs)
            f.normal_update()
            if f.normal.dot(mv(nx, 0, nz)) < 0:
                f.normal_flip()
            objects.append(sharp(_link(f"{name}-paste{k}", bm2, PASTE)))


def open_sack(name, at, r, h, grain, objects, high, lean=0.0):
    """A sack standing open, its mouth rolled down, full of grain."""
    seg = 14 if high else 8
    x, y, z = at
    rng = random.Random(name)
    wob = [1 + rng.uniform(-0.05, 0.05) for _ in range(seg)]
    prof = [(0.82, 0.0), (1.02, 0.08), (1.08, 0.35), (1.0, 0.75), (0.95, 0.9), (1.05, 0.93), (1.07, 0.98), (0.96, 1.0), (0.88, 0.95)]
    if not high:
        prof = [(0.85, 0.0), (1.07, 0.3), (0.98, 0.9), (1.05, 1.0), (0.88, 0.96)]
    bm = bmesh.new()
    rings = [[bm.verts.new(mv(x + math.cos(2 * math.pi * k / seg) * r * f * wob[k], y + t * h,
                              z + math.sin(2 * math.pi * k / seg) * r * f * wob[k] * 0.9)) for k in range(seg)] for f, t in prof]
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
    bm.faces.new(rings[0])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(f"{name}-cloth", bm, props.SACKCLOTH, smooth=True))
    obj["sharp_angle"] = 60
    objects.append(obj)
    objects.append(heap(f"{name}-grain", (x, y + h * 0.93, z), r * 0.93, r * 0.84, 0.07, grain, high))


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    # Three boards on two trestles, the dyed cloth hung before them.
    for k in range(3 if high else 1):
        w = (Z1 - Z0) / (3 if high else 1)
        add(sharp(box(f"board{k}", (-HX + 0.005, Y - 0.045, Z0 + k * w + 0.003), (HX - 0.005, Y, Z0 + (k + 1) * w - 0.003), BOARD)))
    for x in (-1.2, 1.2):
        add(sharp(box(f"trestle-head{x:+.0f}", (x - 0.05, Y - 0.14, Z0 + 0.04), (x + 0.05, Y - 0.045, Z1 - 0.06), OAK)))
        for s in (-1, 1):
            for zz in (Z0 + 0.12, Z1 - 0.16):
                add(sharp(log(f"trestle-leg{x:+.0f}{s}{zz:.1f}", (x + s * 0.26, 0.02, zz), (x + s * 0.03, Y - 0.1, zz), 0.03, OAK, 6 if high else 4)))
        if high:
            for zz in (Z0 + 0.12, Z1 - 0.16):
                add(sharp(log(f"trestle-tie{x:+.0f}{zz:.1f}", (x - 0.17, 0.33, zz), (x + 0.17, 0.33, zz), 0.018, OAK, 5)))
    n = 12 if high else 1
    folds = []
    for k in range(n + 1):
        folds.append((-HX + 2 * HX * k / n, Z1 + 0.004 if k % 2 and high else HZ - 0.002))
    bm = bmesh.new()
    top = [bm.verts.new(mv(x, Y + 0.004, Z1 + 0.004)) for x, _ in folds]
    foot = [bm.verts.new(mv(x, 0.26, z + 0.002)) for x, z in folds]
    top2 = [bm.verts.new(v.co + mv(0, 0, -0.008)) for v in top]
    foot2 = [bm.verts.new(v.co + mv(0, 0, -0.008)) for v in foot]
    for k in range(n):
        bm.faces.new([top[k], foot[k], foot[k + 1], top[k + 1]])
        bm.faces.new([top2[k + 1], foot2[k + 1], foot2[k], top2[k]])
        bm.faces.new([foot[k], foot2[k], foot2[k + 1], foot[k + 1]])
        bm.faces.new([top[k + 1], top2[k + 1], top2[k], top[k]])
    add(sharp(_link("front-cloth", bm, CLOTH)))
    # On the board, from the left: wheat and rye in bins, the struck measure, cheeses.
    bin_box("wheat-bin", -1.72, -1.02, 0.42, 1.1, WHEAT, objects, high)
    bin_box("rye-bin", -0.96, -0.3, 0.42, 1.1, RYE, objects, high)
    measure("bushel", (0.1, Y, 0.82), 0.25, 0.22, WHEAT, objects, high)
    add(sharp(box("strike", (-0.2, Y + 0.225, 0.8), (0.4, Y + 0.255, 0.84), OAK)))
    if high:
        measure("peck", (0.5, Y, 0.55), 0.14, 0.15, OATS, objects, high)
        add(sharp(box("cheese-cloth", (0.6, Y, 0.62), (1.74, Y + 0.006, 1.17), LINEN)))
    cheese("cheese-a", (0.95, Y + 0.006, 0.88), 0.21, 0.12, objects, high, paint=RIND_DARK)
    cheese("cheese-b", (0.95, Y + 0.126, 0.88), 0.2, 0.11, objects, high)
    cheese("cheese-cut", (1.45, Y + 0.006, 0.9), 0.2, 0.12, objects, high, cut=True)
    if high:
        cheese("cheese-c", (1.38, Y, 0.47), 0.13, 0.09, objects, high, paint=RIND_DARK)
        cheese("cheese-d", (1.4, Y + 0.09, 0.47), 0.12, 0.08, objects, high)
        add(sharp(box("knife-blade", (1.62, Y + 0.13, 0.86), (1.626, Y + 0.165, 1.06), IRON)))
        add(sharp(box("knife-handle", (1.612, Y + 0.13, 1.06), (1.634, Y + 0.16, 1.15), OAK)))
    # A wooden scoop in the wheat, at both levels: its handle is the highest thing on the pitch.
    add(sharp(log("scoop-handle", (-1.3, Y + 0.27, 0.72), (-1.14, Y + 0.42, 0.62), 0.012, OAK, 6)))
    add(sharp(box("scoop-bowl", (-1.44, Y + 0.215, 0.7), (-1.29, Y + 0.275, 0.82), STAVE)))
    # Behind the board: open sacks to look into, tied sacks, the seller's stool.
    open_sack("sack-wheat", (-1.4, 0.0, -0.35), 0.25, 0.66, WHEAT, objects, high)
    open_sack("sack-oats", (-0.8, 0.0, -0.5), 0.24, 0.6, OATS, objects, high)
    objects.extend(props.sack("sack-tied0", (1.35, 0.0, -0.5), high, yaw=0.4, height=0.72, girth=0.26))
    if high:
        objects.extend(props.sack("sack-tied1", (0.85, 0.0, -0.75), high, yaw=1.4, height=0.7, girth=0.25))
        add(sharp(cylinder("stool-seat", (0.15, 0.42, -0.45), 0.17, 0.04, BOARD, segments=10)))
        for a in (0.3, 2.4, 4.5):
            add(sharp(log(f"stool-leg{a}", (0.15 + math.cos(a) * 0.1, 0.42, -0.45 + math.sin(a) * 0.1),
                          (0.15 + math.cos(a) * 0.17, 0.02, -0.45 + math.sin(a) * 0.17), 0.02, OAK, 5)))
    # The back of the pitch: a low plank keeps the sacks off the wet ground and marks its depth at both levels.
    for k, z in enumerate((-HZ + 0.12, -0.85, -0.5, -0.15)):
        add(sharp(box(f"dunnage{k}", (-1.7, 0.0, z - 0.12), (1.65, 0.025, z + 0.12), BOARD)))
    for obj in objects:
        # Sacks stand on the planks.
        if obj.name.startswith(("sack-", "stool")):
            obj.data.transform(Matrix.Translation((0, 0, 0.025)))
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketgrain.py"}
    return objects, [], meta
