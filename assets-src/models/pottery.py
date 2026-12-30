"""Potter's workshop, kiln and drying yard (MV family `medieval.potters-workshop`), the later medieval form.

Designed from the record, not from any other MV model:
- Historic England's introduction to pottery and tile production (Introductions to Heritage Assets): the clay was dug
  near by and weathered, then soaked and trodden in pits; vessels were thrown on the wheel in a workshop, dried, and
  fired in an updraught kiln of a firing chamber over one or more flues stoked from a pit, its top rebuilt at each
  firing; workshops, clay pits, drying areas and heaps of wasters (vessels spoiled in the firing) lay round it.
- The medieval potter's wheel was a kick wheel or a wheel set in a pit, turned by the foot or a stick; finished
  green pots were set out on boards to dry before the firing.

The workshop is a framed shed with its door at x = -2 on the front (+z, z = 1.5, 1.4 m clear,
populationFacilityRequests.ts); the plan is the earlier model's Low (x -5.8..5.5, z -3.875..3.6).
"""

import math

import bmesh
import props
from burgage import BOARD, DARK_OAK, EARTH, OAK, PLINTH, roof
from frame import framed_wall
from kit import _link, box, cylinder, dome, finish, log, mv, prism_z
from masonry import sharp

MODEL_ID = "potters-workshop"
SEED = 34
LEVELS = ("low", "high")
AO_DISTANCE = 1.2

CLAY = {"rgb": (0.56, 0.42, 0.3), "vary": 0.14, "grime": 0.0, "freq": 7.0}
GREEN_POT = {"rgb": (0.6, 0.5, 0.4), "vary": 0.08, "grime": 0.0}
FIRED = {"rgb": (0.66, 0.4, 0.26), "vary": 0.12, "grime": 0.0}
GLAZE = {"rgb": (0.42, 0.46, 0.22), "vary": 0.12, "grime": 0.0}
KILN = {"rgb": (0.5, 0.36, 0.27), "vary": 0.16, "grime": 0.4, "freq": 6.0}
SOOT = {"rgb": (0.12, 0.11, 0.1), "vary": 0.1, "grime": 0.0}
EMBER = {"rgb": (0.95, 0.45, 0.15), "vary": 0.1, "grime": 0.0, "ao": 0.0}
ASH = {"rgb": (0.44, 0.42, 0.4), "vary": 0.15, "grime": 0.0, "freq": 12.0}
WATER = {"rgb": (0.27, 0.27, 0.22), "vary": 0.04, "grime": 0.0, "ao": 0.4}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
STONE = {"rgb": (0.6, 0.56, 0.49), "vary": 0.16, "grime": 0.3, "freq": 5.0}

X0, X1, ZB, ZF = -5.5, 1.5, -3.5, 1.5
SILL, EAVE, RIDGE = 0.25, 2.9, 4.8
DOOR_X = -2.0


def pot(name, x, y, z, h, r, paint, objects, high, jug=False):
    """A thrown pot: a lathe of a rounded body, a neck and an everted rim, open at the mouth."""
    seg = 12 if high else 6
    prof = [(0.55, 0.0), (0.85, 0.15), (1.0, 0.45), (0.88, 0.75), (0.6, 0.88), (0.68, 1.0)]
    bm = bmesh.new()
    rings = [[bm.verts.new(mv(x + math.cos(2 * math.pi * k / seg) * r * f, y + t * h, z + math.sin(2 * math.pi * k / seg) * r * f))
              for k in range(seg)] for f, t in prof]
    inner = [bm.verts.new(mv(x + math.cos(2 * math.pi * k / seg) * r * 0.58, y + h * 0.7, z + math.sin(2 * math.pi * k / seg) * r * 0.58))
             for k in range(seg)]
    for a, b in zip(rings + [inner], (rings + [inner])[1:]):
        for k in range(seg):
            bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(inner)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 70
    objects.append(obj)
    if jug and high:
        objects.append(sharp(log(f"{name}-handle", (x + r * 0.9, y + h * 0.75, z), (x + r * 1.15, y + h * 0.45, z), 0.012, paint, 5)))


def tube(name, cx, cz, r_out, r_in, y0, y1, paint, seg):
    """A round wall: the ring between two circles, from y0 to y1."""
    bm = bmesh.new()
    rings = []
    for r, y in ((r_out, y0), (r_out, y1), (r_in, y1), (r_in, y0)):
        rings.append([bm.verts.new(mv(cx + math.cos(2 * math.pi * k / seg) * r, y, cz + math.sin(2 * math.pi * k / seg) * r))
                      for k in range(seg)])
    for i in range(4):
        a, b = rings[i], rings[(i + 1) % 4]
        for k in range(seg):
            bm.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, paint)


