"""Lych-gate (MV family `medieval.lych-gate`), the late medieval form.

Designed from the record, not from any other MV model:
- The lych-gate sheltered a burial party until the priest met it at the edge of consecrated ground; some had a slab to
  rest the coffin on and often benches inside (Historic England list entry 1475583).
- Boughton Monchelsea, Kent (list entry 1068606, 16th century or earlier; Kent HER 1450-1599): timber framed with a
  plain tile roof, two bays between three trusses, gabled; chamfered posts, cambered tie-beams on short solid-spandrel
  braces, the same braces to the wall-plates; a moulded octagonal crown-post with head braces in the middle truss and
  plain ones in the outer two; the collar purlin and wall-plates run on past the end trusses by about two rafters;
  cusped bargeboards on the gables.
- Beckenham, held to be the oldest (13th century; list entry 1064372), has the same upright on each side of the path
  with bracketed cross-beams.
- The way through stays open: the coffin rest is a stone shelf along one side with a bench opposite, not a slab in the
  middle, and the two leaves stand folded back along the sides. (Where the rest stood in medieval gates is seldom known.)

The model keeps CE's contract (civicFurniture.ts): the path runs along z, the street at +z, on the 3.27 x 5.05 m
footprint of the earlier model.
"""

import math

from kit import box, finish, log, prism, slab
from masonry import chamfered_square, sharp, stack

MODEL_ID = "lych-gate"
SEED = 61
LEVELS = ("low", "high")
AO_DISTANCE = 1.2

