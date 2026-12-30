"""Low-bank watermill (MV families `object.waterMillLowBank*`): the mill house and the parts CE fits to the river.

Designed from the record, not from any other MV model:
- Domesday Book counts some 6,000 mills in England in 1086; through the Middle Ages most were water mills with an
  undershot wheel turned by the stream in a leat or race, the water held and let in by a sluice; the wheel's shaft ran
  through the mill wall to the pit wheel that drove the stones inside (Historic England, Introductions to Heritage
  Assets: Mills; Mills Archive, "Medieval mills and milling").
- The mill house stood on the bank with a stone lower storey against the damp and a timber-framed upper floor for
  the grain and the hoist, under a tiled roof; the miller's door on the landward side.

CE fits each mill to its river (facilityMeshes.ts): the bank's drop to the water, the wheel's radius, width and place,
and the flow's direction. So the house is one fixed model (8.3 x 5.9 m, centred at z -0.1, WATERMILL_HOUSE_METERS),
and the wheel, its shaft, the race walls and the sluice are unit parts that blenderWaterMill.ts scales and places.
Local +x is along the bank, +z from the house toward the river.
"""

import math

from burgage import roof
from frame import framed_wall
from kit import box, finish, log, prism, prism_z
from masonry import sharp

MODEL_ID = "object.waterMill-house"
PART = "house"
SEED = 90
LEVELS = ("high",)
AO_DISTANCE = 1.2

