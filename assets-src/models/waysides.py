"""Crosses and shrines by the roads of a Christian town (MV families `medieval.wayside-*`), 14th-15th century.

Designed from the record, not from any other MV model (docs/plan/ce-meshless-european-waysides.md §2):
- `wayside-cross`: the boundary cross on the king's way out of Norwich at Hellesdon (Historic England 1018303, 15th
  century): a socket stone 0.68 m square and 0.49 m high, a shaft 0.3 m square at the foot, about 4 m over all. The one
  low step under it is the general stepped form, not this cross's.
- `wayside-shrine`: a Bildstock, the picture pillar of Franconia and Austria, to the measures of the one that stood
  before the Nikolaustor of Heidingsfeld (1428 or 1432): a base 0.64 m square and 0.11 m high, a pillar 0.42 m square
  and 2.23 m high, and a gabled housing 0.82 x 0.30 m, 1.10 m high with its eaves at 0.75 m. Its relief here, a
  Crucifixion between two mourners, is an assumption.
- `wayside-cross-canopied`: the croix couverte of Languedoc and Provence and the creu coberta of Valencia: a cross under
  a stone canopy on four piers with a tiled roof. Its measures are an assumption.

+z faces the road.
"""

import math

from kit import box, finish, prism, slab
from masonry import arch_band, arch_wall, chamfered_square, sharp, stack, turn

SEED = 66
LEVELS = ("low", "high")
AO_DISTANCE = 0.9
KIND = "cross"

STEP = {"rgb": (0.58, 0.55, 0.47), "vary": 0.16, "grime": 0.45, "streak": 0.15, "freq": 6.0}
STONE = {"rgb": (0.66, 0.62, 0.53), "vary": 0.12, "grime": 0.25, "streak": 0.3, "freq": 5.0}
SAND = {"rgb": (0.68, 0.56, 0.44), "vary": 0.12, "grime": 0.3, "streak": 0.3, "freq": 5.0}
NICHE = {"rgb": (0.5, 0.4, 0.31), "vary": 0.08, "grime": 0.0, "freq": 6.0}
RELIEF = {"rgb": (0.76, 0.66, 0.53), "vary": 0.06, "grime": 0.0, "freq": 6.0}
LIME = {"rgb": (0.76, 0.69, 0.55), "vary": 0.1, "grime": 0.3, "streak": 0.25, "freq": 4.0}
TILE = {"rgb": (0.64, 0.38, 0.26), "vary": 0.2, "grime": 0.0, "streak": 0.15, "freq": 7.0}


def configure(model_id):
    global KIND
    KIND = model_id.removeprefix("wayside-")


def square(width):
    return chamfered_square(width, 0.01)


def octagon(width):
    return chamfered_square(width, width * 0.29)


def steps(widths, rise, high, objects):
    """Square steps, each of four blocks laid round its middle in the detailed form."""
    y = 0.0
    for i, w in enumerate(widths):
        h, t = w / 2, w * 0.3
        if high:
            for k in range(4):
                g = 0.006
                objects.append(turn(box(f"step{i}{k}", (-h + g, y, h - t), (h - t - g, y + rise, h), STEP), 90 * k))
            objects.append(sharp(box(f"step-core{i}", (-h + 0.02, y, -h + 0.02), (h - 0.02, y + rise - 0.012, h - 0.02), STEP)))
        else:
            objects.append(sharp(box(f"step{i}", (-h, y, -h), (h, y + rise, h), STEP)))
        y += rise
    return y


def latin_cross(y, height, span, thick, paint, objects, high):
    """A cross facing the road, its arms butted to its post; each free end in three lobes in the detailed form."""
    w = thick * 1.1
    cy = y + height - span / 2
    objects.append(sharp(box("cross-post", (-w / 2, y, -thick / 2), (w / 2, y + height, thick / 2), paint)))
    for s in (-1, 1):
        a, b = sorted((s * w / 2, s * span / 2))
        objects.append(sharp(box(f"cross-arm{s}", (a, cy - w / 2, -thick / 2), (b, cy + w / 2, thick / 2), paint)))
    if not high:
        return
    r = w * 0.38
    for i, (dx, dy) in enumerate(((-1, 0), (1, 0), (0, 1))):
        for s in (-1, 1):
            out = span / 2 - r * 1.3
            c = (dx * out + dy * s * w * 0.62, cy + dy * out + dx * s * w * 0.62)
            objects.append(sharp(prism(f"cross-lobe{i}{s}", [(c[0] + r * a, c[1] + r * b) for a, b in OCT], -thick * 0.42, thick * 0.42,
                                       paint)))