def workshop(objects, high):
    add = objects.append
    add(box("shop-plinth", (X0, 0, ZB), (X1, SILL, ZF), PLINTH))
    add(box("shop-floor", (X0 + 0.15, SILL, ZB + 0.15), (X1 - 0.15, SILL + 0.02, ZF - 0.15), CLAY))
    framed_wall("front", "x", X0, X1, ZF, 1, SILL, EAVE, [(DOOR_X - 0.75, DOOR_X + 0.75, SILL, 2.45, True), (-4.9, -3.4, 1.0, 2.1, True),
                                                       (-0.6, 0.9, 1.0, 2.1, True)], objects, high)
    framed_wall("back", "x", X0, X1, ZB, -1, SILL, EAVE, [(-1.5, 0.0, 1.1, 2.0, True)], objects, high)
    framed_wall("west", "z", ZB, ZF, X0, -1, SILL, EAVE, [(-1.8, -0.4, 1.1, 2.0, True)], objects, high)
    framed_wall("east", "z", ZB, ZF, X1, 1, SILL, EAVE, [(-2.6, -0.8, SILL, 2.1, True)], objects, high)
    zr = (ZB + ZF) / 2
    for x, out in ((X0, -1), (X1, 1)):
        x0, x1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(ZB, EAVE), (ZF, EAVE), (zr, RIDGE)], x0, x1, BOARD))
    roof("shop", "x", X0, X1, ZB, ZF, EAVE, RIDGE, 0.315, 0.3, objects, high)
    add(box("door-leaf", (DOOR_X + 0.77, SILL, ZF - 1.0), (DOOR_X + 0.83, 2.25, ZF - 0.18), DARK_OAK))
    add(box("step", (DOOR_X - 0.8, 0, ZF), (DOOR_X + 0.8, SILL, ZF + 0.22), PLINTH))
    # The kick wheel by the front window: a heavy fly-wheel below, the wheel-head above on its shaft, the bench.
    wx, wz = -0.1, -0.4
    add(sharp(cylinder("flywheel", (wx, SILL + 0.1, wz), 0.5, 0.1, OAK, segments=16 if high else 8)))
    add(sharp(cylinder("wheel-shaft", (wx, SILL + 0.2, wz), 0.04, 0.6, IRON, segments=6)))
    add(sharp(cylinder("wheel-head", (wx, SILL + 0.8, wz), 0.22, 0.04, OAK, segments=12 if high else 6)))
    pot("pot-on-wheel", wx, SILL + 0.84, wz, 0.3, 0.12, CLAY, objects, high)
    add(box("wheel-frame", (wx - 0.6, SILL, wz + 0.55), (wx + 0.6, SILL + 0.55, wz + 0.85), OAK))
    add(box("wedging-bench", (-3.2, SILL + 0.75, -1.2), (-1.6, SILL + 0.85, -0.5), OAK))
    for x in (-3.1, -1.7):
        add(sharp(box(f"bench-leg{x:+.1f}", (x - 0.05, SILL, -1.15), (x + 0.05, SILL + 0.75, -0.55), OAK)))
    add(sharp(dome("clay-lump", (-2.5, SILL + 0.85, -0.85), 0.3, 0.2, 0.18, CLAY, segments=8, rings=2)))
    # Shelves of green pots along the back wall.
    for y in (0.7, 1.3, 1.9):
        add(box(f"shelf{y}", (-5.2, SILL + y, ZB + 0.25), (-2.0, SILL + y + 0.05, ZB + 0.6), BOARD))
        n = 7 if high else 4
        for k in range(n):
            pot(f"shelf-pot{y}{k}", -5.0 + k * (3.0 / (n - 1)) * 0.95, SILL + y + 0.05, ZB + 0.42, 0.26, 0.1, GREEN_POT, objects, high)
    for x in (-5.15, -2.05):
        add(sharp(box(f"shelf-upright{x:+.1f}", (x - 0.05, SILL, ZB + 0.2), (x + 0.05, SILL + 2.3, ZB + 0.25), OAK)))


