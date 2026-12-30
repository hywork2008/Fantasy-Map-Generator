"""Cloth and mercery booth of a town market (MV family `medieval.market-goods-booth`), the late medieval form.

Designed from the record, not from any other MV model:
- The booth is the movable stall of the period's market pictures, posts, rails and a cloth cover over a board on trestles
  (see marketproduce.py), here with a ridge: cloth is spoiled by rain and sun, so the cover falls to both sides and a
  cloth closes the back.
- Woollens and linens were sold by length, measured on the board with a rod of an ell or a yard and cut with shears (the Merchant
  Taylors' silver Cloth Yard of about 1500 was carried round Bartholomew Fair to check the measures at the stalls); whole
  cloths lay rolled or folded in stacks and lengths were hung up to show their fall and colour.
- Colours are those of the common dyes: madder red, woad blue, weld yellow and the green of woad over weld, beside the
  undyed white and grey of the wool. What a particular booth held is not recorded; the choice here is an illustration.

Both levels fill one pitch of 4.6 x 3.5 m (the produce and bread stalls' size) and have one height, so the booth looks and
stands the same at any quality. The customer side faces +z.
"""

import math

import bmesh

from kit import _link, box, finish, log, mv
from marketproduce import BOARD, LINEN, OAK
from masonry import sharp

MODEL_ID = "market-goods-booth"
SEED = 67
LEVELS = ("low", "high")
AO_DISTANCE = 0.9

STRIPE = {"rgb": (0.71, 0.55, 0.37), "vary": 0.06, "grime": 0.0, "streak": 0.12, "freq": 3.0}
CANVAS = dict(LINEN, grime=0.0)
MADDER = {"rgb": (0.6, 0.23, 0.17), "vary": 0.07, "grime": 0.0, "freq": 6.0}
WOAD = {"rgb": (0.25, 0.35, 0.5), "vary": 0.07, "grime": 0.0, "freq": 6.0}
WELD = {"rgb": (0.77, 0.65, 0.29), "vary": 0.07, "grime": 0.0, "freq": 6.0}
GREEN = {"rgb": (0.31, 0.42, 0.25), "vary": 0.07, "grime": 0.0, "freq": 6.0}
GREY = {"rgb": (0.56, 0.54, 0.5), "vary": 0.07, "grime": 0.0, "freq": 6.0}
WHITE = {"rgb": (0.86, 0.83, 0.75), "vary": 0.05, "grime": 0.0, "freq": 6.0}
IRON = {"rgb": (0.2, 0.19, 0.18), "vary": 0.05, "grime": 0.0}
CORD = {"rgb": (0.5, 0.42, 0.3), "vary": 0.05, "grime": 0.0}

HX, HZ = 2.3, 1.75
PX, PZ = 1.95, 1.2
EAVE, RIDGE = 2.2, 2.95
SLOPE = (RIDGE - EAVE) / PZ
Y, Z0, Z1 = 0.86, 0.45, 1.15


def cover_y(z):
    return RIDGE + 0.05 - abs(z) * SLOPE


