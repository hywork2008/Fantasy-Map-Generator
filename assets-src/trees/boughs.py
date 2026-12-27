"""What the smaller broadleaf trees share: walking a spray's shoots, laying leaves on it, limbs with side branches and smooth bark."""

import math

import numpy as np

from broadleaf import Twigs
from foliage import STRIP_H, Drawing, V, unit

# A drawing keeps clear of its cell's edges, in metres.
SIDE, TOP = 0.43, 1.32


def ahead(angle):
    return np.array([math.sin(angle), math.cos(angle)])


def walk(rng, index, length, width, step, zig, spread, side_length, side_from=1, paired=False):
    """The shoots of one spray. Returns strokes (a, b, wide, narrow, order, t) and nodes (point, heading, side, order, t)."""
    strokes, nodes = [], []

    def shoot(at, angle, length, width, order):
        steps = max(3, int(length / step))
        p, heading = np.array(at, float), angle
        for k in range(steps):
            t = k / steps
            q = p + ahead(heading + (zig if k % 2 else -zig)) * length / steps
            if abs(q[0]) > SIDE or q[1] > TOP:
                return
            strokes.append((p, q, width * (1 - 0.65 * t), width * (1 - 0.65 * (t + 1 / steps)), order, t))
            for side in (-1, 1) if paired else (1 if (k + index) % 2 else -1,):
                if order == 0 and side_from <= k < steps - 1:
                    shoot(q, heading + side * (spread + rng.random() * 0.3), side_length * (1 - 0.55 * t) * (0.8 + rng.random() * 0.4), width * 0.6, 1)
                nodes.append((q, heading, side, order, t))
            p, heading = q, heading + (rng.random() - 0.5) * 0.14 - heading * 0.03
        nodes.append((p, heading, 0, order, 1.0))

    shoot((0.0, 0.0), (rng.random() - 0.5) * 0.08, length, width, 0)
    return strokes, nodes


def draw_shoots(drawing, strokes, colour):
    for a, b, wide, narrow, _, _ in strokes:
        drawing.strip(a, b, wide, narrow, 0.0, colour)


def lay(rng, leaves, size, tint, draw):
    """Draws leaves (point, angle) from the bottom layer to the top; `draw(place, z, colour)` works in leaf lengths."""
    rng.shuffle(leaves)
    for i, (at, angle) in enumerate(leaves):
        layer, long = i / len(leaves), size * (0.85 + rng.random() * 0.3)
        tip = at + ahead(angle) * long
        if abs(tip[0]) > SIDE or not 0.02 < tip[1] < TOP:
            continue
        colour = tint(rng) * (0.60 + 0.50 * layer) * (0.6 + rng.random() * 0.75)
        ca, sa = math.cos(angle), math.sin(angle)

        def place(x, y):
            x, y = x * long, y * long
            return (at[0] + x * ca + y * sa, at[1] - x * sa + y * ca)

        draw(place, 0.01 + layer * 0.2, colour)


def blade(drawing, place, z, colour, outline, veins=5):
    """A leaf folded on its midrib: `outline` is one half, length 1 along +y."""
    reach = max(y for _, y in outline)
    for side, tone in ((1, 1.14), (-1, 0.84)):
        base = len(drawing.verts)
        for x, y in outline:
            drawing.verts.append((*place(x * side, y), z))
            drawing.colours.append(colour * tone * (1.12 if x == 0 else 0.96))
        ring = list(range(base, base + len(outline)))
        drawing.faces.append(tuple(ring if side < 0 else ring[::-1]))
        for vein in range(veins):
            y = 0.12 + vein * 0.7 * reach / veins
            x = np.interp(y + 0.10, [q[1] for q in outline], [q[0] for q in outline]) * 0.86
            drawing.strip(place(0, y), place(x * side, y + 0.13), 0.0014, 0.0007, z + 0.001, colour * tone * 1.3)


def polygon(drawing, points, z, colours):
    base = len(drawing.verts)
    for p, colour in zip(points, colours):
        drawing.verts.append((*p, z))
        drawing.colours.append(colour)
    drawing.faces.append(tuple(range(base, base + len(points))))


def twigs_of(rng, strokes, nodes, bark, shoot, bud, bud_size, fine=0.0):
    """The same spray in winter: the shoots, second side twigs (`fine`: their chance) and buds."""
    twigs = Twigs()
    for a, b, wide, narrow, order, t in strokes:
        colour = (bark * (1 - t) + shoot * t if order == 0 else shoot) * (0.8 + rng.random() * 0.35)
        twigs.strip(a, b, wide, narrow, order, colour)
    for at, heading, side, order, t in nodes:
        if side and order == 1 and rng.random() < fine:
            end = at + ahead(heading + side * (0.6 + rng.random() * 0.4)) * (0.07 + rng.random() * 0.09)
            if abs(end[0]) < SIDE and end[1] < TOP:
                twigs.strip(at, end, 0.0026, 0.0012, 2, shoot)
        a = heading + side * 0.75
        twigs.strip(at, at + ahead(a) * bud_size, bud_size * 0.16, 0.001, 3, bud)
    return twigs


