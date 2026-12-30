"""Market-side guildhall (MV families `medieval.trade-hall.guild-market-arcade.<trade>`), the late medieval form.

Designed from the record, not from any other MV model:
- The guildhall of a market town stood in the market place with its ground floor open for the market and the hall of
  the guild above. Thaxted Guildhall (Essex), built by the cutlers from about 1390 and finished in the later 15th
  century, is "an open flagged market-house" below, arcaded "to allow markets to be held", the upper floors reached by
  a stair at the back (Historic England, Heritage Gateway MEX4995). Faversham's Guildhall (1574, list entry 1343844) and
  later market halls keep the open arcade under a hall.
- The upper storey was timber framed, close studded with plastered panels, lit by mullioned windows, under a tiled
  roof; the ground stage here is the stone arcade the CE profile asks for ("masonry-arcade"), with pointed arches.
- The stair is an outside stone stair against the east end, as CE's plan of the hall places it (an assumption of the
  game's plan: Thaxted's stair is at the back, and inside).

CE's contract (marketGuildHall.ts `MARKET_GUILD_HALL`): the 15 x 7 m hall, its arcade piers at the bay lines, the
ground entrance in the east outer bay of the front (x 5.625, 2 m clear), the upper floor at 3.32 m and its east door at
z -2.3 (1.1 m clear), the stair centred at x 8.36 with its foot at z 3.6 (1.28 m clear), and the plan of the earlier
model (x -7.865..9.22, z -3.86..4.91). One hall for every trade; the trade's goods on the inspection tables are a
separate small model (guild-market-arcade-goods.<trade>) that the game merges into it.
"""

import math

from mathutils import Matrix

import props
from burgage import roof
from frame import framed_wall
from kit import box, cylinder, finish, log, prism_z
from masonry import arch_wall, sharp

MODEL_ID = "guild-market-arcade"
ROLE = None
SEED = 49
LEVELS = ("low", "high")

ASHLAR = {"rgb": (0.68, 0.63, 0.53), "vary": 0.1, "grime": 0.45, "streak": 0.2, "freq": 4.0}
FLAG = {"rgb": (0.58, 0.56, 0.51), "vary": 0.16, "grime": 0.0, "freq": 3.0}
OAK = {"rgb": (0.36, 0.27, 0.19), "vary": 0.14, "grime": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.46, 0.36, 0.25), "vary": 0.12, "grime": 0.1, "freq": 5.0}
GLASS = {"rgb": (0.16, 0.19, 0.2), "vary": 0.06, "grime": 0.0, "ao": 0.4}
LEATHER = {"rgb": (0.45, 0.29, 0.17), "vary": 0.12, "grime": 0.0, "freq": 5.0}
CLOTH = {"rgb": (0.42, 0.18, 0.15), "vary": 0.08, "grime": 0.0, "freq": 6.0}
LINEN = {"rgb": (0.84, 0.8, 0.7), "vary": 0.05, "grime": 0.0, "freq": 6.0}
BREAD = {"rgb": (0.66, 0.44, 0.22), "vary": 0.1, "grime": 0.0}
POT = {"rgb": (0.62, 0.42, 0.28), "vary": 0.1, "grime": 0.0}
IRONWARE = {"rgb": (0.26, 0.25, 0.24), "vary": 0.06, "grime": 0.0}
PARCHMENT = {"rgb": (0.86, 0.8, 0.64), "vary": 0.06, "grime": 0.0}
WOOD = {"rgb": (0.55, 0.42, 0.27), "vary": 0.1, "grime": 0.0}

W, D = 15.0, 7.0
X0, X1, Z0, Z1 = -W / 2, W / 2, -D / 2, D / 2
G, UP, TOP, RIDGE = 0.14, 3.32, 6.57, 8.77
PIER = 0.58
SPRING = 1.2
DOOR_Z = -2.3
STAIR_X0, STAIR_X1 = X1, 9.22
TABLES = ((-3.0, -0.65), (3.0, -0.65))
TABLE_Y = 0.95


