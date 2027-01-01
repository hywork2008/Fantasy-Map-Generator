"""The clipped hedges (ikegaki) round Japanese homesteads and the compounds of a lord's men.

A hedge is laid end to end along x in runs, which all end in the same plain section so that any run meets any other, either
way round; an end piece, its open side at x = 0, closes a hedge at a gate and turns it at a corner, where two of them lie
through each other. `plain` stands on the ground. `bank` stands on a low earthen bank, as before the samurai houses of
Hirosaki and Kakunodate. The kind is an evergreen, such as spindle or oak, which looks alike all year. The sizes are
interpretive.
"""

import math

from mathutils import Vector, noise

from carpentry import EARTH, Build, scaled
from common import TILE_METERS
from model import blender

LEAVES = "ikegaki"
RUN = 6.0
SHORT = 2.0

# Metres. `foot`: half the width of the ground it takes; `base`: the bank's top; `low`, `belly`, `high`: half the hedge's
# width at its foot, at its middle and under its shoulders; `out`: how far short of an end piece's end the leaves stop.
HEDGES = {
    "bank": {"foot": 0.8, "base": 0.36, "low": 0.4, "belly": 0.47, "high": 0.41, "top": 1.75, "out": 0.3},
    "plain": {"foot": 0.35, "base": 0.0, "low": 0.27, "belly": 0.33, "high": 0.28, "top": 1.35, "out": 0.02},
}
# Multipliers on the leaves' map, which the file holds below 1: the shaded body, and sprigs of old and of young leaves.
BODY = (0.74, 0.7, 0.58)
OLD = (0.8, 0.8, 0.64)
YOUNG = (1.0, 0.98, 0.72)
SOIL = (0.52, 0.46, 0.36)
TURF = (1.0, 0.86, 0.6)
# How deep the earth and the stems go, for ground that falls away.
DEPTH = 0.9


def _profile(spec, lod):
    """The hedge's section as (out from its middle, height), up the -z side, over the top and down."""
    base, top = spec["base"] - 0.04, spec["top"] - 0.05
    tall, round_ = top - base, 0.13 if lod < 2 else 0.1
    side = [(spec["low"], base - (0 if spec["base"] else DEPTH))]
    if lod < 2:
        rows = (0.1, 0.3, 0.5, 0.7, 0.86) if lod == 0 else (0.35, 0.72)
        for k in rows:
            wide = spec["low"] + (spec["belly"] - spec["low"]) * math.sin(math.pi * min(1, k / 0.9) * 0.62) if k < 0.72 else spec["high"] + (spec["belly"] - spec["high"]) * (1 - k) * 2
            side.append((wide, base + tall * k))
    side += [(spec["high"], top - round_), (spec["high"] - round_ * 0.3, top - round_ * 0.3), (spec["high"] - round_, top)] if lod == 0 else [(spec["high"], top - round_), (spec["high"] - round_, top)]
    middle = [(0.0, top + 0.01)] if lod < 2 else []
    return [(-z, y) for z, y in side] + middle + [(z, y) for z, y in reversed(side)]


def _bump(p, seed):
    """How far the clipped face stands out of its plane, metres."""
    q = Vector(p) + Vector((seed * 7.3, seed * 3.1, 0))
    return 0.06 * noise.noise(q * 1.3) + 0.045 * noise.noise(q * 3.7)


class Skin:
    """The hedge's leafy face: a grid of points, a row of them across it at each place along it."""

    def __init__(self, part, rows, centre_y):
        self.part, self.rows = part, rows
        pieces = part.loose(LEAVES)
        # Along each line of the grid, so that the leaves are not drawn out where an end closes.
        arcs = [[rows[0][0][0]] * len(rows[0])]
        for row, after in zip(rows, rows[1:]):
            arcs.append([arc + math.dist(p, q) for arc, p, q in zip(arcs[-1], row, after)])
        verts = [[pieces.bm.verts.new(blender(*p)) for p in row] for row in rows]
        self.quads = []
        for i in range(len(rows) - 1):
            for j in range(len(rows[0]) - 1):
                corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
                if (verts[i][j].co - verts[i + 1][j + 1].co).length < 1e-4:
                    continue
                face = pieces.bm.faces.new([verts[a][b] for a, b in corners])
                face.normal_update()
                middle = face.calc_center_median()
                spine = blender(min(rows[i][0][0], rows[-1][0][0] - 0.3) if part.closed else rows[i][0][0], centre_y, 0)
                if face.normal.dot(middle - spine) < 0:
                    face.normal_flip()
                for loop in face.loops:
                    a, b = next(c for c in corners if verts[c[0]][c[1]] is loop.vert)
                    low = rows[a][b][1]
                    loop[pieces.uv].uv = (arcs[a][b] / TILE_METERS, rows_length(rows[0], b) / TILE_METERS)
                    # Darker towards its foot, where the sun and the shears come least.
                    k = 0.74 + 0.26 * min(1, max(0, (low - 0.2) / 1.1))
                    loop[pieces.color] = (*scaled(BODY, k), 1.0)
                self.quads.append(([rows[a][b] for a, b in corners], face.normal.copy(), face.calc_area()))


