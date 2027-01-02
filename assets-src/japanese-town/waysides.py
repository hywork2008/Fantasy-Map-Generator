"""What stands by the streets of a Japanese town and village: a small shrine of Inari, the stone foxes before a later one,
and the stone Jizo of crossings, of a town's ends and of temple gates.

Sources: dated stone Jizo of the fifteenth and sixteenth centuries, cut in relief on a boat-shaped slab, and rows of six of
them from the later Muromachi period; the little halls Kyoto's streets kept theirs in. The pair of stone foxes and the bib
are known from the Edo period, and are parts of their own. Sizes and details are interpretive.
"""

import math

from carpentry import BARK, BEAM, DEEP, HEMP, PLANK, POST, SHINGLED, SILVERED, STONE, VERMILION, WALL_BOARDS, Build, scaled
from model import ISHIGAKI, SHIKKUI, TIMBER

# Cut stone, in the smooth plaster's map: the walls' stone has joints.
GRANITE = (0.47, 0.46, 0.43)
WORN = (0.38, 0.385, 0.35)
CLOTH = (0.46, 0.055, 0.035)


def _slab(part, x, z, y, width, height, thick, color):
    """A slab with a pointed head, as a boat stood on its stern."""
    shape = [(-0.42, 0), (0.42, 0), (0.5, 0.45), (0.44, 0.72), (0.26, 0.92), (0, 1.0), (-0.26, 0.92), (-0.44, 0.72), (-0.5, 0.45)]
    if part.lod == 2:
        shape = [shape[i] for i in (0, 1, 3, 5, 7)]
    ring = [(x + a * width, y + b * height) for a, b in shape]
    part.loose(SHIKKUI).hull([(a, b, z - thick) for a, b in ring], [(a, b, z) for a, b in ring], color)


def _figure(part, x, z, y, height, bib):
    """Jizo standing, a shaven monk in his robe, before his slab; `y` is the top of his base."""
    stone, n, color = part.loose(SHIKKUI), (12, 8, 4)[part.lod], part.tone(GRANITE, 0.1)
    _slab(part, x, z - 0.02, y, height * 0.52, height * 1.12, 0.1, part.tone(WORN, 0.1))
    if part.lod == 2:
        stone.tube(x, z + 0.05, [(y, height * 0.18), (y + height, height * 0.1)], n, color)
    else:
        k = height
        stone.tube(x, z + 0.05, [(y, 0.2 * k), (y + 0.07 * k, 0.21 * k), (y + 0.1 * k, 0.155 * k), (y + 0.42 * k, 0.16 * k), (y + 0.62 * k, 0.185 * k),
                                 (y + 0.74 * k, 0.165 * k), (y + 0.79 * k, 0.07 * k)], n, color, squash=0.72)
        stone.tube(x, z + 0.06, [(y + 0.77 * k, 0.05 * k), (y + 0.82 * k, 0.092 * k), (y + 0.89 * k, 0.105 * k), (y + 0.96 * k, 0.08 * k), (y + k, 0.025 * k)], n, color)
    if part.lod == 0:
        k = height
        # His hands before him with the jewel, the staff on his right, and the hems of his sleeves.
        stone.tube(x, z + 0.05 + 0.14 * k, [(y + 0.5 * k, 0.03 * k), (y + 0.54 * k, 0.05 * k), (y + 0.59 * k, 0.03 * k)], 8, color)
        stone.beam((x - 0.13 * k, y + 0.08 * k, z + 0.05 + 0.11 * k), (x - 0.12 * k, y + 0.95 * k, z + 0.07), 0.022, color=color)
        for s in (-1, 1):
            stone.beam((x + s * 0.17 * k, y + 0.63 * k, z + 0.07), (x + s * 0.05 * k, y + 0.52 * k, z + 0.05 + 0.13 * k), 0.07 * k, color=color)
            stone.beam((x + s * 0.13 * k, y + 0.5 * k, z + 0.05 + 0.07 * k), (x + s * 0.12 * k, y + 0.26 * k, z + 0.05 + 0.09 * k), 0.045 * k, color=color)
    if bib and part.lod < 2:
        k = height
        part.loose(SHIKKUI).tube(x, z + 0.055, [(y + 0.52 * k, 0.205 * k), (y + 0.66 * k, 0.198 * k), (y + 0.765 * k, 0.1 * k)], n, part.tone(CLOTH, 0.1), squash=0.8)


