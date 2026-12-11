"""Wet tannery yard (MV family `medieval.trade-workshop.dedicated-wet-tannery`), the late medieval form.

Designed from the record, not from any other MV model:
- A town tannery was a yard running back from the street to the river, with a building on the street side and the
  pits in the open yard behind (Canterbury, Kent HER MKE5252: a 14th-century building rebuilt in the 15th, with
  eight lime pits sunk in the open yard beside it, the plot reaching from the street frontage to the river).
- Hides were first soaked and limed in pits cut into the ground, some lined with wattle or timber, with a lip of lime
  round the edge (Newcastle, The Close, Tyne and Wear HER 16107, 13th-14th century), then tanned for months in rows
  of rectangular timber-lined pits of oak-bark liquor; between the pits the tanner fleshed and dehaired the hides
  over an inclined beam under a shed (the beam house) and dried the tanned hides hanging in an open-sided shed.

The model keeps CE's spatial contract (dedicatedTanneryProfile.ts): the 18 x 16 m site, the hand-carried goods
entrance at the middle of the street front (+Z), the water side at -Z with the intake channel at x = -7.5 and the
effluent channel at x = 7.5, the stations in their reserved rectangles and the circulation strips left clear.
"""

import random

import props
from kit import box, cylinder, dome, finish, log, slab

MODEL_ID = "trade-workshop.dedicated-wet-tannery"
SEED = 55
LEVELS = ("low", "high")

YARD = {"rgb": (0.46, 0.4, 0.32), "vary": 0.2, "grime": 0.0, "freq": 6.0}
PLANK = {"rgb": (0.4, 0.3, 0.2), "vary": 0.12, "grime": 0.2, "freq": 7.0}
OAK = {"rgb": (0.42, 0.3, 0.2), "vary": 0.1, "grime": 0.2, "freq": 5.0}
DARK_OAK = {"rgb": (0.27, 0.2, 0.13), "vary": 0.08, "grime": 0.1}
WATER = {"rgb": (0.2, 0.25, 0.24), "vary": 0.04, "grime": 0.0, "ao": 0.3}
LIME = {"rgb": (0.82, 0.8, 0.72), "vary": 0.06, "grime": 0.0, "ao": 0.4}
LIQUOR = {"rgb": (0.27, 0.17, 0.09), "vary": 0.06, "grime": 0.0, "ao": 0.3}
BARK = {"rgb": (0.44, 0.27, 0.15), "vary": 0.18, "grime": 0.0, "freq": 9.0}
LIME_HEAP = {"rgb": (0.85, 0.84, 0.78), "vary": 0.06, "grime": 0.0, "freq": 9.0}
HIDE = {"rgb": (0.66, 0.5, 0.34), "vary": 0.14, "grime": 0.0, "freq": 6.0}
RAW_HIDE = {"rgb": (0.58, 0.47, 0.4), "vary": 0.16, "grime": 0.0, "freq": 6.0}
THATCH = {"rgb": (0.6, 0.52, 0.34), "vary": 0.14, "streak": 0.25, "grime": 0.0, "freq": 4.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}

X0, X1, Z0, Z1 = -9.0, 9.0, -8.0, 8.0
GROUND = 0.05
# The row of pits in the wet-process rectangle (x -8.2..8.3, z -4.1..-1.9): a wash pit, two lime pits, four tan pits
# and the effluent sump, the worker standing on the yard side (z > -1.9).
PITS = [(-7.5, WATER), (-5.3, LIME), (-3.1, LIME), (-0.9, LIQUOR), (1.3, LIQUOR), (3.5, LIQUOR), (5.7, LIQUOR),
        (7.5, WATER)]
PIT_W, PZ0, PZ1 = 1.7, -4.0, -2.0


def post(name, x, z, h, objects, r=0.1):
    p = cylinder(name, (x, GROUND, z), r, h - GROUND, OAK, segments=8)
    p["max_edge"] = 99
    objects.append(p)


def shed(name, x0, x1, z0, z1, low_y, high_y, objects, high, posts_z=None):
    """An open shed with its roof falling from the back (z0) to the front (z1), on four posts."""
    for x in (x0 + 0.12, x1 - 0.12):
        for z, y in ((z0 + 0.12, high_y), (z1 - 0.12, low_y)):
            post(f"{name}-post{x:+.1f}{z:+.1f}", x, z, y, objects)
    for z, y in ((z0 + 0.12, high_y), (z1 - 0.12, low_y)):
        objects.append(box(f"{name}-plate{z:+.1f}", (x0, y - 0.16, z - 0.08), (x1, y, z + 0.08), OAK))
    roof = slab(f"{name}-roof", [(x0 - 0.25, high_y + 0.05, z0 - 0.3), (x1 + 0.25, high_y + 0.05, z0 - 0.3),
                                 (x1 + 0.25, low_y - 0.05, z1 + 0.35), (x0 - 0.25, low_y - 0.05, z1 + 0.35)],
                0.25 if high else 0.2, THATCH, up=True)
    objects.append(roof)


