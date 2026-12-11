"""Detached bakehouse (MV family `medieval.trade-workshop.dedicated-bakehouse`).

Designed from the record of medieval and early modern English bakehouses, not from any other MV model. Bread ovens
were built apart from dwellings for fear of fire: a small single-cell building of rubble stone, one domed oven built
into a gable with its dome projecting outside under a lean-to roof of its own, the oven mouth and the flue inside
the gable and a chimney stack over it, and the oven fired with faggots of brushwood kept in an open shed nearby
(e.g. the detached kitchen or bakehouse at Clay Hall, Suffolk HER MSF38316; the faggot oven of Sally Lunn's, Bath).

Only CE's placement contract is kept: the site rectangle (x -4.5..10, z -3.5..7, the front at +Z), the main door
on x = 0 and the service way on the east side.
"""

import random

from kit import box, cut, cylinder, dome, finish, log, mv, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-bakehouse"
SEED = 52
LEVELS = ("low", "high")

WALL = {"rgb": (0.8, 0.76, 0.67), "vary": 0.1, "grime": 0.45, "streak": 0.22, "freq": 2.0}
QUOIN = {"rgb": (0.72, 0.7, 0.64), "vary": 0.1, "grime": 0.4, "freq": 4.0}
TILE = {"rgb": (0.6, 0.33, 0.24), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.5, 0.28, 0.21), "vary": 0.1, "grime": 0.0}
COBBLE = {"rgb": (0.56, 0.53, 0.47), "vary": 0.18, "grime": 0.0, "freq": 9.0}
DAUB = {"rgb": (0.66, 0.52, 0.38), "vary": 0.1, "grime": 0.3, "freq": 4.0}
RUBBLE = {"rgb": (0.6, 0.57, 0.5), "vary": 0.14, "grime": 0.35, "freq": 6.0}
OAK = {"rgb": (0.42, 0.3, 0.2), "vary": 0.1, "grime": 0.2, "freq": 5.0}
DARK_OAK = {"rgb": (0.28, 0.2, 0.13), "vary": 0.08, "grime": 0.1}
SHINGLE = {"rgb": (0.5, 0.42, 0.33), "vary": 0.14, "streak": 0.2, "grime": 0.0, "freq": 4.0}
FAGGOT = {"rgb": (0.52, 0.4, 0.26), "vary": 0.32, "grime": 0.1, "freq": 11.0}
STONE = {"rgb": (0.64, 0.62, 0.57), "vary": 0.08, "grime": 0.2}

# House: 8 x 6 m of limewashed rubble stone, ridge along x, eaves 3.0 m, ridge 5.2 m. It stands far enough in from
# the site's west and north edges for the eaves to stay inside the site.
HX0, HX1, HZ0, HZ1, T = -4.2, 3.8, -3.15, 2.85, 0.6
EAVE, RIDGE_Y, RIDGE_Z = 3.0, 5.2, -0.15  # a 36-degree pitch for the plain tiles
SAG = 0.03  # walls stop just under the roof so no wall face pokes through it
GROUND = 0.06


