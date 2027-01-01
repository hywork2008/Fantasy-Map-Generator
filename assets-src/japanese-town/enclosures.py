"""The long walls of a capital's blocks: the roofed earthen walls (tsuiji) round its mansions, the plain walls and board
fences between its townspeople's plots, and the gates in them.

A wall is laid end to end along x in runs, its street side +z; a corner joins a run from -x to one from -z, its roof
mitred. Sources: the Engishiki's tsuiji of a base of 6 shaku (1.8 m) and a height of 13 shaku (3.9 m), of which these are
the smaller kind, and the surviving walls of Kyoto's temples and palace: a stone footing, posts let into the earth, the
white lines of high rank. The other sizes are interpretive.
"""

import math

import houses as h
from carpentry import BARK, BEAM, EARTH, PLANK, POST, ROOF_BOARDS, SILVERED, STONE, WALL_BOARDS, Build, scaled
from halls import RIDGE_TILE, TILED
from model import IRON, ISHIGAKI, KAWARA, SHIKKUI, THATCH, TIMBER, WHITE

RUN = 6.0
ARM = 1.5
LIME = (0.95, 0.93, 0.86)

# Half widths and heights, metres: the footing, the earth at its foot and under the eaves, and the roof.
TSUIJI = {
    "earth": {"foot": 0.66, "foot_top": 0.34, "low": 0.56, "high": 0.4, "eave": 2.5, "out": 0.82, "ridge": 2.98, "body": EARTH, "tint": (1.1, 1.05, 0.98),
              "roof": ROOF_BOARDS, "roof_tint": (0.86, 0.84, 0.8), "lines": 0},
    "white": {"foot": 0.7, "foot_top": 0.42, "low": 0.58, "high": 0.42, "eave": 2.7, "out": 0.9, "ridge": 3.24, "body": SHIKKUI, "tint": LIME,
              "roof": KAWARA, "roof_tint": WHITE, "lines": 0},
    "lined": {"foot": 0.78, "foot_top": 0.5, "low": 0.66, "high": 0.48, "eave": 2.95, "out": 1.0, "ridge": 3.56, "body": EARTH, "tint": (1.38, 1.14, 0.78),
              "roof": KAWARA, "roof_tint": WHITE, "lines": 5},
}


def _mitred(part, corner, material, profile, color):
    """A convex profile of (out from the wall's middle, height) along the wall: a run, or the two arms of a corner."""
    pieces = part.loose(material)
    if not corner:
        pieces.hull([(-RUN / 2, y, d) for d, y in profile], [(RUN / 2, y, d) for d, y in profile], color)
        return
    pieces.hull([(-ARM, y, d) for d, y in profile], [(d, y, d) for d, y in profile], color)
    pieces.hull([(d, y, -ARM) for d, y in profile], [(d, y, d) for d, y in profile], color)


def _roof(part, corner, spec):
    """Both slopes, their courses running down from the ridge, over closed eaves."""
    eave, ridge, out, thick = spec["eave"], spec["ridge"], spec["out"], 0.11
    _mitred(part, corner, TIMBER if part.lod < 2 else spec["roof"], [(-out + 0.05, eave - thick), (out - 0.05, eave - thick), (0.0, ridge - thick)], scaled(BEAM, 0.75))
    slope = math.hypot(out, ridge - eave)
    steps = (4, 1, 1)[part.lod]
    for side in (-1, 1):
        for turned in ((False, True) if corner else (False,)):
            rows, uvs = [], []
            for d in (side * out, 0.0):
                first, last = (-ARM, d) if corner else (-RUN / 2, RUN / 2)
                spots = [first + (last - first) * k / steps for k in range(steps + 1)]
                y = eave if d else ridge
                rows.append([(d, y, s) if turned else (s, y, d) for s in spots])
                uvs.append([(s, 0.0 if d else slope) for s in spots])
            part.loose(spec["roof"]).sheet(rows, uvs, spec["roof_tint"])
        if part.lod < 2:
            edge = sorted((side * out, side * (out - 0.06)))
            _mitred(part, corner, spec["roof"], [(edge[0], eave - thick), (edge[1], eave - thick), (edge[1], eave + 0.015), (edge[0], eave + 0.015)], scaled(spec["roof_tint"], 0.75))
    if part.lod < 2:
        tiled = spec["roof"] == KAWARA
        _mitred(part, corner, KAWARA if tiled else TIMBER, [(-0.1, ridge - 0.05), (0.1, ridge - 0.05), (0.08, ridge + 0.17), (-0.08, ridge + 0.17)], RIDGE_TILE if tiled else SILVERED)
        if tiled and part.lod == 0:
            _mitred(part, corner, KAWARA, [(-0.13, ridge + 0.17), (0.13, ridge + 0.17), (0.0, ridge + 0.27)], scaled(RIDGE_TILE, 0.85))