def rows_length(row, upto):
    return sum(math.dist(row[k], row[k + 1]) for k in range(upto))


def _sprigs(part, skin, per_m2, size, least_y):
    """Leaf sprays that stand out of the clipped face and break its outline."""
    rng, pieces = part.rng, part.loose(LEAVES)
    for corners, normal, area in skin.quads:
        want = area * per_m2
        for _ in range(int(want) + (rng.random() < want % 1)):
            s, t = rng.random(), rng.random()
            low = [a + (b - a) * s for a, b in zip(corners[0], corners[3])]
            high = [a + (b - a) * s for a, b in zip(corners[1], corners[2])]
            at = [a + (b - a) * t for a, b in zip(low, high)]
            if at[1] < least_y:
                continue
            # Out of the face, and somewhat upwards, in the model's own axes.
            out = Vector((normal.x, normal.z, -normal.y))
            facing = (out + Vector((rng.uniform(-0.65, 0.65), rng.uniform(-0.25, 0.75), rng.uniform(-0.65, 0.65)))).normalized()
            along = facing.cross(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))).normalized()
            across = facing.cross(along)
            long, wide = size * rng.uniform(0.7, 1.3), size * rng.uniform(0.32, 0.5)
            o = Vector(at) + out * rng.uniform(0.0, 0.3) * size
            young = rng.random() < 0.1 + 0.3 * max(0, out.y)
            color = part.tone(YOUNG if young else OLD, 0.2)
            color = tuple(min(1.0, c * (0.74 + 0.26 * min(1, max(0, (at[1] - 0.2) / 1.1)))) for c in color)
            ring = [o - along * long / 2, o + across * wide / 2 - along * long * 0.08, o + along * long / 2, o - across * wide / 2 - along * long * 0.08]
            pieces.face([tuple(p) for p in ring], color, centre=tuple(o - facing))


def _bank(part, spec, x0, x1, closed):
    """The bank under it, worn and grown with grass; its end slopes as its sides do."""
    if not spec["base"]:
        return
    earth, foot, base = part.loose(EARTH), spec["foot"], spec["base"]
    half, tip = foot - 0.27, x1 - (0.27 if closed else 0.0)
    step = (0.5, 1.5, 99)[part.lod]
    count = max(1, round((x1 - x0) / step))

    def ring(k):
        """The section at the k-th place: foot, top, top, foot, uneven but where it meets another piece."""
        s = k / count
        x, free = x0 + (tip - x0) * s, 0.0 if k == 0 or k == count else 1.0
        wob = [free * 0.05 * noise.noise(Vector((x * 1.7 + part.turn, j * 5.0, 0))) for j in range(4)]
        reach = x0 + (x1 - x0) * s
        return [(reach, -0.02, -foot + 0.02 + abs(wob[0])), (x, base + wob[1] * 0.6, -half), (x, base + wob[2] * 0.6, half), (reach, -0.02, foot - 0.02 - abs(wob[3]))]
    rings = [ring(k) for k in range(count + 1)]
    for a, b in zip(rings, rings[1:]):
        inside = ((a[0][0] + b[0][0]) / 2, -0.4, 0.0)
        for j in range(3):
            earth.face([a[j], b[j], b[j + 1], a[j + 1]], part.tone(SOIL, 0.1), centre=inside)
    skirt = [(x0, foot - 0.02), (x1, foot - 0.02)]
    for s in (-1, 1):
        earth.face([(x, y, s * z) for (x, z), y in ((skirt[0], -DEPTH), (skirt[1], -DEPTH), (skirt[1], -0.02), (skirt[0], -0.02))], SOIL, centre=(x0, -0.5, 0))
    if closed:
        last = rings[-1]
        earth.face([last[0], last[1], last[2], last[3]], SOIL, centre=(x0, -0.4, 0))
        earth.face([(x1, -DEPTH, -foot + 0.02), (x1, -DEPTH, foot - 0.02), (x1, -0.02, foot - 0.02), (x1, -0.02, -foot + 0.02)], SOIL, centre=(x0, -0.5, 0))
    if part.lod == 2:
        return
    # Tufts of grass up its sides.
    turf, rng = part.loose(LEAVES), part.rng
    for _ in range(int((x1 - x0) * (46 if part.lod == 0 else 16))):
        x, k, s = rng.uniform(x0, x1 - 0.05), rng.uniform(0.0, 1.0), rng.choice((-1, 1))
        if closed and x > tip:
            k *= (x1 - x) / 0.27
        z, y = s * (foot - 0.02 - 0.27 * k), base * k - 0.03
        color = tuple(min(1.0, c) for c in part.tone(TURF, 0.25))
        for _ in range(3 if part.lod == 0 else 1):
            tall, wide = rng.uniform(0.08, 0.2), 0.026 if part.lod == 0 else 0.1
            turn = rng.uniform(-0.9, 0.9)
            dx, dz, off = math.cos(turn) * wide / 2, math.sin(turn) * wide / 2, rng.uniform(-0.04, 0.04)
            lean = (x + off * 2.2, y + tall, z + s * rng.uniform(0.02, 0.12))
            turf.face([(x + off - dx, y, z - dz), (x + off + dx, y, z + dz), lean], color, centre=(x, y, z - s))
    for _ in range((26, 8)[part.lod] if closed else 0):
        k, z = rng.uniform(0.0, 1.0), rng.uniform(-half, half)
        x, y, wide = x1 - 0.27 * k, base * k - 0.03, 0.026 if part.lod == 0 else 0.1
        turf.face([(x, y, z - wide / 2), (x, y, z + wide / 2), (x + rng.uniform(0.02, 0.12), y + rng.uniform(0.08, 0.2), z + rng.uniform(-0.05, 0.05))],
                  tuple(min(1.0, c) for c in part.tone(TURF, 0.25)), centre=(x - 1, y, z))