STONE = {"rgb": (0.6, 0.57, 0.5), "vary": 0.2, "grime": 0.5, "streak": 0.25, "freq": 6.0}
ASHLAR = {"rgb": (0.68, 0.63, 0.54), "vary": 0.1, "grime": 0.4, "freq": 4.0}
OAK = {"rgb": (0.36, 0.27, 0.19), "vary": 0.14, "grime": 0.25, "freq": 6.0}
WET_OAK = {"rgb": (0.27, 0.22, 0.17), "vary": 0.12, "grime": 0.0, "freq": 6.0}
BOARD = {"rgb": (0.42, 0.33, 0.24), "vary": 0.12, "grime": 0.2, "freq": 5.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
PLASTER = {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45, "streak": 0.15, "freq": 3.0}
GRAIN = {"rgb": (0.75, 0.62, 0.4), "vary": 0.1, "grime": 0.0}

X0, X1, Z0, Z1 = -4.15, 4.15, -3.05, 2.85
FLOOR, EAVE, RIDGE = 3.0, 5.6, 8.2


def configure(model_id):
    global MODEL_ID, PART, SEED
    MODEL_ID = model_id
    PART = model_id.rsplit("-", 1)[1]
    SEED = 90 + ["house", "wheel", "shaft", "block", "sluice", "door", "plinth"].index(PART)


def house(objects, high):
    add = objects.append
    t = 0.55
    # The stone storey, its door and a shuttered window on the land side, the shaft hole on the river side.
    door, win = (-2.6, -1.4, 0.0, 2.1), (1.0, 2.0, 1.1, 2.0)
    for name, (z0, z1), openings in (("land", (Z0, Z0 + t), [door, win]), ("river", (Z1 - t, Z1), [(-0.35, 0.35, 1.3, 2.0)])):
        cuts = sorted({X0, X1, *[c for o in openings for c in o[:2]]})
        for a, b in zip(cuts, cuts[1:]):
            inside = [o for o in openings if o[0] <= a and b <= o[1]]
            spans = [(0.0, FLOOR)] if not inside else [(0.0, inside[0][2]), (inside[0][3], FLOOR)]
            for y0, y1 in spans:
                if y1 - y0 > 0.01:
                    w = box(f"{name}-wall{a:+.1f}{y0:.1f}", (a, y0, z0), (b, y1, z1), STONE)
                    w["max_edge"] = 1.0
                    add(w)
    for x0, x1 in ((X0, X0 + t), (X1 - t, X1)):
        w = box(f"end-wall{x0:+.1f}", (x0, 0, Z0 + t), (x1, FLOOR, Z1 - t), STONE)
        w["max_edge"] = 1.0
        add(w)
    add(box("door-lintel", (door[0] - 0.15, door[3], Z0 - 0.02), (door[1] + 0.15, door[3] + 0.22, Z0 + t + 0.02), ASHLAR))
    add(box("window-shutter", (win[0], win[2], Z0 + 0.05), (win[1], win[3], Z0 + 0.1), BOARD))
    add(box("window-lintel", (win[0] - 0.12, win[3], Z0 - 0.02), (win[1] + 0.12, win[3] + 0.18, Z0 + t + 0.02), ASHLAR))
    add(sharp(box("shaft-hole", (-0.33, 1.3, Z1 - 0.1), (0.33, 2.0, Z1 + 0.005), {"rgb": (0.08, 0.07, 0.06), "vary": 0.0, "grime": 0.0, "ao": 0.0})))
    add(box("step", (door[0] - 0.15, 0, Z0 - 0.35), (door[1] + 0.15, 0.15, Z0), ASHLAR))
    for x in (X0, X1):
        for z in (Z0, Z1):
            for k in range(5):
                y = 0.1 + k * 0.58
                ax = 0.45 if k % 2 == 0 else 0.25
                az = 0.25 if k % 2 == 0 else 0.45
                lo = (min(x, x - math.copysign(ax, x)), y, min(z, z + 0.02 * math.copysign(1, z)))
                hi = (max(x, x - math.copysign(ax, x)), y + 0.52, max(z, z + 0.02 * math.copysign(1, z)))
                add(sharp(box(f"quoin{x:+.0f}{z:+.0f}{k}", lo, hi, ASHLAR)))
    add(box("floor-beam", (X0 - 0.05, FLOOR - 0.15, Z0 - 0.05), (X1 + 0.05, FLOOR + 0.05, Z1 + 0.05), OAK))
    # The framed upper storey: the loft door with its hoist on the land side, small windows.
    framed_wall("upper-land", "x", X0, X1, Z0, -1, FLOOR, EAVE, [(-0.6, 0.6, FLOOR + 0.1, FLOOR + 2.0), (2.2, 3.2, 3.9, 4.8)], objects, high)
    framed_wall("upper-river", "x", X0, X1, Z1, 1, FLOOR, EAVE, [(-2.6, -1.6, 3.9, 4.8)], objects, high)
    framed_wall("upper-west", "z", Z0, Z1, X0, -1, FLOOR, EAVE, [(-0.7, 0.3, 3.9, 4.8)], objects, high)
    framed_wall("upper-east", "z", Z0, Z1, X1, 1, FLOOR, EAVE, [], objects, high)
    add(box("loft-door", (-0.6, FLOOR + 0.1, Z0 - 0.14), (0.6, FLOOR + 2.0, Z0 - 0.08), BOARD))
    zr = (Z0 + Z1) / 2
    for x, out in ((X0, -1), (X1, 1)):
        x0, x1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(Z0, EAVE), (Z1, EAVE), (zr, RIDGE)], x0, x1, PLASTER))
        g0, g1 = sorted((x - out * 0.08, x + out * 0.03))
        add(sharp(box(f"gable-post{out}", (g0, EAVE, zr - 0.08), (g1, RIDGE - 0.1, zr + 0.08), OAK)))
    # The hoist beam out over the loft door, its chain and a sack.
    add(sharp(box("hoist-beam", (-0.12, EAVE + 0.5, Z0 - 1.1), (0.12, EAVE + 0.75, Z0 + 0.6), OAK)))
    add(sharp(log("hoist-chain", (0.0, EAVE + 0.5, Z0 - 0.95), (0.0, FLOOR + 0.4, Z0 - 0.95), 0.015, IRON, 4)))
    roof("mill", "x", X0, X1, Z0, Z1, EAVE, RIDGE, 0.3, 0.3, objects, high)


