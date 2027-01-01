"""A hill castle's buildings before about 1600: timber halls and row houses under board roofs held down by battens and
stones, a plank storehouse, an open lookout tower and a plain roofed gate, at the sizes the City Editor lays out.
Same rules as buildings.py: origin on the ground, entrance at +z, two metres of footing.

Sources: the main ward of Takane (Shizuoka), rebuilt from its excavation: a lookout tower (seiro yagura), a hall on
footing stones and timber gates; the hall of Odani (Shiga), whose footing stones stand 1.91 m apart; the board roofs
weighted with stones of the houses rebuilt at Ichijodani. The dig gives the plans; heights and joinery are inferred.
"""

from model import HOLLOW, ISHIGAKI, PLASTER, TIMBER, WORN, Part

BAY = 1.91
POSTS = (0.46, 0.38, 0.31)
PLANKS = (0.56, 0.47, 0.38)
DARK = (0.34, 0.28, 0.23)
SHAKES = (0.52, 0.48, 0.43)
CLAY = (0.78, 0.64, 0.45)
PAPER = (0.95, 0.93, 0.86)
STONE = (0.95, 0.93, 0.9)


def _part(lod):
    part = Part(lod)
    part.ox = part.oz = 0.0
    return part


def _vary(k, much=0.08):
    """A repeatable unevenness from piece to piece."""
    return 1 + much * (((k * 7919) % 17) / 8 - 1)


def _tint(color, k, much=0.08):
    return tuple(c * _vary(k, much) for c in color)


def board_roof(part, hx, hz, eave, ridge, over=0.75, gable=0.6):
    """A two-sided roof of split boards, its ridge along x: courses, battens and the stones that hold them down."""
    lod = part.lod
    wood = part.loose(TIMBER)
    reach = hz + over
    half = hx + gable
    low = eave - (ridge - eave) * over / hz
    courses = (7, 3, 1)[lod]

    def at(t, lift=0.0):
        return low + (ridge - low) * t + lift, reach * (1 - t)

    for sign in (-1, 1):
        for k in range(courses):
            (y0, z0), (y1, z1) = at(k / courses, 0.05 if lod == 0 else 0.0), at((k + 1) / courses + 0.02)
            columns = (round(half * 2 / 1.1), 1, 1)[lod]
            for c in range(columns):
                x0, x1 = -half + 2 * half * c / columns, -half + 2 * half * (c + 1) / columns
                corners = [(x0, z0, y0), (x1, z0, y0), (x1, z1, y1), (x0, z1, y1)]
                wood.hull([(x, y - 0.07, sign * z) for x, z, y in corners], [(x, y, sign * z) for x, z, y in corners],
                          _tint(SHAKES, c * 3 + k * 5 + (sign > 0), 0.12), upright=True)
        if lod < 2:
            for t in (0.12, 0.42, 0.72):
                y, z = at(t, 0.1)
                wood.box(-half, half, y - 0.05, y + 0.03, sign * z - 0.05, sign * z + 0.05, DARK)
                for k in range(round(half * 2 / 1.35) if lod == 0 else 0):
                    x = -half + 0.6 + 1.35 * k + 0.25 * (_vary(k + int(t * 10), 1) - 1)
                    r = 0.13 * _vary(k * 3 + int(t * 20), 0.25)
                    part.loose(ISHIGAKI).tube(x, sign * (z + 0.04), [(y, r * 0.8), (y + r * 0.7, r), (y + r * 1.25, r * 0.45)], 6, STONE)
            # Barge boards at the gables.
            for end in (-1, 1):
                (y0, z0), (y1, z1) = at(0), at(1)
                wood.beam((end * half, y0 - 0.12, sign * z0), (end * half, y1 - 0.1, sign * z1), 0.06, 0.2, DARK, side=(1, 0, 0))
    wood.box(-half - 0.05, half + 0.05, ridge - 0.04, ridge + 0.14, -0.2, 0.2, DARK)
    # The gables closed in clay between their posts.
    for end in (-1, 1):
        ring = [(-hz, eave - 0.05), (hz, eave - 0.05), (0, ridge - 0.1)]
        part.loose(PLASTER).hull([(end * (hx - 0.12), y, z) for z, y in ring], [(end * hx, y, z) for z, y in ring], CLAY)
        if lod < 2:
            wood.box(*sorted((end * hx - 0.02 * end, end * (hx + 0.07))), eave - 0.1, eave + 0.08, -hz, hz, POSTS)
            wood.box(*sorted((end * hx - 0.02 * end, end * (hx + 0.07))), eave, ridge - 0.15, -0.08, 0.08, POSTS)


