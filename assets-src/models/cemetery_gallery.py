"""One bay of a churchyard gallery (MV family `cemetery.mourning_cloister`), the late medieval form.

Designed from the record, not from any other MV model:
- Crowded town churchyards were lined with covered galleries. Round the Holy Innocents in Paris, from the 14th and 15th
  centuries, charnel lofts for bones lifted from old graves stood over arcades paid for by citizens; at Saint-Maclou in
  Rouen (cemetery of 1348, galleries finished 1533) a timber-framed storey stands over the walk.
- So: an open walk behind an arcade of two pointed arches on a pier, a stone bench along the back wall, and over it a
  timber loft closed with slats, under a steep tile roof. The loft is shown closed; nothing of its contents is seen.
- The arcade's size and mouldings are a modest parish version of the type, not a measured building.

CE gives this model a plot of 2.5 x 2.0 m in the churchyard (cultureCemeteryLayout.ts), so it is one bay at life size,
where the earlier 6 x 5.6 m walk was squeezed to fit. CE sets it against the wall on the +z side of the yard, so the walk
opens to -z, on the graves, with its back to the wall; the parts below are laid out facing +z and turned round at the end.
"""

import random

from kit import box, finish, log, prism_z, slab
from masonry import arch_band, arch_wall, chamfered_square, ngon, sharp, stack, turn

MODEL_ID = "cemetery.mourning_cloister"
SEED = 44
AO_DISTANCE = 1.2

STONES = [(0.64, 0.6, 0.51), (0.6, 0.56, 0.47), (0.68, 0.64, 0.55), (0.57, 0.53, 0.46)]
ASHLAR = {"rgb": (0.68, 0.63, 0.53), "vary": 0.1, "grime": 0.35, "streak": 0.2, "freq": 5.0}
CORE = {"rgb": (0.5, 0.47, 0.4), "vary": 0.1, "grime": 0.35, "freq": 5.0}
PAVING = {"rgb": (0.55, 0.51, 0.44), "vary": 0.16, "grime": 0.0, "freq": 6.0}
PLASTER = {"rgb": (0.84, 0.79, 0.68), "vary": 0.07, "grime": 0.0, "streak": 0.2, "freq": 3.0}
OAK = {"rgb": (0.36, 0.28, 0.2), "vary": 0.14, "grime": 0.0, "streak": 0.15, "freq": 6.0}
DARK = {"rgb": (0.1, 0.08, 0.07), "vary": 0.0, "grime": 0.0, "ao": 0.2}
TILE = {"rgb": (0.54, 0.31, 0.23), "vary": 0.16, "streak": 0.2, "grime": 0.0, "freq": 4.0}
RIDGE = {"rgb": (0.46, 0.27, 0.2), "vary": 0.1, "grime": 0.0}

HX, HZ = 1.25, 1.0
FRONT, BACK = 0.84, -0.84  # outer faces of the arcade and of the back wall
T = 0.24                   # wall thickness
SPRING, HEAD = 1.62, 2.55  # springing of the arches, top of the arcade wall
EAVE, RIDGE_Y = 3.3, 4.35


def coursed(name, x0, x1, y0, y1, zf, out, rng, objects):
    """Coursed blocks standing a little proud of a wall face at zf."""
    y = y0
    r = 0
    while y < y1 - 0.05:
        h = min(rng.uniform(0.2, 0.28), y1 - y)
        if y1 - (y + h) < 0.1:
            h = y1 - y
        x = x0
        k = 0
        while x < x1 - 0.02:
            w = rng.uniform(0.28, 0.55)
            e = x1 if x1 - (x + w) < 0.18 else x + w
            c = rng.choice(STONES)
            z0, z1 = sorted((zf - out * 0.02, zf + out * rng.uniform(0.008, 0.02)))
            objects.append(sharp(box(f"{name}{r}-{k}", (x + 0.005, y + 0.005, z0), (e - 0.005, y + h - 0.005, z1),
                                     {"rgb": c, "vary": 0.05, "grime": 0.35, "streak": 0.15, "freq": 9.0})))
            x = e
            k += 1
        y += h
        r += 1


