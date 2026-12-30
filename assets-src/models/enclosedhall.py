"""Enclosed guildhall (MV families `medieval.trade-hall.guild-enclosed.<trade>`), the late medieval form.

Designed from the record, not from any other MV model:
- A craft or merchant guild kept a hall of two storeys: the great hall for its feasts and meetings on the upper
  floor, framed in timber, over a lower storey of masonry used for business, storage or the guild's almsfolk. The
  Merchant Adventurers' Hall in York (1357-61) keeps its timber-framed great hall over a brick undercroft; the
  Guildhall of Corpus Christi at Lavenham (about 1529) is close-studded with mullioned windows under a tiled roof.
- The upper hall was reached by a stair within the building; the ground storey had a street door and a back door to
  the yard.

CE's contract (enclosedGuildHall.ts `ENCLOSED_GUILD_HALL` and its test): the 12 x 8 m hall with 0.3 m walls, the
ground floor at 0.2 m and the hall floor at 3.4 m, the eaves at 6.6 m under a 2.2 m roof; the street door at x 0
(z 4, 1.4 m clear), the back door at x -4 (z -4, 1.2 m clear); the return stair in the hole x 3.5..5.7, z -1.7..1.7,
its lower flight at x 4 rising toward -z from z 1.7 and its upper flight at x 5.2 rising back to the hall floor, eight
treads of 0.27 m each, the landing at 1.8 m; the walking routes on both floors; the earlier plan (x +-6.3, z +-4.36).
One hall for every trade; the trade's goods on the ground-floor table are a separate small model.
"""

import guildhall
from burgage import roof
from frame import framed_wall
from kit import box, finish, prism_z
from masonry import sharp

MODEL_ID = "guild-enclosed"
ROLE = None
SEED = 48
LEVELS = ("low", "high")

STONE = {"rgb": (0.66, 0.62, 0.53), "vary": 0.14, "grime": 0.45, "streak": 0.2, "freq": 4.0}
ASHLAR = {"rgb": (0.72, 0.67, 0.56), "vary": 0.08, "grime": 0.4, "streak": 0.2, "freq": 4.0}
OAK = {"rgb": (0.36, 0.27, 0.19), "vary": 0.14, "grime": 0.2, "freq": 6.0}
DARK_OAK = {"rgb": (0.26, 0.19, 0.13), "vary": 0.1, "grime": 0.1, "freq": 6.0}
BOARD = {"rgb": (0.48, 0.38, 0.27), "vary": 0.12, "grime": 0.1, "freq": 5.0}
FLAG = {"rgb": (0.58, 0.56, 0.51), "vary": 0.16, "grime": 0.0, "freq": 3.0}
GLASS = {"rgb": (0.16, 0.19, 0.2), "vary": 0.06, "grime": 0.0, "ao": 0.4}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
PLASTER = {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45, "streak": 0.15, "freq": 3.0}

X0, X1, Z0, Z1, T = -6.0, 6.0, -4.0, 4.0, 0.3
G, UP, EAVE, RIDGE = 0.2, 3.4, 6.6, 8.8
RISE = 3.2 / 18
TREAD = 0.27
TABLE = (-3.0, 0.2)


def configure(model_id):
    global MODEL_ID, ROLE, SEED
    MODEL_ID = model_id
    ROLE = model_id.split(".", 1)[1] if model_id.startswith("guild-enclosed-goods.") else None
    SEED = 48 if ROLE is None else 480 + len(ROLE)


