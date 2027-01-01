"""The privies of a Japanese town and village: the closet in the corner of a yard (kawaya, setchin), the row of stalls a
long house's tenants share (sokoka), and a temple's (tosu).

Sources: the stone-lined pits in the corners of the plots of Ichijodani, one with a closet's hood board in it; what is
written of Edo's shared privies (roofs of boards, doors that hide the lower half alone); and the tosu of Tofukuji, a
gabled, tiled hall whose one entrance is in its gable end. Above the ground little is known of the first: their walls,
roofs and sizes are interpretive, and the tosu here are far smaller than that one of 27 by 10 m.
"""

import math

import houses as h
from carpentry import BEAM, DEEP, EARTH, PLANK, POST, SILVERED, STONE, STRAW, THATCHED, WALL_BOARDS, Build, scaled
from halls import RIDGE_TILE, TILED
from model import ISHIGAKI, KAWARA, SHIKKUI, THATCH, TIMBER

FLOOR = 0.3
RISE = math.tan(math.radians(20))


def closet(lod, width, depth, stalls=1, seed=1, earth=False, half_doors=False, thatch=False, urinal=False, fence=False):
    """Stalls side by side over a pit, each with its door; `urinal`: the last one stands open, a tub in it."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 1.95
    t, peak = (0.1 if earth else 0.05), head + RISE * hz
    material = EARTH if earth else WALL_BOARDS
    tint = (1.08, 1.05, 1.0) if earth else (0.82, 0.8, 0.78)
    part.loose(ISHIGAKI).box(-hx - 0.06, hx + 0.06, -0.7, 0.1, -hz - 0.06, hz + 0.06, STONE)
    wall, wood = part.loose(material), part.loose(TIMBER)
    wall.box(-hx, hx, 0.1, head, -hz, -hz + t, tint)
    for a, b in ((-hx, -hx + t), (hx - t, hx)):
        wall.box(a, b, 0.1, head, -hz + t, hz - 0.03, tint)
        wall.hull([(a, head, -hz), (a, head, hz - 0.03), (a, peak - 0.03, 0)], [(b, head, -hz), (b, head, hz - 0.03), (b, peak - 0.03, 0)], tint)
    front, rear, right, left = part.faces(None, -hx, hx, -hz, hz)
    spots = [-hx + 2 * hx * k / stalls for k in range(stalls + 1)]
    wood.box(-hx + t, hx - t, 0.1, FLOOR, -hz + t, hz - 0.05, scaled(PLANK, 0.75))
    top = 1.2 if half_doors else 1.78
    for k, (a, b) in enumerate(zip(spots, spots[1:])):
        a, b = a + 0.05, b - 0.05
        if k:
            part.loose(WALL_BOARDS).box(spots[k] - 0.02, spots[k] + 0.02, FLOOR, head, -hz + t, hz - 0.05, tint)
        if urinal and k == stalls - 1:
            part.tub((a + b) / 2, FLOOR, 0.1, 0.19, 0.5, filled=DEEP)
            continue
        if lod == 0:
            # The slot in the floor, and the hood before it.
            m = (a + b) / 2
            wood.box(m - 0.09, m + 0.09, FLOOR, FLOOR + 0.008, -0.34, 0.16, DEEP)
            wood.box(m - 0.13, m + 0.13, FLOOR, FLOOR + 0.24, -0.38, -0.345, part.tone(PLANK))
        if thatch and lod < 2:
            # A mat of straw hangs for a door.
            part.sheet_on(front, [[(a, 1.82, 0.03), (b, 1.82, 0.03)], [(a, 1.1, 0.06), (b, 1.1, 0.06)], [(a + 0.02, 0.36, 0.09), (b - 0.02, 0.36, 0.09)]], STRAW, THATCH)
        else:
            part.leaf(front, a + 0.02, b - 0.02, FLOOR + 0.04, top, out=0.0, battens=3)
    part.posts(front, [min(max(s, -hx + 0.05), hx - 0.05) for s in spots], 0.0, head, 0.09, 0.05)
    part.rail(front, -hx, hx, FLOOR - 0.02, 0.1, 0.05)
    part.rail(front, -hx, hx, head - 0.05, 0.11, 0.05)
    for face, half in ((rear, hx), (right, hz), (left, hz)):
        part.posts(face, (-half + 0.05, half - 0.05), 0.0, head, 0.09, 0.035)
        for y in (0.95, head - 0.05) if lod == 0 else (head - 0.05,):
            part.rail(face, -half, half, y, 0.08, 0.03)
    if lod < 2:
        # Where the pit is emptied, its board propped against the wall; and the step before the doors.
        for a, b in zip(spots, spots[1:]):
            m = (a + b) / 2
            rear.box(TIMBER, m - 0.2, m + 0.2, 0.04, 0.34, -0.02, 0.012, DEEP)
            rear.box(WALL_BOARDS, m - 0.16, m + 0.24, 0.0, 0.3, 0.03, 0.06, part.tone(PLANK))
            part.stone(m, -0.06, hz + 0.26, 0.19, squash=0.5)
    if lod == 0:
        part.slats(right, -hz * 0.4, hz * 0.4, 1.45, 1.72, pitch=0.1, width=0.03, rails=())
    if thatch:
        part.two_sided(-hx - 0.25, hx + 0.25, -hz - 0.35, hz + 0.45, head - 0.02, head + 0.95, {**THATCHED, "thickness": 0.2})
        part.loose(THATCH).hull([(-hx - 0.26, head + 0.84, z) for z in (-0.16, 0.26)] + [(-hx - 0.26, head + 1.05, 0.05)],
                                [(hx + 0.26, head + 0.84, z) for z in (-0.16, 0.26)] + [(hx + 0.26, head + 1.05, 0.05)], (0.8, 0.76, 0.7))
        for s in (-1, 1):
            a, b = sorted((s * (hx - t), s * hx))
            wall.hull([(a, head, -hz), (a, head, hz), (a, head + 0.72, 0.05)], [(b, head, -hz), (b, head, hz), (b, head + 0.72, 0.05)], tint)
    else:
        part.board_roof(-hx - 0.2, hx + 0.2, -hz - 0.25, hz + 0.4, head + 0.02 - RISE * 0.1, peak + 0.1)
    if fence and lod < 2:
        # A wing of brushwood hides the doors from the yard.
        x = hx + 0.22
        part.loose(THATCH).box(x - 0.035, x + 0.035, 0.05, 1.5, hz - 0.15, hz + 0.95, (0.62, 0.52, 0.4))
        for z in (hz - 0.15, hz + 0.95):
            wood.box(x - 0.04, x + 0.04, -0.3, 1.62, z - 0.04, z + 0.04, part.tone(POST), upright=True)
        for y in (0.45, 1.0, 1.42):
            wood.box(x - 0.055, x + 0.055, y, y + 0.05, hz - 0.15, hz + 0.95, part.tone(SILVERED))
    return part


def tosu(lod, width, depth, bays, seed=1):
    """A temple's: white walls between posts, high lattices down its sides, one door in its front gable, under tiles."""
    part = Build(lod, seed)
    hx, hz, head = width / 2, depth / 2, 2.75
    slope, out = 0.55, 0.75
    peak = head + slope * hx
    part.loose(ISHIGAKI).box(-hx - 0.3, hx + 0.3, -0.8, 0.16, -hz - 0.3, hz + 0.3, STONE)
    solid = part.solid(SHIKKUI)
    profile = [(-hx, 0.1), (hx, 0.1), (hx, head), (0, peak), (-hx, head)]
    solid.hull([(x, y, -hz) for x, y in profile], [(x, y, hz) for x, y in profile], (0.93, 0.91, 0.85))
    front, rear, right, left = part.faces(solid, -hx, hx, -hz, hz)
    part.opening(front, -0.62, 0.62, 0.2, 2.05, 0.9)
    part.leaf(front, -1.22, -0.58, 0.2, 2.05, out=0.05)
    for face in (front, rear):
        part.posts(face, (-hx + 0.08, -0.7, 0.7, hx - 0.08), 0.1, head, 0.15, 0.05)
        h.gable_timbers(part, face, hx, head, peak)
    for face in (right, left):
        spots = [-hz + 0.08] + [-hz + 2 * hz * k / bays for k in range(1, bays)] + [hz - 0.08]
        for a, b in zip(spots, spots[1:]):
            if lod < 2:
                part.boards(face, a + 0.07, b - 0.07, 0.16, 0.95, battens=False)
            part.slats(face, a + 0.2, b - 0.2, 1.6, 2.2, pitch=0.12, rails=())
        part.posts(face, spots, 0.1, head, 0.15, 0.05)
    for face, half in ((front, hx), (rear, hx), (right, hz), (left, hz)):
        for y in (1.02, 2.32):
            if face is front and y < 2:
                part.rail(face, -half, -0.7, y)
                part.rail(face, 0.7, half, y)
            else:
                part.rail(face, -half, half, y)
        part.rail(face, -half, half, head - 0.08, 0.16, 0.07)
    part.rafters(-hz - 0.4, hz + 0.4, hx, hx + out - 0.08, head + 0.02, head - slope * out + 0.06, axis="z")
    part.rafters(-hz - 0.4, hz + 0.4, -hx, -hx - out + 0.08, head + 0.02, head - slope * out + 0.06, axis="z")
    part.two_sided(-hz - 0.6, hz + 0.6, -hx - out, hx + out, head - slope * out + 0.2, peak + 0.25, {**TILED, "thickness": 0.14, "sag": 0.05}, axis="z")
    h._ridge_box(part, hz + 0.55, peak + 0.25, KAWARA, axis="z", height=0.08, width=0.13, color=RIDGE_TILE, ends=(0.24, 0.24, 0.26))
    if lod < 2:
        part.loose(ISHIGAKI).box(-0.7, 0.7, -0.2, 0.1, hz + 0.3, hz + 0.75, STONE)
        part.tub(hx - 0.5, 0.16, hz + 0.02 + 0.3, 0.22, 0.4, filled=(0.1, 0.14, 0.15))
        part.loose(TIMBER).box(-hx - 0.02, hx + 0.02, head - 0.2, head - 0.06, hz, hz + 0.09, part.tone(BEAM))
    return part
