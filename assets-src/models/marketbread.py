"""Market bread stall (MV family `medieval.market-bread-stall`), the late medieval form.

Designed from the record, not from any other MV model:
- London's bakers were bound to sell no bread in their shops or houses, but in the market (Stow, Survey of London,
  Bread Street ward); bread came to the market from bakers' ovens in and outside the city, and hucksters sold it
  on from baskets. Each loaf had to keep the weight the Assize of Bread set for its price and kind, so the loaves of
  one kind and price are alike, and a baker marked his loaves with his own seal.
- The kinds sold side by side: white loaves (wastel, cocket, simnel), the wheaten loaf (treet) and the coarse brown
  tourte, as halfpenny and farthing loaves; round, low, hearth-baked.
- The stall itself is the market stall of the miniatures and records (see marketproduce.py): a board on trestles
  under a cloth cover on four posts sloping to the buyer, the seller behind. Bread lies on a clean linen cloth on the
  board, heaped in a wide shallow basket and stacked in rows by kind; the stock waits behind in covered baskets,
  brought on a handcart.

The dyed widths of the awning carry `tint`, so MV and CE recolour them for the market palette (ochre, madder,
woad: art direction, not a historical dress code); ochre is the colour built here. Customer side +Z, as in CE.
"""

import math
import random

import bmesh

import props
from kit import _link, box, cylinder, finish, log, mv
from marketproduce import BOARD, BOARD_Y, CZ0, CZ1, LINEN, OAK, PX, awning, counter, frame, sharp

MODEL_ID = "market-bread-stall"
SEED = 7
LEVELS = ("low", "high")

# The ochre market cloth (MARKET_CLOTH_COLORS.ochre, 0xb59b62); MV and CE scale it to madder or woad.
DYED = {"rgb": (0.7098, 0.6078, 0.3843), "vary": 0.06, "grime": 0.25, "streak": 0.15, "freq": 3.0, "tint": True}
CLEAN_LINEN = {"rgb": (0.9, 0.88, 0.82), "vary": 0.04, "grime": 0.0, "freq": 3.0}
WHITE_CRUST = {"rgb": (0.8, 0.6, 0.34), "vary": 0.12, "grime": 0.0, "freq": 14.0}
WHEATEN_CRUST = {"rgb": (0.66, 0.45, 0.24), "vary": 0.12, "grime": 0.0, "freq": 14.0}
BROWN_CRUST = {"rgb": (0.42, 0.28, 0.17), "vary": 0.12, "grime": 0.0, "freq": 14.0}


def loaf(name, at, r, h, paint, high, tilt=(0.0, 0.0)):
    """A round hearth loaf: a low dome on a flattened base, standing on `at` (MV x, y, z)."""
    bm = bmesh.new()
    seg = 12 if high else 6
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=6 if high else 4, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co
        # A full shoulder and a broad crown rather than a dome; the base sits a little in, as a hearth loaf.
        top = z > 0
        k = 1.0 if top else 0.9
        v.co = (x * r * k, y * r * k, (h * z**0.7 if top else z * h * 0.25) + h * 0.25)
    if tilt != (0.0, 0.0):
        from mathutils import Matrix

        bmesh.ops.rotate(bm, verts=bm.verts[:], cent=(0, 0, 0),
                         matrix=Matrix.Rotation(tilt[0], 3, "X") @ Matrix.Rotation(tilt[1], 3, "Y"))
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=mv(*at))
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 75  # a soft crust: shade it smooth across the coarse facets
    return obj