def _sides(corner):
    """Where posts stand: (place of a point `s` along the wall and `d` out of it, the places along it)."""
    if not corner:
        return [(lambda s, d: (s, d), [-2.0, 0.0, 2.0])]
    return [(lambda s, d: (s, d), [-ARM + 0.5]), (lambda s, d: (d, s), [-ARM + 0.5])]


def tsuiji(lod, style, corner=False, seed=61):
    """A run of roofed earthen wall, or a corner of one."""
    spec, part = TSUIJI[style], Build(lod, seed)
    foot, top = spec["foot"], spec["foot_top"]
    low, high, eave = spec["low"], spec["high"], spec["eave"] - 0.06
    _mitred(part, corner, ISHIGAKI, [(-foot - 0.06, -1.3), (foot + 0.06, -1.3), (foot, top), (-foot, top)], STONE)
    _mitred(part, corner, spec["body"], [(-low, top), (low, top), (high, eave), (-high, eave)], spec["tint"])

    def half(y):
        return low + (high - low) * (y - top) / (eave - top)
    for k in range(spec["lines"] if lod < 2 else 0):
        y = top + (eave - top) * (k + 0.75) / (spec["lines"] + 0.45)
        for side in (-1, 1):
            a, b = side * (half(y) - 0.04), side * (half(y) + 0.022)
            _mitred(part, corner, SHIKKUI, [(a, y), (b, y), (b, y + 0.06), (a, y + 0.06)], (1.0, 0.98, 0.93))
    if lod < 2:
        wood = part.loose(TIMBER)
        for place, spots in _sides(corner):
            for s in spots:
                for side in (-1, 1):
                    (x0, z0), (x1, z1) = place(s, side * (low + 0.01)), place(s, side * (high + 0.01))
                    along = (0.0, 0.0, 1.0) if place(0, 1) == (0, 1) else (1.0, 0.0, 0.0)
                    wood.beam((x0, top - 0.02, z0), (x1, eave, z1), 0.13, 0.07, part.tone(POST), side=along)
                if lod == 0:
                    # An arm through the wall carries the eaves.
                    (x0, z0), (x1, z1) = place(s, -spec["out"] + 0.12), place(s, spec["out"] - 0.12)
                    wood.beam((x0, eave - 0.03, z0), (x1, eave - 0.03, z1), 0.1, 0.1, part.tone(BEAM), side=(0.0, 1.0, 0.0))
    _roof(part, corner, spec)
    return part


def earth_fence(lod, seed=71):
    """A townsman's plain earthen wall under a coping of boards."""
    part, n = Build(lod, seed), RUN / 2
    part.loose(ISHIGAKI).box(-n, n, -1.0, 0.16, -0.2, 0.2, STONE)
    part.loose(EARTH).box(-n, n, 0.16, 1.72, -0.13, 0.13, (1.1, 1.07, 1.0))
    part.two_sided(-n, n, -0.42, 0.42, 1.7, 1.95, {"material": ROOF_BOARDS, "soffit": TIMBER, "soffit_color": scaled(BEAM, 0.8), "thickness": 0.05, "sag": 0.0,
                                                  "color": (0.85, 0.83, 0.8)})
    if lod < 2:
        wood = part.loose(TIMBER)
        for k in range(4):
            s = -n + RUN * (k + 0.5) / 4
            wood.box(s - 0.06, s + 0.06, 0.1, 1.72, -0.155, 0.155, part.tone(POST), upright=True)
        wood.box(-n, n, 1.93, 2.0, -0.05, 0.05, part.tone(SILVERED))
    return part