def framed(part, hx, hz, floor, head, skins):
    """A post-built storey on footing stones: `skins` names each face's bays ('clay', 'plank', 'screen', 'open')."""
    lod = part.lod
    solid = part.solid(PLASTER)
    solid.box(-hx, hx, floor, head, -hz, hz, CLAY)
    faces = part.faces(solid, -hx, hx, -hz, hz)
    for face, half, kinds in zip(faces, (hx, hx, hz, hz), skins):
        bays = len(kinds)
        for k, kind in enumerate(kinds):
            a, b = -half + 2 * half * k / bays, -half + 2 * half * (k + 1) / bays
            if kind == "plank":
                count = (round((b - a) / 0.3), 1, 1)[lod]
                for i in range(count):
                    c, d = a + (b - a) * i / count, a + (b - a) * (i + 1) / count
                    face.box(TIMBER, c + 0.008, d - 0.008, floor, head - 0.1, 0.0, 0.05, _tint(PLANKS, k * 5 + i, 0.12), upright=True)
            elif kind == "screen":
                face.box(TIMBER, a + 0.08, b - 0.08, floor, floor + 0.55, 0.0, 0.05, PLANKS)
                face.box(PLASTER, a + 0.08, b - 0.08, floor + 0.55, floor + 1.85, 0.0, 0.03, PAPER)
                for i in range(1, 4 if lod == 0 else 1):
                    q = a + (b - a) * i / 4
                    face.box(TIMBER, q - 0.015, q + 0.015, floor + 0.55, floor + 1.85, 0.02, 0.045, POSTS)
            elif kind == "door":
                face.box(TIMBER, a + 0.15, b - 0.15, floor, floor + 1.95, 0.0, 0.07, DARK, upright=True)
            elif kind == "lattice":
                face.box(TIMBER, a + 0.3, b - 0.3, floor + 0.95, floor + 1.7, 0.0, 0.03, HOLLOW)
                for i in range(6 if lod == 0 else 0):
                    q = a + 0.35 + (b - a - 0.7) * i / 5
                    face.box(TIMBER, q - 0.025, q + 0.025, floor + 0.9, floor + 1.75, 0.02, 0.07, POSTS)
        if lod < 2:
            for k in range(bays + 1):
                s = -half + 2 * half * k / bays
                face.box(TIMBER, s - 0.085, s + 0.085, 0.1, head, -0.02, 0.09, _tint(POSTS, k))
            for y in (floor - 0.06, floor + 1.95, head - 0.16):
                face.box(TIMBER, -half, half, y, y + 0.14, -0.02, 0.07, POSTS)
    stones = part.loose(ISHIGAKI)
    stones.box(-hx - 0.1, hx + 0.1, -2.0, -0.02, -hz - 0.1, hz + 0.1, WORN)
    if lod == 0:
        for face, half, kinds in zip(faces, (hx, hx, hz, hz), skins):
            for k in range(len(kinds) + 1):
                x, _, z = face.at(-half + 2 * half * k / len(kinds), 0)
                stones.tube(x, z, [(-0.3, 0.3), (0.06, 0.28), (0.12, 0.2)], 7, STONE)
    return faces