def configure(model_id):
    global MODEL_ID, ROLE, SEED
    MODEL_ID = model_id
    ROLE = model_id.split(".", 1)[1] if model_id.startswith("guild-market-arcade-goods.") else None
    SEED = 49 if ROLE is None else 490 + len(ROLE)


def turned(obj, x, z):
    """Turn an object built along x to run along z, and move it to (x, z)."""
    obj.data.transform(Matrix.Rotation(math.radians(90), 4, "Z"))
    obj.data.transform(Matrix.Translation((x, -z, 0)))
    return obj


def arcade(objects, high):
    add = objects.append
    xs = [X0 + i * W / 4 for i in range(5)]
    zs = [Z0, 0.0, Z1]
    piers = {(x, z) for x in xs for z in (Z0, Z1)} | {(x, z) for x in (X0, X1) for z in zs}
    for x, z in sorted(piers):
        add(box(f"pier{x:+.2f}{z:+.1f}", (x - PIER / 2, 0, z - PIER / 2), (x + PIER / 2, UP - 0.32, z + PIER / 2), ASHLAR))
        add(sharp(box(f"pier-base{x:+.2f}{z:+.1f}", (x - PIER / 2 - 0.05, 0, z - PIER / 2 - 0.05), (x + PIER / 2 + 0.05, 0.3, z + PIER / 2 + 0.05), ASHLAR)))
        add(sharp(box(f"pier-impost{x:+.2f}{z:+.1f}", (x - PIER / 2 - 0.04, SPRING - 0.12, z - PIER / 2 - 0.04),
                      (x + PIER / 2 + 0.04, SPRING, z + PIER / 2 + 0.04), ASHLAR)))
    # Pointed arches on the long faces and the ends, the wall over them up to the floor of the hall.
    for z in (Z0, Z1):
        for a, b in zip(xs, xs[1:]):
            add(arch_wall(f"arch{z:+.1f}{a:+.1f}", a + PIER / 2, b - PIER / 2, SPRING, UP - 0.32, z - PIER / 2, z + PIER / 2, ASHLAR, k=0.55))
    for x in (X0, X1):
        for a, b in zip(zs, zs[1:]):
            obj = arch_wall(f"arch-end{x:+.1f}{a:+.1f}", -(b - a) / 2 + PIER / 2, (b - a) / 2 - PIER / 2, SPRING, UP - 0.32,
                            -PIER / 2, PIER / 2, ASHLAR, k=0.55)
            add(turned(obj, x, (a + b) / 2))
    # Flagged floor of the market house and the paving before it.
    flags = box("floor", (X0, 0, Z0), (X1, G, Z1), FLAG)
    flags["max_edge"] = 1.5 if high else 99
    add(flags)
    apron = box("apron", (X0, 0, Z1), (X1, 0.05, 4.91), FLAG)
    apron["max_edge"] = 2.0 if high else 99
    add(apron)
    if high:
        for k in range(1, 15):
            x = X0 + W * k / 15
            add(sharp(box(f"floor-joint{k}", (x - 0.008, G, Z0 + 0.3), (x + 0.008, G + 0.004, Z1 - 0.3), ASHLAR)))
    # The floor of the hall: a beam on the arcade, joists and boards.
    add(box("hall-floor", (X0 - PIER / 2, UP - 0.32, Z0 - PIER / 2), (X1 + PIER / 2, UP, Z1 + PIER / 2), BOARD))
    # The string course round the arcade's head (four strips, not a slab).
    xa, xb, za, zb, y0, y1 = X0 - PIER / 2 - 0.06, X1 + PIER / 2 + 0.06, Z0 - PIER / 2 - 0.06, Z1 + PIER / 2 + 0.06, UP - 0.38, UP - 0.28
    for name, lo, hi in (("n", (xa, y0, za), (xb, y1, za + 0.1)), ("s", (xa, y0, zb - 0.1), (xb, y1, zb)),
                         ("w", (xa, y0, za + 0.1), (xa + 0.1, y1, zb - 0.1)), ("e", (xb - 0.1, y0, za + 0.1), (xb, y1, zb - 0.1))):
        add(sharp(box(f"string-course-{name}", lo, hi, ASHLAR)))
    if high:
        for k in range(1, 30):
            x = X0 + W * k / 30
            add(sharp(box(f"joist{k}", (x - 0.06, UP - 0.5, Z0 + 0.3), (x + 0.06, UP - 0.32, Z1 - 0.3), OAK)))
    # Inspection tables under the arcade (the goods on them are the trade's own model).
    for tx, tz in TABLES:
        add(box(f"table{tx:+.0f}", (tx - 1.1, TABLE_Y - 0.06, tz - 0.5), (tx + 1.1, TABLE_Y, tz + 0.5), OAK))
        for dx in (-0.9, 0.9):
            for dz in (-0.38, 0.38):
                add(sharp(box(f"table-leg{tx:+.0f}{dx:+.1f}{dz:+.1f}", (tx + dx - 0.05, G, tz + dz - 0.05), (tx + dx + 0.05, TABLE_Y - 0.06, tz + dz + 0.05), OAK)))
        for s in (-1, 1):
            add(sharp(box(f"form{tx:+.0f}{s}", (tx - 1.0, 0.45, tz + s * 0.85 - 0.14), (tx + 1.0, 0.5, tz + s * 0.85 + 0.14), OAK)))
            for dx in (-0.8, 0.8):
                add(sharp(box(f"form-leg{tx:+.0f}{s}{dx:+.1f}", (tx + dx - 0.04, G, tz + s * 0.85 - 0.1), (tx + dx + 0.04, 0.45, tz + s * 0.85 + 0.1), OAK)))


