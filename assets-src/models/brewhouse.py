"""Small ale brewhouse (MV family `medieval.ale-brewhouse`), the late medieval form for CE's town brewers.

Designed from the record, not from any other MV model:
- Brewing was done by gravity in one room: the wort was heated in a copper (or lead) set over a furnace in masonry,
  ran off along a wooden channel to a large shallow trough (the cooler) and on to a round tub below (the surviving
  16th-century brewhouse of Lacock Abbey, Wiltshire, keeps a heated vat on a raised platform, a wooden channel, a
  large trough and a circular tub in that order; Brewery History Society, "Lacock Abbey Brewery").
- Because of the furnace a brewhouse, like a bakehouse, stood as its own building of stone with a chimney stack at
  the furnace end; the steam left through a louvre on the ridge (assumed here from later brewhouses: no medieval
  survivor with its louvre was found).
- The beer went out in casks; a town brewer's yard kept empty casks and the furnace's firewood.

The model keeps CE's contract for `ale-brewhouse`: the site rectangle measured from the Codex model at each level
(placementFootprints.json), the main door at x = -2 on the front wall z = 1.5 (populationFacilityRequests.ts) and
the front at +Z.
"""

import random

from kit import box, cut, cylinder, finish, log, mv, prism_z, slab

MODEL_ID = "ale-brewhouse"
SEED = 15
LEVELS = ("low", "high")

