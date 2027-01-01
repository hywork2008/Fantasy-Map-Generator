"""The pagodas of the great temples of a Japanese town about 1500: five storeys on a stone podium, three on a veranda.

Sources: the pagodas then standing in or by towns. Five storeys: Hokanji in Kyoto (1440, 6.4 m square, tiled), Kofukuji
in Nara (1426, 50.8 m), Kojakuji in Yamaguchi (1442, 31.2 m; now Rurikoji) and Myooin by Kusado (1348, 29.1 m). Three:
Saikokuji (1429, 22.3 m) and Kojoji (1432, 19 m) at Onomichi, and Jorakuji (1400, 4.56 m square, 22.8 m, tiled). The
uppermost storey is some 0.7 of the lowest in width, and the finial a third of the whole height. Every storey has three
bays a side, a door in the middle and barred windows beside it. The brackets and the rest are interpretive.
"""

import math

from carpentry import BEAM, DEEP, PLANK, POST, STONE, WALL_BOARDS, Build, scaled
from halls import RIDGE_TILE, TILED, _veranda, panelled
from model import ISHIGAKI, KAWARA, SHIKKUI, TIMBER

PLASTER = (0.95, 0.93, 0.87)
BRONZE = (0.17, 0.215, 0.19)
# Green earth on the bars of the windows, weathered.
BARS = (0.27, 0.34, 0.25)
TILES = {**TILED, "thickness": 0.24, "sag": 0.11}

# `side`: the lowest storey's walls; `top_side`: the uppermost's, as a share of it; `eave`: the lowest eaves' height;
# `rise`: from one eaves to the next, shrinking by `less`; `out`: the eaves' reach; `finial`: its height over the roof.
FIVE = {"storeys": 5, "side": 5.4, "top_side": 0.69, "base": 0.95, "eave": 5.0, "rise": 3.95, "less": 0.1, "out": 2.75, "finial": 10.6, "podium": True}
THREE = {"storeys": 3, "side": 4.5, "top_side": 0.76, "base": 0.9, "eave": 4.35, "rise": 3.5, "less": 0.1, "out": 2.3, "finial": 7.1, "podium": False}


def _brackets(part, face, half, spots, y, out):
    """Three steps of bracket arms on the posts' heads, each longer and higher than the last."""
    for s in spots:
        reach = 0.3 if abs(s) > half - 0.3 else 0.42
        face.box(TIMBER, s - 0.15, s + 0.15, y, y + 0.16, -0.05, 0.2, part.tone(BEAM))
        for k in range(3):
            h, d = y + 0.14 + 0.2 * k, out * (k + 1) / 3
            face.box(TIMBER, s - 0.07, s + 0.07, h, h + 0.15, 0.0, d + 0.1, part.tone(BEAM))
            if k == 0:
                continue
            face.box(TIMBER, s - reach, s + reach, h + 0.1, h + 0.22, d - 0.07, d + 0.07, part.tone(BEAM))


def _windows(part, face, a, b, y0, y1):
    """Upright bars in a frame (renji-mado)."""
    part.slats(face, a, b, y0, y1, pitch=0.12, width=0.055, color=BARS, back=DEEP, rails=())


def _balustrade(part, half, y):
    """Three rails round an upper storey, crossing at the corners."""
    wood = part.loose(TIMBER)
    for s in (-1, 1):
        for h, t in ((0.0, 0.1), (0.24, 0.06), (0.5, 0.085)) if part.lod == 0 else ((0.0, 0.1), (0.48, 0.1)):
            c, e = s * half, half + (0.22 if h else 0.1)
            wood.box(-e, e, y + h, y + h + t, c - t / 2, c + t / 2, part.tone(POST))
            wood.box(c - t / 2, c + t / 2, y + h, y + h + t, -e, e, part.tone(POST))
        if part.lod == 0:
            for q in (-0.98, -0.33, 0.33, 0.98):
                wood.box(q * half - 0.04, q * half + 0.04, y, y + 0.5, s * half - 0.04, s * half + 0.04, part.tone(POST), upright=True)
                wood.box(s * half - 0.04, s * half + 0.04, y, y + 0.5, q * half - 0.04, q * half + 0.04, part.tone(POST), upright=True)