def _base(part, x, z, half, tall, color=STONE):
    part.loose(ISHIGAKI).box(x - half, x + half, -0.3, tall, z - half * 0.8, z + half * 0.8, color)
    if part.lod < 2:
        part.loose(SHIKKUI).tube(x, z + 0.03, [(tall, half * 0.62), (tall + 0.05, half * 0.74), (tall + 0.1, half * 0.6)], (12, 8)[part.lod], part.tone(GRANITE, 0.1), squash=0.8)


def _offerings(part, x, z, y):
    """A jar of green either side, and a bowl."""
    if part.lod:
        return
    for s in (-1, 1):
        part.loose(SHIKKUI).tube(x + s * 0.27, z, [(y, 0.035), (y + 0.09, 0.045), (y + 0.15, 0.03)], 8, (0.33, 0.24, 0.17))
        for k in range(5):
            a = 2.4 * k
            part.loose(TIMBER).beam((x + s * 0.27, y + 0.13, z), (x + s * 0.27 + 0.07 * math.cos(a), y + 0.34, z + 0.06 * math.sin(a)), 0.03, color=(0.12, 0.25, 0.09))
    part.loose(SHIKKUI).tube(x, z + 0.04, [(y, 0.03), (y + 0.045, 0.06)], 8, (0.62, 0.56, 0.45))


def jizo(lod, seed=1, count=1, bib=False):
    """Jizo of stone on his base, or six in a row on one."""
    part = Build(lod, seed)
    if count == 1:
        _base(part, 0, 0, 0.34, 0.3)
        _figure(part, 0, 0, 0.38, 0.82, bib)
        _offerings(part, 0, 0.36, 0.0)
        return part
    pitch, half = 0.52, 0.52 * count / 2
    part.loose(ISHIGAKI).box(-half - 0.06, half + 0.06, -0.4, 0.34, -0.3, 0.3, STONE)
    for k in range(count):
        _figure(part, (k - (count - 1) / 2) * pitch, -0.02, 0.34, 0.74 * (0.97 + 0.06 * part.rng.random()), bib)
    return part


def jizo_hall(lod, seed=2, bib=False):
    """A Jizo in a little hall of boards, open to the street."""
    part = Build(lod, seed)
    hx, back, front, head = 0.62, -0.5, 0.5, 1.62
    part.loose(ISHIGAKI).box(-hx - 0.14, hx + 0.14, -0.4, 0.22, back - 0.12, front + 0.14, STONE)
    wall, wood = part.loose(WALL_BOARDS), part.loose(TIMBER)
    wall.box(-hx, hx, 0.22, head, back, back + 0.03, (0.78, 0.75, 0.72))
    for s in (-1, 1):
        a, b = sorted((s * hx, s * (hx - 0.03)))
        wall.box(a, b, 0.22, head, back, front - 0.12, (0.78, 0.75, 0.72))
        for z in (back, front - 0.04):
            wood.box(s * hx - 0.045, s * hx + 0.045, 0.2, head + 0.02, z - 0.045, z + 0.045, part.tone(POST), upright=True)
        gable = [(a, head, back), (a, head, front), (a, head + 0.34, 0)], [(b, head, back), (b, head, front), (b, head + 0.34, 0)]
        wall.hull(*gable, (0.78, 0.75, 0.72))
    wood.box(-hx - 0.05, hx + 0.05, head - 0.1, head, front - 0.09, front + 0.01, part.tone(BEAM))
    wood.box(-hx, hx, 0.5, 0.55, back, front - 0.3, part.tone(PLANK))
    wood.box(-hx, hx, 0.22, 0.5, front - 0.34, front - 0.3, part.tone(PLANK))
    _figure(part, 0, -0.18, 0.55, 0.78, bib)
    _offerings(part, 0, 0.1, 0.55)
    part.two_sided(-hx - 0.24, hx + 0.24, back - 0.22, front + 0.34, head - 0.02, head + 0.44, {**SHINGLED, "thickness": 0.06, "sag": 0.0})
    if lod < 2:
        wood.box(-hx - 0.27, hx + 0.27, head + 0.42, head + 0.5, -0.02, 0.14, part.tone(SILVERED))
    return part


