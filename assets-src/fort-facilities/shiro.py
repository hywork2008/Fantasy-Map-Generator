"""A Japanese castle's buildings, c. 1600: the keep and its lesser keep on their own stone bases, corner and long
turrets, the lord's residence, row houses, storehouses, a shrine and the gates, at the sizes the City Editor lays out.
Same rules as buildings.py: origin on the ground, entrance at +z, two metres of footing. The walls and turret bases,
whose size follows the site, are built by the City Editor (src/city3d/three/castleShiro.ts) in the same maps.

Sources: Himeji (a white-plastered keep of the borogata kind, chidori and kara gables, a lesser keep beside it),
Matsumoto and Matsue (black weatherboards under white plaster, a boarded top storey with its gallery), Nagoya's corner
turrets, the tamon turrets and row houses of Kanazawa and Hikone, the ninomaru residence of Nijo, and the turret gates
(yagura-mon) of Edo. Roofs are hongawara: round tiles over flat, plastered at the ridge.
"""

import math

from buildings import well_cistern
from model import (DOOR, HOLLOW, IRON, ISHIGAKI, KAWARA, OAK, OLD_OAK, PLASTER, SHIKKUI, THATCH, TIMBER, WHITE, WORN,
                   Part)

BOARDS = (0.2, 0.18, 0.17)
POSTS = (0.42, 0.35, 0.29)
RIDGE = (0.95, 0.95, 0.97)
GOLD = (1.0, 0.72, 0.2)
TILE_FISH = (0.17, 0.18, 0.2)
SOFFIT = (0.82, 0.81, 0.78)
CEDAR = (0.72, 0.6, 0.48)
VERMILION = (0.78, 0.16, 0.07)


# Roofs --------------------------------------------------------------------------------------------------------


def _curve(t, sag=0.16):
    """The share of the rise reached at share `t` of the run: a roof steepens toward its ridge (sori)."""
    return t - sag * math.sin(math.pi * t)


def _side(part, material, eave, wall, length_axis, sign, y0, y1, lift, thickness=0.2):
    """One slope of a hipped roof between an eave line and the line it climbs to. `eave` and `wall` are (half length,
    offset); the eave's ends turn up by `lift`."""
    lod = part.lod
    n, m = ((8, 3), (4, 2), (2, 1))[lod]
    top, under, uv = [], [], []
    run = math.hypot(eave[1] - wall[1], y1 - y0)
    for i in range(m + 1):
        t = i / m
        half = eave[0] + (wall[0] - eave[0]) * t
        off = eave[1] + (wall[1] - eave[1]) * t
        row, low, coords = [], [], []
        for j in range(n + 1):
            # Closer steps toward the corners, where the eave turns up.
            q = math.sin((j / n - 0.5) * math.pi)
            y = y0 + (y1 - y0) * _curve(t) + lift * abs(q) ** 4 * (1 - t) ** 1.5
            s, o = half * q, sign * off
            point = (s, y, o) if length_axis == "x" else (o, y, s)
            row.append((point[0] + part.ox, point[1], point[2] + part.oz))
            low.append((point[0] + part.ox, point[1] - thickness * (1 - 0.6 * t), point[2] + part.oz))
            coords.append((s, run * t))
        top.append(row)
        under.append(low)
        uv.append(coords)
    part.loose(material).sheet(top, uv)
    if lod < 2:
        part.loose(SHIKKUI).sheet(under, uv, SOFFIT, up=False)
        # The eave's edge, its round end tiles showing as a band.
        edge = part.loose(material)
        for a, b, c, d in zip(top[0], top[0][1:], under[0][1:], under[0]):
            edge.face([a, b, c, d], (0.7, 0.7, 0.72), centre=(part.ox, a[1], part.oz))


def _hip_ridges(part, corners, y0, y1, lift):
    """Plastered ridges down the hips, each ending in an ogre tile."""
    if part.lod == 2:
        return
    steps = 4 if part.lod == 0 else 2
    p = part.loose(KAWARA)
    for (ex, ez), (wx, wz) in corners:
        points = []
        for k in range(steps + 1):
            t = k / steps
            y = y0 + (y1 - y0) * _curve(t) + lift * (1 - t) ** 1.5
            points.append((ex + (wx - ex) * t + part.ox, y + 0.08, ez + (wz - ez) * t + part.oz))
        for a, b in zip(points, points[1:]):
            p.beam(a, b, 0.24, 0.24, RIDGE, side=(0.0, 1.0, 0.0))
        if part.lod == 0:
            x, y, z = points[0]
            p.box(x - 0.13, x + 0.13, y - 0.08, y + 0.22, z - 0.13, z + 0.13, (0.7, 0.7, 0.72))


def skirt(part, hx, hz, y, out, rise, inner_x=None, inner_z=None, lift=0.3, material=KAWARA):
    """A roof round a storey: eaves `out` beyond the walls (half sizes hx, hz) at height `y`, up to an inner line."""
    ix, iz = inner_x if inner_x is not None else hx - 0.6, inner_z if inner_z is not None else hz - 0.6
    ex, ez, low = hx + out, hz + out, y - 0.35
    for sign in (-1, 1):
        _side(part, material, (ex, ez), (ix, iz), "x", sign, low, y + rise, lift)
        _side(part, material, (ez, ex), (iz, ix), "z", sign, low, y + rise, lift)
    _hip_ridges(part, [((a * ex, b * ez), (a * ix, b * iz)) for a in (-1, 1) for b in (-1, 1)], low, y + rise, lift)


def _main_ridge(part, half, y, axis="x", fish=None, height=0.42):
    p = part.loose(KAWARA)
    ox, oz = part.ox, part.oz

    def box(s0, s1, y0, y1, w, color=RIDGE, pieces=p):
        if axis == "x":
            pieces.box(ox + s0, ox + s1, y0, y1, oz - w, oz + w, color)
        else:
            pieces.box(ox - w, ox + w, y0, y1, oz + s0, oz + s1, color)

    box(-half, half, y - 0.12, y + height, 0.17)
    if part.lod == 0:
        for k in range(1, 3):
            box(-half - 0.02, half + 0.02, y + height * k / 3 - 0.025, y + height * k / 3 + 0.025, 0.2, WHITE, part.loose(SHIKKUI))
    box(-half - 0.05, half + 0.05, y + height, y + height + 0.1, 0.23, (0.75, 0.75, 0.78))
    for sign in (-1, 1):
        a, b = sorted((sign * half, sign * (half + 0.16)))
        box(a, b, y - 0.3, y + height + 0.28, 0.3, (0.65, 0.65, 0.68))
        if fish and part.lod < 2:
            _shachi(part, sign * (half - 0.4), y + height + 0.1, sign, axis, fish)


def _shachi(part, s, y, sign, axis, color):
    """A shachihoko: the head on the ridge, the body arched up to a fanned tail."""
    p = part.loose(PLASTER)
    path = [(0.0, 0.0, 0.25), (-0.1, 0.24, 0.26), (-0.1, 0.48, 0.2), (0.02, 0.7, 0.14), (0.16, 0.84, 0.09)]

    def ring(k):
        dx, dy, r = path[k]
        out = []
        for i in range(6):
            a = i * math.pi / 3
            u, w = -sign * (dx + 0.12) * -1 + r * math.cos(a) * 0.9, r * 0.7 * math.sin(a)
            out.append((part.ox + s + u, y + dy + 0.12 * math.cos(a) * (k < 2), part.oz + w) if axis == "x"
                       else (part.ox + w, y + dy + 0.12 * math.cos(a) * (k < 2), part.oz + s + u))
        return out

    for k in range(len(path) - 1):
        p.hull(ring(k), ring(k + 1), color)
    tip = path[-1]
    u = sign * (tip[0] + 0.12)
    for w in (-0.2, 0.2):
        a = (part.ox + s + u, y + tip[1], part.oz) if axis == "x" else (part.ox, y + tip[1], part.oz + s + u)
        b = (a[0] + (sign * 0.12 if axis == "x" else w), a[1] + 0.26, a[2] + (w if axis == "x" else sign * 0.12))
        p.beam(a, b, 0.17, 0.05, color)