def stone_wall(name, axis, u0, u1, w0, w1, openings, objects):
    """The ground storey's stone wall from the ground to the hall floor, its openings (a, b, ya, yb) left open."""
    cuts = sorted({u0, u1, *[c for o in openings for c in o[:2]]})
    for a, b in zip(cuts, cuts[1:]):
        inside = [o for o in openings if o[0] <= a and b <= o[1]]
        spans = [(0.0, UP)] if not inside else [(0.0, inside[0][2]), (inside[0][3], UP)]
        for ya, yb in spans:
            if yb - ya > 0.01:
                lo, hi = ((a, ya, w0), (b, yb, w1)) if axis == "x" else ((w0, ya, a), (w1, yb, b))
                obj = box(f"{name}{a:+.2f}{ya:.1f}", lo, hi, STONE)
                obj["max_edge"] = 1.2
                objects.append(obj)
    for o in openings:
        # Dressed jambs and a lintel, outside the clear opening.
        for u0_, u1_ in ((o[0] - 0.12, o[0]), (o[1], o[1] + 0.12)):
            lo, hi = ((u0_, o[2], w0 - 0.02), (u1_, o[3], w1 + 0.02)) if axis == "x" else ((w0 - 0.02, o[2], u0_), (w1 + 0.02, o[3], u1_))
            objects.append(sharp(box(f"{name}-jamb{u0_:+.2f}", lo, hi, ASHLAR)))
        lo, hi = ((o[0] - 0.12, o[3], w0 - 0.02), (o[1] + 0.12, o[3] + 0.2, w1 + 0.02)) if axis == "x" else (
            (w0 - 0.02, o[3], o[0] - 0.12), (w1 + 0.02, o[3] + 0.2, o[1] + 0.12))
        objects.append(sharp(box(f"{name}-lintel{o[0]:+.2f}", lo, hi, ASHLAR)))


def ground(objects, high):
    add = objects.append
    front = [(-0.7, 0.7, G, 2.5), (-3.6, -2.4, 1.2, 2.4), (2.4, 3.6, 1.2, 2.4)]
    back = [(-4.6, -3.4, G, 2.4), (0.4, 1.6, 1.2, 2.4)]
    stone_wall("front", "x", X0, X1, Z1 - T, Z1, front, objects)
    stone_wall("back", "x", X0, X1, Z0, Z0 + T, back, objects)
    stone_wall("west", "z", Z0 + T, Z1 - T, X0, X0 + T, [(-0.6, 0.6, 1.2, 2.4)], objects)
    stone_wall("east", "z", Z0 + T, Z1 - T, X1 - T, X1, [(2.2, 3.2, 1.2, 2.4)], objects)
    for o, z, out in [(o, Z1, 1) for o in front[1:]] + [(back[1], Z0, -1)]:
        add(sharp(box(f"ground-glass{o[0]:+.1f}{out}", (o[0], o[2], z - out * T / 2 - 0.01), (o[1], o[3], z - out * T / 2 + 0.01), GLASS)))
        add(sharp(box(f"ground-mullion{o[0]:+.1f}{out}", ((o[0] + o[1]) / 2 - 0.04, o[2], min(z, z - out * T)),
                      ((o[0] + o[1]) / 2 + 0.04, o[3], max(z, z - out * T)), ASHLAR)))
    for x, z0, z1, out in ((X0, -0.6, 0.6, -1), (X1, 2.2, 3.2, 1)):
        add(sharp(box(f"ground-glass-end{out}", (x - out * T / 2 - 0.01, 1.2, z0), (x - out * T / 2 + 0.01, 2.4, z1), GLASS)))
    # Doors open inside against the wall; the steps outside.
    add(box("front-door", (0.72, G, Z1 - T - 0.95), (0.78, 2.45, Z1 - T - 0.02), DARK_OAK))
    add(box("back-door", (-4.58, G, Z0 + T + 0.02), (-4.52, 2.35, Z0 + T + 0.95), DARK_OAK))
    add(box("front-step", (-0.85, 0, Z1), (0.85, G, Z1 + 0.3), ASHLAR))
    add(box("back-step", (-4.75, 0, Z0 - 0.3), (-3.25, G, Z0), ASHLAR))
    flags = box("ground-floor", (X0 + T, 0, Z0 + T), (X1 - T, G, Z1 - T), FLAG)
    flags["max_edge"] = 1.5
    add(flags)
    # The ground storey's furniture, clear of the routes: the counting table and its chest, benches along the west wall.
    tx, tz = TABLE
    add(box("table-top", (tx - 1.0, 0.95, tz - 0.5), (tx + 1.0, 1.01, tz + 0.5), OAK))
    for dx in (-0.85, 0.85):
        for dz in (-0.38, 0.38):
            add(sharp(box(f"table-leg{dx:+.1f}{dz:+.1f}", (tx + dx - 0.05, G, tz + dz - 0.05), (tx + dx + 0.05, 0.95, tz + dz + 0.05), OAK)))
    add(box("chest", (-5.6, G, -2.6), (-4.6, G + 0.6, -2.0), DARK_OAK))
    if high:
        for k in range(3):
            x = -5.45 + k * 0.35
            add(sharp(box(f"chest-band{k}", (x - 0.03, G + 0.02, -2.62), (x + 0.03, G + 0.62, -1.98), IRON)))
    add(box("wall-bench", (X0 + T, G + 0.42, -1.6), (X0 + T + 0.4, G + 0.48, 2.2), OAK))
    # The hall floor over the ground storey: boards on joists, open over the stair.
    hole = (3.5, 5.7, -1.7, 1.7)
    for lo, hi in (((X0 + T, UP - 0.3, Z0 + T), (hole[0], UP, Z1 - T)), ((hole[1], UP - 0.3, Z0 + T), (X1 - T, UP, Z1 - T)),
                   ((hole[0], UP - 0.3, Z0 + T), (hole[1], UP, hole[2])), ((hole[0], UP - 0.3, hole[3]), (hole[1], UP, Z1 - T))):
        add(box(f"hall-floor{lo[0]:+.1f}{lo[2]:+.1f}", lo, hi, BOARD))
    if high:
        for k in range(1, 12):
            x = X0 + T + (X1 - X0 - 2 * T) * k / 12
            if hole[0] - 0.1 < x < hole[1] + 0.1:
                continue
            add(sharp(box(f"joist{k}", (x - 0.07, UP - 0.48, Z0 + T), (x + 0.07, UP - 0.3, Z1 - T), OAK)))