def shuden(lod):
    """18 x 10 x 7.4 m: the lord's hall: nine bays by four, screens on a veranda to the front, plank walls behind."""
    part = _part(lod)
    hx, hz, floor, head = 4 * BAY, 1.75 * BAY, 0.6, 3.9
    framed(part, hx, hz, floor, head, (("door", "screen", "screen", "screen", "screen", "screen", "lattice", "plank"),
                                       ("plank", "lattice", "plank", "clay", "clay", "plank", "lattice", "plank"),
                                       ("clay", "lattice", "plank"), ("plank", "lattice", "clay")))
    wood = part.loose(TIMBER)
    wood.box(-hx, hx, floor - 0.1, floor, hz, hz + 1.25, PLANKS)
    if lod < 2:
        for k in range(9):
            x = -hx + 2 * hx * k / 8
            wood.box(x - 0.07, x + 0.07, -0.2, 2.74, hz + 1.1, hz + 1.24, POSTS)
        wood.box(-hx - 0.1, hx + 0.1, 2.6, 2.74, hz + 1.1, hz + 1.24, POSTS)
        part.loose(ISHIGAKI).box(-hx + 0.3, -hx + 1.7, -0.4, 0.28, hz + 1.25, hz + 1.7, STONE)
    board_roof(part, hx, hz, head, 7.0, over=1.35, gable=0.95)
    return part


def nagaya(lod):
    """14 x 7 x 5 m: a row of lodgings under one roof, a door and a lattice to each."""
    part = _part(lod)
    hx, hz, head = 3.3 * BAY, 1.4 * BAY, 2.65
    framed(part, hx, hz, 0.25, head, (("door", "lattice", "door", "lattice", "door", "lattice", "door"),
                                      ("plank", "lattice", "plank", "plank", "lattice", "plank", "plank"),
                                      ("plank", "clay", "plank"), ("plank", "clay", "plank")))
    board_roof(part, hx, hz, head, 4.75, over=0.8, gable=0.55)
    return part


def kura(lod):
    """7 x 4.5 x 4.8 m: a plank storehouse raised on posts, a ladder to its one door."""
    part = _part(lod)
    hx, hz, floor, head = 2.7, 1.55, 0.85, 3.1
    framed(part, hx, hz, floor, head, (("plank", "door", "plank"), ("plank",) * 3, ("plank",) * 2, ("plank",) * 2))
    wood = part.loose(TIMBER)
    wood.box(-hx - 0.15, hx + 0.15, floor - 0.16, floor, -hz - 0.15, hz + 0.15, DARK)
    if lod < 2:
        for side in (-0.35, 0.35):
            wood.beam((side, -0.1, hz + 1.0), (side, floor, hz + 0.16), 0.09, 0.12, POSTS, side=(1, 0, 0))
        for k in range(4):
            y = 0.1 + 0.2 * k
            wood.box(-0.35, 0.35, y, y + 0.06, hz + 0.92 - 0.2 * k, hz + 1.02 - 0.2 * k, POSTS)
    board_roof(part, hx, hz, head, 4.55, over=0.7, gable=0.5)
    return part


