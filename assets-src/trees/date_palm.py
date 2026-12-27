"""Date palm (Phoenix dactylifera) of an oasis: a stem armoured with old leaf bases under a round head of grey-green fronds.

After Wikipedia (fronds of 4-6 m with about 150 narrow leaflets, several stems from one root,
dates in hanging bunches). A frond is a folded ribbon of cards. Links: docs/plan/ce-biome-blender-trees.md.
"""

import math
import sys

import numpy as np

import broadleaf
from atlas import to_linear
from broadleaf import Skeleton, builder, wood
from foliage import ATLAS_H, CELL_H, STRIP_H, Drawing, V, hsl, unit

ID = "date-palm"
BARK = to_linear(np.array([0x84, 0x70, 0x58]) / 255)
STALK = to_linear(np.array([0xA8, 0x9A, 0x62]) / 255)
ORANGE = to_linear(np.array([0xCC, 0x8E, 0x3A]) / 255)
DATE = to_linear(np.array([0xB0, 0x6A, 0x22]) / 255)
CREAM = to_linear(np.array([0xEA, 0xDC, 0xA6]) / 255)
# One cell holds a frond, the other a second frond or what hangs under the crown.
LEAF_CELLS = 2
EXTENT = {"radius": 5.2, "height": 12.0}
ROOTS = (9, 0.34, 0.62)
FRONDS = {"near": (54, 5), "mid": (40, 3), "far": (24, 2)}
BUNCHES = 8


def frond(rng, index):
    """Leaflets stand off the midrib at a narrowing angle; those at the foot are short spines."""
    drawing = Drawing()
    drawing.strip((0, 0), (0, 1.30), 0.0130, 0.0025, 0.2, STALK)
    count = 74
    for i in range(count):
        t = i / (count - 1)
        y = 0.10 + 1.18 * t
        spine = t < 0.10
        long = (0.10 + t) if spine else 0.44 * math.sin(math.pi * (0.16 + 0.80 * t)) ** 0.75
        lean = 0.98 - 0.62 * t
        for side in (-1, 1):
            a = side * (lean + (rng.random() - 0.5) * 0.24)
            reach = long * (0.86 + rng.random() * 0.22)
            end = (math.sin(a) * reach, y + math.cos(a) * reach)
            end = (max(-0.44, min(0.44, end[0])), min(1.33, end[1]))
            colour = hsl(0.232 + rng.random() * 0.045, 0.22 + rng.random() * 0.11, 0.165 + rng.random() * 0.095) * (0.72 + rng.random() * 0.5)
            mid = ((end[0]) * 0.45, y + (end[1] - y) * 0.45)
            z = 0.02 + rng.random() * 0.1
            drawing.strip((0, y), mid, 0.0030, 0.0068, z, colour * 0.92)
            drawing.strip(mid, end, 0.0068, 0.0008, z, colour * 1.08)
    return drawing


def leaf_spray(rng, index):
    return frond(rng, index)


def hanging(rng, index, colour, size, beads):
    """A bunch, drawn from its foot at the top of the stalk downwards: strands fan out and hang."""
    if index == 0:
        return frond(rng, index)
    drawing = Drawing()
    drawing.strip((0, 0), (0, 0.42), 0.0220, 0.0150, 0.0, ORANGE)
    for i in range(44):
        x = (i / 43 - 0.5) * 2
        x += (rng.random() - 0.5) * 0.12
        start, bow = (0, 0.32 + rng.random() * 0.12), x * 0.36
        end = (bow, 0.86 + rng.random() * 0.40 - abs(x) * 0.12)
        mid = (bow * 0.80, 0.56 + rng.random() * 0.05)
        z = 0.02 + rng.random() * 0.1
        drawing.strip(start, mid, 0.0045, 0.0038, z, ORANGE * 0.9)
        drawing.strip(mid, end, 0.0038, 0.0025, z, ORANGE * 0.9)
        for j in range(beads):
            t = j / beads
            p = (mid[0] + (end[0] - mid[0]) * t + (rng.random() - 0.5) * 0.030, mid[1] + (end[1] - mid[1]) * t)
            drawing.strip(p, (p[0], p[1] + size * 2.4), size, size * 0.8, z + 0.05 + rng.random() * 0.05, colour * (0.66 + rng.random() * 0.62))
    return drawing


LEAFY_LOOKS = {
    "bloom": lambda rng, index: hanging(rng, index, CREAM, 0.0055, 14),
    "fruit": lambda rng, index: hanging(rng, index, DATE, 0.0125, 9),
}


def bark(rng, width):
    """Rows of old leaf bases, each a lozenge set between two of the row below; u runs up the stem."""
    y, x = np.mgrid[0:STRIP_H, 0:width].astype(np.float32)
    rows, around = 14 * width // 1024, 6
    u, v = x / width * rows, y / STRIP_H * around
    a, b = u + v, u - v
    da, db = np.abs(a % 1 - 0.5) * 2, np.abs(b % 1 - 0.5) * 2
    edge = np.maximum(da, db)
    # Each base stands out at its upper end and shades the next.
    lift = ((a % 1) + (b % 1)) / 2
    tone = (0.62 + 0.62 * lift) * (1 - 0.62 * np.clip((edge - 0.74) / 0.22, 0, 1))
    tone = tone * (1 + (rng.random((STRIP_H, width)) - 0.5) * 0.26)
    return np.clip(BARK[None, None] * tone[..., None], 0, 1).astype(np.float32)