def board_fence(lod, seed=73):
    """A fence of upright boards between posts, with a rail at its foot and its head."""
    part, n = Build(lod, seed), RUN / 2
    wood = part.loose(TIMBER)
    if lod == 2:
        wood.box(-n, n, 0.0, 1.75, -0.04, 0.04, scaled(SILVERED, 0.8), upright=True)
        return part
    bays = 4
    for k in range(bays):
        a, b = -n + RUN * k / bays, -n + RUN * (k + 1) / bays
        wood.box(a - 0.06, a + 0.06, -0.8, 1.86, -0.06, 0.06, part.tone(POST), upright=True)
        if lod == 1:
            part.loose(WALL_BOARDS).box(a + 0.06, b - 0.06, 0.1, 1.68, -0.02, 0.02, part.tone(SILVERED, 0.1), upright=True)
        else:
            count = 6
            for j in range(count):
                x0, x1 = a + 0.06 + (b - a - 0.12) * j / count, a + 0.06 + (b - a - 0.12) * (j + 1) / count
                wood.box(x0 + 0.004, x1 - 0.004, 0.1 + part.rng.uniform(0, 0.03), 1.68 + part.rng.uniform(-0.03, 0.02), -0.018, 0.018, part.tone(SILVERED, 0.2), upright=True)
    for y in (0.24, 1.4):
        for z0, z1 in ((0.018, 0.06), (-0.06, -0.018)):
            wood.box(-n, n, y, y + 0.09, z0, z1, part.tone(BEAM))
    wood.hull([(-n, 1.76, -0.11), (-n, 1.76, 0.11), (-n, 1.84, 0.0)], [(n, 1.76, -0.11), (n, 1.76, 0.11), (n, 1.84, 0.0)], part.tone(SILVERED))
    return part


def brush_fence(lod, length=RUN, seed=77):
    """A farm's fence of brushwood (shibagaki): bundles of twigs stood on end, tied between rails of split bamboo. Its form
    is interpretive."""
    part, n, top = Build(lod, seed), length / 2, 1.45
    brush, wood = part.loose(THATCH), part.loose(TIMBER)
    bundles = max(2, round(length / (0.3 if lod == 0 else 1.0)))
    tint = (0.62, 0.53, 0.42)
    if lod == 2:
        brush.box(-n, n, -0.1, top, -0.06, 0.06, tint, upright=True)
        return part
    for k in range(bundles):
        a, b = -n + length * k / bundles, -n + length * (k + 1) / bundles
        # The ends meet the next run's at the same height.
        edge = k in (0, bundles - 1)
        rise = 0.0 if edge else part.rng.uniform(-0.1, 0.09)
        lean = 0.0 if edge else part.rng.uniform(-0.02, 0.02)
        brush.box(a - 0.01, b + 0.01, -0.15, top + rise, -0.075 + lean, 0.075 + lean, part.tone(tint, 0.16), upright=True)
        if lod == 0:
            for _ in range(3):
                x, h = part.rng.uniform(a, b), part.rng.uniform(0.05, 0.16)
                z = part.rng.uniform(-0.05, 0.05)
                wood.beam((x, top + rise - 0.3, z), (x + part.rng.uniform(-0.05, 0.05), top + rise + h, z), 0.016, color=part.tone(POST))
    posts = max(1, round(length / 1.8))
    for k in range(posts):
        x = -n + length * (k + 0.5) / posts
        wood.box(x - 0.05, x + 0.05, -0.5, top + 0.06, -0.05, 0.05, part.tone(POST), upright=True)
    for y in (0.35, 0.8, 1.2):
        for z in (-0.1, 0.1):
            wood.box(-n, n, y, y + 0.045, z - 0.02, z + 0.02, part.tone(SILVERED))
    return part


