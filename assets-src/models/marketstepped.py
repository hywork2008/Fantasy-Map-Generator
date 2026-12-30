"""Stepped market cross and the pillory with stocks (MV families `medieval.market-cross-stepped`,
`medieval.pillory-and-stocks`): the street furniture of a market town and of a village green.

Designed from the record, not from any other MV model:
- Market cross: in English market towns a stone cross stood in the market place, a tall shaft in a socket stone on a
  flight of steps, where bargains were struck and proclamations read; many keep their steps and socket and part of
  the shaft (Stalbridge in Dorset keeps a cross of the 14th century some 30 ft high). The head was a cross or a small gabled "lantern" with carved faces.
- Pillory and stocks: towns with the assize of bread and ale were bound to keep a pillory (the Judicium Pillorie of
  the later 13th century); the Statute of Labourers of 1351 ordered stocks in every town and village. The pillory is
  an upright post with a hinged board holding head and hands, on a raised stage; the stocks a low frame of two boards
  with holes for the ankles, with a bench behind.

The cross keeps the earlier model's 3.6 m square and about 5.4 m height; the pillory and stocks its 4.6 x 2.8 m and
about 2.6 m.
"""

import math

from mathutils import Matrix

from kit import box, finish, log, prism
from masonry import ngon, sharp, stack

MODEL_ID = "market-cross-stepped"
SEED = 59
LEVELS = ("low", "high")
AO_DISTANCE = 1.0

STEP = {"rgb": (0.6, 0.57, 0.5), "vary": 0.16, "grime": 0.5, "streak": 0.15, "freq": 6.0}
STONE = {"rgb": (0.7, 0.66, 0.56), "vary": 0.1, "grime": 0.35, "streak": 0.25, "freq": 4.0}
OAK = {"rgb": (0.36, 0.27, 0.19), "vary": 0.14, "grime": 0.25, "freq": 6.0}
DARK = {"rgb": (0.1, 0.09, 0.08), "vary": 0.0, "grime": 0.0, "ao": 0.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}


def configure(model_id):
    global MODEL_ID, SEED
    MODEL_ID = model_id
    SEED = 59 if model_id == "market-cross-stepped" else 60


def square(w):
    h = w / 2
    return [(-h, -h), (h, -h), (h, h), (-h, h)]


def cross(objects, high):
    add = objects.append
    # Three square steps, each course of blocks with open joints in the detailed form.
    for k, (w, y0, y1) in enumerate(((3.6, 0.0, 0.3), (2.7, 0.3, 0.6), (1.85, 0.6, 0.9))):
        add(sharp(stack(f"step{k}", [(y0, square(w)), (y1, square(w))], STEP)))
        if high:
            n = 4 - k
            for i in range(1, n):
                u = -w / 2 + w * i / n
                for side in (-1, 1):
                    add(sharp(box(f"step{k}-joint{i}{side}", (u - 0.006, y0 + 0.01, side * w / 2 - 0.004), (u + 0.006, y1, side * w / 2 + 0.004), DARK)))
                    add(sharp(box(f"step{k}-jointx{i}{side}", (side * w / 2 - 0.004, y0 + 0.01, u - 0.006), (side * w / 2 + 0.004, y1, u + 0.006), DARK)))
    # The socket stone: square below, broached to an octagon above.
    add(sharp(stack("socket", [(0.9, square(1.0)), (1.45, square(1.0))], STONE)))
    # Broached to an octagon: the octagon's corners pulled out to the square's at the foot of the broach.
    add(sharp(stack("socket-broach", [(1.45, ngon(1.0 / math.cos(math.pi / 8) * math.cos(math.pi / 8), phase=0.0)),
                                      (1.65, ngon(0.62, phase=0.0))], STONE)))
    # The tapering octagonal shaft, a moulded neck and the lantern head with four gabled faces and a cross on top.
    add(sharp(stack("shaft", [(1.65, ngon(0.4)), (4.35, ngon(0.27))], STONE)))
    add(sharp(stack("neck", [(4.35, ngon(0.27)), (4.45, ngon(0.38)), (4.5, ngon(0.38))], STONE)))
    add(sharp(stack("head", [(4.5, square(0.44)), (4.92, square(0.44))], STONE)))
    for k in range(4):
        a = math.pi / 2 * k
        c, s = math.cos(a), math.sin(a)
        gable = prism(f"head-gable{k}", [(-0.22, 4.92), (0.22, 4.92), (0.0, 5.12)], -0.24, 0.24, STONE)
        if k % 2:
            gable.data.transform(Matrix.Rotation(math.pi / 2, 4, "Z"))
        add(sharp(gable))
        if high:
            # A carved niche on each face of the head.
            lo = (c * 0.222 - abs(s) * 0.1, 4.58, s * 0.222 - abs(c) * 0.1)
            hi = (c * 0.226 + abs(s) * 0.1, 4.86, s * 0.226 + abs(c) * 0.1)
            add(sharp(box(f"head-niche{k}", tuple(map(min, lo, hi)), tuple(map(max, lo, hi)), DARK)))
    add(sharp(box("cross-shaft", (-0.045, 5.0, -0.045), (0.045, 5.42, 0.045), STONE)))
    add(sharp(box("cross-arms", (-0.16, 5.24, -0.045), (0.16, 5.32, 0.045), STONE)))