def _start(lod, seed, closed):
    part = Build(lod, seed)
    part.closed, part.turn = closed, seed * 1.37
    return part


def _leafy(part, spec, xs, inset):
    """The hedge over the places `xs`; `inset(x)`: how far its section has drawn in there, towards a closed end."""
    lod, profile = part.lod, _profile(spec, part.lod)
    first, last = xs[0], xs[-1]
    rows = []
    for x in xs:
        drawn = inset(x)
        ends = min(1.0, (x - first) / 0.45, 1.0 if part.closed else (last - x) / 0.45)
        row = []
        for z, y in profile:
            side = max(0.02, abs(z) - drawn) if z else 0.0
            p = (x, y - (drawn * 0.7 if y > spec["top"] - 0.25 else 0), math.copysign(side, z))
            if lod < 2 and y > spec["base"]:
                wide = spec["belly"]
                out = Vector((0, max(0.0, y - spec["top"] + 0.3) / 0.3, z / wide))
                out = out.normalized() * _bump(p, part.turn) * ends
                p = (p[0], p[1] + out.y, p[2] + out.z)
            row.append(p)
        rows.append(row)
    if part.closed:
        # Its end face, drawn together to a line up its middle.
        rows.append([(last + 0.01, y, 0.0) for _, y, _ in rows[-1]])
    skin = Skin(part, rows, (spec["base"] + spec["top"]) / 2)
    if lod < 2:
        _sprigs(part, skin, *((78, 0.092) if lod == 0 else (15, 0.19)), spec["base"] + 0.02)
    return part


def hedge(lod, style, length, seed):
    """A run of hedge, open at both ends."""
    spec, part = HEDGES[style], _start(lod, seed, False)
    step = (0.24, 0.6, 99)[lod]
    count = max(1, round(length / step))
    _bank(part, spec, -length / 2, length / 2, False)
    return _leafy(part, spec, [-length / 2 + length * k / count for k in range(count + 1)], lambda x: 0.0)


def hedge_end(lod, style, seed=95):
    """The end of a hedge, as long as half the ground it takes is wide: from x = 0 out to +x."""
    spec, part = HEDGES[style], _start(lod, seed, True)
    _bank(part, spec, 0.0, spec["foot"], True)
    end, curve = spec["foot"] - spec["out"], 0.14
    spots = [0.0, *(end - curve + curve * k for k in ((0.0, 0.45, 0.8, 1.0) if lod == 0 else (0.0, 0.7, 1.0) if lod == 1 else (0.0, 1.0)))]
    return _leafy(part, spec, spots, lambda x: curve * (1 - math.sqrt(max(0.0, 1 - (max(0.0, x - end + curve) / curve) ** 2))) if x > end - curve else 0.0)