def hall(objects, high):
    add = objects.append
    windows = [(-6.4, -4.6, 4.2, 5.7, True), (-2.65, -0.85, 4.2, 5.7, True), (0.85, 2.65, 4.2, 5.7, True), (4.6, 6.4, 4.2, 5.7, True)]
    framed_wall("hall-front", "x", X0, X1, Z1, 1, UP, TOP, windows + [(-0.55, 0.55, UP, UP + 2.25, True)], objects, high)
    framed_wall("hall-back", "x", X0, X1, Z0, -1, UP, TOP, windows[:1] + windows[3:], objects, high)
    framed_wall("hall-west", "z", Z0, Z1, X0, -1, UP, TOP, [(-0.9, 0.9, 4.2, 5.7, True)], objects, high)
    framed_wall("hall-east", "z", Z0, Z1, X1, 1, UP, TOP, [(DOOR_Z - 0.55, DOOR_Z + 0.55, UP, UP + 2.25, True), (0.8, 2.4, 4.2, 5.7, True)], objects, high)
    # Glazed mullioned windows set in the frame.
    for i, (a, b, ya, yb, _) in enumerate(windows):
        for z, out in ((Z1, 1), (Z0, -1)):
            if out < 0 and i in (1, 2):
                continue
            add(sharp(box(f"glass{i}{out}", (a, ya, z - out * 0.1 - 0.01), (b, yb, z - out * 0.1 + 0.01), GLASS)))
            n = 4
            for k in range(1, n):
                u = a + (b - a) * k / n
                add(sharp(box(f"mullion{i}{out}{k}", (u - 0.04, ya, min(z, z - out * 0.14)), (u + 0.04, yb, max(z, z - out * 0.14)), OAK)))
    for x, out, (a, b) in ((X0, -1, (-0.9, 0.9)), (X1, 1, (0.8, 2.4))):
        add(sharp(box(f"glass-end{out}", (x - out * 0.1 - 0.01, 4.2, a), (x - out * 0.1 + 0.01, 5.7, b), GLASS)))
        for k in range(1, 4):
            u = a + (b - a) * k / 4
            add(sharp(box(f"mullion-end{out}{k}", (min(x, x - out * 0.14), 4.2, u - 0.04), (max(x, x - out * 0.14), 5.7, u + 0.04), OAK)))
    # The upper door open inside against the wall, its sill board.
    add(box("upper-door", (X1 - 0.95, UP, DOOR_Z - 0.61), (X1 - 0.17, UP + 2.05, DOOR_Z - 0.55), OAK))
    # The front door onto the balcony, open inside against the wall.
    add(box("balcony-door", (0.56, UP, Z1 - 0.95), (0.62, UP + 2.05, Z1 - 0.17), OAK))
    balcony(objects, high)
    # Gables of the hall: framed triangles at the ends.
    for x, out in ((X0, -1), (X1, 1)):
        x0, x1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(Z0, TOP), (Z1, TOP), (0, RIDGE)], x0, x1, {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45,
                                                                               "streak": 0.15, "freq": 3.0}))
        g0, g1 = sorted((x - out * 0.08, x + out * 0.03))
        add(sharp(box(f"gable-tie{out}", (g0, TOP - 0.05, Z0), (g1, TOP + 0.15, Z1), OAK)))
        add(sharp(box(f"gable-post{out}", (g0, TOP + 0.15, -0.08), (g1, RIDGE - 0.1, 0.08), OAK)))
        add(sharp(box(f"gable-collar{out}", (g0, TOP + 1.1, -1.75), (g1, TOP + 1.26, 1.75), OAK)))
    roof("hall", "x", X0, X1, Z0, Z1, TOP, RIDGE, 0.307, 0.365, objects, high)