def shaft_and_head(y, socket, shaft, foot, top, head, high, objects, paint):
    """A socket stone, a shaft stopped from square to octagon, a knop and the cross: the height it reaches."""
    w, h = socket
    objects.append(stack("socket", [(y, square(w)), (y + h * 0.62, square(w)), (y + h * 0.9, octagon(w * 0.96)),
                                    (y + h, octagon(w * 0.8))], paint))
    y += h
    objects.append(stack("shaft", [(y, square(foot)), (y + 0.22, square(foot)), (y + 0.38, octagon(foot * 0.95)),
                                   (y + shaft, octagon(top))], paint))
    y += shaft
    objects.append(stack("knop", [(y - 0.02, octagon(top * 1.05)), (y + 0.06, octagon(top * 1.9)), (y + 0.13, octagon(top * 1.9)),
                                  (y + 0.2, octagon(top * 0.95))], paint))
    y += 0.18
    latin_cross(y, head, head * 0.74, 0.14, paint, objects, high)
    return y + head


def crucified(x, y, z, s, paint, objects):
    """A small figure on the arms of a cross, in relief."""
    objects.append(stack("christ-body", [(y - 0.3 * s, [(x + a * 0.03 * s, z + b * 0.03 * s) for a, b in OCT]),
                                         (y, [(x + a * 0.05 * s, z + b * 0.035 * s) for a, b in OCT]),
                                         (y + 0.18 * s, [(x + a * 0.065 * s, z + b * 0.04 * s) for a, b in OCT])], paint))
    objects.append(stack("christ-head", [(y + 0.19 * s, [(x + a * 0.03 * s, z + b * 0.03 * s) for a, b in OCT]),
                                         (y + 0.25 * s, [(x + a * 0.04 * s, z + b * 0.04 * s) for a, b in OCT]),
                                         (y + 0.3 * s, [(x + a * 0.02 * s, z + b * 0.02 * s) for a, b in OCT])], paint))
    for side in (-1, 1):
        a, b = sorted((x + side * 0.05 * s, x + side * 0.27 * s))
        up = [(a, y + (0.13 if side > 0 else 0.19) * s), (b, y + (0.19 if side > 0 else 0.13) * s)]
        objects.append(sharp(prism(f"christ-arm{side}", [up[0], up[1], (b, up[1][1] + 0.04 * s), (a, up[0][1] + 0.04 * s)],
                                   z - 0.02 * s, z + 0.025 * s, paint)))


OCT = [(math.cos(math.pi * q / 4 + math.pi / 8), math.sin(math.pi * q / 4 + math.pi / 8)) for q in range(8)]


def mourner(name, x, y, z, paint, objects):
    """A robed figure with a bowed, veiled head."""
    at = lambda w, d, dx=0.0: [(x + dx + a * w, z + b * d) for a, b in OCT]
    objects.append(stack(name, [(y, at(0.062, 0.04)), (y + 0.16, at(0.05, 0.036)), (y + 0.27, at(0.058, 0.036)),
                                (y + 0.3, at(0.028, 0.025)), (y + 0.33, at(0.036, 0.032)), (y + 0.37, at(0.034, 0.03)),
                                (y + 0.395, at(0.012, 0.012))], paint))


def build_cross(high, objects):
    y = steps((1.3,), 0.2, high, objects)
    return shaft_and_head(y, (0.68, 0.49), 2.3, 0.3, 0.19, 0.83, high, objects, STONE)


def build_shrine(high, objects):
    add = objects.append
    add(stack("base", [(0.0, square(0.64)), (0.07, square(0.64)), (0.11, square(0.58))], SAND))
    foot, top = 0.11, 2.34
    add(stack("pillar", [(foot, square(0.42)), (foot + 0.3, square(0.42)), (foot + 0.42, chamfered_square(0.42, 0.075)),
                         (top - 0.3, chamfered_square(0.42, 0.075)), (top - 0.2, square(0.42)), (top, square(0.42))], SAND))
    # The housing: a moulded sill, two cheeks and a back round the niche, and a gable over all.
    w, d, eaves, ridge = 0.41, 0.15, top + 0.75, top + 1.10
    add(sharp(box("sill", (-w, top, -d), (w, top + 0.1, d), SAND)))
    for s in (-1, 1):
        a, b = sorted((s * (w - 0.035), s * (w - 0.13)))
        add(sharp(box(f"cheek{s}", (a, top + 0.1, -d + 0.02), (b, eaves, d - 0.02), SAND)))
    inner = w - 0.13
    add(sharp(box("niche-back", (-inner, top + 0.1, -d + 0.02), (inner, eaves, -0.03), NICHE)))
    head = eaves - 0.2
    add(arch_wall("niche-head", -inner, inner, head, eaves, -0.03, d - 0.02, SAND, k=0.8, n=5 if high else 2))
    gable = sharp(prism("gable", [(-w + 0.05, eaves), (w - 0.05, eaves), (0.0, ridge - 0.07)], -d + 0.02, d - 0.02, SAND))
    gable["max_edge"] = 0.16  # its corners lie under the coping: the light falls on its middle
    add(gable)
    for s in (-1, 1):
        pts = [(s * w, eaves - 0.01), (0.0, ridge), (0.0, ridge - 0.085), (s * (w - 0.02), eaves - 0.085)]
        add(sharp(prism(f"coping{s}", pts if s < 0 else pts[::-1], -d, d, SAND)))
    # The Crucifixion between the Virgin and St John.
    z = 0.01
    add(sharp(box("relief-post", (-0.02, top + 0.1, -0.03), (0.02, top + 0.66, 0.0), RELIEF)))
    add(sharp(box("relief-arms", (-0.17, top + 0.53, -0.03), (0.17, top + 0.57, 0.0), RELIEF)))
    if high:
        crucified(0.0, top + 0.42, z + 0.015, 0.6, RELIEF, objects)
        mourner("mary", -0.19, top + 0.1, z + 0.03, RELIEF, objects)
        mourner("john", 0.19, top + 0.1, z + 0.03, RELIEF, objects)
        add(arch_band("niche-hood", -inner, inner, head, 0.03, d - 0.03, d - 0.005, SAND, k=0.8, n=5))
    else:
        for s in (-1, 1):
            add(sharp(box(f"mourner{s}", (s * 0.19 - 0.045, top + 0.1, -0.03), (s * 0.19 + 0.045, top + 0.46, 0.03), RELIEF)))
    return ridge