OAK = {"rgb": (0.42, 0.34, 0.25), "vary": 0.16, "grime": 0.25, "streak": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.46, 0.38, 0.28), "vary": 0.14, "grime": 0.25, "streak": 0.2, "freq": 5.0}
TILE = {"rgb": (0.55, 0.32, 0.23), "vary": 0.16, "streak": 0.2, "grime": 0.0, "freq": 4.0}
RIDGE = {"rgb": (0.47, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
STONE = {"rgb": (0.62, 0.58, 0.5), "vary": 0.16, "grime": 0.35, "streak": 0.15, "freq": 5.0}
PAVING = {"rgb": (0.56, 0.53, 0.46), "vary": 0.18, "grime": 0.0, "freq": 6.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}

HX, HZ = 1.6369, 2.5236  # the footprint's half sizes
PX = 1.2                 # the posts' centre lines at the sides of the path
TRUSSES = (-1.95, 0.0, 1.95)
FOOT, PLATE = 0.45, 2.45  # top of the stone footing, top of the wall-plate
PITCH = math.tan(math.radians(50))
SPAN = PX + 0.11          # the roof bears on the outer arris of the wall-plates
RISE = SPAN * PITCH
RIDGE_Y = PLATE + RISE


def spandrel(name, x0, x1, y0, y1, z0, z1, paint, axis="x"):
    """A solid curved brace filling the angle between a post (at x0) and a beam (at y1)."""
    pts = [(x0, y0)]
    for k in range(1, 5):
        t = math.pi / 2 * k / 5
        pts.append((x1 - (x1 - x0) * math.cos(t), y0 + (y1 - y0) * math.sin(t)))
    pts += [(x1, y1), (x0, y1)]
    if axis == "x":
        return sharp(prism(name, pts, z0, z1, paint))
    from kit import prism_z
    return sharp(prism_z(name, pts, z0, z1, paint))


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    # Paved floor and the low stone footings the frame stands on; the footprint is the paving's and the roof's.
    if high:
        nx, nz = 4, 7
        for i in range(nx):
            for j in range(nz):
                x0, x1 = -HX + 2 * HX * i / nx, -HX + 2 * HX * (i + 1) / nx
                shift = 0.18 if i % 2 else 0.0
                z0 = max(-HZ, -HZ + 2 * HZ * j / nz - shift)
                z1 = HZ if j == nz - 1 else -HZ + 2 * HZ * (j + 1) / nz - shift
                add(sharp(box(f"flag{i}{j}", (x0 + (0.006 if i else 0), 0, z0 + (0.006 if j else 0)),
                              (x1 - (0.006 if i < nx - 1 else 0), 0.06, z1 - (0.006 if j < nz - 1 else 0)), PAVING)))
    else:
        add(sharp(box("paving", (-HX, 0, -HZ), (HX, 0.06, HZ), PAVING)))
    for s in (-1, 1):
        if high:
            for r in range(2):
                n = 6 if r % 2 else 5
                for k in range(n):
                    a, b = -2.15 + 4.3 * k / n + 0.006, -2.15 + 4.3 * (k + 1) / n - 0.006
                    add(sharp(box(f"footing{s}{r}{k}", (s * PX - 0.19, 0.06 + r * 0.195 + 0.004, a),
                                  (s * PX + 0.19, 0.06 + (r + 1) * 0.195, b), STONE)))
        else:
            add(sharp(box(f"footing{s}", (s * PX - 0.19, 0.06, -2.15), (s * PX + 0.19, FOOT, 2.15), STONE)))
        add(box(f"sill{s}", (s * PX - 0.11, FOOT, -2.15), (s * PX + 0.11, FOOT + 0.18, 2.15), OAK))
        # Boarded sides up to a middle rail, open above between small posts.
        add(box(f"side-boards{s}", (s * PX - 0.025, FOOT + 0.18, TRUSSES[0]), (s * PX + 0.025, 1.18, TRUSSES[2]), BOARD))
        add(box(f"mid-rail{s}", (s * PX - 0.06, 1.18, TRUSSES[0]), (s * PX + 0.06, 1.3, TRUSSES[2]), OAK))
        if high:
            for k in range(1, 12):
                z = TRUSSES[0] + (TRUSSES[2] - TRUSSES[0]) * k / 12
                if abs(z) > 0.12:
                    add(sharp(box(f"baluster{s}{k}", (s * PX - 0.03, 1.3, z - 0.03), (s * PX + 0.03, PLATE - 0.18, z + 0.03), OAK)))
                    for f in (-1, 1):
                        add(sharp(box(f"board-joint{s}{k}{f}", (s * PX + f * 0.026 - 0.002, FOOT + 0.2, z - 0.006),
                                      (s * PX + f * 0.026 + 0.002, 1.17, z + 0.006), IRON)))
        add(box(f"wall-plate{s}", (s * PX - 0.11, PLATE - 0.18, -2.42), (s * PX + 0.11, PLATE, 2.42), OAK))
    # The three trusses.
    for i, z in enumerate(TRUSSES):
        for s in (-1, 1):
            c = 0.045
            add(stack(f"post{i}{s}", [(FOOT + 0.18, chamfered_square(0.22, 0.004, (s * PX, z))),
                                      (FOOT + 0.36, chamfered_square(0.22, 0.004, (s * PX, z))),
                                      (FOOT + 0.44, chamfered_square(0.22, c, (s * PX, z))),
                                      (PLATE - 0.75, chamfered_square(0.22, c, (s * PX, z))),
                                      (PLATE - 0.67, chamfered_square(0.22, 0.004, (s * PX, z))),
                                      (PLATE - 0.18, chamfered_square(0.22, 0.004, (s * PX, z)))], OAK))
            inner = s * (PX - 0.11)
            add(spandrel(f"tie-brace{i}{s}", inner, s * 0.55, PLATE - 0.72, PLATE - 0.16, z - 0.05, z + 0.05, OAK))
            for d in ((1,) if i == 0 else (-1,) if i == 2 else (-1, 1)):
                add(spandrel(f"plate-brace{i}{s}{d}", z + d * 0.11, z + d * 0.62, PLATE - 0.66, PLATE - 0.18,
                             s * PX - 0.045, s * PX + 0.045, OAK, axis="z"))
        # Cambered tie-beam: its middle rises a little.
        y0 = PLATE - 0.18
        add(sharp(prism(f"tie-beam{i}", [(-PX - 0.1, y0), (-0.5, y0 + 0.06), (0.5, y0 + 0.06), (PX + 0.1, y0),
                                         (PX + 0.1, y0 + 0.17), (0.4, y0 + 0.27), (-0.4, y0 + 0.27), (-PX - 0.1, y0 + 0.17)],
                        z - 0.09, z + 0.09, OAK)))
        # Crown-post under the collar and its purlin; the middle one an octagon with base and cap.
        yb, yc = y0 + 0.26, PLATE + RISE * 0.56
        if i == 1 and high:
            add(stack("crown-post1", [(yb, chamfered_square(0.2, 0.05, (0, z))), (yb + 0.08, chamfered_square(0.2, 0.05, (0, z))),
                                      (yb + 0.12, chamfered_square(0.14, 0.041, (0, z))),
                                      (yc - 0.22, chamfered_square(0.14, 0.041, (0, z))),
                                      (yc - 0.17, chamfered_square(0.2, 0.05, (0, z))), (yc - 0.09, chamfered_square(0.2, 0.05, (0, z)))],
                      OAK))
        else:
            add(sharp(box(f"crown-post{i}", (-0.06, yb, z - 0.06), (0.06, yc - 0.09, z + 0.06), OAK)))
        half = (RIDGE_Y - yc) / PITCH
        add(sharp(box(f"collar{i}", (-half, yc, z - 0.05), (half, yc + 0.11, z + 0.05), OAK)))
        if high:
            for d in ((1,) if i == 0 else (-1,) if i == 2 else (-1, 1)):
                add(sharp(log(f"purlin-brace{i}{d}", (0, yc - 0.42, z + d * 0.04), (0, yc - 0.05, z + d * 0.42), 0.035, OAK, 6)))
    yc = PLATE + RISE * 0.56
    add(sharp(box("collar-purlin", (-0.055, yc - 0.1, -2.4), (0.055, yc, 2.4), OAK)))
    # Rafters, seen from below, and the plain tile roof with bargeboards at the gables.
    over = 0.24
    if high:
        for k in range(13):
            z = -2.4 + 4.8 * k / 12
            for s in (-1, 1):
                add(sharp(slab(f"rafter{k}{s}", [(0, RIDGE_Y - 0.01, z - 0.04), (0, RIDGE_Y - 0.01, z + 0.04),
                                                 (s * (SPAN + over), PLATE - over * PITCH - 0.01, z + 0.04),
                                                 (s * (SPAN + over), PLATE - over * PITCH - 0.01, z - 0.04)], 0.09, OAK)))
    thick = 0.07
    edge = HX - thick * math.sin(math.radians(50))  # the eaves' upper edge ends on the footprint
    lift = thick / math.cos(math.radians(50))
    for s in (-1, 1):
        ye = PLATE - (edge - SPAN) * PITCH
        r = slab(f"roof{s}", [(0, RIDGE_Y, -HZ + 0.02), (0, RIDGE_Y, HZ - 0.02), (s * edge, ye, HZ - 0.02), (s * edge, ye, -HZ + 0.02)],
                 thick, TILE, up=True)
        r["max_edge"] = 0.5 if high else 99
        r["bevel"] = False
        add(r)
        if high:
            n = 12
            for k in range(1, n):
                t = k / n
                x, y = edge * t, RIDGE_Y + (ye - RIDGE_Y) * t + lift
                c = slab(f"tile-course{s}{k}", [(s * x, y, -HZ + 0.02), (s * x, y, HZ - 0.02),
                                                (s * (x + 0.03), y - 0.03 * PITCH, HZ - 0.02),
                                                (s * (x + 0.03), y - 0.03 * PITCH, -HZ + 0.02)], 0.016, TILE, up=True)
                c["max_edge"] = 0.7
                c["bevel"] = False
                add(c)
        for f in (-1, 1):
            z0, z1 = sorted((f * (HZ - 0.05), f * HZ))
            b = [(0, RIDGE_Y + 0.03), (s * (edge - 0.01), ye + 0.03), (s * (edge - 0.01), ye - 0.17)]
            # Cusped lower edge in the detailed form.
            m = 6 if high else 1
            low = []
            for k in range(m * 2 + 1):
                t = 1 - k / (m * 2)
                drop = 0.17 if k % 2 == 0 else 0.1
                low.append((s * (edge - 0.01) * t, ye + (RIDGE_Y - ye) * (1 - t) - drop - (0.03 if t == 0 else 0)))
            add(sharp(prism(f"bargeboard{s}{f}", b[:2] + low, z0, z1, OAK)))
    add(sharp(box("ridge", (-0.1, RIDGE_Y + lift - 0.04, -HZ + 0.02), (0.1, RIDGE_Y + lift + 0.07, HZ - 0.02), RIDGE)))
    # The bench on one side of the street bay and the coffin rest, a stone shelf on corbels, on the other.
    add(box("bench", (-PX + 0.03, 0.46, 0.2), (-PX + 0.42, 0.52, 1.75), BOARD))
    for z in (0.35, 1.6):
        add(sharp(box(f"bench-leg{z}", (-PX + 0.08, 0.06, z - 0.04), (-PX + 0.38, 0.46, z + 0.04), OAK)))
    add(box("coffin-rest", (PX - 0.45, 0.56, 0.12), (PX - 0.02, 0.68, 1.84), STONE))
    for z in (0.4, 1.56):
        add(box(f"rest-pier{z}", (PX - 0.4, 0.06, z - 0.12), (PX - 0.05, 0.56, z + 0.12), STONE))
    # Two leaves folded back along the churchyard bay.
    for s in (-1, 1):
        x = s * (PX - 0.2)
        add(sharp(box(f"leaf-stile{s}a", (x - 0.03, 0.12, -1.8), (x + 0.03, 1.32, -1.72), OAK)))
        add(sharp(box(f"leaf-stile{s}b", (x - 0.03, 0.12, -0.92), (x + 0.03, 1.2, -0.84), OAK)))
        for y in (0.2, 0.66, 1.1):
            add(sharp(box(f"leaf-rail{s}{y}", (x - 0.025, y, -1.72), (x + 0.025, y + 0.09, -0.92), OAK)))
        if high:
            for k in range(6):
                z = -1.66 + k * 0.125
                add(sharp(box(f"leaf-pale{s}{k}", (x - 0.012, 0.29, z), (x + 0.012, 1.1, z + 0.07), BOARD)))
            for y in (0.225, 1.125):
                add(sharp(box(f"leaf-strap{s}{y}", (x - 0.034, y, -1.78), (x + 0.034, y + 0.04, -1.2), IRON)))
        else:
            add(sharp(box(f"leaf-panel{s}", (x - 0.012, 0.25, -1.72), (x + 0.012, 1.12, -0.92), BOARD)))
    finish(objects, max_edge=0.8 if high else 3.0, bevel_width=0.008 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/lychgate.py"}
    return objects, [], meta