def stairs(objects, high):
    """The return stair: the lower flight at x 4 rising toward -z, the landing, the upper flight at x 5.2 rising back."""
    add = objects.append
    top0 = 1.7
    for i in range(8):
        z1 = top0 - i * TREAD
        y = G + (i + 1) * RISE
        add(box(f"lower-step{i}", (3.55, 0, z1 - TREAD), (4.45, y, z1), STONE if i < 2 else OAK))
    z_land0, z_land1 = -1.7, top0 - 8 * TREAD
    add(box("landing", (3.55, 0, z_land0), (5.65, 1.8, z_land1), STONE))
    for i in range(8):
        z0 = z_land1 + i * TREAD
        y = 1.8 + (i + 1) * RISE
        add(box(f"upper-step{i}", (4.75, 0, z0), (5.65, y, z0 + TREAD), OAK))
    # The newel wall between the flights, a handrail on it.
    add(box("newel-wall", (4.47, 0, z_land1), (4.73, 1.0, top0), STONE))
    add(sharp(box("handrail", (4.55, 1.95, z_land1), (4.65, 2.02, top0), OAK)))
    for z in (z_land1 + 0.05, top0 - 0.05):
        add(sharp(box(f"handrail-post{z:+.1f}", (4.56, 1.0, z - 0.04), (4.64, 1.95, z + 0.04), OAK)))