def cloth(name, rows, paint, thick=0.012):
    """A sheet through rows of points (MV frame), given both faces and an edge."""
    bm = bmesh.new()
    top = [[bm.verts.new(mv(*p)) for p in row] for row in rows]
    low = [[bm.verts.new(mv(p[0], p[1] - thick * 0.7, p[2] - thick * 0.7)) for p in row] for row in rows]
    n, m = len(rows), len(rows[0])
    for j in range(n - 1):
        for i in range(m - 1):
            bm.faces.new([top[j][i], top[j][i + 1], top[j + 1][i + 1], top[j + 1][i]])
            bm.faces.new([low[j][i], low[j + 1][i], low[j + 1][i + 1], low[j][i + 1]])
    for j in range(n - 1):
        for i in (0, m - 1):
            bm.faces.new([top[j][i], top[j + 1][i], low[j + 1][i], low[j][i]])
    for i in range(m - 1):
        for j in (0, n - 1):
            bm.faces.new([top[j][i], top[j][i + 1], low[j][i + 1], low[j][i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 50
    return obj


def hanging(name, x0, x1, y0, y1, z, paint, high, objects):
    """A length of cloth hung from a rail, falling in soft folds."""
    n = 10 if high else 3
    rows = []
    for t in (0.0, 0.35, 1.0):
        rows.append([(x0 + (x1 - x0) * i / n, y1 + (y0 - y1) * t, z + (0.035 * t * math.sin(i * 2.1) if high else 0.0)) for i in range(n + 1)])
    objects.append(cloth(name, rows, paint))


def folded(name, x0, x1, y, z0, z1, h, paint, high, objects):
    """A cloth folded flat: its leaves show at the front in the detailed form."""
    if not high:
        objects.append(sharp(box(name, (x0, y, z0), (x1, y + h, z1), paint)))
        return
    n = max(2, round(h / 0.028))
    for k in range(n):
        d = 0.008 * (k % 2)
        a, b = y + h * k / n, y + h * (k + 1) / n
        objects.append(sharp(box(f"{name}-leaf{k}", (x0 + d, a, z0), (x1 - d, b - 0.004, z1 - d), paint)))


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    # The frame: four posts on feet, eaves and ridge rails, the gable struts that carry the ridge.
    for x in (-PX, PX):
        for z in (-PZ, PZ):
            add(sharp(box(f"foot{x:+.0f}{z:+.0f}", (x - 0.11, 0, z - 0.11), (x + 0.11, 0.09, z + 0.11), OAK)))
            add(sharp(box(f"post{x:+.0f}{z:+.0f}", (x - 0.055, 0.09, z - 0.055), (x + 0.055, EAVE, z + 0.055), OAK)))
            s = -1 if x > 0 else 1
            add(sharp(log(f"brace{x:+.0f}{z:+.0f}", (x, EAVE - 0.6, z), (x + s * 0.5, EAVE - 0.06, z), 0.035, OAK, 6 if high else 4)))
        add(sharp(box(f"tie{x:+.0f}", (x - 0.045, EAVE - 0.1, -PZ), (x + 0.045, EAVE, PZ), OAK)))
        add(sharp(box(f"king{x:+.0f}", (x - 0.04, EAVE, -0.04), (x + 0.04, RIDGE - 0.05, 0.04), OAK)))
    for n, y, z in (("front", EAVE - 0.02, PZ), ("back", EAVE - 0.02, -PZ), ("ridge", RIDGE - 0.03, 0.0)):
        add(sharp(log(f"rail-{n}", (-PX - 0.25, y, z), (PX + 0.25, y, z), 0.045, OAK, 8 if high else 5)))
    # The cover: sewn widths, plain and brown in turn at both levels, with a short valance at each eaves.
    widths, over = 6, 0.3
    ze = PZ + over
    for k in range(widths):
        x0, x1 = -HX + 2 * HX * k / widths, -HX + 2 * HX * (k + 1) / widths
        xs = [x0, (x0 + x1) / 2, x1] if high else [x0, x1]
        zs = [-ze, -PZ, -PZ / 2, 0, PZ / 2, PZ, ze] if high else [-ze, 0, ze]
        rows = [[(x, cover_y(z) - (0.03 if high and abs(abs(z) - PZ / 2) < 0.01 and x == xs[1] else 0.0), z) for x in xs] for z in zs]
        paint = STRIPE if k % 2 else CANVAS
        add(cloth(f"cover{k}", rows, paint))
        for s in (-1, 1):
            top = [(x, cover_y(ze), s * ze) for x in xs]
            foot = [(x, cover_y(ze) - (0.24 if not high or i != 1 else 0.29), s * (HZ if s > 0 else HZ - 0.0084)) for i, x in enumerate(xs)]
            add(cloth(f"valance{k}{s}", [top, foot], paint))
    # The back cloth, and lengths hung from the front of the ridge to show.
    hanging("back-cloth", -PX, PX, 0.5, EAVE - 0.05, -PZ + 0.07, CANVAS, high, objects)
    add(sharp(log("show-rail", (-PX, EAVE - 0.18, -0.45), (PX, EAVE - 0.18, -0.45), 0.025, OAK, 6 if high else 4)))
    for k, paint in enumerate((MADDER, WOAD, WELD, GREEN)):
        x = -1.6 + k * 0.62
        hanging(f"hung{k}", x, x + 0.5, 1.05 + 0.12 * (k % 2), EAVE - 0.17, -0.42, paint, high, objects)
    # The board on trestles with a cloth before it.
    for k in range(3 if high else 1):
        w = (Z1 - Z0) / (3 if high else 1)
        add(sharp(box(f"board{k}", (-1.75, Y - 0.045, Z0 + k * w + 0.003), (1.75, Y, Z0 + (k + 1) * w - 0.003), BOARD)))
    for x in (-1.25, 1.25):
        add(sharp(box(f"trestle{x:+.0f}", (x - 0.05, Y - 0.13, Z0 + 0.05), (x + 0.05, Y - 0.045, Z1 - 0.05), OAK)))
        for s in (-1, 1):
            for z in (Z0 + 0.12, Z1 - 0.12):
                add(sharp(log(f"leg{x:+.0f}{s}{z:.1f}", (x + s * 0.26, 0.02, z), (x + s * 0.03, Y - 0.1, z), 0.03, OAK, 6 if high else 4)))
    # On the board: folded stacks, two rolls, one cloth opened and running over the edge, the measuring rod and the shears.
    stacks = ((-1.65, (WOAD, WOAD, GREY)), (-1.15, (WHITE, MADDER, WHITE)), (0.75, (GREEN, WELD, GREEN)), (1.25, (MADDER, GREY, WOAD)))
    for n, (x, paints) in enumerate(stacks):
        y = Y
        for k, paint in enumerate(paints):
            h = 0.1 - 0.015 * ((k + n) % 2)
            folded(f"stack{n}{k}", x + 0.01 * k, x + 0.42 - 0.012 * k, y, Z0 + 0.12, Z1 - 0.1, h, paint, high, objects)
            y += h
    run = [(z, Y + 0.012) for z in (Z0 + 0.32, Z1 + 0.012)] + [(Z1 + 0.03, Y - 0.03), (Z1 + 0.035, 0.45)]
    add(cloth("opened", [[(x, y, z) for x in (-0.55, -0.1, 0.35)] for z, y in run], MADDER))
    add(sharp(log("opened-roll", (-0.57, Y + 0.08, Z0 + 0.25), (0.37, Y + 0.08, Z0 + 0.25), 0.08, MADDER, 12 if high else 7)))
    add(sharp(box("ell-rod", (-0.62, Y + 0.02, Z1 - 0.16), (0.52, Y + 0.035, Z1 - 0.135), OAK)))
    if high:
        for k in range(1, 4):
            x = -0.62 + 1.14 * k / 4
            add(sharp(box(f"rod-mark{k}", (x - 0.003, Y + 0.035, Z1 - 0.16), (x + 0.003, Y + 0.0365, Z1 - 0.135), IRON)))
        # Spring shears: two blades and the bow that joins them.
        for s in (-1, 1):
            add(sharp(box(f"shear-blade{s}", (0.36, Y + 0.004, 0.72 + s * 0.012 - 0.008), (0.52, Y + 0.012, 0.72 + s * 0.012 + 0.008), IRON)))
            add(sharp(log(f"shear-arm{s}", (0.52, Y + 0.01, 0.72 + s * 0.014), (0.66, Y + 0.01, 0.72 + s * 0.035), 0.005, IRON, 5)))
        add(sharp(log("shear-bow", (0.66, Y + 0.01, 0.685), (0.66, Y + 0.01, 0.755), 0.006, IRON, 5)))
    # Behind: whole cloths rolled on a rack, and the merchant's chest.
    for x in (0.55, 1.75):
        add(sharp(box(f"rack{x}", (x - 0.03, 0, -0.98), (x + 0.03, 0.75, -0.6), OAK)))
    for k, (y, z, paint) in enumerate(((0.12, -0.89, GREY), (0.12, -0.69, WHITE), (0.32, -0.79, WOAD), (0.52, -0.79, GREEN))):
        add(sharp(log(f"rolled{k}", (0.6, y, z), (1.7, y, z), 0.095, paint, 12 if high else 7)))
        if high:
            for x in (0.85, 1.45):
                add(sharp(log(f"roll-tie{k}{x}", (x - 0.008, y, z), (x + 0.008, y, z), 0.099, CORD, 12)))
    add(box("chest", (-1.6, 0.03, -1.0), (-0.75, 0.46, -0.6), BOARD))
    add(sharp(box("chest-lid", (-1.63, 0.46, -1.02), (-0.72, 0.52, -0.58), OAK)))
    for x in (-1.45, -0.9):
        add(sharp(box(f"chest-band{x}", (x - 0.025, 0.03, -1.03), (x + 0.025, 0.53, -0.57), IRON)))
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketcloth.py"}
    return objects, [], meta