def gable_points():
    return [(HZ0, GROUND), (HZ1, GROUND), (HZ1, EAVE - SAG), (RIDGE_Z, RIDGE_Y - SAG), (HZ0, EAVE - SAG)]


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    # The cobbled working yard is the whole site; it gives the model CE's placement rectangle exactly.
    yard = box("yard", (-4.5, 0, -3.5), (10, GROUND, 7), COBBLE)
    yard["bevel"] = False
    add(yard)

    # Walls: back, two gables, and the front with the door (x = 0) and a shuttered window, both recessed.
    add(box("wall-back", (HX0, GROUND, HZ0), (HX1, EAVE, HZ0 + T), WALL))
    add(prism_z("gable-west", gable_points(), HX0, HX0 + T, WALL))
    add(prism_z("gable-east", gable_points(), HX1 - T, HX1, WALL))
    front = [(HX0 + T, -3.0, GROUND, EAVE), (-2.2, -0.55, GROUND, EAVE), (0.55, HX1 - T, GROUND, EAVE)]
    for i, (x0, x1, y0, y1) in enumerate(front):
        add(box(f"wall-front-{i}", (x0, y0, HZ1 - T), (x1, y1, HZ1), WALL))
    add(box("wall-front-sill", (-3.0, GROUND, HZ1 - T), (-2.2, 1.2, HZ1), WALL))
    add(box("wall-front-head", (-3.0, 2.0, HZ1 - T), (-2.2, EAVE, HZ1), WALL))
    add(box("wall-over-door", (-0.55, 2.15, HZ1 - T), (0.55, EAVE, HZ1), WALL))
    add(box("door", (-0.55, GROUND, HZ1 - 0.42), (0.55, 2.15, HZ1 - 0.36), DARK_OAK))
    add(box("lintel", (-0.75, 2.15, HZ1 - 0.1), (0.75, 2.33, HZ1 + 0.04), OAK))
    add(box("shutter", (-3.0, 1.2, HZ1 - 0.42), (-2.2, 2.0, HZ1 - 0.36), DARK_OAK))
    add(box("threshold", (-0.7, GROUND, HZ1 - 0.1), (0.7, 0.16, HZ1 + 0.35), STONE))
    # Dressed quoins at the four corners.
    for x in (HX0 - 0.02, HX1 - 0.34):
        for z in (HZ0 - 0.02, HZ1 - 0.34):
            add(box(f"quoin-{x:+.1f}{z:+.1f}", (x, GROUND, z), (x + 0.36, EAVE - 0.05, z + 0.36), QUOIN))

    # Roof: two tiled planes laid on the wall heads, ridge tiles on top; the eaves reach the site edge.
    over, verge = 0.26, 0.3
    drop = over * (RIDGE_Y - EAVE) / (HZ1 - RIDGE_Z)
    x0, x1 = HX0 - verge, HX1 + verge
    add(slab("roof-front", [(x0, EAVE - drop, HZ1 + over), (x1, EAVE - drop, HZ1 + over),
                            (x1, RIDGE_Y, RIDGE_Z), (x0, RIDGE_Y, RIDGE_Z)], 0.12, TILE, up=True))
    add(slab("roof-back", [(x0, RIDGE_Y, RIDGE_Z), (x1, RIDGE_Y, RIDGE_Z),
                           (x1, EAVE - drop, HZ0 - over), (x0, EAVE - drop, HZ0 - over)], 0.12, TILE, up=True))
    add(box("ridge", (x0, RIDGE_Y + 0.08, RIDGE_Z - 0.14), (x1, RIDGE_Y + 0.26, RIDGE_Z + 0.14), RIDGE))
    # The oven flue rises inside the east gable to a stone stack over the ridge, capped by a drip course.
    add(box("chimney", (HX1 - 0.8, 2.8, RIDGE_Z - 0.45), (HX1 + 0.1, 5.95, RIDGE_Z + 0.45), STONE))
    add(box("chimney-cap", (HX1 - 0.88, 5.95, RIDGE_Z - 0.53), (HX1 + 0.18, 6.07, RIDGE_Z + 0.53), STONE))
    # The flue: an open shaft from the top of the stack down through the gable wall to the floor. It is long and
    # narrow, so no view angle sees into the room through it; its walls darken with depth in the occlusion bake.
    flue_lo, flue_hi = (HX1 - 0.5, GROUND - 0.02, RIDGE_Z - 0.2), (HX1 - 0.14, 6.2, RIDGE_Z + 0.2)
    for obj in objects:
        if obj.name in ("gable-east", "roof-front", "roof-back", "ridge", "chimney", "chimney-cap"):
            cut(obj, flue_lo, flue_hi)

    # The oven: a domed chamber of clay on a rubble plinth against the east gable, under its own pent roof.
    ox, oz = HX1 + 1.35, -0.4
    add(box("oven-plinth", (HX1, GROUND, oz - 1.45), (HX1 + 2.7, 0.9, oz + 1.45), RUBBLE))
    oven = dome("oven-dome", (ox, 0.9, oz), 1.2, 1.25, 1.0, DAUB, segments=16 if high else 10, rings=5 if high else 3)
    oven["max_edge"] = 99
    add(oven)
    add(slab("oven-roof", [(HX1, 3.0, oz + 1.85), (HX1 + 3.05, 2.3, oz + 1.85), (HX1 + 3.05, 2.3, oz - 1.85),
                           (HX1, 3.0, oz - 1.85)], 0.1, SHINGLE))
    for z in (oz - 1.65, oz + 1.65):
        post = cylinder(f"oven-post{z:+.1f}", (HX1 + 2.85, GROUND, z), 0.1, 2.25, OAK, segments=8)
        post["max_edge"] = 99
        add(post)

    # Faggot shed: an open lean-to on four posts at the east end of the yard, stacked with bundles of brushwood.
    for x, z, h in ((7.45, -3.25, 2.7), (9.8, -3.25, 2.7), (7.45, 0.4, 2.25), (9.8, 0.4, 2.25)):
        post = cylinder(f"shed-post{x:.0f}{z:+.0f}", (x, GROUND, z), 0.09, h, OAK, segments=8)
        post["max_edge"] = 99
        add(post)
    add(slab("shed-roof", [(7.25, 2.25, 0.7), (10.0, 2.25, 0.7), (10.0, 2.8, -3.44), (7.25, 2.8, -3.44)], 0.08, SHINGLE))
    if high:
        # Faggots: bundles of brushwood about 1.2 m long, stacked ends-out in two rows, the front row lower.
        rng = random.Random(SEED)
        for row, (z0, z1, layers) in enumerate(((-3.1, -1.85, 5), (-1.7, -0.45, 3))):
            for layer in range(layers):
                y = GROUND + 0.15 + layer * 0.27
                n = 7 if layer % 2 == 0 else 6
                for i in range(n):
                    x = 7.75 + (i + (0.5 if layer % 2 else 0.0)) * 0.3 + rng.uniform(-0.03, 0.03)
                    jut = rng.uniform(-0.12, 0.12)
                    bundle = log(f"faggot-{row}-{layer}-{i}", (x, y, z0 + jut), (x, y + rng.uniform(-0.03, 0.03), z1 + jut),
                                 0.145 + rng.uniform(-0.015, 0.015), FAGGOT, segments=7)
                    bundle["max_edge"] = 99
                    bundle["bevel"] = False
                    add(bundle)
    else:
        add(box("faggots-back", (7.6, GROUND, -3.1), (9.6, 1.4, -1.85), FAGGOT))
        add(box("faggots-front", (7.6, GROUND, -1.7), (9.6, 0.86, -0.45), FAGGOT))
    if high:
        # Yard furniture: a water butt by the door, a chopping block and a bench against the front wall.
        for name, at, r, h, seg in (("water-butt", (1.25, GROUND, HZ1 + 0.55), 0.36, 0.95, 12),
                                    ("chopping-block", (6.2, GROUND, 3.4), 0.3, 0.5, 10)):
            item = cylinder(name, at, r, h, OAK, segments=seg)
            item["max_edge"] = 99
            add(item)
        add(box("bench", (-2.9, GROUND, HZ1 + 0.05), (-1.3, 0.48, HZ1 + 0.42), OAK))

    finish(objects, max_edge=0.8 if high else 2.5, bevel_width=0.03 if high else 0.0)
    soot = [(mv(HX1 - 0.35, 6.1, RIDGE_Z), 1.1, 0.8), (mv(HX1 + 0.3, 1.7, oz), 1.0, 0.55)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/bakehouse.py"}
    return objects, soot, meta