def gable_shed(name, x0, x1, z0, z1, eave_y, ridge_y, objects, high):
    """An open shed on posts under a thatched gable roof with its ridge along x."""
    zm = (z0 + z1) / 2
    for x in (x0 + 0.12, (x0 + x1) / 2, x1 - 0.12):
        for z in (z0 + 0.12, z1 - 0.12):
            post(f"{name}-post{x:+.1f}{z:+.1f}", x, z, eave_y, objects)
    for z in (z0 + 0.12, z1 - 0.12):
        objects.append(box(f"{name}-plate{z:+.1f}", (x0, eave_y - 0.16, z - 0.08), (x1, eave_y, z + 0.08), OAK))
    for x in (x0 + 0.12, x1 - 0.12):
        objects.append(box(f"{name}-tie{x:+.1f}", (x - 0.07, eave_y - 0.14, z0), (x + 0.07, eave_y, z1), OAK))
    over, verge = 0.4, 0.3
    slope = (ridge_y - eave_y) / (zm - z0)
    for side, zb in ((-1, z0), (1, z1)):
        # One thickness and no bevel at both levels: Low and High keep one height (CE draws a generated facility's
        # High model only where it matches the height saved from its Low one).
        roof = slab(f"{name}-roof{side}", [(x0 - verge, ridge_y, zm), (x1 + verge, ridge_y, zm),
                                           (x1 + verge, eave_y - slope * over, zb + side * over),
                                           (x0 - verge, eave_y - slope * over, zb + side * over)],
                    0.22, THATCH, up=True)
        roof["bevel"] = False
        objects.append(roof)
    ridge = box(f"{name}-ridge", (x0 - verge, ridge_y - 0.05, zm - 0.18), (x1 + verge, ridge_y + 0.14, zm + 0.18), THATCH)
    ridge["bevel"] = False
    objects.append(ridge)