def inari(lod, seed=3):
    """A small shrine of Inari, painted: a cell on a stone base under a shingled roof that runs on over its steps."""
    part = Build(lod, seed)
    hx, z0, z1, floor, head, ridge, mid = 0.55, -0.72, 0.1, 0.85, 1.72, 2.35, -0.32
    red, base = VERMILION, part.loose(ISHIGAKI)
    base.box(-0.95, 0.95, -0.5, 0.28, -1.0, 1.0, STONE)
    if lod < 2:
        base.box(-0.7, 0.7, 0.28, 0.5, -0.86, 0.34, STONE)
    wood = part.loose(TIMBER)
    solid = part.solid(WALL_BOARDS)
    solid.box(-hx, hx, floor if lod < 2 else 0.28, head, z0, z1, (1.05, 1.0, 0.95))
    for s in (-1, 1):
        a, b = sorted((s * (hx - 0.04), s * hx))
        part.loose(WALL_BOARDS).hull([(a, head, z0), (a, head, z1), (a, ridge - 0.12, mid)], [(b, head, z0), (b, head, z1), (b, ridge - 0.12, mid)])
    faces = part.faces(solid, -hx, hx, z0, z1)
    for i, (face, half) in enumerate(zip(faces, (hx, hx, (z1 - z0) / 2, (z1 - z0) / 2))):
        for s in (-half + 0.04, half - 0.04) if lod < 2 else ():
            face.box(TIMBER, s - 0.05, s + 0.05, 0.46, head, -0.02, 0.045, part.tone(red, 0.06), upright=True)
        for y in (floor, head - 0.06):
            face.box(TIMBER, -half, half, y - 0.045, y + 0.045, -0.02, 0.055, part.tone(red, 0.06))
        if i == 0 and lod < 2:
            part.slats(face, -half + 0.1, half - 0.1, floor + 0.08, head - 0.14, pitch=0.085, width=0.03, color=scaled(red, 0.8), back=DEEP)
    if lod < 2:
        wood.box(-hx - 0.2, hx + 0.2, floor - 0.1, floor - 0.04, z0 - 0.02, z1 + 0.28, part.tone(PLANK))
        for k in range(3):
            y = floor - 0.14 - 0.15 * k
            wood.box(-0.32, 0.32, y - 0.05, y, z1 + 0.28 + 0.13 * k, z1 + 0.43 + 0.13 * k, part.tone(PLANK))
        for s in (-1, 1):
            wood.box(s * hx - 0.045, s * hx + 0.045, 0.28, 1.5, 0.74, 0.83, part.tone(red, 0.06), upright=True)
        wood.box(-hx - 0.14, hx + 0.14, 1.42, 1.52, 0.75, 0.82, part.tone(red, 0.06))
    if lod == 0:
        # The rope, its paper streamers, and a jar either side of the step.
        wood.beam((-hx + 0.05, 1.4, 0.84), (hx - 0.05, 1.4, 0.84), 0.05, color=HEMP)
        for s in (-0.3, 0.0, 0.3):
            part.loose(SHIKKUI).box(s - 0.035, s + 0.035, 1.16, 1.38, 0.835, 0.845, (0.95, 0.94, 0.9))
    for reach, low in ((z1 + 0.95 - mid, 1.52), (z0 - 0.3 - mid, 1.66)):
        steps, rows, uvs = (5, 2, 1)[lod], [], []
        for k in range(steps + 1):
            t = k / steps
            rows.append([(s * (hx + 0.27), low + (ridge - low) * (t - 0.17 * math.sin(math.pi * t)), mid + reach * (1 - t)) for s in (-1, 0, 1)])
            uvs.append([(s * (hx + 0.27), 1.4 * t) for s in (-1, 0, 1)])
        roof = part.loose(BARK)
        roof.sheet(rows, uvs, (1.2, 1.12, 1.05))
        roof.sheet([[(x, y - 0.08, z) for x, y, z in row] for row in rows], uvs, (0.7, 0.62, 0.55), up=False)
        if lod == 2:
            continue
        for a, b in zip(rows[0], rows[0][1:]):
            roof.face([a, b, (b[0], b[1] - 0.08, b[2]), (a[0], a[1] - 0.08, a[2])], (0.9, 0.82, 0.75), centre=(0, a[1], mid))
        for end in (0, 2):
            for a, b in zip(rows, rows[1:]):
                p, q = a[end], b[end]
                wood.beam((p[0], p[1] - 0.05, p[2]), (q[0], q[1] - 0.05, q[2]), 0.05, 0.11, part.tone(red, 0.06), side=(1, 0, 0))
    wood.box(-hx - 0.3, hx + 0.3, ridge - 0.03, ridge + 0.1, mid - 0.07, mid + 0.07, part.tone(SILVERED))
    return part