def build_canopied(high, objects):
    add = objects.append
    y0 = steps((3.3, 2.9), 0.17, high, objects)
    half, pier = 1.2, 0.36                     # to the piers' outer face, a pier's side
    spring, top = y0 + 2.05, y0 + 3.25
    c = half - pier / 2
    for k in range(4):
        parts = [stack(f"pier{k}", [(y0, chamfered_square(pier + 0.1, 0.01, (c, c))), (y0 + 0.3, chamfered_square(pier + 0.1, 0.01, (c, c))),
                                    (y0 + 0.38, chamfered_square(pier, 0.05, (c, c))), (spring - 0.16, chamfered_square(pier, 0.05, (c, c))),
                                    (spring - 0.08, chamfered_square(pier + 0.1, 0.02, (c, c))), (spring, chamfered_square(pier + 0.1, 0.02, (c, c)))],
                       LIME)]
        a = half - pier
        parts.append(arch_wall(f"arch{k}", -a, a, spring, top, half - pier + 0.03, half - 0.03, LIME, k=0.75, n=6 if high else 3))
        parts.append(sharp(box(f"corner{k}", (a, spring, a), (half - 0.03, top, half - 0.03), LIME)))
        o, i = half + 0.06, half - 0.3
        mitred = [(-o, o), (o, o), (i, i), (-i, i)]
        parts.append(sharp(stack(f"cornice{k}", [(top, mitred), (top + 0.12, mitred)], LIME)))
        if high:
            parts.append(arch_band(f"hood{k}", -a, a, spring, 0.09, half - 0.05, half + 0.015, LIME, k=0.75, n=6))
        for p in parts:
            add(turn(p, 90 * k))
    # The vault's underside and the tiled pyramid over it.
    add(sharp(stack("vault", [(top - 0.06, square(2 * half - 2 * pier + 0.1)), (top + 0.1, square(2 * half - 2 * pier + 0.1))], LIME)))
    eave, apex, r = top + 0.1, top + 1.15, half + 0.22
    add(sharp(stack("roof", [(eave, square(2 * r)), (eave + 0.05, square(2 * r)), (apex, square(0.12))], TILE)))
    if high:
        # Rows of hollow tiles down each side, over the hips as well.
        rows = 13
        for k in range(4):
            for i in range(rows):
                x = -r + (i + 0.5) * 2 * r / rows
                f = 1 - abs(x) / r
                if f < 0.06:
                    continue
                yt = eave + 0.05 + (apex - eave - 0.05) * f
                zt = r - (r - 0.06) * f
                add(turn(ridge_tile(f"tiles{k}{i}", (x, eave + 0.05, r + 0.02), (x, yt, zt), 0.055), 90 * k))
            add(turn(ridge_tile(f"hip{k}", (r, eave + 0.06, r), (0.05, apex + 0.02, 0.05), 0.07), 90 * k))
    add(stack("finial", [(apex - 0.06, octagon(0.3)), (apex + 0.06, octagon(0.3)), (apex + 0.16, octagon(0.12))], LIME))
    latin_cross(apex + 0.14, 0.45, 0.32, 0.08, LIME, objects, False)
    # The cross itself under the vault.
    shaft_and_head(y0, (0.66, 0.34), 1.45, 0.24, 0.17, 0.72, high, objects, LIME)
    if high:
        crucified(0.0, y0 + 0.34 + 1.45 + 0.18 + 0.36, 0.09, 0.72, LIME, objects)
    return apex + 0.59


def ridge_tile(name, a, b, radius):
    """A run of hollow tiles from `a` up to `b`, as half a six-sided bar."""
    from kit import log
    return sharp(log(name, a, b, radius, TILE, 6))


def build(level="high"):
    high = level == "high"
    objects = []
    {"cross": build_cross, "shrine": build_shrine, "cross-canopied": build_canopied}[KIND](high, objects)
    finish(objects, max_edge=0.45 if high else 1.4, bevel_width=0.01 if high else 0.0)
    model_id = f"wayside-{KIND}"
    meta = {"id": model_id, "family": f"medieval.{model_id}", "seed": SEED, "level": level,
            "source": "assets-src/models/waysides.py"}
    return objects, [], meta