def _leaves(part, half, height, z=0.0):
    """Two leaves standing open inward, studded with iron."""
    for s in (-1, 1):
        x = s * (half - 0.13)
        a, b = sorted((x, x - s * 0.07))
        part.loose(WALL_BOARDS).box(a, b, 0.14, height, z - half + 0.1, z - 0.08, scaled(part.tone(PLANK), 1.3), upright=True)
        if part.lod == 0:
            for y in (0.4, height * 0.5, height - 0.35):
                part.loose(TIMBER).box(a - 0.03, b + 0.03, y, y + 0.1, z - half + 0.1, z - 0.08, part.tone(BEAM))


def physician_gate(lod, seed=81):
    """The gate of a great house (yakuimon): two stout posts before two lesser ones, under one tiled roof."""
    part, half = Build(lod, seed), 1.9
    wood = part.loose(TIMBER)
    part.loose(ISHIGAKI).box(-half - 0.55, half + 0.55, -1.0, 0.08, -1.7, 1.3, STONE)
    for s in (-1, 1):
        wood.box(s * half - 0.19, s * half + 0.19, 0.05, 3.25, 0.0, 0.34, part.tone(POST), upright=True)
        # The wall runs in against the post.
        a, b = sorted((s * (half + 0.15), s * (half + 0.85)))
        part.loose(SHIKKUI).box(a, b, 0.3, 2.9, 0.06, 0.28, LIME)
        if lod < 2:
            wood.box(s * half - 0.12, s * half + 0.12, 0.05, 3.05, -1.45, -1.21, part.tone(POST), upright=True)
            for y in (0.7, 2.75):
                wood.box(s * half - 0.06, s * half + 0.06, y, y + 0.16, -1.4, 0.2, part.tone(BEAM))
            wood.box(s * half - 0.1, s * half + 0.1, 3.2, 3.42, -1.75, 1.35, part.tone(BEAM))
    wood.box(-half - 0.7, half + 0.7, 2.85, 3.22, 0.03, 0.31, part.tone(BEAM))
    if lod < 2:
        wood.box(-half - 0.6, half + 0.6, 3.42, 3.6, -0.3, -0.12, part.tone(BEAM))
        _leaves(part, half, 2.8)
        if lod == 0:
            for k in range(9):
                x = -half - 0.5 + (2 * half + 1.0) * k / 8
                for a, b in (((x, 3.42, 1.75), (x, 4.42, -0.2)), ((x, 3.42, -2.15), (x, 4.42, -0.2))):
                    wood.beam(a, b, 0.08, color=part.tone(BEAM), side=(1.0, 0.0, 0.0))
    part.two_sided(-half - 1.1, half + 1.1, -2.4, 2.0, 3.52, 4.75, TILED)
    h._ridge_box(part, half + 1.0, 4.72, KAWARA, height=0.34, width=0.16, color=RIDGE_TILE, ends=(0.55, 0.55, 0.58), z=-0.2)
    return part