def build():
    rng = random.Random(SEED)
    objects = []
    add = objects.append
    # Raised paved walk with a step to the churchyard; the plot is the paving's.
    add(sharp(box("step", (-HX, 0, HZ - 0.3), (HX, 0.08, HZ), PAVING)))
    for i in range(4):
        for j in range(3):
            x0, x1 = -HX + 0.625 * i, -HX + 0.625 * (i + 1)
            z0, z1 = -HZ + 0.58 * j, -HZ + 0.58 * (j + 1)
            add(sharp(box(f"flag{i}{j}", (x0 + (0.005 if i else 0), 0, z0 + (0.005 if j else 0)),
                          (x1 - (0.005 if i < 3 else 0), 0.16, z1 - 0.005), PAVING)))
    # Back wall in coursed stone, plastered inside, with a stone bench and a small lamp niche.
    add(sharp(box("back-wall", (-HX, 0.16, BACK), (HX, HEAD, BACK + T), CORE)))
    coursed("back-stone", -HX, HX, 0.16, HEAD, BACK, -1, rng, objects)
    add(box("back-plaster", (-HX, 0.6, BACK + T), (HX, HEAD, BACK + T + 0.012), PLASTER))
    add(box("bench-top", (-HX, 0.52, BACK + T), (HX, 0.6, BACK + T + 0.36), ASHLAR))
    add(box("bench-front", (-HX, 0.16, BACK + T), (HX, 0.52, BACK + T + 0.3), CORE))
    zi = BACK + T + 0.012
    add(sharp(box("niche", (-0.13, 1.45, zi), (0.13, 1.75, zi + 0.004), DARK)))
    add(sharp(arch_wall("niche-head", -0.13, 0.13, 1.74, 1.93, zi, zi + 0.006, DARK, k=1.0, n=3)))
    add(sharp(box("niche-sill", (-0.18, 1.39, zi), (0.18, 1.45, zi + 0.09), ASHLAR)))
    # The arcade: a dwarf wall under the west arch, the east one open to the floor as the way in.
    zf0, zf1 = FRONT - T, FRONT
    zc = (zf0 + zf1) / 2
    arches = ((-1.1, -0.1), (0.1, 1.1))
    add(box("dwarf-wall", (-1.1, 0.16, zf0 + 0.02), (-0.1, 0.62, zf1 - 0.02), CORE))
    coursed("dwarf-stone", -1.1, -0.1, 0.16, 0.62, zf1 - 0.02, 1, rng, objects)
    add(box("dwarf-coping", (-1.12, 0.62, zf0 - 0.02), (-0.08, 0.72, zf1 + 0.02), ASHLAR))
    # The middle pier: an octagon with a moulded base and capital; half-width responds at the bay's ends.
    add(stack("pier", [(0.16, chamfered_square(0.3, 0.02, (0, zc))), (0.34, chamfered_square(0.3, 0.02, (0, zc))),
                       (0.4, ngon(0.24, 8, (0, zc))), (0.46, ngon(0.18, 8, (0, zc))), (SPRING - 0.2, ngon(0.18, 8, (0, zc))),
                       (SPRING - 0.17, ngon(0.22, 8, (0, zc))), (SPRING - 0.06, ngon(0.27, 8, (0, zc))), (SPRING, ngon(0.27, 8, (0, zc)))],
              ASHLAR))
    for s in (-1, 1):
        a, b = sorted((s * 1.1, s * HX))
        add(box(f"respond{s}", (a, 0.16, zf0), (b, HEAD, zf1), ASHLAR))
        a, b = sorted((s * 1.06, s * HX))
        add(sharp(box(f"respond-cap{s}", (a, SPRING - 0.1, zf0 - 0.02), (b, SPRING, zf1 + 0.02), ASHLAR)))
    for i, (a, b) in enumerate(arches):
        add(arch_wall(f"arch{i}", a, b, SPRING, HEAD, zf0, zf1, ASHLAR, k=0.72, n=6))
        add(arch_band(f"arch-roll{i}", a, b, SPRING, 0.07, zf1 - 0.01, zf1 + 0.025, ASHLAR, k=0.72, n=6))
    add(sharp(box("arch-pier", (-0.1, SPRING, zf0), (0.1, HEAD, zf1), ASHLAR)))
    add(box("string-course", (-HX, HEAD - 0.08, zf1 - 0.02), (HX, HEAD, zf1 + 0.05), ASHLAR))
    # The loft: floor joists, a timber front closed with upright slats, plastered back and open slatted ends.
    add(sharp(box("loft-floor", (-HX, HEAD, BACK), (HX, HEAD + 0.05, FRONT), OAK)))
    for k in range(6):
        x = -1.12 + k * 0.448
        add(sharp(box(f"joist{k}", (x - 0.05, HEAD - 0.13, BACK + T), (x + 0.05, HEAD, FRONT - T), OAK)))
    add(sharp(box("loft-dark", (-HX + 0.05, HEAD + 0.05, BACK + 0.1), (HX - 0.05, EAVE - 0.02, FRONT - 0.1), DARK)))
    for z, out in ((FRONT, 1), (BACK, -1)):
        z0, z1 = sorted((z - out * 0.1, z + out * 0.03))
        add(sharp(box(f"loft-sill{out}", (-HX, HEAD + 0.05, z0), (HX, HEAD + 0.19, z1), OAK)))
        add(sharp(box(f"loft-plate{out}", (-HX, EAVE - 0.14, z0), (HX, EAVE, z1), OAK)))
        for x in (-HX + 0.07, 0.0, HX - 0.07):
            add(sharp(box(f"loft-post{out}{x:+.1f}", (x - 0.07, HEAD + 0.19, z0), (x + 0.07, EAVE - 0.14, z1), OAK)))
        if out > 0:
            for k in range(18):
                x = -1.09 + k * 0.128
                if abs(x) > 0.1 and abs(x) < 1.08:
                    add(sharp(box(f"slat{k}", (x - 0.028, HEAD + 0.19, z - 0.07), (x + 0.028, EAVE - 0.14, z - 0.03), OAK)))
        else:
            add(sharp(box("loft-back", (-HX + 0.1, HEAD + 0.19, z), (HX - 0.1, EAVE - 0.14, z + 0.1), PLASTER)))
    for s in (-1, 1):
        a, b = sorted((s * (HX - 0.03), s * (HX - 0.12)))
        add(sharp(box(f"loft-end{s}", (a, HEAD + 0.05, BACK + 0.1), (b, EAVE, FRONT - 0.1), PLASTER)))
        add(sharp(prism_z(f"gable{s}", [(BACK, EAVE), (FRONT, EAVE), (0, RIDGE_Y - 0.02)], a, b, PLASTER)))
        a, b = sorted((s * HX, s * (HX - 0.05)))
        add(sharp(box(f"gable-post{s}", (a, HEAD + 0.05, -0.05), (b, RIDGE_Y - 0.12, 0.05), OAK)))
        add(sharp(box(f"gable-tie{s}", (a, EAVE - 0.07, BACK + 0.1), (b, EAVE + 0.06, FRONT - 0.1), OAK)))
    # The roof, its eaves ending on the plot.
    s_ = (RIDGE_Y - EAVE) / FRONT
    edge = HZ - 0.055
    for s in (-1, 1):
        ye = EAVE - (edge - FRONT) * s_
        r = slab(f"roof{s}", [(-HX, RIDGE_Y, 0), (HX, RIDGE_Y, 0), (HX, ye, s * edge), (-HX, ye, s * edge)], 0.07, TILE, up=True)
        r["max_edge"] = 0.4
        r["bevel"] = False
        add(r)
        for k in range(1, 8):
            t = k / 8
            y, z = RIDGE_Y + (ye - RIDGE_Y) * t + 0.11, edge * t
            c = slab(f"course{s}{k}", [(-HX, y, s * z), (HX, y, s * z), (HX, y - 0.03 * s_, s * (z + 0.03)),
                                       (-HX, y - 0.03 * s_, s * (z + 0.03))], 0.016, TILE, up=True)
            c["max_edge"] = 0.6
            c["bevel"] = False
            add(c)
    add(sharp(box("ridge", (-HX, RIDGE_Y + 0.06, -0.09), (HX, RIDGE_Y + 0.17, 0.09), RIDGE)))
    for obj in objects:
        turn(obj, 180)
    finish(objects, max_edge=0.6, bevel_width=0.008)
    from common import bake_ambient_occlusion, paint_of
    bake_ambient_occlusion(objects, rays=64, distance=AO_DISTANCE)
    meta = {"id": MODEL_ID, "family": MODEL_ID, "seed": SEED, "source": "assets-src/models/cemetery_gallery.py"}
    return objects, paint_of(SEED, []), meta
