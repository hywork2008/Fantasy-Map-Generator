"""High churchyard wall module (MV family `cemetery.high_stone_wall`), the late medieval form.

Designed from the record, not from any other MV model: English churchyards were closed by walls of coursed rubble
stone with a stone coping, the coping often saddlebacked (ridged) to throw off the rain (e.g. Syston, Historic England
list entry 1360319: coursed limestone rubble with a saddleback coping; Brignall, 1121695: coursed rubble with slab
coping, about 1.2 m). Most standing examples were rebuilt after the Middle Ages on the old lines; the "high" wall of
CE's urban churchyards is taken at about 2 m.

One 4 m module, centred on the origin, running along x, 0.6 m thick; CE lays modules end to end along each side of
the churchyard (openSpaceSites.ts) instead of stretching one, so the stones keep their size.
"""

import random

from kit import box, finish, prism

MODEL_ID = "cemetery.high_stone_wall"
SEED = 41

CORE = {"rgb": (0.55, 0.53, 0.47), "vary": 0.1, "grime": 0.35, "freq": 4.0}
COPING = {"rgb": (0.66, 0.64, 0.58), "vary": 0.08, "grime": 0.0, "streak": 0.2, "freq": 5.0}
STONES = [(0.62, 0.6, 0.53), (0.58, 0.55, 0.47), (0.67, 0.64, 0.56), (0.55, 0.52, 0.46), (0.64, 0.58, 0.48)]

LENGTH, THICK, HEIGHT, COURSE = 4.0, 0.6, 1.92, 0.24
FOOT = 0.04


def build():
    rng = random.Random(SEED)
    objects = []
    add = objects.append
    half, t = LENGTH / 2, THICK / 2
    core = box("wall-core", (-half, 0, -t + 0.02), (half, HEIGHT, t - 0.02), CORE)
    core["max_edge"] = 99
    core["bevel"] = False
    add(core)
    # Coursed rubble: courses of stones of uneven length on both faces, each a little proud of the core, with the
    # joints between them set back (the core shows there, darker in the occlusion).
    # Course heights vary as the quarry gave them (rubble, not ashlar); both faces share the courses.
    heights, y = [], 0.0
    while y < HEIGHT - 0.12:
        h = rng.uniform(0.17, 0.31)
        if HEIGHT - (y + h) < 0.14:
            h = HEIGHT - y
        heights.append((y, y + h))
        y += h
    for face in (-1, 1):
        for c, (ya, yb) in enumerate(heights):
            y0 = ya + 0.008
            y1 = yb - 0.008 - rng.uniform(0.0, 0.03)
            x = -half + (rng.uniform(0.0, 0.25) if c % 2 else 0.0)
            if x > -half:
                # A short closer at the module's end keeps the ends flush so modules meet without a gap.
                add(stone(face, -half, x - 0.012, y0, y1, rng))
            while x < half - 0.05:
                length = rng.uniform(0.28, 0.7)
                end = min(half, x + length)
                if half - end < 0.18:
                    end = half
                add(stone(face, x + 0.012 if x > -half else x, end - 0.012 if end < half else end, y0, y1, rng))
                x = end
    # Saddleback coping in 0.8 m stones: a ridge over a drip that oversails both faces.
    for i in range(5):
        x0 = -half + i * 0.8 + (0.006 if i else 0.0)
        x1 = -half + (i + 1) * 0.8 - (0.006 if i < 4 else 0.0)
        ridge = prism(f"coping-{i}", [(x0, HEIGHT), (x1, HEIGHT), (x1, HEIGHT + 0.1), (x0, HEIGHT + 0.1)],
                      -t - 0.06, t + 0.06, COPING)
        add(ridge)
        saddle = [(-t - 0.06, HEIGHT + 0.1), (t + 0.06, HEIGHT + 0.1), (0.0, HEIGHT + 0.3)]
        from kit import prism_z  # local: the saddle's section lies in the z/y plane
        add(prism_z(f"coping-saddle-{i}", saddle, x0, x1, COPING))
    finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": MODEL_ID, "seed": SEED, "source": "assets-src/models/churchyard_wall.py"}
    from common import bake_ambient_occlusion, paint_of
    bake_ambient_occlusion(objects, rays=48, distance=0.6)
    return objects, paint_of(SEED, []), meta


def stone(face, x0, x1, y0, y1, rng):
    t = THICK / 2
    proud = rng.uniform(0.0, 0.025)
    z0, z1 = (t - 0.03, t + proud) if face > 0 else (-t - proud, -t + 0.03)
    colour = rng.choice(STONES)
    k = rng.uniform(0.9, 1.08)
    paint = {"rgb": tuple(c * k for c in colour), "vary": 0.03, "grime": 0.35, "freq": 9.0}
    obj = box(f"stone-{face}-{x0:.2f}-{y0:.2f}", (x0, y0, z0), (x1, y1, z1), paint)
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj
