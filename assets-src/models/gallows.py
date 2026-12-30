"""Permanent town gallows (MV family `medieval.permanent-town-gallows`), the late medieval masonry form.

Designed from the record, not from any other MV model:
- A town with high justice kept its place of execution outside the walls on rising ground. Where it was built to last
  it was a "Hochgericht" of masonry pillars carrying timber beams: Ernen (Valais) keeps three brick-and-rubble
  pillars joined at their feet by low walls (dated 1447 on site, repaired 1703); the three pillars at Messern stand
  4.9-5.4 m high and 1.3-1.45 m across (Wikipedia "Patibular fork", Ernen and Messern site records); at Visby the
  pillars stand inside a low stone ring (Galgberget, 13th century).
- The beams were laid across the pillar heads; a ladder was set up against the beam when it was used.

The model is empty: no ropes, people or remains. Three round rubble pillars on a triangle, joined by low walls, the
oak beams across their heads, a ladder laid against one pillar. Within the earlier model's 8 x 7 x 6 m; CE fits it to
the gallows mound's square.
"""

import math

from mathutils import Matrix

from kit import box, cylinder, finish, log
from masonry import sharp

MODEL_ID = "permanent-town-gallows"
SEED = 36
LEVELS = ("low", "high")

RUBBLE = {"rgb": (0.58, 0.55, 0.49), "vary": 0.22, "grime": 0.55, "streak": 0.3, "freq": 8.0}
CAP = {"rgb": (0.66, 0.62, 0.55), "vary": 0.1, "grime": 0.4, "streak": 0.2, "freq": 4.0}
OAK = {"rgb": (0.33, 0.26, 0.19), "vary": 0.14, "grime": 0.3, "freq": 6.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
TURF = {"rgb": (0.33, 0.38, 0.22), "vary": 0.2, "grime": 0.0, "freq": 6.0}

R = 2.4  # circumradius of the pillars' triangle
SHIFT = 0.6  # centres the plan on z
PILLAR_R, PILLAR_H = 0.62, 4.9


def pillars():
    return [(R * math.sin(math.radians(a)), R * math.cos(math.radians(a)) - SHIFT) for a in (0, 120, 240)]


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    seg = 16 if high else 8
    pts = pillars()
    # Trodden turf inside the triangle.
    turf = cylinder("turf", (0, 0, -SHIFT), R * 0.9, 0.04, TURF, segments=seg)
    turf["bevel"] = False
    add(turf)
    for i, (x, z) in enumerate(pts):
        add(cylinder(f"pillar{i}-footing", (x, 0, z), PILLAR_R + 0.08, 0.35, RUBBLE, segments=seg))
        p = cylinder(f"pillar{i}", (x, 0.35, z), PILLAR_R, PILLAR_H - 0.55, RUBBLE, segments=seg)
        p["max_edge"] = 0.6 if high else 99
        add(p)
        add(cylinder(f"pillar{i}-cap", (x, PILLAR_H - 0.2, z), PILLAR_R + 0.06, 0.2, CAP, segments=seg))
        if high:
            # Courses of the rubble shaft, a little proud.
            for k in range(1, 9):
                c = cylinder(f"pillar{i}-course{k}", (x, 0.35 + k * 0.45, z), PILLAR_R + 0.012, 0.03, CAP, segments=seg)
                sharp(c)
                add(c)
    # Low walls joining the pillars' feet (Ernen), 1 m high with a rounded coping.
    for i in range(3):
        (xa, za), (xb, zb) = pts[i], pts[(i + 1) % 3]
        length = math.dist((xa, za), (xb, zb)) - 2 * PILLAR_R + 0.1
        mx, mz = (xa + xb) / 2, (za + zb) / 2
        angle = math.atan2(zb - za, xb - xa)
        w = box(f"wall{i}", (-length / 2, 0, -0.25), (length / 2, 0.95, 0.25), RUBBLE)
        c = log(f"wall{i}-coping", (-length / 2, 0.95, 0), (length / 2, 0.95, 0), 0.25, CAP, 8 if high else 4)
        for obj in (w, c):
            obj.data.transform(Matrix.Rotation(-angle, 4, "Z"))
            obj.data.transform(Matrix.Translation((mx, -mz, 0)))
            add(obj)
    # Oak beams across the pillar heads, their ends run past the pillars and pinned.
    for i in range(3):
        (xa, za), (xb, zb) = pts[i], pts[(i + 1) % 3]
        dx, dz = xb - xa, zb - za
        n = math.hypot(dx, dz)
        ux, uz = dx / n, dz / n
        a = (xa - ux * 0.5, PILLAR_H + 0.15 + 0.3 * i / 3, za - uz * 0.5)
        b = (xb + ux * 0.5, PILLAR_H + 0.15 + 0.3 * i / 3, zb + uz * 0.5)
        beam = log(f"beam{i}", a, b, 0.17, OAK, 4)
        beam["max_edge"] = 1.2 if high else 99
        add(beam)
        if high:
            for t, (px, pz) in ((0, (xa, za)), (1, (xb, zb))):
                add(sharp(cylinder(f"beam{i}-pin{t}", (px, PILLAR_H, pz), 0.03, 0.36 + 0.3 * i / 3, IRON, segments=6)))
    # The ladder laid against the first pillar, from outside the walls.
    x, z = pts[0]
    foot = (x + 0.2, 0.0, z + 2.0)
    head = (x + 0.2, PILLAR_H - 0.3, z + PILLAR_R + 0.05)
    for dx in (-0.25, 0.25):
        rail = log(f"ladder-rail{dx:+.2f}", (foot[0] + dx, 0.05, foot[2]), (head[0] + dx, head[1], head[2]), 0.04, OAK, 6)
        add(sharp(rail))
    for k in range(11):
        t = (k + 0.5) / 11
        y = 0.05 + (head[1] - 0.05) * t
        zz = foot[2] + (head[2] - foot[2]) * t
        r = log(f"ladder-rung{k}", (foot[0] - 0.25, y, zz), (foot[0] + 0.25, y, zz), 0.022, OAK, 6 if high else 4)
        add(sharp(r))
    finish(objects, max_edge=1.0 if high else 99, bevel_width=0.015 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/gallows.py"}
    return objects, [], meta