def balcony(objects, high):
    """A timber balcony before the hall's front door, on oak brackets from the arcade: the place for proclamations
    that CE's plan of the hall keeps (an assumption of the plan, not of the record)."""
    add = objects.append
    zf = 4.91 - 0.05
    add(box("balcony-floor", (-1.5, UP - 0.16, Z1 + PIER / 2), (1.5, UP, zf), BOARD))
    add(box("balcony-beam", (-1.5, UP - 0.34, zf - 0.16), (1.5, UP - 0.16, zf), OAK))
    for x in (-1.35, 1.35):
        add(box(f"balcony-joist{x:+.1f}", (x - 0.08, UP - 0.34, Z1 + PIER / 2), (x + 0.08, UP - 0.16, zf), OAK))
        brace = log(f"balcony-brace{x:+.1f}", (x, 2.1, Z1 + PIER / 2), (x, UP - 0.34, zf - 0.3), 0.07, OAK, 6)
        brace["max_edge"] = 99
        add(brace)
    for x in (-1.45, 1.45):
        add(sharp(box(f"balcony-post{x:+.1f}", (x - 0.05, UP, zf - 0.1), (x + 0.05, UP + 1.0, zf), OAK)))
        add(sharp(box(f"balcony-side-rail{x:+.1f}", (x - 0.04, UP + 0.92, Z1 + PIER / 2), (x + 0.04, UP + 1.0, zf), OAK)))
    add(sharp(box("balcony-rail", (-1.5, UP + 0.92, zf - 0.1), (1.5, UP + 1.0, zf), OAK)))
    n = 12 if high else 6
    for k in range(1, n):
        x = -1.45 + 2.9 * k / n
        add(sharp(box(f"baluster{k}", (x - 0.03, UP, zf - 0.08), (x + 0.03, UP + 0.92, zf - 0.02), OAK)))


def stair(objects, high):
    """The outside stone stair against the east end: landing at the upper door, the flight down toward the front."""
    add = objects.append
    landing0, landing1 = DOOR_Z - 0.75, DOOR_Z + 0.75
    foot = 3.6
    risers = 18
    rise = UP / risers
    run = (foot - landing1) / (risers - 1)
    add(box("landing", (STAIR_X0, 0, landing0), (STAIR_X1, UP, landing1), ASHLAR))
    for k in range(risers - 1):
        z0 = landing1 + k * run
        y = UP - (k + 1) * rise
        add(box(f"step{k}", (STAIR_X0, 0, z0), (STAIR_X1 - 0.14, y, z0 + run), ASHLAR))
    # The parapet on the open side, stepping down with the flight; the end of the landing closed by it too.
    for k in range(risers - 1):
        z0 = landing1 + k * run
        y = UP - (k + 1) * rise
        add(sharp(box(f"parapet{k}", (STAIR_X1 - 0.14, 0, z0), (STAIR_X1, y + 0.85, z0 + run), ASHLAR)))
    add(box("parapet-landing", (STAIR_X1 - 0.14, UP, landing0), (STAIR_X1, UP + 0.85, landing1), ASHLAR))
    add(box("parapet-end", (STAIR_X0 + 0.3, UP, landing0), (STAIR_X1, UP + 0.85, landing0 + 0.22), ASHLAR))
    if high:
        for k in range(risers - 1):
            z0 = landing1 + k * run
            y = UP - (k + 1) * rise
            add(sharp(box(f"nosing{k}", (STAIR_X0, y - 0.02, z0 - 0.02), (STAIR_X1 - 0.14, y, z0 + 0.02), ASHLAR)))