def kiln(objects, high):
    """The updraught kiln: a round chamber of clay and stone over two flues stoked from a pit, its top open."""
    add = objects.append
    cx, cz, r = 3.7, -0.4, 1.45
    seg = 16 if high else 8
    add(sharp(cylinder("kiln-base", (cx, 0, cz), r, 0.9, KILN, segments=seg)))
    add(sharp(tube("kiln-wall", cx, cz, r, r - 0.3, 0.9, 1.9, KILN, seg)))
    add(sharp(cylinder("kiln-load", (cx, 0.9, cz), r - 0.33, 0.55, FIRED, segments=seg)))
    add(sharp(dome("kiln-cover", (cx, 1.45, cz), r - 0.3, r - 0.3, 0.3, ASH, segments=seg, rings=2)))
    add(sharp(tube("kiln-rim", cx, cz, r + 0.04, r - 0.32, 1.9, 1.96, SOOT, seg)))
    # Two flues to the stoke pit on the front, the fire glowing in them.
    for dx in (-0.4, 0.4):
        add(box(f"flue{dx:+.1f}", (cx + dx - 0.2, 0.0, cz + r - 0.1), (cx + dx + 0.2, 0.55, cz + r + 0.5), KILN))
        add(sharp(box(f"flue-mouth{dx:+.1f}", (cx + dx - 0.12, 0.08, cz + r + 0.5), (cx + dx + 0.12, 0.42, cz + r + 0.51), SOOT)))
        add(sharp(box(f"flue-fire{dx:+.1f}", (cx + dx - 0.1, 0.08, cz + r + 0.4), (cx + dx + 0.1, 0.2, cz + r + 0.5), EMBER)))
    add(sharp(box("stoke-pit", (cx - 0.9, 0.0, cz + r + 0.5), (cx + 0.9, 0.02, cz + r + 1.4), ASH)))
    # Fuel and the waster heap.
    objects.extend(props.woodpile("fuel", 4.7, 5.5, -2.6, -1.0, 1.0, high, base=0.012, along="x", seed=3, stakes=True))
    add(dome("waster-heap", (4.7, 0, 2.6), 0.8, 0.95, 0.45, ASH, segments=12 if high else 6, rings=3 if high else 2))
    for k in range(6 if high else 3):
        a = k * 1.1
        add(sharp(box(f"waster{k}", (4.6 + 0.4 * math.cos(a) - 0.08, 0.3, 2.6 + 0.4 * math.sin(a) - 0.06),
                      (4.6 + 0.4 * math.cos(a) + 0.08, 0.42, 2.6 + 0.4 * math.sin(a) + 0.06), FIRED)))


def yard(objects, high):
    add = objects.append
    ground = box("yard", (-5.5, 0, ZF), (5.5, 0.03, 3.6), EARTH)
    ground["bevel"] = False
    add(ground)
    # The clay heap and the soaking pit by the west end.
    add(dome("clay-heap", (-4.4, 0.03, 2.6), 1.05, 0.95, 0.6, CLAY, segments=12 if high else 6, rings=3 if high else 2))
    add(box("soak-pit-rim", (-3.0, 0, 2.0), (-1.4, 0.18, 3.3), STONE))
    add(sharp(box("soak-pit-water", (-2.85, 0.1, 2.15), (-1.55, 0.16, 3.15), WATER)))
    # Green pots drying on boards on trestles in front of the shop.
    for k, bx in enumerate((-0.6, 1.4)):
        add(box(f"drying-board{k}", (bx - 0.8, 0.62, 2.2), (bx + 0.8, 0.66, 2.75), BOARD))
        for x in (bx - 0.6, bx + 0.6):
            add(sharp(box(f"drying-trestle{k}{x:+.1f}", (x - 0.05, 0, 2.25), (x + 0.05, 0.62, 2.7), OAK)))
        for j in range(4 if high else 2):
            pot(f"drying-pot{k}{j}", bx - 0.55 + j * (0.37 if high else 1.1), 0.66, 2.47, 0.3, 0.11, GREEN_POT, objects, high, jug=j % 2 == 0)
    # Fired and glazed ware ready to go, by the kiln.
    for j in range(5 if high else 3):
        pot(f"fired-pot{j}", 2.2 + (j % 3) * 0.32, 0.03, 2.2 + (j // 3) * 0.35, 0.34, 0.12, GLAZE if j % 2 else FIRED, objects, high, jug=True)


def build(level="high"):
    high = level == "high"
    objects = []
    workshop(objects, high)
    kiln(objects, high)
    yard(objects, high)
    finish(objects, max_edge=1.2 if high else 99, bevel_width=0.012 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/pottery.py"}
    return objects, [], meta