HEART = V(0.42, 8.25, 0.10)


def skeleton():
    k = Skeleton([(V(0, -0.35, 0), 0.40), (V(0, 0.2, 0), 0.31), (V(0.03, 1.2, 0), 0.255), (V(0.12, 3.5, 0.03), 0.235), (V(0.26, 6, 0.06), 0.235), (V(0.38, 7.7, 0.09), 0.275), (HEART + V(0, 0.15, 0), 0.20)])
    k.clusters.append((HEART, HEART + V(0, 0.6, 0), 4.6, 3.2))
    return k.finish()


def ribbon(b, foot, yaw, rise, length, wide, segments, cell, bow, tone, fold):
    """A frond from `foot`: it starts at `rise` radians above level and bows down by `bow` over its length."""
    out, across = V(math.cos(yaw), 0, math.sin(yaw)), V(-math.sin(yaw), 0, math.cos(yaw))
    p, rows = np.array(foot, float), []
    wings = (-1, 0, 1) if fold else (-1, 1)
    for s in range(segments + 1):
        t = s / segments
        pitch = rise - bow * t ** 1.25
        way = out * math.cos(pitch) + V(0, math.sin(pitch), 0)
        up = unit(np.cross(across, way))
        if up[1] < 0:
            up = -up
        if s:
            p = p + way * length / segments
        row = []
        for side in wings:
            # The leaflets of both sides stand up from the midrib like an open book.
            q = p + across * side * wide / 2 + (up * abs(side) * wide * 0.17 if fold else 0)
            n = unit(up * 0.75 + across * side * 0.25 + out * 0.25 + V(0, 0.35, 0))
            sky = tone * (0.62 + 0.38 * min(1, t * 1.6 + 0.1))
            uv = ((cell + 0.5 + side * 0.4925) / LEAF_CELLS, CELL_H * (0.994 - 0.988 * t) / ATLAS_H)
            row.append(b.add(q, n, uv, (sky,) * 3))
        rows.append(row)
    for r0, r1 in zip(rows, rows[1:]):
        for c in range(len(wings) - 1):
            b.faces += [(r0[c], r0[c + 1], r1[c + 1]), (r0[c], r1[c + 1], r1[c])]


def leafy(skeleton, tier, spec, look="leafy"):
    b = builder(skeleton, LEAF_CELLS, {"near": 11, "mid": 12, "far": 13}[tier], spec)
    wood(b, tier, "leafy", ROOTS, shape_trunk)
    timber, rng = len(b.faces), np.random.default_rng(1753)
    count, segments = FRONDS[tier]
    plain = look == "leafy"
    for i in range(count):
        # Young fronds stand up in the middle, old ones hang below level.
        age = i / (count - 1)
        rise = 1.42 - 1.62 * age ** 0.82 + (rng.random() - 0.5) * 0.16
        yaw = i * 2.39996 + rng.random() * 0.3
        foot = HEART + V(math.cos(yaw) * 0.16, 0.42 * (1 - age), math.sin(yaw) * 0.16)
        length = 4.5 * (0.80 + 0.24 * math.sin(math.pi * min(1, age + 0.25))) * (0.92 + rng.random() * 0.16)
        ribbon(b, foot, yaw, rise, length, 1.25 if tier == "near" else 1.42 if tier == "mid" else 1.75, segments, int(rng.integers(2)) if plain else 0, 1.05 + rng.random() * 0.45, 0.86 + rng.random() * 0.26, tier != "far")
    # Suckers at the foot of the stem.
    for i in range({"near": 11, "mid": 8, "far": 5}[tier]):
        yaw = i * 2.39996
        ribbon(b, V(0.50, 0.05, -0.28), yaw, 1.30 - 0.06 * i, 1.75 + rng.random() * 0.4, 0.62, min(3, segments), 0, 0.95, 0.80 + rng.random() * 0.2, tier == "near")
    if not plain:
        for i in range(BUNCHES if tier != "far" else 5):
            yaw = i * 2 * math.pi / (BUNCHES if tier != "far" else 5) + 0.3
            out = V(math.cos(yaw), 0, math.sin(yaw))
            top = HEART + out * 0.52 + V(0, 0.02, 0)
            drop = 1.75 if look.startswith("fruit") else 1.15
            for turn in (0, math.pi / 2) if tier == "near" else (rng.random() * 3.1,):
                facing = V(math.cos(yaw + turn), 0, math.sin(yaw + turn))
                b.card(top + V(0, -drop / 2, 0) + out * 0.10, unit(V(0, -1, 0) + out * 0.10), 0.92, drop, 1, (0.95,) * 3, HEART, False, facing)
    return b, timber


def shape_trunk(b, first):
    """The stem is ragged with leaf bases."""
    for i in range(first, len(b.points)):
        p, n = b.points[i], b.normals[i]
        b.points[i] = p + n * 0.018 * math.cos(math.atan2(n[2], n[0]) * 5 + p[1] * 9)


def build(folder, export):
    info = broadleaf.build(sys.modules[__name__], folder, export)
    # Nearly all cards are fronds, whatever hangs in the other cell.
    for look in LEAFY_LOOKS:
        info["looks"][look]["texture"]["cardColour"] = info["looks"]["leafy"]["texture"]["cardColour"]
    return info