def goods(objects, high):
    """The trade's goods on the two inspection tables."""
    add = objects.append
    y = TABLE_Y
    for t, (tx, tz) in enumerate(TABLES):
        if ROLE == "leather":
            for k in range(2):
                add(sharp(box(f"hide{t}{k}", (tx - 0.95 + k * 0.08, y + k * 0.012, tz - 0.4 + k * 0.05), (tx + 0.85 + k * 0.08, y + 0.012 + k * 0.012, tz + 0.38), LEATHER)))
            for k in range(3):
                add(sharp(cylinder(f"hide-roll{t}{k}", (tx - 0.7 + k * 0.5, y + 0.024, tz + 0.15), 0.08, 0.12, LEATHER, segments=10 if high else 6)))
        elif ROLE == "textiles":
            for k in range(3):
                add(sharp(box(f"cloth{t}{k}", (tx - 0.9 + k * 0.62, y, tz - 0.35), (tx - 0.4 + k * 0.62, y + 0.14, tz + 0.35), CLOTH if k % 2 else LINEN)))
        elif ROLE in ("baking", "victualling", "brewing"):
            for k in range(5):
                add(sharp(cylinder(f"loaf{t}{k}", (tx - 0.8 + k * 0.4, y, tz - 0.1), 0.12, 0.08, BREAD, segments=10 if high else 6)))
            objects.extend(props.cask(f"sample-keg{t}", (tx + 0.6, y, tz + 0.2), "firkin", high))
        elif ROLE == "glassware-pottery":
            for k in range(5):
                add(sharp(cylinder(f"pot{t}{k}", (tx - 0.8 + k * 0.4, y, tz), 0.1, 0.22, POT, segments=10 if high else 6)))
        elif ROLE == "metallurgy":
            for k in range(4):
                add(sharp(box(f"ironware{t}{k}", (tx - 0.8 + k * 0.45, y, tz - 0.2), (tx - 0.5 + k * 0.45, y + 0.05, tz + 0.25), IRONWARE)))
        elif ROLE == "book-trades":
            for k in range(4):
                add(sharp(box(f"book{t}{k}", (tx - 0.8 + k * 0.45, y, tz - 0.15), (tx - 0.5 + k * 0.45, y + 0.08, tz + 0.15), PARCHMENT if k % 2 else LEATHER)))
        else:  # woodworking, masonry: worked samples, a rule and a square
            for k in range(3):
                add(sharp(box(f"sample{t}{k}", (tx - 0.8 + k * 0.55, y, tz - 0.2), (tx - 0.45 + k * 0.55, y + 0.18, tz + 0.2), WOOD if ROLE == "woodworking" else ASHLAR)))
        add(sharp(box(f"rule{t}", (tx - 1.0, y, tz + 0.38), (tx + 1.0, y + 0.02, tz + 0.42), WOOD)))


def build(level="high"):
    high = level == "high"
    objects = []
    if ROLE is None:
        arcade(objects, high)
        hall(objects, high)
        stair(objects, high)
        finish(objects, max_edge=1.2 if high else 99, bevel_width=0.015 if high else 0.0)
    else:
        goods(objects, high)
        finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.trade-hall.guild-market-arcade", "seed": SEED, "level": level,
            "source": "assets-src/models/guildhall.py"}
    return objects, [], meta