def _storey(part, half, foot, head, eave, out, ground, sill):
    """The walls of one storey: four posts a side, a door between two barred windows, brackets to the eaves."""
    solid = part.solid(SHIKKUI)
    solid.box(-half, half, foot, eave + 0.3, -half, half, PLASTER)
    spots = (-half + 0.1, -half * 0.36, half * 0.36, half - 0.1)
    for face in part.faces(solid, -half, half, -half, half):
        lintel = head - 0.34
        if part.lod == 2:
            # The windows and the door between them, as one dark band from afar.
            face.box(TIMBER, -half + 0.05, half - 0.05, sill + (0.75 if ground else 0.0), lintel, -0.03, 0.03, scaled(PLANK, 0.42))
            face.box(TIMBER, spots[1], spots[2], sill, lintel, 0.0, 0.05, scaled(PLANK, 0.8))
            face.box(TIMBER, -half, half, head - 0.3, head, -0.03, 0.06, BEAM)
            continue
        (panelled if ground else _plain_door)(part, face, spots[1] + 0.12, spots[2] - 0.12, sill, lintel)
        for a, b in (spots[:2], spots[2:]):
            _windows(part, face, a + 0.16, b - 0.16, sill + (0.75 if ground else 0.12), lintel - (0.12 if ground else 0.04))
        part.posts(face, spots, foot, head, 0.24 if ground else 0.2, 0.09)
        for y, t in ((sill - 0.04, 0.15), (lintel + 0.05, 0.14), (head - 0.08, 0.2)):
            part.rail(face, -half - 0.05, half + 0.05, y, t, 0.11)
        if ground:
            part.rail(face, -half - 0.05, half + 0.05, sill + 0.66, 0.12, 0.1)
        if part.lod == 0:
            _brackets(part, face, half, spots, head, out)
    # The purlin the brackets carry, under the rafters.
    if part.lod < 2:
        wood, r, y = part.loose(TIMBER), half + out, head + 0.72
        for s in (-1, 1):
            wood.box(-r - 0.3, r + 0.3, y, y + 0.17, s * r - 0.08, s * r + 0.08, part.tone(BEAM))
            wood.box(s * r - 0.08, s * r + 0.08, y, y + 0.17, -r - 0.3, r + 0.3, part.tone(BEAM))
    if part.lod:
        # The brackets' mass, from the wall out to the purlin.
        r = half + out - 0.1
        part.loose(TIMBER).hull([(a * (half - 0.05), head - 0.05, b * (half - 0.05)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))],
                                [(a * r, head + 0.74, b * r) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], scaled(BEAM, 0.72))


def _plain_door(part, face, a, b, y0, y1):
    face.box(WALL_BOARDS, a, b, y0, y1, -0.03, 0.025, scaled(part.tone(PLANK), 1.1))
    if part.lod == 0:
        m = (a + b) / 2
        face.box(TIMBER, m - 0.03, m + 0.03, y0, y1, 0.0, 0.045, part.tone(BEAM), upright=True)


def _hoop(part, y, radius, thick, n):
    """A ring of the finial, open round its mast."""
    bronze, inner = part.loose(SHIKKUI), radius * 0.62
    at = lambda r, h, k: (r * math.cos(2 * math.pi * k / n), h, r * math.sin(2 * math.pi * k / n))  # noqa: E731
    for k in range(n):
        a = 2 * math.pi * (k + 0.5) / n
        middle = ((radius + inner) / 2 * math.cos(a), y + thick / 2, (radius + inner) / 2 * math.sin(a))
        for (r0, h0), (r1, h1) in (((radius, y), (radius, y + thick)), ((radius, y + thick), (inner, y + thick)),
                                   ((inner, y + thick), (inner, y)), ((inner, y), (radius, y))):
            bronze.face([at(r0, h0, k), at(r0, h0, k + 1), at(r1, h1, k + 1), at(r1, h1, k)], BRONZE, centre=middle)
    for s in (0, math.pi / 2):
        c, t = math.cos(s) * inner, math.sin(s) * inner
        bronze.beam((-c, y + thick / 2, -t), (c, y + thick / 2, t), 0.05, color=BRONZE, side=(0, 1, 0))