def build(level="high"):
    high = level == "high"
    rng = random.Random(SEED)
    objects = []
    add = objects.append
    yard = box("yard", (X0, 0, Z0), (X1, GROUND, Z1), YARD)
    yard["bevel"] = False
    yard["max_edge"] = 1.6
    add(yard)

    # The pits: liquid a hand below the yard inside a plank kerb that stands a little above it.
    for i, (x, liquid) in enumerate(PITS):
        a, b = x - PIT_W / 2, x + PIT_W / 2
        surface = box(f"pit-{i}-liquid", (a + 0.08, GROUND, PZ0 + 0.08), (b - 0.08, GROUND + 0.02, PZ1 - 0.08), liquid)
        surface["bevel"] = False
        add(surface)
        kerb = PLANK if liquid is not LIME else LIME_HEAP
        for lo, hi in (((a, 0, PZ0), (b, 0.22, PZ0 + 0.1)), ((a, 0, PZ1 - 0.1), (b, 0.22, PZ1)),
                       ((a, 0, PZ0 + 0.1), (a + 0.1, 0.22, PZ1 - 0.1)), ((b - 0.1, 0, PZ0 + 0.1), (b, 0.22, PZ1 - 0.1))):
            add(box(f"pit-{i}-kerb", lo, hi, kerb))
        if high and liquid is LIQUOR:
            # A hide afloat in the liquor and the pole that turns them.
            add(slab(f"pit-{i}-hide", [(a + 0.25, GROUND + 0.035, PZ0 + 0.3), (b - 0.3, GROUND + 0.035, PZ0 + 0.35),
                                       (b - 0.35, GROUND + 0.035, PZ1 - 0.4), (a + 0.3, GROUND + 0.035, PZ1 - 0.3)],
                     0.01, HIDE))
    if high:
        hook = log("hide-hook", (-0.3, 0.2, -2.1), (1.9, 1.1, -3.2), 0.025, OAK, 6)
        hook["max_edge"] = 99
        add(hook)

    # Water side: plank-lined channels from the river to the wash pit and from the sump back to it.
    for name, x in (("intake", -7.5), ("effluent", 7.5)):
        add(box(f"{name}-water", (x - 0.25, GROUND, Z0), (x + 0.25, GROUND + 0.01, PZ0), WATER))
        for side in (-1, 1):
            add(box(f"{name}-side{side}", (x + side * 0.3 - 0.05, 0, Z0), (x + side * 0.3 + 0.05, 0.2, PZ0), PLANK))
    # Materials under a lean-to by the water: a heap of ground oak bark, a heap of lime, a waste heap.
    # Its posts stand outside the materials crossing (x -4.9..3.2), the heaps in the materials rectangle.
    shed("bark-shed", -5.27, 3.47, -7.7, -5.05, 2.35, 2.95, objects, high)
    for name, x, paint, h in (("bark", 0.0, BARK, 0.75), ("lime", -2.5, LIME_HEAP, 0.5), ("waste", 2.2, BARK, 0.4)):
        heap = dome(f"{name}-heap", (x, GROUND, -6.05), 0.8, 0.55, h, paint, segments=12 if high else 8,
                    rings=4 if high else 2)
        heap["max_edge"] = 99
        add(heap)

    # Beam house: an open shed over the fleshing beam, the raw hides stacked behind it.
    gable_shed("beam-house", -8.5, -3.4, 2.3, 6.7, 2.5, 4.1, objects, high)
    beam = log("fleshing-beam", (-6.0, 0.25, 3.6), (-4.6, 1.0, 3.2), 0.16, DARK_OAK, 10 if high else 6)
    beam["max_edge"] = 99
    add(beam)
    for x in (-5.95, -5.75):
        leg = log(f"beam-leg{x}", (x, GROUND, 3.95), (x, 0.4, 3.62), 0.05, OAK, 6)
        leg["max_edge"] = 99
        add(leg)
    if high:
        add(slab("hide-on-beam", [(-5.4, 0.74, 3.55), (-4.7, 1.06, 3.4), (-4.75, 0.98, 3.0), (-5.45, 0.66, 3.15)],
                 0.012, RAW_HIDE))
    for k in range(5 if high else 1):
        y = GROUND + (0.08 * k if high else 0.0)
        hk = 0.08 if high else 0.4
        add(box(f"raw-hides-{k}", (-7.2 + rng.uniform(-0.05, 0.05), y, 5.55 + rng.uniform(-0.05, 0.05)),
                (-4.8 + rng.uniform(-0.05, 0.05), y + hk, 6.45 + rng.uniform(-0.05, 0.05)), RAW_HIDE))

    # Drying shed: hides hang over poles under a roof, the dry hides stacked at the back.
    gable_shed("drying-shed", 0.9, 6.75, 2.9, 6.7, 2.7, 4.4, objects, high)
    for z in (3.25, 3.85):
        rail = log(f"drying-rail{z}", (1.0, 2.35, z), (6.65, 2.35, z), 0.04, OAK, 6)
        rail["max_edge"] = 99
        add(rail)
        if high:
            for k in range(6):
                x = 1.35 + k * 0.88 + rng.uniform(-0.05, 0.05)
                drop = 1.25 + rng.uniform(-0.15, 0.1)
                for side in (-1, 1):
                    add(slab(f"hide-{z}-{k}-{side}", [(x - 0.35, 2.37, z), (x + 0.35, 2.37, z),
                                                      (x + 0.33, 2.37 - drop, z + side * 0.12),
                                                      (x - 0.33, 2.37 - drop, z + side * 0.12)], 0.01, HIDE))
        else:
            add(box(f"hides-{z}", (1.2, 1.2, z - 0.12), (6.45, 2.36, z + 0.12), HIDE))
    for k in range(5 if high else 1):
        y = GROUND + (0.07 * k if high else 0.0)
        hk = 0.07 if high else 0.35
        add(box(f"dry-hides-{k}", (4.05 + rng.uniform(-0.05, 0.05), y, 5.55), (6.55 + rng.uniform(-0.05, 0.05), y + hk, 6.45),
                HIDE))

    # The street front: a boarded fence with the yard gate at the middle, left open.
    for a, b in ((X0, -0.8), (0.8, X1)):
        add(box(f"fence{a:+.0f}", (a, 0, Z1 - 0.12), (b, 1.6, Z1 - 0.04), BOARD))
    for x in (-0.85, 0.85):
        add(box(f"gate-post{x:+.1f}", (x - 0.1, 0, Z1 - 0.2), (x + 0.1, 2.2, Z1), OAK))
    add(box("gate-lintel", (-0.95, 2.2, Z1 - 0.2), (0.95, 2.38, Z1), OAK))
    if high:
        add(box("gate-leaf", (0.95, 0, Z1 - 0.2), (2.35, 1.7, Z1 - 0.14), DARK_OAK))  # swung open against the fence
        # Tubs for carrying liquor, out of the working strips.
        for i, x in enumerate((-7.6, -6.7)):
            objects.extend(props.vessel(f"tub-{i}", (x, GROUND, 1.5), 0.3, 0.35, 0.5, high, water=False))

    finish(objects, max_edge=0.9 if high else 3.0, bevel_width=0.025 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/tannery.py"}
    return objects, [], meta