def foxes(lod, seed=4):
    """Two stone foxes sitting on their plinths, either side of the way, looking out."""
    part = Build(lod, seed)
    for s in (-1, 1):
        x, color = s * 1.25, part.tone((0.56, 0.55, 0.51), 0.06)
        part.loose(ISHIGAKI).box(x - 0.24, x + 0.24, -0.3, 0.62, -0.32, 0.32, STONE)
        stone, y, n = part.loose(SHIKKUI), 0.62, (10, 7, 4)[lod]
        # Haunches, chest and neck, leaning back from the forepaws.
        stone.tube(x, -0.08, [(y, 0.15), (y + 0.12, 0.17), (y + 0.3, 0.13), (y + 0.48, 0.075)], n, color, squash=1.15)
        stone.tube(x, 0.02, [(y + 0.43, 0.06), (y + 0.52, 0.088), (y + 0.6, 0.07), (y + 0.64, 0.03)], n, color)
        if lod == 2:
            continue
        stone.hull([(x - 0.045, y + 0.48, 0.06), (x + 0.045, y + 0.48, 0.06), (x + 0.045, y + 0.56, 0.06), (x - 0.045, y + 0.56, 0.06)],
                   [(x - 0.018, y + 0.485, 0.2), (x + 0.018, y + 0.485, 0.2), (x + 0.018, y + 0.515, 0.2), (x - 0.018, y + 0.515, 0.2)], color)
        for e in (-1, 1):
            stone.hull([(x + e * 0.02, y + 0.58, 0.0), (x + e * 0.075, y + 0.57, 0.0), (x + e * 0.06, y + 0.74, -0.005)],
                       [(x + e * 0.02, y + 0.58, 0.035), (x + e * 0.075, y + 0.57, 0.035), (x + e * 0.06, y + 0.74, 0.01)], color)
            stone.beam((x + e * 0.06, y, 0.13), (x + e * 0.055, y + 0.34, 0.03), 0.06, color=color)
        # The brush stands up behind.
        stone.tube(x, -0.25, [(y, 0.05), (y + 0.2, 0.085), (y + 0.42, 0.075), (y + 0.62, 0.015)], n, color)
    return part