def ridge_gate(lod, seed=83):
    """A lesser gate (munamon): two posts and a beam under a narrow roof of bark."""
    part, half = Build(lod, seed), 1.3
    wood = part.loose(TIMBER)
    part.loose(ISHIGAKI).box(-half - 0.45, half + 0.45, -1.0, 0.07, -0.55, 0.55, STONE)
    for s in (-1, 1):
        wood.box(s * half - 0.15, s * half + 0.15, 0.04, 3.0, -0.15, 0.15, part.tone(POST), upright=True)
        a, b = sorted((s * (half + 0.12), s * (half + 0.5)))
        part.loose(WALL_BOARDS).box(a, b, 0.1, 2.5, -0.05, 0.05, part.tone(PLANK), upright=True)
        if lod < 2:
            wood.box(s * half - 0.08, s * half + 0.08, 2.72, 2.9, -0.85, 0.85, part.tone(BEAM))
    wood.box(-half - 0.55, half + 0.55, 2.42, 2.7, -0.11, 0.11, part.tone(BEAM))
    if lod < 2:
        for z in (-0.78, 0.78):
            wood.box(-half - 0.6, half + 0.6, 2.88, 3.0, z - 0.06, z + 0.06, part.tone(BEAM))
        _leaves(part, half, 2.4)
    part.two_sided(-half - 0.8, half + 0.8, -1.2, 1.2, 2.94, 3.62,
                   {"material": BARK, "soffit": TIMBER, "soffit_color": scaled(BEAM, 0.8), "thickness": 0.16, "sag": 0.1, "color": (1.25, 1.2, 1.15)})
    h._ridge_box(part, half + 0.7, 3.6, BARK, height=0.2, width=0.13)
    return part


KIDO_HALF = 2.65


def wicket_gate(lod, seed=87):
    """The gate at the end of a town's street (kido): two stout posts tied by a head beam and a rail, with no roof, stayed by
    lesser posts behind, and two barred leaves standing open into the town. After the kugi-nuki gates of the dictionaries
    (two rails through the heads of two posts, the leaves below); the sizes are interpretive."""
    part, half = Build(lod, seed), KIDO_HALF
    wood = part.loose(TIMBER)
    for s in (-1, 1):
        part.loose(ISHIGAKI).box(s * half - 0.34, s * half + 0.34, -0.8, 0.1, -0.34, 0.34, STONE)
        wood.box(s * half - 0.17, s * half + 0.17, 0.06, 3.5, -0.17, 0.17, part.tone(POST), upright=True)
        if lod < 2:
            # A cap of board keeps the rain out of the end grain.
            wood.box(s * half - 0.22, s * half + 0.22, 3.5, 3.56, -0.22, 0.22, part.tone(SILVERED))
            wood.box(s * half - 0.1, s * half + 0.1, -0.6, 2.3, -1.5, -1.3, part.tone(POST), upright=True)
            for y in (0.75, 1.95):
                wood.box(s * half - 0.05, s * half + 0.05, y, y + 0.15, -1.6, 0.26, part.tone(BEAM))
    wood.box(-half - 0.6, half + 0.6, 2.98, 3.24, -0.13, 0.13, part.tone(BEAM))
    wood.box(-half - 0.35, half + 0.35, 2.58, 2.74, -0.07, 0.07, part.tone(BEAM))
    if lod == 2:
        return part
    length, top = 2.4, 2.4
    for s in (-1, 1):
        x = s * (half - 0.25)
        a, b = x - 0.035, x + 0.035
        z0, z1 = -0.2 - length, -0.2
        for z in (z0, z1 - 0.12):
            wood.box(a - 0.02, b + 0.02, 0.16, top, z, z + 0.12, part.tone(BEAM), upright=True)
        for y in (0.2, 0.95, 1.6, top - 0.16):
            wood.box(a, b, y, y + 0.13, z0, z1, part.tone(BEAM))
        # Boards to the knee, bars over them.
        part.loose(WALL_BOARDS).box(a + 0.015, b - 0.015, 0.3, 0.98, z0 + 0.1, z1 - 0.1, scaled(part.tone(PLANK), 1.2), upright=True)
        bars = 11 if lod == 0 else 6
        for k in range(bars):
            z = z0 + 0.12 + (length - 0.24) * (k + 0.5) / bars
            wood.box(a + 0.01, b - 0.01, 1.0, top - 0.1, z - 0.035, z + 0.035, part.tone(SILVERED, 0.12), upright=True)
        if lod == 0:
            for y in (0.5, 2.0):
                wood.box(a - 0.03, b + 0.03, y, y + 0.07, z1 - 0.45, z1 + 0.06, IRON)
    return part