WALL = {"rgb": (0.66, 0.62, 0.54), "vary": 0.14, "grime": 0.45, "streak": 0.25, "freq": 3.0}
QUOIN = {"rgb": (0.74, 0.71, 0.64), "vary": 0.1, "grime": 0.4, "freq": 4.0}
TILE = {"rgb": (0.58, 0.32, 0.23), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.48, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
YARD = {"rgb": (0.55, 0.51, 0.44), "vary": 0.2, "grime": 0.0, "freq": 8.0}
OAK = {"rgb": (0.42, 0.3, 0.2), "vary": 0.1, "grime": 0.2, "freq": 5.0}
DARK_OAK = {"rgb": (0.27, 0.2, 0.13), "vary": 0.08, "grime": 0.1}
LOUVRE = {"rgb": (0.33, 0.25, 0.17), "vary": 0.1, "grime": 0.0, "freq": 9.0}
STONE = {"rgb": (0.64, 0.62, 0.57), "vary": 0.08, "grime": 0.2}
CASK = {"rgb": (0.5, 0.36, 0.22), "vary": 0.12, "grime": 0.2, "freq": 12.0}
HOOP = {"rgb": (0.2, 0.18, 0.16), "vary": 0.05, "grime": 0.0}
LOGS = {"rgb": (0.5, 0.38, 0.25), "vary": 0.3, "grime": 0.1, "freq": 13.0}
SHINGLE = {"rgb": (0.47, 0.4, 0.32), "vary": 0.14, "streak": 0.2, "grime": 0.0, "freq": 4.0}

# The site rectangle of each level, from placementFootprints.json (centre +- half), so CE's reservation is unchanged.
SITE = {"low": (-5.05, 6.25, -3.878, 3.5), "high": (-5.115, 6.465, -3.86, 3.5)}
# Brewhouse: 8 x 5 m of rubble stone, ridge along x. The front wall's outer face is z = 1.5 (the door line).
HX0, HX1, HZ0, HZ1, T = -4.8, 3.2, -3.5, 1.5, 0.55
EAVE, RIDGE_Y, RIDGE_Z = 3.0, 5.0, -1.0  # about 39 degrees for plain tiles; louvre and stack stay under 6 m
SAG = 0.03
GROUND = 0.06
DOOR_X, DOOR_W = -2.0, 1.1


def gable_points():
    return [(HZ0, GROUND), (HZ1, GROUND), (HZ1, EAVE - SAG), (RIDGE_Z, RIDGE_Y - SAG), (HZ0, EAVE - SAG)]


def cask(name, x, y, z, objects, high, lying=False):
    """A hooped cask, standing or lying along z."""
    if lying:
        body = log(name, (x, y + 0.34, z - 0.42), (x, y + 0.34, z + 0.42), 0.34, CASK, 12 if high else 8)
    else:
        body = cylinder(name, (x, y, z), 0.33, 0.86, CASK, segments=12 if high else 8)
    body["max_edge"] = 99
    objects.append(body)
    if high:
        for t in (0.12, 0.74):
            if lying:
                hoop = log(f"{name}-hoop{t}", (x, y + 0.34, z - 0.42 + t * 0.84 - 0.02),
                           (x, y + 0.34, z - 0.42 + t * 0.84 + 0.02), 0.345, HOOP, 12)
            else:
                hoop = cylinder(f"{name}-hoop{t}", (x, y + t * 0.86, z), 0.338, 0.04, HOOP, segments=12)
            hoop["max_edge"] = 99
            hoop["bevel"] = False
            objects.append(hoop)


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    x0, x1, z0, z1 = SITE[level]
    yard = box("yard", (x0, 0, z0), (x1, GROUND, z1), YARD)
    yard["bevel"] = False
    add(yard)

    # Walls: back, two gables, and the front with the door and a shuttered window, both set in.
    add(box("wall-back", (HX0, GROUND, HZ0), (HX1, EAVE, HZ0 + T), WALL))
    add(prism_z("gable-west", gable_points(), HX0, HX0 + T, WALL))
    add(prism_z("gable-east", gable_points(), HX1 - T, HX1, WALL))
    d0, d1 = DOOR_X - DOOR_W / 2, DOOR_X + DOOR_W / 2
    w0, w1 = 0.4, 1.3
    for i, (a, b) in enumerate(((HX0 + T, d0), (d1, w0), (w1, HX1 - T))):
        add(box(f"wall-front-{i}", (a, GROUND, HZ1 - T), (b, EAVE, HZ1), WALL))
    add(box("wall-over-door", (d0, 2.2, HZ1 - T), (d1, EAVE, HZ1), WALL))
    add(box("wall-under-window", (w0, GROUND, HZ1 - T), (w1, 1.15, HZ1), WALL))
    add(box("wall-over-window", (w0, 2.0, HZ1 - T), (w1, EAVE, HZ1), WALL))
    add(box("door", (d0, GROUND, HZ1 - 0.4), (d1, 2.2, HZ1 - 0.34), DARK_OAK))
    add(box("lintel", (d0 - 0.2, 2.2, HZ1 - 0.1), (d1 + 0.2, 2.38, HZ1 + 0.04), OAK))
    add(box("shutter", (w0, 1.15, HZ1 - 0.4), (w1, 2.0, HZ1 - 0.34), DARK_OAK))
    add(box("sill", (w0 - 0.08, 1.08, HZ1 - 0.1), (w1 + 0.08, 1.16, HZ1 + 0.06), STONE))
    add(box("threshold", (d0 - 0.15, GROUND, HZ1 - 0.1), (d1 + 0.15, 0.16, HZ1 + 0.3), STONE))
    # The east gable takes a wide cask door, on the yard side.
    add(box("cask-door", (HX1 + 0.0, GROUND, -1.4), (HX1 + 0.06, 1.9, -0.1), DARK_OAK))
    add(box("cask-door-head", (HX1 - 0.05, 1.9, -1.55), (HX1 + 0.08, 2.05, 0.05), OAK))
    for x in (HX0 - 0.02, HX1 - 0.34):
        for z in (HZ0 - 0.02, HZ1 - 0.34):
            add(box(f"quoin-{x:+.1f}{z:+.1f}", (x, GROUND, z), (x + 0.36, EAVE - 0.05, z + 0.36), QUOIN))

    # Roof: two tiled planes on the wall heads, ridge tiles, and a louvre astride the ridge to let the steam out.
    over, verge = 0.25, 0.22
    drop_front = over * (RIDGE_Y - EAVE) / (HZ1 - RIDGE_Z)
    drop_back = over * (RIDGE_Y - EAVE) / (RIDGE_Z - HZ0)
    rx0, rx1 = HX0 - verge, HX1 + verge
    add(slab("roof-front", [(rx0, EAVE - drop_front, HZ1 + over), (rx1, EAVE - drop_front, HZ1 + over),
                            (rx1, RIDGE_Y, RIDGE_Z), (rx0, RIDGE_Y, RIDGE_Z)], 0.12, TILE, up=True))
    add(slab("roof-back", [(rx0, RIDGE_Y, RIDGE_Z), (rx1, RIDGE_Y, RIDGE_Z),
                           (rx1, EAVE - drop_back, HZ0 - over), (rx0, EAVE - drop_back, HZ0 - over)], 0.12, TILE, up=True))
    add(box("ridge", (rx0, RIDGE_Y + 0.08, RIDGE_Z - 0.14), (rx1, RIDGE_Y + 0.26, RIDGE_Z + 0.14), RIDGE))
    lx, lw, lz = -1.2, 1.3, 0.55
    add(box("louvre-base", (lx - lw / 2, RIDGE_Y - 0.3, RIDGE_Z - lz), (lx + lw / 2, RIDGE_Y + 0.2, RIDGE_Z + lz), LOUVRE))
    louvre_y = RIDGE_Y + 0.2
    if high:
        # Slats: boards sloping down and out on both long sides, with gaps between them.
        for side in (-1, 1):
            for k in range(3):
                y = louvre_y + 0.06 + k * 0.13
                add(slab(f"louvre-slat-{side}{k}", [(lx - lw / 2, y + 0.1, RIDGE_Z + side * (lz - 0.12)),
                                                    (lx + lw / 2, y + 0.1, RIDGE_Z + side * (lz - 0.12)),
                                                    (lx + lw / 2, y, RIDGE_Z + side * (lz + 0.04)),
                                                    (lx - lw / 2, y, RIDGE_Z + side * (lz + 0.04))], 0.02, LOUVRE))
        for x in (lx - lw / 2, lx + lw / 2 - 0.1):
            add(box(f"louvre-post{x:+.1f}", (x, louvre_y, RIDGE_Z - lz), (x + 0.1, louvre_y + 0.45, RIDGE_Z + lz), LOUVRE))
    else:
        add(box("louvre-sides", (lx - lw / 2, louvre_y, RIDGE_Z - lz + 0.08), (lx + lw / 2, louvre_y + 0.45, RIDGE_Z + lz - 0.08),
                {"rgb": (0.14, 0.12, 0.1), "vary": 0.0, "grime": 0.0}))
    cap_y = louvre_y + 0.45
    for side in (-1, 1):
        add(slab(f"louvre-roof-{side}", [(lx - lw / 2 - 0.12, cap_y + 0.3, RIDGE_Z), (lx + lw / 2 + 0.12, cap_y + 0.3, RIDGE_Z),
                                          (lx + lw / 2 + 0.12, cap_y, RIDGE_Z + side * (lz + 0.15)),
                                          (lx - lw / 2 - 0.12, cap_y, RIDGE_Z + side * (lz + 0.15))], 0.05, SHINGLE, up=True))

    # The furnace stack inside the east gable, over the copper, rising above the ridge with a drip course.
    cx0, cx1 = HX1 - 1.0, HX1 + 0.05
    add(box("chimney", (cx0, 2.6, RIDGE_Z - 0.5), (cx1, 5.76, RIDGE_Z + 0.5), STONE))
    add(box("chimney-cap", (cx0 - 0.08, 5.76, RIDGE_Z - 0.58), (cx1 + 0.08, 5.88, RIDGE_Z + 0.58), STONE))
    flue_lo, flue_hi = (cx0 + 0.3, 4.0, RIDGE_Z - 0.2), (cx1 - 0.3, 6.3, RIDGE_Z + 0.2)
    for obj in objects:
        if obj.name in ("chimney", "chimney-cap"):
            cut(obj, flue_lo, flue_hi)

    # East yard: an open lean-to against the gable for the firewood and the empty casks.
    sx0, sx1, sz0, sz1 = HX1, min(x1, 6.2) - 0.1, -3.4, 0.9
    for x, z, h in ((sx1 - 0.1, sz0 + 0.1, 2.25), (sx1 - 0.1, sz1 - 0.1, 2.25)):
        post = cylinder(f"shed-post{z:+.0f}", (x, GROUND, z), 0.09, h, OAK, segments=8)
        post["max_edge"] = 99
        add(post)
    add(box("shed-plate", (sx1 - 0.2, 2.25, sz0), (sx1, 2.4, sz1), OAK))
    add(slab("shed-roof", [(HX1, 2.85, sz1 + 0.15), (sx1 + 0.1, 2.3, sz1 + 0.15), (sx1 + 0.1, 2.3, sz0 - 0.1),
                           (HX1, 2.85, sz0 - 0.1)], 0.08, SHINGLE, up=True))
    if high:
        rng = random.Random(SEED)
        # Firewood: split billets stacked ends-out along the back of the shed.
        for layer in range(4):
            for i in range(7):
                x = HX1 + 0.35 + i * 0.32 + (0.16 if layer % 2 else 0.0) + rng.uniform(-0.02, 0.02)
                y = GROUND + 0.1 + layer * 0.19
                billet = log(f"billet-{layer}-{i}", (x, y, sz0 + 0.15), (x, y, sz0 + 1.15), 0.09 + rng.uniform(-0.01, 0.01), LOGS, 5)
                billet["max_edge"] = 99
                billet["bevel"] = False
                add(billet)
        # Empty casks lying on a gantry, and two standing by the cask door.
        for i, z in enumerate((-1.75, -0.95, -0.15)):
            cask(f"cask-lying-{i}", HX1 + 1.0 + (i % 2) * 0.9, GROUND, z + 0.4, objects, high, lying=True)
        for i, (x, z) in enumerate(((HX1 + 0.5, 0.45), (HX1 + 1.25, 0.55))):
            cask(f"cask-standing-{i}", x, GROUND, z, objects, high)
        # Front: a cask by the door and a mounting bench under the window.
        cask("cask-door", d1 + 0.55, GROUND, HZ1 + 0.5, objects, high)
        add(box("bench", (w0 - 0.1, GROUND, HZ1 + 0.05), (w1 + 0.6, 0.46, HZ1 + 0.42), OAK))
    else:
        add(box("firewood", (HX1 + 0.2, GROUND, sz0 + 0.15), (HX1 + 2.6, 0.85, sz0 + 1.15), LOGS))
        for i, (x, z) in enumerate(((HX1 + 0.6, 0.4), (HX1 + 1.4, 0.4))):
            cask(f"cask-{i}", x, GROUND, z, objects, high)

    finish(objects, max_edge=0.8 if high else 2.5, bevel_width=0.03 if high else 0.0)
    soot = [(mv((cx0 + cx1) / 2, 5.95, RIDGE_Z), 1.1, 0.8), (mv(lx, louvre_y + 0.45, RIDGE_Z), 1.0, 0.35)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/brewhouse.py"}
    return objects, soot, meta