def _gable_end(part, x, half, y0, y1, sign, axis, back):
    """The plastered triangle of an irimoya's gable with its barge boards and pendant."""
    def at(d, y, w):
        return (part.ox + sign * d, y, part.oz + w) if axis == "x" else (part.ox + w, y, part.oz + sign * d)
    steps = 3 if part.lod == 0 else 1
    left = [(-half * (1 - k / steps), y0 + (y1 - y0) * _curve(k / steps)) for k in range(steps + 1)]
    outline = left + [(-w, y) for w, y in reversed(left[:-1])]
    wall = part.loose(SHIKKUI)
    wall.hull([at(x - back - 0.2, y - 0.1, w * 0.94) for w, y in outline], [at(x - back, y - 0.1, w * 0.94) for w, y in outline])
    if part.lod == 2:
        return
    for side in (left, [(-w, y) for w, y in left]):
        for (w0, a0), (w1, a1) in zip(side, side[1:]):
            part.loose(SHIKKUI).hull([at(x - 0.16, a0 - 0.5, w0), at(x - 0.02, a0 - 0.5, w0), at(x - 0.02, a0 - 0.12, w0), at(x - 0.16, a0 - 0.12, w0)],
                                     [at(x - 0.16, a1 - 0.5, w1), at(x - 0.02, a1 - 0.5, w1), at(x - 0.02, a1 - 0.12, w1), at(x - 0.16, a1 - 0.12, w1)], (0.95, 0.95, 0.95))
    if part.lod == 0:
        # The gegyo pendant, and a latticed vent.
        gegyo = [(-0.22, y1 - 0.5), (0.22, y1 - 0.5), (0.3, y1 - 0.85), (0.0, y1 - 1.25), (-0.3, y1 - 0.85)]
        part.loose(TIMBER).hull([at(x - 0.04, y, w) for w, y in gegyo], [at(x + 0.05, y, w) for w, y in gegyo], (0.6, 0.55, 0.5))
        vent = min(0.5, half * 0.22)
        if y1 - y0 > 2.2:
            wood = part.loose(TIMBER)
            wood.hull([at(x - back - 0.05, y, w) for w, y in ((-vent, y0 + 0.35), (vent, y0 + 0.35), (vent, y0 + 1.0), (-vent, y0 + 1.0))],
                      [at(x - back + 0.03, y, w) for w, y in ((-vent, y0 + 0.35), (vent, y0 + 0.35), (vent, y0 + 1.0), (-vent, y0 + 1.0))], BOARDS)


def irimoya(part, hx, hz, y, out, top, axis="x", lift=0.32, fish=None, material=KAWARA):
    """A hipped-and-gabled roof over walls of half sizes hx, hz with their head at `y`, its ridge at `top`."""
    if axis == "z":
        hx, hz = hz, hx
    ex, ez, low = hx + out, hz + out, y - 0.35
    # The gable stands a little inside the end walls; the hip meets it at the same share of the slope.
    mid = 0.42
    gx, gz = hx - 0.15, ez * (1 - mid)
    full = top - low
    y_mid = low + full * _curve(mid)

    def side(length, sign, eave, wall, y0, y1, turn):
        _side(part, material, eave, wall, length, sign, y0, y1, turn)

    along, across = ("x", "z") if axis == "x" else ("z", "x")
    lod = part.lod
    n, m = ((8, 5), (4, 3), (2, 2))[lod]
    for sign in (-1, 1):
        # The long slopes run from eave to ridge in one sweep: hipped below the gable, straight above it.
        rows, under, uvs = [], [], []
        marks = sorted({k / m for k in range(m + 1)} | {mid})
        for t in marks:
            half = ex + (gx + 0.35 - ex) * min(1.0, t / mid)
            off, h = ez * (1 - t), low + full * _curve(t)
            row, down, coords = [], [], []
            for j in range(n + 1):
                q = math.sin((j / n - 0.5) * math.pi)
                h2 = h + lift * abs(q) ** 4 * max(0.0, 1 - t / mid) ** 1.5
                s, o = half * q, sign * off
                p = (s, h2, o) if axis == "x" else (o, h2, s)
                row.append((p[0] + part.ox, p[1], p[2] + part.oz))
                down.append((p[0] + part.ox, p[1] - 0.2, p[2] + part.oz))
                coords.append((s, math.hypot(ez * t, full * t)))
            rows.append(row)
            under.append(down)
            uvs.append(coords)
        part.loose(material).sheet(rows, uvs)
        if lod < 2:
            part.loose(SHIKKUI).sheet(under, uvs, SOFFIT, up=False)
            for a, b, c, d in zip(rows[0], rows[0][1:], under[0][1:], under[0]):
                part.loose(material).face([a, b, c, d], (0.7, 0.7, 0.72), centre=(part.ox, a[1], part.oz))
        side(across, sign, (ez, ex), (gz, gx - 0.25), low, y_mid, lift)
        _gable_end(part, gx + 0.35, gz, y_mid, top, sign, axis, 0.6)
    corners = [((a * ex, b * ez), (a * (gx + 0.1), b * gz)) for a in (-1, 1) for b in (-1, 1)]
    if axis == "z":
        corners = [((p[1], p[0]), (q[1], q[0])) for p, q in corners]
    _hip_ridges(part, corners, low, y_mid, lift)
    _main_ridge(part, gx + 0.3, top, along, fish)


def chidori(part, x, z, nx, nz, width, y, height, depth):
    """A triangular gable set on a roof, facing (nx, nz): two small slopes over a plastered face."""
    lod, half = part.lod, width / 2

    def at(s, h, d):
        return (part.ox + x + nz * s + nx * d, h, part.oz + z - nx * s + nz * d)

    steps = (4, 2, 1)[lod]
    for sign in (-1, 1):
        rows, uvs = [], []
        for k in range(steps + 1):
            t = k / steps
            s, h = sign * (half + 0.35) * (1 - t), y - 0.18 + (height + 0.18) * _curve(t, 0.13)
            rows.append([at(s, h, 0.3), at(s, h, -depth)])
            uvs.append([(0.3, half * t * 1.3), (-depth, half * t * 1.3)])
        part.loose(KAWARA).sheet(rows, uvs)
        if lod < 2:
            part.loose(SHIKKUI).sheet([[(p[0], p[1] - 0.16, p[2]) for p in row] for row in rows], uvs, SOFFIT, up=False)
            for a, b in zip(rows, rows[1:]):
                p0, p1 = a[0], b[0]
                inward = (-nx * 0.14, -nz * 0.14)
                part.loose(SHIKKUI).hull([p0, (p0[0] + inward[0], p0[1], p0[2] + inward[1]), (p0[0] + inward[0], p0[1] - 0.3, p0[2] + inward[1]), (p0[0], p0[1] - 0.3, p0[2])],
                                         [p1, (p1[0] + inward[0], p1[1], p1[2] + inward[1]), (p1[0] + inward[0], p1[1] - 0.3, p1[2] + inward[1]), (p1[0], p1[1] - 0.3, p1[2])])
    face = [(-half * 0.93, y - 0.1), (half * 0.93, y - 0.1), (0, y + height * 0.93)]
    part.loose(SHIKKUI).hull([at(s, h, -0.35) for s, h in face], [at(s, h, -0.1) for s, h in face])
    if lod < 2:
        part.loose(KAWARA).beam(at(0, y + height + 0.12, 0.34), at(0, y + height + 0.12, -depth), 0.24, 0.28, RIDGE, side=(0, 1, 0))
    if lod == 0:
        gegyo = [(-0.16, y + height - 0.42), (0.16, y + height - 0.42), (0.22, y + height - 0.7), (0, y + height - 1.0), (-0.22, y + height - 0.7)]
        part.loose(TIMBER).hull([at(s, h, 0.12) for s, h in gegyo], [at(s, h, 0.2) for s, h in gegyo], (0.6, 0.55, 0.5))