def display(objects, high):
    add = objects.append
    rng = random.Random(SEED)
    y = BOARD_Y
    # A clean linen cloth over the board.
    add(sharp(box("bread-linen", (-PX + 0.08, y, CZ0 + 0.02), (PX - 0.08, y + 0.008, CZ1 - 0.01), CLEAN_LINEN)))
    y += 0.008
    # Brown tourtes, the largest loaves, in two rows on the left, with a fifth on top.
    tourtes = [(-1.55, 0.83), (-1.25, 0.83), (-1.55, 1.15), (-1.25, 1.15)]
    for i, (x, z) in enumerate(tourtes if high else tourtes[:2]):
        add(loaf(f"tourte{i}", (x, y, z), 0.14, 0.1, BROWN_CRUST, high))
    if high:
        add(loaf("tourte-top", (-1.4, y + 0.07, 0.99), 0.14, 0.1, BROWN_CRUST, high, (0.12, -0.1)))
    # The wide bread basket in the middle, heaped with white loaves.
    objects.extend(props.basket("bread-basket", (-0.45, y, 1.0), 0.3, 0.36, 0.12, high, CLEAN_LINEN))
    if high:
        for i in range(7):
            a = i * 2 * math.pi / 6
            r = 0.0 if i == 6 else 0.19
            add(loaf(f"basket-loaf{i}", (-0.45 + math.cos(a) * r, y + 0.11 + (0.05 if i == 6 else 0), 1.0 + math.sin(a) * r),
                     0.09, 0.07, WHITE_CRUST, high, (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15))))
    else:
        for i in range(3):
            add(loaf(f"basket-loaf{i}", (-0.55 + i * 0.1, y + 0.11, 0.95 + (i % 2) * 0.1), 0.09, 0.07, WHITE_CRUST, high))
    # Wheaten loaves in a row and small white farthing loaves in rows on the right.
    for i in range(4 if high else 2):
        x, z = 0.2 + i * 0.25, 1.2
        add(loaf(f"treet{i}", (x, y, z), 0.11, 0.08, WHEATEN_CRUST, high))
    for j, z in enumerate((0.82, 0.98) if high else (0.85,)):
        for i in range(6 if high else 3):
            x = 0.2 + i * (0.16 if high else 0.3)
            add(loaf(f"wastel{j}-{i}", (x, y, z), 0.065, 0.055, WHITE_CRUST, high))
    if high:
        # A stack of wheaten loaves at the right end, to fill the rows again.
        for k in range(3):
            add(loaf(f"stack{k}", (1.5, y + k * 0.075, 1.0 + (k % 2) * 0.02), 0.1, 0.07, WHEATEN_CRUST, high, (0.08 * (k % 2), 0)))


def stock(objects, high):
    add = objects.append
    # The stock behind: two deep baskets of loaves under a cloth, and the handcart that brought them.
    objects.extend(props.basket("stock-basket0", (-1.3, 0.0, -0.75), 0.26, 0.32, 0.42, high, CLEAN_LINEN))
    if high:
        objects.extend(props.basket("stock-basket1", (-0.65, 0.0, -0.95), 0.24, 0.3, 0.4, high, CLEAN_LINEN))
        for i in range(3):
            add(loaf(f"stock-loaf{i}", (-1.38 + i * 0.12, 0.43, -0.75 + (i % 2) * 0.05), 0.08, 0.06, WHITE_CRUST, high))
        add(sharp(cylinder("stool-seat", (0.2, 0.42, -0.05), 0.17, 0.04, BOARD, segments=10)))
        for a in (0.3, 2.4, 4.5):
            add(sharp(log(f"stool-leg{a}", (0.2 + math.cos(a) * 0.1, 0.42, -0.05 + math.sin(a) * 0.1),
                          (0.2 + math.cos(a) * 0.17, 0.02, -0.05 + math.sin(a) * 0.17), 0.02, OAK, 5)))
    objects.extend(props.handcart("handcart", (1.2, 0.0, -0.95), high, yaw=math.pi / 2))


def build(level="high"):
    high = level == "high"
    objects = []
    frame(objects, high)
    awning(objects, high, DYED)
    counter(objects, high)
    display(objects, high)
    stock(objects, high)
    finish(objects, max_edge=1.0 if high else 4.0, bevel_width=0.01 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketbread.py"}
    return objects, [], meta
