"""Public stone water basin (MV family `well.publicBasin`), a fountain fed by a conduit.

Designed from the record, not from any other MV model:
- The street fountains of Pompeii (before AD 79) are basins of four large stone slabs held together by iron clamps
  set into their tops, with an upright stone carrying the spout; the water ran continuously from the aqueduct and the
  overflow went down the street (the model's use in towns of classical antiquity).
- The town fountains of the later Middle Ages in Central Europe (Röhrbrunnen) fed by pipes from a spring: a polygonal
  basin of stone slabs round a central column with metal spouts, often on a step (the model's use in later towns).
- The basin keeps the slab-and-clamp build of the first and the central column of the second: an octagon of slabs on
  a stepped base, four bronze spouts running into it.

The earlier model's size: 3.4 m across, 2.5 m high; the conduit and drain are underground and not drawn.
"""

import math

from kit import box, cylinder, finish, log
from masonry import ngon, ring_step, sharp, stack

MODEL_ID = "well.publicBasin"
SEED = 71
LEVELS = ("low", "high")
AO_DISTANCE = 0.8

STONE = {"rgb": (0.66, 0.62, 0.55), "vary": 0.12, "grime": 0.5, "streak": 0.25, "freq": 5.0}
STEP = {"rgb": (0.6, 0.57, 0.51), "vary": 0.12, "grime": 0.3, "freq": 5.0}
WATER = {"rgb": (0.25, 0.36, 0.37), "vary": 0.04, "grime": 0.0, "ao": 0.4}
JET = {"rgb": (0.62, 0.72, 0.74), "vary": 0.02, "grime": 0.0, "ao": 0.0}
BRONZE = {"rgb": (0.36, 0.4, 0.3), "vary": 0.08, "grime": 0.0, "ao": 0.6}
IRON = {"rgb": (0.22, 0.2, 0.18), "vary": 0.05, "grime": 0.0}

W = 3.4 * math.cos(math.pi / 8)  # across the flats of the octagonal step, its corners at 3.4 m


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    seg = 8
    # The stepped base.
    if high:
        ring_step("step", W, W - 0.5, 0.0, 0.16, STEP, objects)
    else:
        add(sharp(stack("step", [(0, ngon(W)), (0.16, ngon(W))], STEP)))
    add(sharp(stack("base", [(0.0, ngon(W - 0.45)), (0.2, ngon(W - 0.45))], STEP)))
    # The basin wall of eight slabs, the water, the clamps over the joints.
    outer, inner, top = W - 0.55, W - 0.95, 0.95
    po, pi = ngon(outer, seg), ngon(inner, seg)
    for k in range(seg):
        j = (k + 1) % seg
        pts = [po[k], po[j], pi[j], pi[k]]
        add(sharp(stack(f"slab{k}", [(0.2, pts), (top, pts)], STONE)))
        if high:
            # A rounded coping lip on each slab.
            add(sharp(stack(f"lip{k}", [(top, pts), (top + 0.04, [(x * 0.995, z * 0.995) for x, z in pts])], STONE)))
        mx, mz = (po[k][0] + pi[k][0]) / 2, (po[k][1] + pi[k][1]) / 2
        a = math.atan2(mz, mx) + math.pi / 2
        dx, dz = 0.09 * math.cos(a), 0.09 * math.sin(a)
        clamp = log(f"clamp{k}", (mx - dx, top + 0.015, mz - dz), (mx + dx, top + 0.015, mz + dz), 0.022, IRON, 4)
        add(sharp(clamp))
    add(sharp(stack("water", [(0.2, ngon(inner + 0.02)), (0.78, ngon(inner + 0.02))], WATER)))
    # The central column: plinth, octagonal shaft, capital and a ball finial.
    add(sharp(stack("column-plinth", [(0.78, ngon(0.62)), (1.05, ngon(0.62)), (1.12, ngon(0.5))], STONE)))
    add(sharp(stack("column-shaft", [(1.12, ngon(0.42)), (2.05, ngon(0.38))], STONE)))
    add(sharp(stack("column-capital", [(2.05, ngon(0.42)), (2.18, ngon(0.58)), (2.24, ngon(0.58))], STONE)))
    ball = cylinder("finial", (0, 2.24, 0), 0.14, 0.24, STONE, segments=10 if high else 6)
    add(sharp(ball))
    # Four bronze spouts with the water falling from them into the basin.
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        r0, r1, y = 0.2, 0.55, 1.62
        add(sharp(log(f"spout{k}", (c * r0, y, s * r0), (c * r1, y - 0.04, s * r1), 0.035, BRONZE, 8 if high else 5)))
        add(sharp(cylinder(f"spout-mask{k}", (c * 0.21, y - 0.12, s * 0.21), 0.09, 0.24, BRONZE, segments=8 if high else 5)))
        add(sharp(log(f"jet{k}", (c * (r1 + 0.03), y - 0.06, s * (r1 + 0.03)), (c * (r1 + 0.22), 0.79, s * (r1 + 0.22)), 0.018,
                      JET, 6 if high else 4)))
    finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": MODEL_ID, "seed": SEED, "level": level, "source": "assets-src/models/basin.py"}
    return objects, [], meta