def karahafu(part, x, z, nx, nz, width, y, height, depth):
    """An undulating gable: a bow that turns out flat at its ends."""
    n, half = (14, 6, 2)[part.lod], width / 2

    def at(s, h, d):
        return (part.ox + x + nz * s + nx * d, h, part.oz + z - nx * s + nz * d)

    rows, uvs = [], []
    for k in range(n + 1):
        q = -1 + 2 * k / n
        h = y + height * (0.5 + 0.5 * math.cos(math.pi * min(1.0, abs(q) * 1.12)))
        rows.append([at(half * q, h, 0.35), at(half * q, h, -depth)])
        uvs.append([(0.35, half * q), (-depth, half * q)])
    part.loose(KAWARA).sheet(rows, uvs)
    if part.lod < 2:
        part.loose(SHIKKUI).sheet([[(p[0], p[1] - 0.16, p[2]) for p in row] for row in rows], uvs, SOFFIT, up=False)
        for a, b in zip(rows, rows[1:]):
            p0, p1, d = a[0], b[0], (-nx * 0.16, -nz * 0.16)
            part.loose(TIMBER).hull([p0, (p0[0] + d[0], p0[1], p0[2] + d[1]), (p0[0] + d[0], p0[1] - 0.3, p0[2] + d[1]), (p0[0], p0[1] - 0.3, p0[2])],
                                    [p1, (p1[0] + d[0], p1[1], p1[2] + d[1]), (p1[0] + d[0], p1[1] - 0.3, p1[2] + d[1]), (p1[0], p1[1] - 0.3, p1[2])], POSTS)
        part.loose(KAWARA).beam(at(0, y + height + 0.1, 0.4), at(0, y + height + 0.1, -depth), 0.22, 0.26, RIDGE, side=(0, 1, 0))
        crown = [(q * half * 0.6, y + height * (0.5 + 0.5 * math.cos(math.pi * abs(q) * 0.67)) - 0.2) for q in (-1, -0.5, 0, 0.5, 1)]
        part.loose(SHIKKUI).hull([at(s, h, -0.1) for s, h in [(-half * 0.6, y + 0.05), (half * 0.6, y + 0.05), *reversed(crown)]],
                                 [at(s, h, 0.02) for s, h in [(-half * 0.6, y + 0.05), (half * 0.6, y + 0.05), *reversed(crown)]])


# Walls --------------------------------------------------------------------------------------------------------


def storey(part, hx, hz, y0, y1, boards=0.0):
    """A plastered storey (half sizes hx, hz), black weatherboards over the lower share `boards` of it. Its faces."""
    solid = part.solid(SHIKKUI)
    solid.box(part.ox - hx, part.ox + hx, y0, y1, part.oz - hz, part.oz + hz)
    faces = part.faces(solid, part.ox - hx, part.ox + hx, part.oz - hz, part.oz + hz)
    if boards:
        top = y0 + (y1 - y0) * boards
        for face, half in zip(faces, (hx, hx, hz, hz)):
            face.box(TIMBER, -half - 0.05, half + 0.05, y0, top, -0.02, 0.06, BOARDS)
            if part.lod == 0:
                count = max(2, round(half * 2 / 0.95))
                for k in range(count + 1):
                    s = -half + 2 * half * k / count
                    face.box(TIMBER, s - 0.035, s + 0.035, y0, top, 0.05, 0.1, (0.14, 0.13, 0.12))
                face.box(TIMBER, -half - 0.08, half + 0.08, top - 0.03, top + 0.06, 0.0, 0.13, (0.14, 0.13, 0.12))
    return faces


def renji(face, s, y, width, height, bars=4):
    """A window of upright plastered bars."""
    lod = face.part.lod
    a, b = s - width / 2, s + width / 2
    if lod == 2:
        face.box(TIMBER, a, b, y, y + height, -0.05, 0.05, HOLLOW)
        return
    if lod == 1:
        face.box(TIMBER, a, b, y, y + height, -0.05, 0.08, HOLLOW)
        return
    face.cut([(a, y), (b, y), (b, y + height), (a, y + height)], 0.4)
    for k in range(bars):
        q = a + width * (k + 0.5) / bars
        face.box(SHIKKUI, q - width * 0.22 / bars * 1.1, q + width * 0.22 / bars * 1.1, y, y + height, -0.2, -0.04)
    face.box(SHIKKUI, a - 0.09, b + 0.09, y - 0.1, y, -0.05, 0.08, (0.92, 0.92, 0.92))
    face.box(SHIKKUI, a - 0.09, b + 0.09, y + height, y + height + 0.09, -0.05, 0.08, (0.92, 0.92, 0.92))


def katomado(face, s, y, width, height):
    """A bell-shaped window in a black frame."""
    half = width / 2
    shape = [(-1.12, 0), (1.12, 0), (0.92, 0.55), (0.72, 0.78), (0.3, 0.88), (0, 1.0), (-0.3, 0.88), (-0.72, 0.78), (-0.92, 0.55)]
    ring = [(s + q * half, y + h * height) for q, h in shape]
    if face.part.lod:
        face.prism(TIMBER, ring, -0.05, 0.06, HOLLOW)
        return
    face.cut(ring, 0.35)
    outer = [(s + q * half * 1.16, y - 0.06 + h * height * 1.12) for q, h in shape]
    for i in range(1, len(ring)):
        j = (i + 1) % len(ring)
        face.prism(TIMBER, [ring[i], outer[i], outer[j], ring[j]], -0.05, 0.07, (0.12, 0.11, 0.11))
    face.box(TIMBER, s - half * 1.3, s + half * 1.3, y - 0.1, y, -0.05, 0.12, (0.12, 0.11, 0.11))


def sama(face, s, y, kind):
    """A loophole: a tall slot for arrows, a square, a circle or a triangle for guns."""
    if face.part.lod:
        return
    shape = {"slot": [(-0.09, 0), (0.09, 0), (0.09, 0.62), (-0.09, 0.62)], "square": [(-0.14, 0.1), (0.14, 0.1), (0.14, 0.38), (-0.14, 0.38)],
             "triangle": [(-0.18, 0.1), (0.18, 0.1), (0, 0.42)]}[kind]
    face.prism(TIMBER, [(s + a, y + b) for a, b in shape], -0.02, 0.012 + (0.06 if y < 0 else 0), HOLLOW)