def door(objects, high):
    """The miller's door, set into the land-side doorway (its own model: CE checks it by name)."""
    objects.append(box("door-leaf", (-2.6, 0.0, Z0 + 0.2), (-1.4, 2.02, Z0 + 0.26), BOARD))


def plinth(objects, high):
    """The house's plinth course on the plot, the house's footing (its own model: CE checks it by name)."""
    objects.append(box("plinth", (X0, 0.0, Z0), (X1, 0.3, Z1), ASHLAR))


def wheel(objects, high):
    """The undershot wheel at unit size: radius 1 m, 1 m wide, its axis along z through the origin."""
    add = objects.append
    seg = 24 if high else 12
    for z in (-0.5, 0.5):
        for k in range(seg):
            a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
            add(sharp(log(f"rim{z:+.1f}{k}", (math.cos(a0) * 0.92, math.sin(a0) * 0.92, z), (math.cos(a1) * 0.92, math.sin(a1) * 0.92, z),
                          0.035, WET_OAK, 5)))
        for k in range(8):
            a = math.pi * k / 8
            add(sharp(log(f"spoke{z:+.1f}{k}", (-math.cos(a) * 0.9, -math.sin(a) * 0.9, z), (math.cos(a) * 0.9, math.sin(a) * 0.9, z),
                          0.03, WET_OAK, 5)))
    add(sharp(log("hub", (0, 0, -0.56), (0, 0, 0.56), 0.13, WET_OAK, 10)))
    n = 16 if high else 12
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        # A float (paddle) radial from the rim outward, across the wheel's width.
        p0, p1 = (c * 0.78, s * 0.78), (c * 1.0, s * 1.0)
        tx, ty = -s * 0.018, c * 0.018
        pts = [(p0[0] - tx, p0[1] - ty), (p1[0] - tx, p1[1] - ty), (p1[0] + tx, p1[1] + ty), (p0[0] + tx, p0[1] + ty)]
        add(sharp(prism(f"float{k}", pts, -0.5, 0.5, WET_OAK)))


def shaft(objects, high):
    """The wheel shaft at unit length: 1 m along -z from the origin, an iron band at each end."""
    objects.append(sharp(log("shaft", (0, 0, 0), (0, 0, -1), 0.16, OAK, 10 if high else 6)))


def block(objects, high):
    """A unit of coursed wall: 1 x 1 x 1 m, from y -1 to 0 (its top at ground level), a coping on top."""
    w = box("block", (-0.5, -1.0, -0.5), (0.5, -0.06, 0.5), STONE)
    w["max_edge"] = 99
    objects.append(w)
    objects.append(sharp(box("block-coping", (-0.5, -0.06, -0.5), (0.5, 0.0, 0.5), ASHLAR)))


def sluice(objects, high):
    """The sluice at unit width: two posts and the raised gate between them, its rack and lifting bar, 1 m across z."""
    add = objects.append
    for z in (-0.5, 0.5):
        add(box(f"sluice-post{z:+.1f}", (-0.1, -1.4, z - 0.1), (0.1, 1.0, z + 0.1), WET_OAK))
    add(box("sluice-head", (-0.12, 0.95, -0.6), (0.12, 1.15, 0.6), OAK))
    add(box("sluice-gate", (-0.05, -0.6, -0.45), (0.05, 0.2, 0.45), WET_OAK))
    add(sharp(box("sluice-rack", (-0.03, 0.2, -0.04), (0.03, 1.4, 0.04), IRON)))
    add(sharp(log("sluice-handle", (0, 1.4, -0.3), (0, 1.4, 0.3), 0.03, OAK, 6)))


def build(level="high"):
    high = level == "high"
    objects = []
    {"house": house, "wheel": wheel, "shaft": shaft, "block": block, "sluice": sluice, "door": door, "plinth": plinth}[PART](objects, high)
    finish(objects, max_edge=1.0 if PART == "house" else 99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": "object.waterMillLowBank", "seed": SEED, "level": level, "source": "assets-src/models/watermill.py"}
    return objects, [], meta