# ------------------------------------------------------------------ limbs


def on_trunk(k, y):
    ys = [p[1] for p, _ in k.trunk]
    return V(np.interp(y, ys, [p[0] for p, _ in k.trunk]), y, np.interp(y, ys, [p[2] for p, _ in k.trunk]))


def bough(rng, k, foot, angle, reach, high, thick, climb, sway, stations, length, size, rise):
    """A limb from `foot` to `reach` metres out and `high` up, with a side branch and its foliage at each station.

    `climb` > 1 rises first and levels out, < 1 leaves level and turns up. `size`: horizontal and vertical radius of the
    foliage clusters; `rise`: how steeply the side branches climb."""
    along = [0, 0.2, 0.4, 0.6, 0.8, 1.0]
    out, across = V(math.cos(angle), 0, math.sin(angle)), V(-math.sin(angle), 0, math.cos(angle))
    phase, rings = rng.random() * 6.28, []
    for t in along:
        lift = (1 - (1 - t) ** climb if climb >= 1 else t ** (1 / climb)) * (high - foot[1])
        rings.append((foot + out * reach * t + across * sway * math.sin(t * 5 + phase) * min(1, t * 3) + V(0, lift, 0), thick * (1 - t) ** 0.8 + 0.018))
    k.limbs.append(rings)

    def at(t):
        return V(*[np.interp(t, along, [p[c] for p, _ in rings]) for c in range(3)])

    for j, t in enumerate(stations):
        yaw = angle + (1 if j % 2 else -1) * (0.65 + rng.random() * 0.5)
        long = length * (0.75 + rng.random() * 0.5) * (1.15 - 0.4 * t)
        way = unit(V(math.cos(yaw), rise * (0.6 + rng.random() * 0.8), math.sin(yaw)))
        start = at(t)
        elbow = start + way * long * 0.5
        tip = elbow + unit(way + V(0, (rng.random() - 0.5) * 0.4, 0) + across * (rng.random() - 0.5) * 0.5) * long * 0.5
        k.branches.append([(start, min(0.05, thick * 0.35)), (elbow, 0.022), (tip, 0.007)])
        k.clusters.append((start, tip, size[0] * (0.85 + rng.random() * 0.35), size[1] * (0.85 + rng.random() * 0.35)))
    k.clusters.append((at(0.8), rings[-1][0], size[0] * 1.05, size[1] * 1.05))


# ------------------------------------------------------------------ bark


def smooth_bark(rng, width, bark, mark, bands, long, streaks=0.0, flakes=0.0, flake=None):
    """Smooth bark, periodic both ways (u along the wood, v round it): level bands of pores, upright streaks, shed flakes."""
    y, x = np.mgrid[0:STRIP_H, 0:width].astype(np.float32)
    u, v = x / width, y / STRIP_H

    def field(fu, fv, count):
        total = np.zeros_like(u)
        for _ in range(count):
            ku, kv = int(rng.integers(-fu, fu + 1)), int(rng.integers(-fv, fv + 1))
            total += np.sin(2 * np.pi * (ku * u + kv * v) + rng.random() * 6.28)
        return total / math.sqrt(count / 2)

    scale = max(1, width // 1024)
    tone = 1 + 0.10 * field(9 * scale, 4, 9) + 0.05 * field(40 * scale, 14, 12) + (rng.random((STRIP_H, width)) - 0.5) * 0.07
    if streaks:
        tone += streaks * np.tanh(sum(np.sin(2 * np.pi * (int(rng.integers(-2, 3)) * u + int(rng.integers(8, 30)) * v) + rng.random() * 6.28) for _ in range(6)) / 2)
    rgb = bark[None, None] * np.clip(tone, 0.3, 2)[..., None]
    if flakes:
        shed = np.clip((field(16 * scale, 7, 14) - 1.25 + flakes) * 3, 0, 1)[..., None]
        rgb = rgb * (1 - shed) + flake[None, None] * np.clip(tone, 0.6, 1.4)[..., None] * shed
    cover = np.zeros_like(u)
    for _ in range(bands * scale):
        cu, cv, reach, strength = rng.random(), rng.random(), long * (0.4 + rng.random()), 0.4 + rng.random() * 0.6
        dv = np.abs((v - cv + 0.5) % 1 - 0.5)
        du = np.abs((u - cu + 0.003 * np.sin(v * 30 + cu * 40) + 0.5) % 1 - 0.5) * width
        cover = np.maximum(cover, strength * np.clip(2 - 2 * dv / reach, 0, 1) * np.exp(-((du / 2.4) ** 2)))
    return np.clip(rgb * (1 - cover[..., None]) + mark[None, None] * cover[..., None], 0, 1).astype(np.float32)


def new_drawing(rng, index, shoots, colour):
    """An empty drawing with its shoots; returns their nodes too."""
    drawing = Drawing()
    strokes, nodes = walk(rng, index, **shoots)
    draw_shoots(drawing, strokes, colour)
    return drawing, nodes