def stone_base(part, hx, hz, height, out, depth=2.0):
    """A dry-stone base whose faces curve out to the foot (ogi no kobai), its corners of long squared stones."""
    lod = part.lod
    steps = (6, 3, 1)[lod]
    p = part.solid(ISHIGAKI)

    def ring(y, grow):
        return [(part.ox + a * (hx + grow), y, part.oz + b * (hz + grow)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

    def grow(t):
        return out * (1 - t) ** 1.7

    levels = [(-depth, out + 0.25)] + [(height * k / steps, grow(k / steps)) for k in range(steps + 1)]
    for k, ((y0, g0), (y1, g1)) in enumerate(zip(levels, levels[1:])):
        (p if k == 0 else part.loose(ISHIGAKI)).hull(ring(y0, g0), ring(y1, g1))
    if lod == 0:
        # Corner stones laid header and stretcher (sangi-zumi).
        count = round(height / 0.62)
        for k in range(count):
            y0, y1 = height * k / count, height * (k + 1) / count
            g0, g1 = grow(k / count) + 0.04, grow((k + 1) / count) + 0.04
            for a in (-1, 1):
                for b in (-1, 1):
                    lx, lz = (1.5, 0.75) if k % 2 else (0.75, 1.5)

                    def corner(y, g):
                        x, z = a * (hx + g), b * (hz + g)
                        return [(part.ox + q, y, part.oz + r) for q, r in ((x, z), (x - a * lx, z), (x - a * lx, z - b * lz), (x, z - b * lz))]
                    part.loose(ISHIGAKI).hull(corner(y0 + 0.012, g0), corner(y1 - 0.012, g1), (1.15, 1.14, 1.1))
    return p


def _gate_door(part, x, z, width, height, y=0.0, face=1):
    """A two-leaved, iron-strapped door between heavy posts, facing +z (or -z)."""
    wood, half = part.loose(TIMBER), width / 2
    z0, z1 = sorted((z, z + face * 0.14))
    for sign in (-1, 1):
        a, b = sorted((x + sign * half, x + sign * (half + 0.36)))
        wood.box(a, b, y - 0.3, y + height + 0.1, z0 - 0.15, z1 + 0.15, POSTS)
        c, d = sorted((x + sign * 0.02, x + sign * half))
        wood.box(c, d, y + 0.05, y + height, z0, z1, (0.4, 0.33, 0.27), upright=True)
        if part.lod == 0:
            for k in range(5):
                h = y + height * (k + 0.5) / 5
                wood.box(c, d, h - 0.05, h + 0.05, z0 - 0.03, z1 + 0.03, IRON)
    wood.box(x - half - 0.5, x + half + 0.5, y + height, y + height + 0.4, z0 - 0.2, z1 + 0.2, POSTS)


# Buildings ----------------------------------------------------------------------------------------------------


def _part(lod):
    part = Part(lod)
    part.ox = part.oz = 0.0
    return part


def tenshu(lod):
    """16 x 16 x 33 m: a five-storeyed keep on its own stone base, entered through a gate in the base."""
    part = _part(lod)
    base = 6.0
    stone_base(part, 8.0, 8.0, base, 2.5)
    # The gate in the base: a stone cutting closed by a strapped door, under a small roof.
    part.loose(ISHIGAKI).box(-2.7, 2.7, -2.0, 3.9, 8.0, 10.3)
    _gate_door(part, 0, 10.32, 2.6, 2.9)
    part.oz = 9.6
    irimoya(part, 2.7, 0.8, 4.1, 0.55, 5.3, lift=0.14)
    part.oz = 0.0
    # Storey by storey: half size, floor, head, share of boards, and the roof over it.
    levels = [(7.7, 7.7, base, base + 4.3, 0.5), (6.75, 6.75, base + 5.3, base + 8.9, 0.42), (5.55, 5.55, base + 10.0, base + 13.3, 0.4),
              (4.35, 4.35, base + 14.4, base + 17.4, 0.0), (3.3, 3.3, base + 18.6, base + 21.6, 0.0)]
    for i, (hx, hz, y0, y1, boards) in enumerate(levels):
        # The walls run on down behind the roof below.
        faces = storey(part, hx, hz, y0 - (0 if i == 0 else 1.3), y1, 0)
        if boards:
            top = y0 + (y1 - y0) * boards
            for face in faces:
                face.box(TIMBER, -hx - 0.05, hx + 0.05, y0 - (0 if i == 0 else 0.3), top, -0.02, 0.06, BOARDS)
                if lod == 0:
                    count = round(hx * 2 / 0.95)
                    for k in range(count + 1):
                        s = -hx + 2 * hx * k / count
                        face.box(TIMBER, s - 0.035, s + 0.035, y0 - 0.3, top, 0.05, 0.1, (0.14, 0.13, 0.12))
                    face.box(TIMBER, -hx - 0.08, hx + 0.08, top - 0.03, top + 0.06, 0.0, 0.13, (0.14, 0.13, 0.12))
        for f, face in enumerate(faces):
            if i < 3:
                spots = {0: (-5.4, -1.9, 1.9, 5.4), 1: (-4.6, 0.0, 4.6), 2: (-3.4, 0.0, 3.4)}[i]
                sill = y0 + (y1 - y0) * boards + 0.35
                for s in spots:
                    renji(face, s, sill, 1.5, 1.15)
                kinds = ("slot", "square", "triangle")
                gaps = [(a + b) / 2 for a, b in zip(spots, spots[1:])]
                for k, s in enumerate(gaps):
                    for q in (-0.45, 0.45):
                        sama(face, s + q, sill + 0.1, kinds[(k + i) % 3])
            elif i == 3:
                for s in (-2.3, 2.3):
                    katomado(face, s, y0 + 0.75, 1.0, 1.45)
                renji(face, 0, y0 + 0.9, 1.3, 1.1)
            else:
                # The top room opens on its gallery.
                for s in (-1.9, 1.9):
                    katomado(face, s, y0 + 0.75, 0.95, 1.5)
                face.box(TIMBER, -0.95, 0.95, y0 + 0.1, y0 + 2.2, -0.02, 0.06, (0.3, 0.26, 0.22), upright=True)
        if i < 4:
            nx_, nz_, ny, *_ = levels[i + 1]
            skirt(part, hx, hz, y1, 1.35 - 0.1 * i, ny - y1 + 0.35, nx_ - 0.05, nz_ - 0.05, lift=0.42 - 0.04 * i)
    # Gables, alternating from roof to roof.
    y = [level[3] for level in levels]
    for nx, nz in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        front = nz != 0
        if front:
            for s in (-3.3, 3.3):
                chidori(part, s * nz, nz * (7.9), 0, nz, 4.4, y[0] - 0.02, 2.4, 2.0)
            karahafu(part, 0, nz * 7.75, 0, nz, 5.0, y[1] - 0.05, 1.5, 2.2)
            chidori(part, 0, nz * 5.9, 0, nz, 4.4, y[2] - 0.05, 2.3, 1.7)
        else:
            chidori(part, nx * 8.0, 0, nx, 0, 6.4, y[0] - 0.02, 3.3, 2.4)
            chidori(part, nx * 6.0, 0, nx, 0, 4.2, y[2] - 0.05, 2.2, 1.7)
    # The gallery and its rail.
    if lod < 2:
        floor, g = base + 18.55, 4.05
        wood = part.loose(TIMBER)
        wood.box(-g, g, floor - 0.14, floor, -g, g, (0.3, 0.26, 0.22))
        for face in part.faces(None, -g, g, -g, g):
            for h in (0.45, 0.85):
                face.box(TIMBER, -g - 0.15, g + 0.15, floor + h - 0.04, floor + h + 0.04, -0.12, -0.04, (0.34, 0.14, 0.1))
            for k in range(9 if lod == 0 else 5):
                s = -g + 0.08 + (2 * g - 0.16) * k / (8 if lod == 0 else 4)
                face.box(TIMBER, s - 0.05, s + 0.05, floor, floor + 0.92, -0.13, -0.03, (0.34, 0.14, 0.1))
    irimoya(part, 3.3, 3.3, y[4], 1.35, base + 26.0, "x", lift=0.42, fish=GOLD)
    return part


def small_tenshu(lod):
    """9 x 9 x 19 m: the lesser keep, three storeys on its base."""
    part = _part(lod)
    base = 4.0
    stone_base(part, 4.5, 4.5, base, 1.5)
    part.loose(ISHIGAKI).box(-1.9, 1.9, -2.0, 2.9, 4.4, 5.85)
    _gate_door(part, 0, 5.87, 1.7, 2.1)
    levels = [(4.3, base, base + 3.7, 0.5), (3.5, base + 4.7, base + 7.7, 0.4), (2.6, base + 8.8, base + 11.3, 0.0)]
    for i, (h, y0, y1, boards) in enumerate(levels):
        faces = storey(part, h, h, y0 - (0 if i == 0 else 1.2), y1, 0)
        top = y0 + (y1 - y0) * boards
        for face in faces:
            if boards:
                face.box(TIMBER, -h - 0.05, h + 0.05, y0 - (0 if i == 0 else 0.3), top, -0.02, 0.06, BOARDS)
                if lod == 0:
                    face.box(TIMBER, -h - 0.08, h + 0.08, top - 0.03, top + 0.06, 0.0, 0.13, (0.14, 0.13, 0.12))
            if i < 2:
                for s in ((-2.3, 2.3) if i == 0 else (-1.6, 1.6)):
                    renji(face, s, top + 0.35, 1.35, 1.0)
                sama(face, -0.4, top + 0.4, "slot")
                sama(face, 0.4, top + 0.4, "triangle")
            else:
                for s in (-1.35, 1.35):
                    katomado(face, s, y0 + 0.6, 0.85, 1.3)
        if i < 2:
            n = levels[i + 1]
            skirt(part, h, h, y1, 1.1, n[1] - y1 + 0.3, n[0] - 0.05, n[0] - 0.05, lift=0.32)
    for nz in (-1, 1):
        chidori(part, 0, nz * 4.4, 0, nz, 4.0, levels[0][2], 2.1, 1.6)
    for nx in (-1, 1):
        chidori(part, nx * 3.6, 0, nx, 0, 3.0, levels[1][2], 1.6, 1.3)
    irimoya(part, 2.6, 2.6, levels[2][2], 1.1, base + 14.6, "z", lift=0.32, fish=GOLD)
    return part


def corner_yagura(lod):
    """8 x 8 x 9 m, y = 0 at the head of the wall it stands on: a two-storeyed corner turret, boarded below, with
    stone-dropping bays over the field."""
    part = _part(lod)
    levels = [(3.8, 0.0, 3.1, 0.5), (2.8, 4.1, 6.4, 0.0)]
    for i, (h, y0, y1, boards) in enumerate(levels):
        faces = storey(part, h, h, y0 - (0.3 if i == 0 else 1.2), y1, 0)
        top = y0 + (y1 - y0) * boards
        for f, face in enumerate(faces):
            if boards:
                face.box(TIMBER, -h - 0.05, h + 0.05, y0 - 0.1, top, -0.02, 0.06, BOARDS)
                if lod == 0:
                    for k in range(9):
                        s = -h + 2 * h * k / 8
                        face.box(TIMBER, s - 0.035, s + 0.035, y0 - 0.1, top, 0.05, 0.1, (0.14, 0.13, 0.12))
                    face.box(TIMBER, -h - 0.08, h + 0.08, top - 0.03, top + 0.06, 0.0, 0.13, (0.14, 0.13, 0.12))
            if f == 1 and i == 0:
                # The door on the wall's own walk, to the rear.
                face.box(TIMBER, -0.6, 0.6, 0.05, 1.95, 0.05, 0.14, (0.4, 0.33, 0.27), upright=True)
                continue
            for s in ((-2.2, 2.2) if i == 0 else (-1.25, 1.25)):
                renji(face, s, top + 0.35 if boards else y0 + 0.7, 1.25, 0.95)
            sama(face, -0.35, top + 0.35 if boards else y0 + 0.7, "slot")
            sama(face, 0.35, top + 0.35 if boards else y0 + 0.7, "square")
            if i == 0 and f != 1 and lod < 2:
                # Ishi-otoshi: a flared bay over the stonework.
                face.part.loose(SHIKKUI).hull(
                    [face.at(-0.95, 0.15, 0), face.at(0.95, 0.15, 0), face.at(0.95, 0.15, 0.65), face.at(-0.95, 0.15, 0.65)],
                    [face.at(-0.95, 1.7, 0), face.at(0.95, 1.7, 0), face.at(0.95, 1.7, 0.1), face.at(-0.95, 1.7, 0.1)])
    skirt(part, 3.8, 3.8, 3.1, 1.0, 1.35, 2.75, 2.75, lift=0.3)
    chidori(part, 0, 3.95, 0, 1, 3.2, 3.1, 1.75, 1.4)
    irimoya(part, 2.8, 2.8, 6.4, 1.05, 9.0, "x", lift=0.32, fish=TILE_FISH if lod == 0 else None)
    return part


def _long(lod, hx, hz, base, head, top, boards, windows, doors, back=(), out=0.75):
    """A long, single-storeyed house: stone footing, boards and plaster, a hipped-and-gabled roof."""
    part = _part(lod)
    part.loose(ISHIGAKI).hull([(a * (hx + 0.35), -2.0, b * (hz + 0.35)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))],
                              [(a * (hx + 0.08), base, b * (hz + 0.08)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    front, rear, right, left = storey(part, hx, hz, base, head, boards)
    sill = base + (head - base) * boards + 0.3
    for s in windows:
        renji(front, s, sill, 1.3, 0.85)
    for s in back:
        renji(rear, s, sill, 1.2, 0.75)
    for face in (right, left):
        renji(face, 0, sill, 1.2, 0.75)
    for s, w in doors:
        front.box(TIMBER, s - w / 2, s + w / 2, base + 0.02, base + 2.05, 0.04, 0.12, (0.45, 0.38, 0.32), upright=True)
        if lod < 2:
            front.box(TIMBER, s - w / 2 - 0.14, s + w / 2 + 0.14, base + 2.05, base + 2.22, 0.0, 0.18, POSTS)
            for q in (s - w / 2 - 0.14, s + w / 2, s - 0.03):
                front.box(TIMBER, q, q + (0.14 if q != s - 0.03 else 0.06), base, base + 2.05, 0.0, 0.17, POSTS)
            if base > 0.3:
                front.box(ISHIGAKI, s - w / 2 - 0.3, s + w / 2 + 0.3, -1.0, base * 0.5, 0.0, 0.7, (1.1, 1.08, 1.04))
    irimoya(part, hx, hz, head, out, top, "x", lift=0.2)
    return part


def tamon(lod):
    """20 x 4.2 x 6.4 m: a long turret, a store and firing gallery in one."""
    part = _long(lod, 9.7, 1.85, 1.1, 4.1, 6.0, 0.5, (-7.6, -2.6, 2.6, 7.6), ((-5.1, 1.4), (0.0, 1.4), (5.1, 1.4)),
                 (-8, -4.8, -1.6, 1.6, 4.8, 8), out=0.7)
    return part


def nagaya(lod):
    """18 x 6 x 6 m: a row house of retainers' lodgings, a door and a window to each."""
    part = _long(lod, 8.7, 2.65, 0.45, 3.2, 5.9, 0.45, (-7.4, -3.0, 1.4, 5.8), ((-5.4, 1.2), (-1.0, 1.2), (3.4, 1.2), (7.6, 1.2)),
                 (-6.5, -2.2, 2.2, 6.5))
    if lod < 2:
        # A shallow pent roof shelters the doors.
        z = 2.65
        part.loose(KAWARA).sheet([[(-8.7, 2.62, z + 1.05), (8.7, 2.62, z + 1.05)], [(-8.7, 3.0, z), (8.7, 3.0, z)]],
                                 [[(-8.7, 0), (8.7, 0)], [(-8.7, 1.1), (8.7, 1.1)]])
        part.loose(TIMBER).box(-8.7, 8.7, 2.5, 2.6, z, z + 1.02, POSTS)
        for k in range(5):
            x = -8.55 + 17.1 * k / 4
            part.loose(TIMBER).box(x - 0.07, x + 0.07, 0.0, 2.55, z + 0.86, z + 1.0, POSTS)
    return part


def kura(lod):
    """6 x 4.5 x 6 m: a fireproof storehouse in thick plaster, its foot of tiles set in raised joints (namako)."""
    part = _part(lod)
    hx, hz, head = 2.75, 2.0, 4.1
    part.loose(ISHIGAKI).hull([(a * (hx + 0.3), -2.0, b * (hz + 0.3)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))],
                              [(a * (hx + 0.12), 0.35, b * (hz + 0.12)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    faces = storey(part, hx, hz, 0.35, head)
    for face, half in zip(faces, (hx, hx, hz, hz)):
        face.box(TIMBER, -half - 0.04, half + 0.04, 0.35, 1.6, -0.02, 0.05, (0.22, 0.23, 0.26))
        if lod == 0:
            cell = 0.42
            for i in range(-12, 13):
                for sign in (-1, 1):
                    # Diagonal joints, clipped to the band.
                    s0, s1 = i * cell, i * cell + sign * 1.25
                    lo, hi = max(-half, min(s0, s1)), min(half, max(s0, s1))
                    if hi - lo < 0.15:
                        continue
                    def y_at(s):
                        return 0.35 + (s - s0) / (s1 - s0) * 1.25
                    a, b = (lo, y_at(lo)), (hi, y_at(hi))
                    part.loose(SHIKKUI).beam(face.at(a[0], a[1], 0.05), face.at(b[0], b[1], 0.05), 0.05, 0.05,
                                             WHITE, side=(face.nx, 0, face.nz))
        if lod < 2:
            face.box(SHIKKUI, -half - 0.06, half + 0.06, 1.58, 1.7, -0.02, 0.1)
            face.box(SHIKKUI, -half - 0.1, half + 0.1, head - 0.4, head, -0.02, 0.14, (0.94, 0.94, 0.94))
    front, rear, right, left = faces
    # Thick stepped doors, one leaf open on a grille.
    front.box(TIMBER, -0.62, 0.62, 0.4, 2.4, 0.0, 0.08, HOLLOW)
    front.box(SHIKKUI, -0.85, 0.85, 2.4, 2.62, 0.0, 0.22)
    if lod < 2:
        for sign in (-1, 1):
            a, b = sorted((sign * 0.66, sign * 1.32))
            front.box(SHIKKUI, a, b, 0.42, 2.4, 0.08, 0.3, (0.95, 0.95, 0.95))
            c, d = sorted((sign * 0.74, sign * 1.24))
            front.box(TIMBER, c, d, 0.5, 2.32, 0.28, 0.33, (0.15, 0.15, 0.17))
        for k in range(5 if lod == 0 else 0):
            q = -0.5 + 0.25 * k
            front.box(TIMBER, q - 0.03, q + 0.03, 0.4, 2.4, 0.07, 0.12, POSTS)
        front.box(ISHIGAKI, -0.9, 0.9, -1.0, 0.3, 0.0, 0.75, (1.1, 1.08, 1.04))
    for face in (right, left):
        renji(face, 0, 2.7, 0.75, 0.7, bars=3)
    # A plain gabled roof held clear of the plaster.
    for sign in (-1, 1):
        rows = [[(x, 4.0 + 2.05 * _curve(t, 0.05), sign * (hz + 0.6) * (1 - t)) for x in (-hx - 0.55, hx + 0.55)] for t in (0, 0.5, 1)]
        uvs = [[(x, 3.3 * t) for x in (-3.3, 3.3)] for t in (0, 0.5, 1)]
        part.loose(KAWARA).sheet(rows, uvs)
        part.loose(SHIKKUI).sheet([[(x, y - 0.18, z) for x, y, z in row] for row in rows], uvs, SOFFIT, up=False)
    for sign in (-1, 1):
        ring = [(-hz, head - 0.05), (hz, head - 0.05), (0, 5.8)]
        part.loose(SHIKKUI).hull([(sign * (hx - 0.2), y, z) for z, y in ring], [(sign * hx, y, z) for z, y in ring])
    _main_ridge(part, hx + 0.5, 6.0, height=0.3)
    return part


def goten(lod):
    """18 x 12 x 9 m: the lord's residence: shoin rooms behind sliding screens, a veranda round them, a porch of state
    under an undulating gable."""
    part = _part(lod)
    hx, hz, floor, head = 7.6, 4.6, 0.75, 4.0
    part.loose(ISHIGAKI).box(-hx - 0.2, hx + 0.2, -2.0, 0.15, -hz - 0.2, hz + 0.2, WORN)
    faces = storey(part, hx, hz, floor, head)
    wood = part.loose(TIMBER)
    v = 1.15
    # The veranda on its short posts, under the eaves.
    wood.box(-hx - v, hx + v, floor - 0.14, floor, -hz - v, hz + v, CEDAR)
    if lod < 2:
        for x0 in range(9):
            x = -hx - v + 0.12 + (2 * (hx + v) - 0.24) * x0 / 8
            for z in (-hz - v + 0.1, hz + v - 0.1):
                wood.box(x - 0.08, x + 0.08, -0.6, head - 0.35, z - 0.08, z + 0.08, POSTS)
        for z0 in range(1, 5):
            z = -hz - v + (2 * (hz + v)) * z0 / 5
            for x in (-hx - v + 0.1, hx + v - 0.1):
                wood.box(x - 0.08, x + 0.08, -0.6, head - 0.35, z - 0.08, z + 0.08, POSTS)
    for face, half in zip(faces, (hx, hx, hz, hz)):
        bays = round(half * 2 / 1.9)
        for k in range(bays):
            a, b = -half + 2 * half * k / bays, -half + 2 * half * (k + 1) / bays
            # Shoji: a paper screen over a boarded foot, latticed.
            face.box(TIMBER, a + 0.09, b - 0.09, floor, floor + 0.6, 0.0, 0.05, CEDAR)
            if lod == 0:
                for i in range(1, 6):
                    q = a + (b - a) * i / 6
                    face.box(TIMBER, q - 0.012, q + 0.012, floor + 0.6, floor + 2.0, 0.0, 0.03, (0.5, 0.42, 0.34))
                for i in range(1, 5):
                    h = floor + 0.6 + 1.4 * i / 5
                    face.box(TIMBER, a + 0.09, b - 0.09, h - 0.012, h + 0.012, 0.0, 0.03, (0.5, 0.42, 0.34))
        if lod < 2:
            for k in range(bays + 1):
                s = -half + 2 * half * k / bays
                face.box(TIMBER, s - 0.09, s + 0.09, floor, head, -0.02, 0.09, POSTS)
            face.box(TIMBER, -half, half, floor + 2.0, floor + 2.15, -0.02, 0.1, POSTS)
            face.box(TIMBER, -half, half, head - 0.16, head, -0.02, 0.1, POSTS)
    irimoya(part, hx, hz, head, 1.75, 9.0, "x", lift=0.3)
    # The kurumayose porch.
    if lod < 2:
        for x in (-5.6, -2.6):
            wood.box(x - 0.13, x + 0.13, -0.6, 3.55, 5.78, 6.02, POSTS)
        wood.box(-5.9, -2.3, 3.3, 3.62, 5.76, 6.0, POSTS)
        wood.box(-5.6, -2.6, 0.2, 0.42, hz + v, 5.98, CEDAR)
    karahafu(part, -4.1, 6.15, 0, 1, 5.0, 3.6, 1.45, 3.0)
    return part


def bansho(lod):
    """5 x 5 x 4.6 m: the gate guard's lodge, open at the front under deep eaves."""
    part = _part(lod)
    hx, hz = 2.1, 1.5
    part.oz = -0.45
    part.loose(ISHIGAKI).box(-hx - 0.25, hx + 0.25, -2.0, 0.3, -0.45 - hz - 0.25, -0.45 + hz + 0.25)
    front, rear, right, left = storey(part, hx, hz, 0.3, 2.9, 0.45)
    front.box(TIMBER, -1.9, 0.5, 0.95, 2.2, 0.05, 0.09, HOLLOW)
    if lod < 2:
        for k in range(9):
            q = -1.85 + 2.3 * k / 8
            front.box(TIMBER, q - 0.03, q + 0.03, 0.95, 2.2, 0.08, 0.13, POSTS)
        front.box(TIMBER, -2.0, 0.6, 0.8, 0.95, 0.0, 0.45, CEDAR)
        front.box(TIMBER, 0.85, 1.75, 0.32, 2.15, 0.04, 0.12, (0.45, 0.38, 0.32), upright=True)
        for x in (-2.0, 2.0):
            part.loose(TIMBER).box(x - 0.07, x + 0.07, -0.3, 2.6, 2.05, 2.19, POSTS)
        for k in range(4 if lod == 0 else 0):
            # Spears in their rack.
            part.loose(TIMBER).beam((1.95, 0.3, -0.9 + 0.3 * k), (2.18, 2.9, -0.9 + 0.3 * k), 0.045, color=OAK)
    renji(right, 0, 1.75, 0.9, 0.6)
    renji(left, 0, 1.75, 0.9, 0.6)
    part.oz = -0.05
    irimoya(part, hx, hz + 0.35, 2.9, 0.65, 4.7, "x", lift=0.15)
    return part


def yashiro(lod):
    """12 x 7 x 6.5 m: the castle's tutelary shrine: a raised sanctuary under a sweeping bark roof, a torii before it."""
    part = _part(lod)
    wood = part.loose(TIMBER)
    part.ox, part.oz = 1.9, -0.9
    x0, hx, hz, floor, head = 1.9, 2.3, 1.35, 1.0, 3.3
    part.loose(ISHIGAKI).box(x0 - hx - 0.8, x0 + hx + 0.8, -2.0, 0.3, -0.9 - hz - 0.7, -0.9 + hz + 1.9)
    faces = storey(part, hx, hz, floor, head)
    for face, half in zip(faces, (hx, hx, hz, hz)):
        for k in range(4 if half > 2 else 2):
            s = -half + 2 * half * k / (3 if half > 2 else 1)
            face.box(TIMBER, s - 0.1, s + 0.1, 0.2, head, -0.03, 0.09, VERMILION)
        for y in (floor + 0.05, 2.75, head - 0.1):
            face.box(TIMBER, -half, half, y - 0.08, y + 0.08, -0.02, 0.1, VERMILION)
    faces[0].box(TIMBER, -0.65, 0.65, floor + 0.12, 2.65, 0.0, 0.06, CEDAR, upright=True)
    wood.box(x0 - hx - 0.7, x0 + hx + 0.7, floor - 0.12, floor, -0.9 - hz - 0.5, -0.9 + hz + 0.75, CEDAR)
    if lod < 2:
        for k in range(5):
            y = floor * (1 - k / 5)
            wood.box(x0 - 0.8, x0 + 0.8, y - 0.14, y - 0.03, -0.9 + hz + 0.7 + 0.24 * k, -0.9 + hz + 1.0 + 0.24 * k, CEDAR)
        for x in (x0 - 1.05, x0 + 1.05):
            wood.box(x - 0.08, x + 0.08, 0.2, 2.75, 1.95, 2.11, VERMILION)
    # Nagare-zukuri: the front slope sweeps on over the steps.
    ridge = 5.6
    for sign, reach, low in ((1, 3.3, 2.75), (-1, 2.15, 3.25)):
        steps = 5 if lod == 0 else 2
        rows, uvs = [], []
        for k in range(steps + 1):
            t = k / steps
            y = low + (ridge - low) * (t - 0.24 * math.sin(math.pi * t))
            rows.append([(x0 + s * (hx + 0.75), y, -0.9 + sign * reach * (1 - t)) for s in (-1, 1)])
            uvs.append([(s * 3, 4 * t) for s in (-1, 1)])
        part.loose(THATCH).sheet(rows, uvs, (0.62, 0.52, 0.42))
        part.loose(THATCH).sheet([[(a, y - 0.22, z) for a, y, z in row] for row in rows], uvs, (0.45, 0.36, 0.28), up=False)
        for s in (0, 1):
            for a, b in zip(rows, rows[1:]):
                wood.hull([(a[s][0] + d, a[s][1] + h, a[s][2]) for d, h in ((-0.05, -0.28), (0.05, -0.28), (0.05, 0.03), (-0.05, 0.03))],
                          [(b[s][0] + d, b[s][1] + h, b[s][2]) for d, h in ((-0.05, -0.28), (0.05, -0.28), (0.05, 0.03), (-0.05, 0.03))], VERMILION)
    wood.box(x0 - hx - 0.8, x0 + hx + 0.8, ridge - 0.05, ridge + 0.28, -1.05, -0.75, BOARDS)
    if lod == 0:
        for sign in (-1, 1):
            x = x0 + sign * (hx + 0.5)
            wood.beam((x, ridge - 0.1, -1.4), (x, ridge + 1.0, -0.55), 0.09, 0.18, BOARDS, side=(1, 0, 0))
            wood.beam((x, ridge - 0.1, -0.4), (x, ridge + 1.0, -1.25), 0.09, 0.18, BOARDS, side=(1, 0, 0))
        for k in range(4):
            wood.beam((x0 - 1.5 + k, ridge + 0.38, -1.25), (x0 - 1.5 + k, ridge + 0.38, -0.55), 0.17, color=BOARDS)
    # The torii and a stone lantern stand to the left, on the way in.
    tx = -3.6
    for sign in (-1, 1):
        x = tx + sign * 1.25
        wood.tube(x, 1.6, [(-0.4, 0.17), (3.1, 0.13)], 8 if lod == 0 else 5, VERMILION)
    wood.box(tx - 1.65, tx + 1.65, 2.35, 2.55, 1.52, 1.68, VERMILION)
    wood.hull([(tx - 2.0, 3.08, 1.47), (tx + 2.0, 3.08, 1.47), (tx + 2.0, 3.08, 1.73), (tx - 2.0, 3.08, 1.73)],
              [(tx - 2.15, 3.36, 1.42), (tx + 2.15, 3.36, 1.42), (tx + 2.15, 3.36, 1.78), (tx - 2.15, 3.36, 1.78)], (0.5, 0.12, 0.07))
    stone = part.loose(ISHIGAKI)
    for x in (-5.2, -1.6):
        stone.tube(x, 2.4, [(-0.5, 0.3), (0.12, 0.28), (0.13, 0.11), (0.95, 0.1), (0.96, 0.26), (1.08, 0.26)], 6, (1.2, 1.18, 1.14))
        stone.tube(x, 2.4, [(1.08, 0.17), (1.38, 0.17)], 6, (0.9, 0.85, 0.6))
        stone.tube(x, 2.4, [(1.38, 0.4), (1.5, 0.3), (1.68, 0.07), (1.8, 0.03)], 6, (1.2, 1.18, 1.14))
    return part


# The gate -----------------------------------------------------------------------------------------------------

GATE_WALL = 5.0


def gate_passage(lod):
    """A turret gate's lower part, y = 0 at the road and 5 m (the wall's head) at its top; the City Editor stretches it
    to a higher wall. The road, 4.5 m wide, runs between two stone abutments and great posts, its doors open."""
    part = _part(lod)
    half = 2.25
    for sign in (-1, 1):
        # The abutment: a stone block, its face to the field curving out like the walls'.
        steps = (5, 2, 1)[lod]
        levels = [(-6.0, 2.3)] + [(GATE_WALL * k / steps, 2.0 * (1 - k / steps) ** 1.7) for k in range(steps + 1)]
        def ring(y, g):
            a, b = sorted((sign * (half + 0.42), sign * 5.6))
            return [(a, y, -2.4), (b, y, -2.4), (b, y, 2.3 + g * 0.45), (a, y, 2.3 + g * 0.45)]
        for (y0, g0), (y1, g1) in zip(levels, levels[1:]):
            part.loose(ISHIGAKI).hull(ring(y0, g0), ring(y1, g1))
        wood = part.loose(TIMBER)
        a, b = sorted((sign * half, sign * (half + 0.46)))
        wood.box(a, b, -0.4, 4.1, 1.35, 1.95, POSTS)
        c, d = sorted((sign * half, sign * (half + 0.36)))
        wood.box(c, d, -0.4, 4.1, -1.9, -1.45, POSTS)
        if lod < 2:
            # A leaf swung back along the passage, strapped with iron.
            e, f = sorted((sign * (half - 0.02), sign * (half - 0.16)))
            wood.box(e, f, 0.1, 3.7, -0.75, 1.3, (0.4, 0.33, 0.27), upright=True)
            if lod == 0:
                for k in range(6):
                    y = 0.35 + 0.62 * k
                    wood.box(min(e, f) - 0.02, max(e, f) + 0.02, y - 0.05, y + 0.05, -0.75, 1.3, IRON)
                wood.box(a - 0.03, b + 0.03, 0.0, 0.5, 1.32, 1.98, IRON)
    part.loose(ISHIGAKI).box(-half - 0.45, half + 0.45, -6.0, -0.03, -2.4, 2.3, WORN)
    wood = part.loose(TIMBER)
    wood.box(-half - 0.6, half + 0.6, 3.8, 4.45, 1.3, 2.0, POSTS)
    wood.box(-half - 0.5, half + 0.5, 3.9, 4.35, -1.95, -1.4, POSTS)
    for k in range(6 if lod == 0 else 3):
        x = -half + 2 * half * k / (5 if lod == 0 else 2)
        wood.box(x - 0.14, x + 0.14, 4.4, 4.8, -2.7, 2.7, OLD_OAK)
    wood.box(-half - 0.45, half + 0.45, 4.78, GATE_WALL, -2.4, 2.3, OLD_OAK)
    return part


def gate_yagura(lod):
    """The gallery over the passage and its abutments, y = 0 at the wall's head: 11.6 x 5.4 x 6 m."""
    part = _part(lod)
    hx, hz, head = 5.7, 2.55, 3.0
    part.loose(TIMBER).box(-hx - 0.12, hx + 0.12, -0.18, 0.1, -hz - 0.12, hz + 0.12, POSTS)
    faces = storey(part, hx, hz, 0.0, head, 0.42)
    front, rear, right, left = faces
    for s in (-4.4, -1.5, 1.5, 4.4):
        renji(front, s, 1.55, 1.7, 0.95, bars=7)
    for s in (-3.6, 0, 3.6):
        renji(rear, s, 1.55, 1.4, 0.85)
        for q in (-1.5,):
            sama(front, s + q, 1.6, "slot")
    for face in (right, left):
        face.box(TIMBER, -0.55, 0.55, 0.1, 1.95, 0.05, 0.13, (0.45, 0.38, 0.32), upright=True)
    if lod < 2:
        front.box(TIMBER, -1.0, 1.0, 0.05, 0.16, 0.1, 0.6, POSTS)
    irimoya(part, hx, hz, head, 0.95, 5.9, "x", lift=0.3, fish=TILE_FISH)
    return part


def koraimon(lod):
    """A light outer gate, 5.5 m wide and 5.4 m high: two great posts and a lintel under a tiled gable, and behind them
    a lower roof over each open leaf (y = 0 at the road, the field at +z)."""
    part = _part(lod)
    wood, half = part.loose(TIMBER), 2.25
    part.loose(ISHIGAKI).box(-half - 0.5, half + 0.5, -4.0, 0.03, -2.3, 1.5, WORN)
    for sign in (-1, 1):
        a, b = sorted((sign * half, sign * (half + 0.44)))
        wood.box(a, b, -0.3, 4.05, 0.18, 0.62, POSTS)
        # The post behind, tied to the great one by two rails.
        c, d = sorted((sign * (half + 0.04), sign * (half + 0.3)))
        wood.box(c, d, -0.3, 2.95, -1.95, -1.69, POSTS)
        if lod < 2:
            for y in (1.0, 2.55):
                e, f = sorted((sign * (half + 0.1), sign * (half + 0.22)))
                wood.box(e, f, y, y + 0.22, -1.75, 0.25, POSTS)
            # The leaf, swung in beneath its roof.
            e, f = sorted((sign * (half - 0.04), sign * (half - 0.17)))
            wood.box(e, f, 0.12, 2.85, -2.0, 0.15, (0.4, 0.33, 0.27), upright=True)
        if lod == 0:
            for y in (0.45, 1.15, 1.85, 2.55):
                wood.box(min(e, f) - 0.025, max(e, f) + 0.025, y - 0.05, y + 0.05, -2.0, 0.15, IRON)
            wood.box(a - 0.02, b + 0.02, 0.0, 0.45, 0.16, 0.64, IRON)
            wood.box(a - 0.02, b + 0.02, 3.2, 3.32, 0.16, 0.64, IRON)
    wood.box(-half - 0.6, half + 0.6, 3.35, 3.95, 0.14, 0.66, POSTS)
    if lod < 2:
        for k in range(4 if lod == 0 else 2):
            x = -2.1 + 4.2 * k / (3 if lod == 0 else 1)
            wood.box(x - 0.11, x + 0.11, 3.8, 3.98, -0.75, 1.55, POSTS)
        for z in (-0.72, 1.52):
            wood.box(-half - 0.75, half + 0.75, 3.9, 4.06, z - 0.09, z + 0.09, POSTS)

    def roof(x0, x1, z0, z1, eave, ridge, axis):
        """A plain two-sided roof, its ridge along x or z."""
        steps = (4, 2, 1)[lod]
        middle = (z0 + z1) / 2 if axis == "x" else (x0 + x1) / 2
        reach = (z1 - z0) / 2 if axis == "x" else (x1 - x0) / 2
        for sign in (-1, 1):
            rows, uvs = [], []
            for k in range(steps + 1):
                t = k / steps
                y, off = eave + (ridge - eave) * _curve(t, 0.1), middle + sign * reach * (1 - t)
                rows.append([(x, y, off) for x in (x0, x1)] if axis == "x" else [(off, y, z) for z in (z0, z1)])
                lo, hi = (x0, x1) if axis == "x" else (z0, z1)
                uvs.append([(lo, reach * 1.2 * t), (hi, reach * 1.2 * t)])
            part.loose(KAWARA).sheet(rows, uvs)
            if lod < 2:
                part.loose(SHIKKUI).sheet([[(x, y - 0.13, z) for x, y, z in row] for row in rows], uvs, SOFFIT, up=False)
                for end in (0, 1):
                    for a, b in zip(rows, rows[1:]):
                        p0, p1 = a[end], b[end]
                        wood.beam((p0[0], p0[1] - 0.1, p0[2]), (p1[0], p1[1] - 0.1, p1[2]), 0.08, 0.2, POSTS,
                                  side=(1.0, 0.0, 0.0) if axis == "x" else (0.0, 0.0, 1.0))
        p = part.loose(KAWARA)
        w, h = 0.13, 0.24
        if axis == "x":
            p.box(x0 - 0.02, x1 + 0.02, ridge - 0.08, ridge + h, middle - w, middle + w, RIDGE)
            for x in (x0 - 0.02, x1 + 0.02):
                p.box(x - 0.09, x + 0.09, ridge - 0.12, ridge + h + 0.16, middle - w - 0.07, middle + w + 0.07, (0.65, 0.65, 0.68))
        else:
            p.box(middle - w, middle + w, ridge - 0.08, ridge + h * 0.8, z0 - 0.02, z1 + 0.02, RIDGE)

    roof(-half - 0.85, half + 0.85, -1.05, 1.85, 4.1, 5.15, "x")
    for sign in (-1, 1):
        x = sign * (half + 0.02)
        roof(x - 0.75, x + 0.75, -2.35, -0.5, 2.95, 3.42, "z")
    return part


def loophole(lod, kind):
    """A loophole on a plastered wall's field face (z = 0), y = 0 at its foot."""
    part = _part(lod)
    shape = {"square": [(-0.14, 0), (0.14, 0), (0.14, 0.28), (-0.14, 0.28)], "triangle": [(-0.2, 0), (0.2, 0), (0, 0.34)],
             "slot": [(-0.09, -0.12), (0.09, -0.12), (0.09, 0.5), (-0.09, 0.5)]}[kind]
    face = part.face(None, 0, 0, 0, 1)
    if lod < 2:
        middle = sum(y for _, y in shape) / len(shape)
        face.prism(SHIKKUI, [(x * 1.4, middle + (y - middle) * 1.4) for x, y in shape], -0.05, 0.012, (0.9, 0.9, 0.9))
    face.prism(TIMBER, shape, -0.05, 0.018, HOLLOW)
    return part


SHIRO_BUILDINGS = {
    "shiro.tenshu": (tenshu, (16, 33, 16)),
    "shiro.small-tenshu": (small_tenshu, (9, 19, 9)),
    "shiro.tamon-yagura": (tamon, (20, 6.4, 4.2)),
    "shiro.nagaya": (nagaya, (18, 6, 6)),
    "shiro.kura": (kura, (6, 6, 4.5)),
    "shiro.goten": (goten, (18, 9, 12)),
    "shiro.bansho": (bansho, (5, 4.7, 5)),
    "shiro.yashiro": (yashiro, (12, 6.5, 7)),
    "shiro.well": (lambda lod: well_cistern(lod, KAWARA), (5, 4.5, 5)),
}
SHIRO_WORKS = {
    "shiro.corner-yagura": corner_yagura,
    "shiro.gate-passage": gate_passage,
    "shiro.koraimon": koraimon,
    "shiro.gate-yagura": gate_yagura,
    "shiro.loophole-square": lambda lod: loophole(lod, "square"),
    "shiro.loophole-triangle": lambda lod: loophole(lod, "triangle"),
    "shiro.loophole-slot": lambda lod: loophole(lod, "slot"),
}