def seiro(lod):
    """4.4 x 4.4 x 10.5 m: a lookout of four braced posts, its deck walled breast-high in boards under a board roof."""
    part = _part(lod)
    wood, low, high, deck = part.loose(TIMBER), 1.95, 1.5, 6.2

    def leg(a, b, y):
        t = y / (deck + 2.3)
        r = low + (high - low) * t
        return (a * r, y, b * r)

    for a in (-1, 1):
        for b in (-1, 1):
            wood.beam(leg(a, b, -1.5), leg(a, b, deck + 2.3), 0.26, 0.26, POSTS)
            part.loose(ISHIGAKI).tube(a * low, b * low, [(-0.6, 0.45), (0.06, 0.4), (0.14, 0.28)], 7 if lod == 0 else 5, STONE)
    levels = (0.9, 2.7, 4.5, deck - 0.2)
    sides = (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1)))
    for p, q in sides:
        for k, y in enumerate(levels if lod < 2 else levels[1::2]):
            wood.beam(leg(*p, y), leg(*q, y), 0.14, 0.18, _tint(POSTS, k))
        if lod < 2:
            for k, (y0, y1) in enumerate(zip(levels, levels[1:])):
                a, b = (p, q) if k % 2 else (q, p)
                wood.beam(leg(*a, y0), leg(*b, y1), 0.1, 0.12, DARK)
    r = 1.95
    wood.box(-r, r, deck - 0.12, deck, -r, r, PLANKS)
    for face in part.faces(None, -r, r, -r, r):
        count = (11, 1, 1)[lod]
        for i in range(count):
            c, d = -r + 2 * r * i / count, -r + 2 * r * (i + 1) / count
            face.box(TIMBER, c + 0.01, d - 0.01, deck - 0.25, deck + 1.1 + (0.03 * (_vary(i, 1) - 1)), -0.05, 0.0,
                     _tint(PLANKS, i, 0.14), upright=True)
        if lod < 2:
            face.box(TIMBER, -r - 0.05, r + 0.05, deck + 1.05, deck + 1.16, -0.09, 0.05, POSTS)
    if lod < 2:
        # The ladder up through the deck.
        for side in (-0.28, 0.28):
            wood.beam((side - 0.7, 0.0, 1.3), (side - 0.7, deck, 0.2), 0.08, 0.1, POSTS, side=(1, 0, 0))
        for k in range(16 if lod == 0 else 0):
            t = (k + 0.5) / 16
            wood.box(-0.98, -0.42, deck * t - 0.03, deck * t + 0.03, 1.27 - 1.1 * t, 1.33 - 1.1 * t, POSTS)
    with part.placed(0, 0, 0):
        board_roof(part, 1.6, 1.6, deck + 2.3, deck + 3.5, over=0.65, gable=0.6)
    return part


def gate(lod):
    """5.4 m wide, 4.3 m high: two posts and a lintel under a narrow board roof, two plank leaves swung in."""
    part = _part(lod)
    wood, half = part.loose(TIMBER), 2.25
    part.loose(ISHIGAKI).box(-half - 0.4, half + 0.4, -3.0, 0.03, -1.6, 1.0, WORN)
    for sign in (-1, 1):
        a, b = sorted((sign * half, sign * (half + 0.36)))
        wood.box(a, b, -0.3, 3.35, -0.18, 0.18, POSTS)
        c, d = sorted((sign * (half + 0.05), sign * (half + 0.25)))
        wood.box(c, d, -0.3, 2.2, -1.5, -1.3, POSTS)
        if lod < 2:
            wood.box(c, d, 1.7, 1.86, -1.4, 0.0, POSTS)
            e, f = sorted((sign * (half - 0.02), sign * (half - 0.12)))
            wood.box(e, f, 0.12, 2.6, -2.1, -0.15, PLANKS, upright=True)
            for y in (0.5, 1.3, 2.1):
                wood.box(min(e, f) - 0.05, max(e, f) + 0.05, y, y + 0.12, -2.1, -0.15, DARK)
    wood.box(-half - 0.6, half + 0.6, 2.85, 3.2, -0.16, 0.16, POSTS)
    if lod < 2:
        for k in range(4):
            x = -2.3 + 4.6 * k / 3
            wood.box(x - 0.08, x + 0.08, 3.2, 3.36, -0.95, 0.95, POSTS)
    board_roof(part, half + 0.3, 0.75, 3.4, 4.05, over=0.4, gable=0.3)
    return part


YAMA_BUILDINGS = {
    "yama.shuden": (shuden, (18, 7.4, 10)),
    "yama.nagaya": (nagaya, (14, 5, 7)),
    "yama.kura": (kura, (7, 4.8, 4.5)),
}
YAMA_WORKS = {
    "yama.seiro-yagura": seiro,
    "yama.gate": gate,
}
