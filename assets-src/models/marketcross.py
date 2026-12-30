"""Canopied market cross (MV family `medieval.market-cross-canopied`), the form of about 1500.

Designed from the general type, not from any other MV model nor as a copy of one building:
- By the end of the 15th century larger English market towns sheltered their sellers under a vaulted octagon round the
  old cross: open arches on eight piers with buttresses and pinnacles, ribs springing from a central column, a stone
  bench round it, and a cross over all (Malmesbury c. 1490, Chichester 1501, Salisbury's Poultry Cross).
- Here: two octagonal steps, eight buttressed piers, flat pointed arches, a parapet with pinnacles, eight ribs from the
  middle column, and a leaded pyramid roof rising to a stone finial and cross. The plain leaded roof is an assumption: the
  open crowns seen today on some of them are repaired or rebuilt.

The model keeps CE's contract (civicFurniture.ts): 5.8 m across and 7.9 m high, open on all eight sides.
"""

import math

from kit import box, finish, log, mv, slab
from masonry import arch_band, arch_wall, chamfered_square, ngon, ring_step, sharp, stack, stone_cross, turn

MODEL_ID = "market-cross-canopied"
SEED = 59
LEVELS = ("low", "high")
AO_DISTANCE = 1.8

STEP = {"rgb": (0.58, 0.55, 0.47), "vary": 0.16, "grime": 0.45, "streak": 0.1, "freq": 6.0}
CORE = {"rgb": (0.42, 0.39, 0.33), "vary": 0.1, "grime": 0.3, "freq": 6.0}
STONE = {"rgb": (0.7, 0.65, 0.54), "vary": 0.1, "grime": 0.3, "streak": 0.25, "freq": 4.0}
LEAD = {"rgb": (0.43, 0.45, 0.46), "vary": 0.1, "grime": 0.0, "streak": 0.25, "freq": 3.0}
VAULT = {"rgb": (0.72, 0.68, 0.58), "vary": 0.07, "grime": 0.0, "freq": 4.0}