def upper(objects, high):
    add = objects.append
    windows = [(-4.9, -3.3, 4.2, 5.7, True), (-1.8, -0.2, 4.2, 5.7, True), (1.4, 3.0, 4.2, 5.7, True)]
    framed_wall("hall-front", "x", X0, X1, Z1, 1, UP, EAVE, windows, objects, high)
    framed_wall("hall-back", "x", X0, X1, Z0, -1, UP, EAVE, windows[:2], objects, high)
    framed_wall("hall-west", "z", Z0, Z1, X0, -1, UP, EAVE, [(-0.8, 0.8, 4.2, 5.7, True)], objects, high)
    framed_wall("hall-east", "z", Z0, Z1, X1, 1, UP, EAVE, [(-0.8, 0.8, 4.2, 5.7, True)], objects, high)
    for i, (a, b, ya, yb, _) in enumerate(windows):
        for z, out in ((Z1, 1), (Z0, -1)):
            if out < 0 and i > 1:
                continue
            add(sharp(box(f"glass{i}{out}", (a, ya, z - out * 0.1 - 0.01), (b, yb, z - out * 0.1 + 0.01), GLASS)))
            for k in range(1, 4):
                u = a + (b - a) * k / 4
                add(sharp(box(f"mullion{i}{out}{k}", (u - 0.04, ya, min(z, z - out * 0.14)), (u + 0.04, yb, max(z, z - out * 0.14)), OAK)))
    for x, out in ((X0, -1), (X1, 1)):
        add(sharp(box(f"glass-end{out}", (x - out * 0.1 - 0.01, 4.2, -0.8), (x - out * 0.1 + 0.01, 5.7, 0.8), GLASS)))
        x0, x1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(Z0, EAVE), (Z1, EAVE), (0, RIDGE)], x0, x1, PLASTER))
        g0, g1 = sorted((x - out * 0.08, x + out * 0.03))
        add(sharp(box(f"gable-tie{out}", (g0, EAVE - 0.05, Z0), (g1, EAVE + 0.15, Z1), OAK)))
        add(sharp(box(f"gable-post{out}", (g0, EAVE + 0.15, -0.08), (g1, RIDGE - 0.1, 0.08), OAK)))
    # The string course round the top of the stone storey (four strips, not a slab).
    for name, lo, hi in (("n", (X0 - 0.06, UP - 0.12, Z0 - 0.06), (X1 + 0.06, UP, Z0 + 0.04)),
                         ("s", (X0 - 0.06, UP - 0.12, Z1 - 0.04), (X1 + 0.06, UP, Z1 + 0.06)),
                         ("w", (X0 - 0.06, UP - 0.12, Z0 + 0.04), (X0 + 0.04, UP, Z1 - 0.04)),
                         ("e", (X1 - 0.04, UP - 0.12, Z0 + 0.04), (X1 + 0.06, UP, Z1 - 0.04))):
        add(sharp(box(f"string-course-{name}", lo, hi, ASHLAR)))
    roof("hall", "x", X0, X1, Z0, Z1, EAVE, RIDGE, 0.312, 0.3, objects, high)
    # Benches for the assembly on the hall floor, clear of the route from the stair head.
    for x in (-4.4, -1.6):
        for z in (-2.6, -1.4, -0.2, 1.0):
            add(box(f"bench{x:+.1f}{z:+.1f}", (x - 1.1, UP + 0.42, z - 0.17), (x + 1.1, UP + 0.47, z + 0.17), OAK))
            for dx in (-0.95, 0.95):
                add(sharp(box(f"bench-leg{x:+.1f}{z:+.1f}{dx:+.1f}", (x + dx - 0.04, UP, z - 0.14), (x + dx + 0.04, UP + 0.42, z + 0.14), OAK)))
    add(box("high-table", (-5.4, UP + 0.75, -2.0), (-5.0, UP + 0.8, 1.6), OAK))


def build(level="high"):
    high = level == "high"
    objects = []
    if ROLE is None:
        ground(objects, high)
        stairs(objects, high)
        upper(objects, high)
        finish(objects, max_edge=1.2 if high else 99, bevel_width=0.012 if high else 0.0)
    else:
        guildhall.ROLE = ROLE
        guildhall.TABLES = (TABLE,)
        guildhall.TABLE_Y = 1.01
        guildhall.goods(objects, high)
        finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": "medieval.trade-hall.guild-enclosed", "seed": SEED, "level": level,
            "source": "assets-src/models/enclosedhall.py"}
    return objects, [], meta