def pillory(objects, high):
    add = objects.append
    seg = 8 if high else 5  # holes: the same plan at both levels
    # The raised stage of the pillory, its steps; the post, the hinged board with three holes, a little roof.
    add(box("stage", (-2.3, 0, -1.4), (-0.2, 0.55, 1.4), OAK))
    for k in range(2):
        add(box(f"stage-step{k}", (-0.2, 0, -0.5), (0.05 + 0.25 * (1 - k), 0.18 + 0.18 * k, 0.5), OAK))
    add(box("pillory-post", (-1.35, 0.55, -0.12), (-1.11, 2.25, 0.12), OAK))
    for k, y in enumerate((1.68, 1.86)):
        add(box(f"pillory-board{k}", (-1.95, y, -0.07), (-0.51, y + 0.18, 0.07), OAK))
    for x in (-1.6, -1.23, -0.86):
        r = 0.09 if abs(x + 1.23) < 0.01 else 0.05
        add(sharp(log(f"pillory-hole{x:+.1f}", (x, 1.86, -0.075), (x, 1.86, 0.075), r, DARK, seg)))
    add(sharp(box("pillory-hinge", (-1.98, 1.72, -0.08), (-1.9, 2.0, 0.08), IRON)))
    add(box("pillory-cap", (-1.5, 2.25, -0.4), (-0.96, 2.33, 0.4), OAK))
    if high:
        for x in (-2.15, -0.35):
            for z in (-1.25, 1.25):
                add(sharp(box(f"stage-post{x:+.1f}{z:+.1f}", (x - 0.06, 0, z - 0.06), (x + 0.06, 0.55, z + 0.06), OAK)))
    # The stocks on the green beside it: two posts, the two boards with four holes, a bench behind.
    for x in (0.7, 2.2):
        add(box(f"stocks-post{x:+.1f}", (x - 0.08, 0, -0.08), (x + 0.08, 0.75, 0.08), OAK))
    for k, (y0, y1) in enumerate(((0.18, 0.34), (0.34, 0.5))):
        add(box(f"stocks-board{k}", (0.6, y0, -0.06), (2.26, y1, 0.06), OAK))
    for x in (1.05, 1.3, 1.6, 1.85):
        add(sharp(log(f"stocks-hole{x:+.2f}", (x, 0.34, -0.065), (x, 0.34, 0.065), 0.055, DARK, seg)))
    add(sharp(box("stocks-hasp", (2.26, 0.3, -0.03), (2.3, 0.42, 0.03), IRON)))
    add(box("stocks-bench", (0.6, 0.42, -0.85), (2.3, 0.48, -0.55), OAK))
    for x in (0.7, 2.2):
        add(sharp(box(f"bench-leg{x:+.1f}", (x - 0.05, 0, -0.8), (x + 0.05, 0.42, -0.6), OAK)))


def build(level="high"):
    high = level == "high"
    objects = []
    if MODEL_ID == "market-cross-stepped":
        cross(objects, high)
    else:
        pillory(objects, high)
    finish(objects, max_edge=99 if not high else 1.0, bevel_width=0.012 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketstepped.py"}
    return objects, [], meta