def _sorin(part, top, height):
    """The finial: dew basin, inverted bowl, lotus, nine rings, water flame, dragon wheel and jewel."""
    bronze, k, n = part.loose(SHIKKUI), height / 10.6, (10, 6, 4)[part.lod]
    w = 0.6 * k ** 0.5
    bronze.box(-w, w, top - 0.45, top + 0.42 * k, -w, w, BRONZE)
    if part.lod == 2:
        bronze.tube(0, 0, [(top + 0.4 * k, 0.36 * k), (top + 7.2 * k, 0.24 * k)], n, BRONZE)
        bronze.tube(0, 0, [(top + 7.2 * k, 0.1), (top + 8.2 * k, 0.34 * k), (top + height, 0.03)], n, BRONZE)
        return
    bronze.tube(0, 0, [(top + 0.4 * k, 0.52 * k), (top + 0.7 * k, 0.48 * k), (top + 0.95 * k, 0.24 * k), (top + 1.05 * k, 0.2 * k),
                       (top + 1.35 * k, 0.5 * k), (top + 1.42 * k, 0.1 * k)], n, BRONZE)
    bronze.tube(0, 0, [(top + 1.3 * k, 0.085), (top + height - 0.6 * k, 0.055)], 6, BRONZE)
    for i in range(9):
        y, r = top + (1.95 + 0.6 * i) * k, (0.62 - 0.026 * i) * k
        if part.lod == 0:
            _hoop(part, y, r, 0.13 * k, n)
        else:
            bronze.tube(0, 0, [(y, r * 0.96), (y + 0.16 * k, r * 0.96)], n, BRONZE)
    # The water flame: four pierced leaves about the mast.
    y = top + 7.35 * k
    for a in range(4):
        c, s = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2)
        for leaf in ([(0.06, 0.0), (0.42, 0.28), (0.5, 0.72), (0.3, 0.6), (0.06, 0.34)], [(0.06, 0.5), (0.3, 0.78), (0.34, 1.35), (0.16, 1.1), (0.06, 0.95)]):
            bronze.hull([(c * u * k - s * 0.018, y + v * k, s * u * k + c * 0.018) for u, v in leaf],
                        [(c * u * k + s * 0.018, y + v * k, s * u * k - c * 0.018) for u, v in leaf], BRONZE)
    for h, r in ((9.15, 0.17), (9.75, 0.19)):
        bronze.tube(0, 0, [(top + (h - 0.16) * k, 0.05), (top + h * k, r * k), (top + (h + 0.2) * k, r * k * 0.8), (top + min(h + 0.5, 10.6) * k, 0.02)], n, BRONZE)


def pagoda(lod, spec, seed=61):
    """A pagoda of three or five storeys; its plan is its podium's or its veranda's."""
    part = Build(lod, seed)
    count, base, out = spec["storeys"], spec["base"], spec["out"]
    half, plan = spec["side"] / 2, spec["side"] / 2 + (1.35 if spec["podium"] else 1.05)
    stone = part.loose(ISHIGAKI)
    if spec["podium"]:
        stone.box(-plan, plan, -0.8, base - 0.14, -plan, plan, STONE)
        stone.box(-plan - 0.08, plan + 0.08, base - 0.16, base, -plan - 0.08, plan + 0.08, scaled(STONE, 1.12))
        if lod < 2:
            for k in range(4):
                stone.box(-1.05, 1.05, -0.4, base * (1 - (k + 1) / 5), plan + 0.3 * k, plan + 0.3 * (k + 1), scaled(STONE, 1.05))
    else:
        stone.box(-plan - 0.25, plan + 0.25, -0.8, 0.2, -plan - 0.25, plan + 0.25, STONE)
        if lod < 2:
            _veranda(part, plan * 2, plan * 2, half, half, base)
        else:
            part.loose(TIMBER).box(-plan, plan, base - 0.12, base, -plan, plan, PLANK)
    eave, below = spec["eave"], None
    for i in range(count):
        t = i / (count - 1)
        own, reach = half * (1 - (1 - spec["top_side"]) * t), out * (1 - 0.13 * t)
        wide = own + reach
        last = i == count - 1
        # The eaves' tiles hang below the purlin: the heads of the posts stand that much lower.
        head = eave - 0.86
        foot, sill = (0.1, base + 0.06) if below is None else (below - 0.5, below + 0.34)
        _storey(part, own, foot, head, eave, reach * 0.4, below is None, sill)
        if below is not None and lod < 2:
            # The upper storey's floor and its balustrade, on a low frame over the roof beneath.
            r = own + 0.5
            part.loose(TIMBER).box(-r, r, below - 0.02, below + 0.2, -r, r, part.tone(BEAM))
            _balustrade(part, r - 0.06, below + 0.2)
        slope = 0.62 if last else 0.5
        peak = eave + wide * slope
        part.hipped(own, own, eave, peak, reach, TILES, 1.0, 0.3, lift=0.34)
        part.hips(own, own, eave, peak, reach, TILES, 1.0, 0.3, lift=0.34, size=0.2, material=KAWARA, color=RIDGE_TILE)
        if lod == 0:
            for axis in ("x", "z"):
                for s in (-1, 1):
                    part.rafters(-wide + 0.3, wide - 0.3, s * own, s * (wide - 0.14), eave + 0.16, eave - 0.24, axis=axis, pitch=0.42, size=0.085)
        elif lod == 2:
            # What is seen of the eaves from below.
            corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
            part.loose(TIMBER).hull([(a * own, eave - 0.1, b * own) for a, b in corners], [(a * (wide - 0.2), eave - 0.06, b * (wide - 0.2)) for a, b in corners], scaled(BEAM, 0.8))
        if last:
            _sorin(part, peak, spec["finial"])
            break
        # The next storey's floor stands where this roof meets its walls.
        above = half * (1 - (1 - spec["top_side"]) * (i + 1) / (count - 1)) + 0.5
        run = 1 - above / wide
        below = eave + (peak - eave) * (run - TILES["sag"] * math.sin(math.pi * run)) + 0.12
        eave += spec["rise"] - spec["less"] * i
    return part