FLOOR = 0.36
W = 4.5                                   # the piers' octagon across the flats, at the walls' outer face
SIDE = W * math.tan(math.pi / 8)          # one side of it
SPRING, TOP = 2.55, 3.95                  # springing of the arches, top of the wall
WALL = 0.3
PARAPET = 0.42


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    for i, w in enumerate((5.8, 5.2)):
        y = i * FLOOR / 2
        if high:
            ring_step(f"step{i}", w, w - 0.8, y, y + FLOOR / 2, STEP, objects)
            add(sharp(stack(f"step-core{i}", [(y, ngon(w - 0.03)), (y + FLOOR / 2 - 0.01, ngon(w - 0.03))], CORE)))
        else:
            add(sharp(stack(f"step{i}", [(y, ngon(w)), (y + FLOOR / 2, ngon(w))], STEP)))
    if high:
        # The floor inside the steps, paved in rings of flags.
        for i, (w0, w1) in enumerate(((4.4, 3.3), (3.3, 2.2), (2.2, 1.1))):
            ring_step(f"floor{i}", w0 - 0.012, w1 + 0.012, FLOOR - 0.05, FLOOR, STEP, objects)
    # Built a side at a time facing +z, then turned into place.
    half = SIDE / 2
    zo, zi = W / 2, W / 2 - WALL
    for k in range(8):
        parts = []
        open_half = half - 0.2
        parts.append(arch_wall(f"arch{k}", -open_half, open_half, SPRING, TOP, zi, zo, STONE, k=0.66, n=6 if high else 3))
        for s in (-1, 1):
            a, b = sorted((s * open_half, s * half))
            parts.append(sharp(box(f"jamb{k}{s}", (a, SPRING, zi), (b, TOP, zo), STONE)))
        if high:
            parts.append(arch_band(f"hood{k}", -open_half, open_half, SPRING, 0.08, zo - 0.01, zo + 0.045, STONE, k=0.66, n=6))
            parts.append(arch_band(f"soffit{k}", -open_half + 0.05, open_half - 0.05, SPRING, 0.06, (zi + zo) / 2 - 0.05,
                                   (zi + zo) / 2 + 0.05, STONE, k=0.66, n=6))
        parts.append(box(f"cornice{k}", (-half - 0.03, TOP - 0.02, zi), (half + 0.03, TOP + 0.1, zo + 0.07), STONE))
        # Parapet: battlements in the detailed form.
        if high:
            parts.append(box(f"parapet{k}", (-half, TOP + 0.1, zo - 0.16), (half, TOP + 0.3, zo), STONE))
            for m in range(3):
                x = -half * 0.62 + m * half * 0.62
                parts.append(sharp(box(f"merlon{k}{m}", (x - 0.16, TOP + 0.3, zo - 0.16), (x + 0.16, TOP + 0.1 + PARAPET, zo), STONE)))
                parts.append(sharp(box(f"merlon-cap{k}{m}", (x - 0.18, TOP + 0.1 + PARAPET, zo - 0.18),
                                       (x + 0.18, TOP + 0.15 + PARAPET, zo + 0.02), STONE)))
        else:
            parts.append(sharp(box(f"parapet{k}", (-half, TOP + 0.1, zo - 0.16), (half, TOP + 0.4, zo), STONE)))
        for p in parts:
            turn(p, 45 * k)
            add(p)
        # The pier on the corner between two sides: shaft, stepped buttress and pinnacle, square to the corner.
        r = W / 2 / math.cos(math.pi / 8) - 0.14
        c = (0.0, r)
        corner = [stack(f"pier{k}", [(FLOOR, chamfered_square(0.42, 0.05, c)), (FLOOR + 0.35, chamfered_square(0.42, 0.05, c)),
                                     (FLOOR + 0.42, chamfered_square(0.34, 0.09, c)), (SPRING - 0.2, chamfered_square(0.34, 0.09, c)),
                                     (SPRING - 0.08, chamfered_square(0.44, 0.07, c)), (SPRING, chamfered_square(0.44, 0.07, c)),
                                     (TOP, chamfered_square(0.4, 0.05, c))], STONE)]
        from kit import prism_z
        bz = r + 0.12
        corner.append(sharp(prism_z(f"buttress{k}", [(bz, FLOOR), (bz + 0.3, FLOOR), (bz + 0.3, 1.5), (bz + 0.18, 1.72),
                                                     (bz + 0.18, 3.05), (bz + 0.02, 3.4), (bz, 3.4)], -0.13, 0.13, STONE)))
        pc = (0.0, r + 0.02)
        corner.append(stack(f"pinnacle{k}", [(TOP, chamfered_square(0.3, 0.03, pc)), (TOP + 0.62, chamfered_square(0.3, 0.03, pc)),
                                             (TOP + 0.66, chamfered_square(0.36, 0.03, pc)), (TOP + 0.72, chamfered_square(0.36, 0.03, pc)),
                                             (TOP + 0.76, chamfered_square(0.22, 0.03, pc)), (TOP + 1.36, chamfered_square(0.05, 0.012, pc)),
                                             (TOP + 1.4, chamfered_square(0.1, 0.028, pc)), (TOP + 1.47, chamfered_square(0.03, 0.008, pc))],
                            STONE))
        # A rib of the vault from the pier to the middle column, curving up.
        n = 6 if high else 3
        pts = []
        for q in range(n + 1):
            t = q / n
            z = (r - 0.15) * (1 - t) + 0.2 * t
            pts.append((z, SPRING - 0.1 + 1.1 * math.sin(math.pi * min(t / 0.62, 1) / 2) - 0.55 * max(0.0, (t - 0.62) / 0.38) ** 1.6))
        for q in range(n):
            (z0, y0), (z1, y1) = pts[q], pts[q + 1]
            corner.append(sharp(prism_z(f"rib{k}{q}", [(z0, y0 - 0.1), (z1, y1 - 0.1), (z1, y1 + 0.08), (z0, y0 + 0.08)], -0.06, 0.06,
                                        STONE)))
        for p in corner:
            turn(p, 45 * k + 22.5)
            add(p)
    # The vault's web over the ribs, closed above by the roof.
    add(sharp(stack("vault", [(SPRING + 1.02, ngon(W - 2 * WALL + 0.1)), (TOP + 0.05, ngon(W - 2 * WALL + 0.1))], VAULT)))
    # Middle column on a stone bench of two octagons.
    add(stack("bench", [(FLOOR, ngon(1.25)), (FLOOR + 0.38, ngon(1.25)), (FLOOR + 0.38, ngon(1.36)), (FLOOR + 0.46, ngon(1.36))], STONE))
    add(stack("column", [(FLOOR + 0.46, ngon(0.62)), (FLOOR + 0.62, ngon(0.62)), (FLOOR + 0.72, ngon(0.42)), (2.7, ngon(0.42)),
                         (2.85, ngon(0.6)), (2.95, ngon(0.6)), (3.6, ngon(1.0))], STONE))
    # Leaded roof behind the parapet, the lead laid over rolls.
    base, apex = TOP + 0.12, 6.1
    rw = W - 0.34
    add(stack("roof", [(base, ngon(rw)), (base + 0.55, ngon(rw * 0.7)), (base + 1.2, ngon(rw * 0.38)), (apex, ngon(0.36))], LEAD))
    if high:
        prof = [(rw / 2, base), (rw * 0.35, base + 0.55), (rw * 0.19, base + 1.2), (0.18, apex)]
        for k in range(16):
            f = 1 / math.cos(math.pi / 8) if k % 2 else 1.0
            for q in range(3):
                (r0, y0), (r1, y1) = prof[q], prof[q + 1]
                roll = log(f"lead-roll{k}{q}", (0, y0 + 0.01, r0 * f), (0, y1 + 0.01, r1 * f), 0.03, LEAD, 5)
                add(turn(sharp(roll), 22.5 * k))
    add(stack("finial", [(apex - 0.05, ngon(0.46)), (apex + 0.1, ngon(0.46)), (apex + 0.2, ngon(0.3)), (apex + 0.62, ngon(0.24)),
                         (apex + 0.72, ngon(0.4)), (apex + 0.8, ngon(0.4)), (apex + 0.9, ngon(0.18))], STONE))
    stone_cross("top-cross", apex + 0.88, 7.9 - apex - 0.88, 0.66, 0.13, STONE, objects, high)
    finish(objects, max_edge=0.7 if high else 3.0, bevel_width=0.012 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/marketcross.py"}
    return objects, [], meta
