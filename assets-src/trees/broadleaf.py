"""Broadleaf trees grown from their own limbs: leaf sprays gathered in plates or tufts, and winter twigs that stay lines.

A tree module describes the limbs, the foliage clusters and the drawings; this file turns them into tiers and atlases.
A module may also give what most trees do without:
  ALONG, STRAY, HANG   how closely a spray follows its branch, how far it strays from it, how much it hangs
  LEAFY_LOOKS          further looks on the summer wood: {"fruit": one drawing per leaf cell}; no TWIG_CELLS: evergreen
  LIMBS                per tier (every n-th limb, rings kept), for trees with many limbs hidden in their foliage
  SIZED                cards grow and shrink with the clusters they fill
  FAR_THIN             the far tier leaves clusters out where it has fewer cards than there are clusters
  BOLE                 the foot of the trunk as one skin with the ribs of `Builder.bole`
  shape_trunk(b, first) colours or bends the trunk and its foot in the near and mid tiers
  shape_wood(b, first) colours or bends all the wood of every tier
  leafy(...)           foliage that is no scatter of cards, in place of the function here
"""

import math
import os

import numpy as np

from atlas import dilate, to_srgb, write_png
from foliage import (
    ATLAS_H,
    CELL_H,
    CELL_W,
    COLOUR_SCALE,
    Builder,
    V,
    finish_texture,
    render_cells,
    texture_facts,
    unit,
)

LEVELS = 8
THINNEST = 0.68  # half width of a winter stroke in texels, at any mip level
CARD_M = 1.35  # height of a cell in its drawing's metres


class Skeleton:
    """`trunk`: rings (point, radius). `limbs`, `branches`: polylines of rings. `clusters`: (base, tip, horizontal and
    vertical radius) of the foliage a branch end carries."""

    def __init__(self, trunk):
        self.trunk, self.limbs, self.branches, self.clusters = trunk, [], [], []

    def finish(self):
        points = np.array([c[1] for c in self.clusters])
        reach = np.array([(c[2], c[3], c[2]) for c in self.clusters])
        lo, hi = (points - reach).min(0), (points + reach).max(0)
        self.centre, self.half = (lo + hi) / 2, (hi - lo) / 2
        return self

    def light(self, p, outward, mix):
        """Normal of the crown envelope at `p`, and how much sky reaches that depth."""
        rel = (p - self.centre) / self.half
        n = unit(unit(rel / self.half) * mix + outward * (1 - mix))
        n = unit(n + V(0, 0.5, 0))
        t = np.clip((np.linalg.norm(rel) - 0.3) / 0.65, 0, 1)
        depth = t * t * (3 - 2 * t)
        return n, (0.52 + 0.48 * depth) * (0.84 + 0.16 * np.clip(rel[1] * 0.5 + 0.5, 0, 1))


# ------------------------------------------------------------------ winter twigs


class Twigs:
    """Tapering strokes of one cell; `order` 0 is the shoot itself, 1 its side twigs, 2 what they carry, 3 buds."""

    def __init__(self):
        self.strokes = []

    def strip(self, a, b, wide, narrow, order, colour):
        self.strokes.append((np.array(a, float), np.array(b, float), wide, narrow, order, np.array(colour, float)))


def twig_cell(twigs, level):
    """One cell at one mip level. Averaging a stroke thinner than a texel breaks it into dots, so every level draws the
    strokes again at least about a texel wide, and leaves out the finest orders as they would close up."""
    width, height = CELL_W >> level, CELL_H >> level
    finest = 3 if level < 1 else 2 if level < 3 else 1 if level < 6 else 0
    per_metre = height / CARD_M
    rgb, alpha = np.zeros((height, width, 3), np.float32), np.zeros((height, width), np.float32)
    for a, b, wide, narrow, order, colour in sorted(twigs.strokes, key=lambda s: -s[4]):
        if order > finest:
            continue
        p = np.array([width / 2 + a[0] * per_metre, height - a[1] * per_metre])
        q = np.array([width / 2 + b[0] * per_metre, height - b[1] * per_metre])
        reach = max(wide * per_metre, THINNEST) + 1.5
        x0, y0 = np.maximum(np.floor(np.minimum(p, q) - reach), 0).astype(int)
        x1, y1 = np.minimum(np.ceil(np.maximum(p, q) + reach), (width, height)).astype(int)
        if x0 >= x1 or y0 >= y1:
            continue
        y, x = np.mgrid[y0:y1, x0:x1] + 0.5
        d = q - p
        t = np.clip(((x - p[0]) * d[0] + (y - p[1]) * d[1]) / max(1e-6, d @ d), 0, 1)
        half = np.maximum((wide + (narrow - wide) * t) * per_metre, THINNEST)
        offset = np.hypot(x - p[0] - d[0] * t, y - p[1] - d[1] * t)
        cover = np.clip(half - offset + 0.5, 0, 1)
        box = (slice(y0, y1), slice(x0, x1))
        # Lit from one side, so that a near twig reads as round.
        side = np.where(half > 1.2, ((x - p[0] - d[0] * t) * 0.8 - (y - p[1] - d[1] * t) * 0.6) / half, 0)
        painted = colour * (1 - 0.28 * np.clip(side, -1, 1))[..., None]
        over = cover >= alpha[box]
        rgb[box] = np.where(over[..., None], painted, rgb[box])
        alpha[box] = np.maximum(alpha[box], cover)
    return rgb, alpha


def twig_texture(folder, name, cells, strip):
    """The winter atlas, each mip level drawn by itself."""
    width = len(cells) * CELL_W
    bark = strip
    for level in range(LEVELS):
        drawn = [twig_cell(twigs, level) for twigs in cells]
        if level:
            bark = (bark[0::2, 0::2] + bark[1::2, 0::2] + bark[0::2, 1::2] + bark[1::2, 1::2]) / 4
        rgb = np.vstack([np.hstack([dilate(c, a) for c, a in drawn]), bark])
        alpha = np.vstack([np.hstack([a for _, a in drawn]), np.ones(bark.shape[:2], np.float32)])
        rgba = np.dstack([to_srgb(rgb) * 255 + 0.5, alpha * 255 + 0.5]).clip(0, 255)
        write_png(f"{folder}/{name}-mip{level}.png", rgba)
        if not level:
            full = (rgb, alpha)
    assert full[0].shape == (ATLAS_H, width, 3)
    return texture_facts(name, *full)


def leaf_texture(folder, name, drawings, strip):
    linear, alpha = render_cells(drawings, folder, len(drawings) * CELL_W)
    return finish_texture(folder, name, linear, alpha, strip, 1.0), alpha[:CELL_H]


# ------------------------------------------------------------------ tiers


def thin(rings, keep):
    """A polyline of `keep` rings, ends included."""
    if len(rings) <= keep:
        return rings
    return [rings[round(i * (len(rings) - 1) / (keep - 1))] for i in range(keep)]


# Levels of a bole's skin, as shares of its height above the ground, and how many sides it has.
BOLE_LEVELS = {"near": (0, 0.03, 0.07, 0.14, 0.24, 0.40, 0.65, 1), "mid": (0, 0.07, 0.24, 0.65, 1)}
BOLE_SIDES = {"near": 32, "mid": 16}


def foot(top, count, stand, spread, dies, turn=0.0, toes=0.0, seed=0):
    """A `BOLE` of `count` uneven ribs, in metres: see `Builder.bole`. `toes`: how far the back of a root shows beyond every
    other rib, no higher than a hand, before it goes under."""
    rng, ribs = np.random.default_rng(900 + seed), []
    step = 2 * math.pi / count
    for i in range(count):
        towards, size = (i + (rng.random() - 0.5) * 0.45) * step, 0.65 + rng.random() * 0.7
        wide = step * (0.30 + rng.random() * 0.10)
        ribs.append((towards, wide, stand * size, spread * size, dies * (0.85 + rng.random() * 0.3), turn))
        if toes and i % 2 == 0:
            ribs.append((towards, wide * 0.55, 0, toes * (0.6 + rng.random() * 0.6), 0.07, turn))
    return {"top": top, "ribs": ribs}


def bole(b, tier, trunk, form, shaded=True):
    """The ribbed foot up to `form["top"]`, and the plain trunk from there on."""
    top = form["top"]
    along = b.bole(trunk, form["ribs"], [trunk[0][0][1], *(top * t for t in BOLE_LEVELS[tier])], BOLE_SIDES[tier])
    ys = [p[1] for p, _ in trunk]
    start = (V(*[np.interp(top, ys, [p[c] for p, _ in trunk]) for c in range(3)]), np.interp(top, ys, [r for _, r in trunk]))
    b.tube([start, *(ring for ring in trunk if ring[0][1] > top + 0.1)], BOLE_SIDES[tier] // 2, shaded, along)


def wood(b, tier, look, shape):
    # A tree in blossom shows its winter wood.
    k, bare = b.skeleton, look != "leafy"
    near, far = tier == "near", tier == "far"
    first = len(b.points)
    if b.bole_form and not far:
        bole(b, tier, k.trunk, b.bole_form, not bare)
    else:
        b.tube(thin(k.trunk, 4) if far else k.trunk, 5 if far else 16 if near else 9, not bare)
    if shape and not far:
        shape(b, first)
    every, keep = getattr(b, "limbs", {}).get(tier, (1, None))
    for rings in k.limbs[::every]:
        rings = [(p, max(r, 0.035)) for p, r in rings] if far else rings
        keep_now = keep or (len(rings) if near else 3 if bare or not far else 2)
        b.tube(thin(rings, keep_now), 3 if far else 6 if near else 4, not bare)
    if near or (bare and not far):
        for rings in k.branches:
            b.tube(rings if near else [(p, max(r, 0.016)) for p, r in thin(rings, 2)], 3, not bare)
    if b.shape_wood:
        b.shape_wood(b, first)


def builder(skeleton, cells, seed, spec):
    b = Builder(skeleton, cells, seed)
    b.limbs, b.shape_wood = getattr(spec, "LIMBS", {}), getattr(spec, "shape_wood", None)
    b.bole_form = getattr(spec, "BOLE", None)
    return b


def scatter(rng):
    d = unit(rng.normal(size=3))
    return d * np.cbrt(rng.random())


def leafy(skeleton, tier, spec, look="leafy"):
    """Cards fill each cluster; they lie as flat as `spec.lie` says and darken towards its underside."""
    cells, cards = (spec.BLOOM_CELLS, spec.BLOOM) if look == "bloom" else (spec.LEAF_CELLS, spec.LEAFY)
    b = builder(skeleton, cells, {"near": 11, "mid": 12, "far": 13}[tier], spec)
    wood(b, tier, "bloom" if look == "bloom" else "leafy", getattr(spec, "shape_trunk", None))
    along, stray, hang = getattr(spec, "ALONG", 0.7), getattr(spec, "STRAY", 0.45), V(0, getattr(spec, "HANG", 0), 0)
    timber, rng = len(b.faces), b.rng
    total, size, spread = cards[tier]
    clusters = skeleton.clusters
    if tier == "far" and getattr(spec, "FAR_THIN", False) and len(clusters) > total:
        clusters = [clusters[int(i * len(clusters) / total)] for i in range(total)]
    weights = np.array([rh * rh * (0.5 + rv) for _, _, rh, rv in clusters])
    counts = np.maximum(1, np.floor(np.cumsum(weights) / weights.sum() * total + 0.5)).astype(int)
    counts = np.maximum(1, np.diff(np.r_[0, counts]))
    mean = np.mean([rh for _, _, rh, _ in clusters])
    for (base, tip, rh, rv), count in zip(clusters, counts):
        fit = float(np.clip((rh / mean) ** 0.7, 0.4, 1.3)) if getattr(spec, "SIZED", False) else 1.0
        away = unit((tip - base) * V(1, 0.4, 1))
        tone, warm = 0.86 + rng.random() * 0.28, 0.95 + rng.random() * 0.10

        def shade(p):
            return 0.80 + 0.20 * np.clip((p[1] - tip[1]) / max(0.4, rv) * 0.7 + 0.45, 0, 1)

        for _ in range(count):
            offset = scatter(rng) * V(rh, rv, rh) * spread
            stem = unit(away * along + offset * V(1, 0.5, 1) / rh + rng.normal(size=3) * V(stray, spec.DROOP, stray) - hang)
            facing = unit(V(0, 1, 0) * spec.LIE + rng.normal(size=3))
            h = size * 1.5 * (0.85 + rng.random() * 0.3) * fit
            t = np.clip(tone * (0.74 + rng.random() * 0.52), 0.6, 1.3)
            tint = (t * warm, t, t * 0.97)
            b.card(tip + offset, stem, h / 1.5, h, int(rng.integers(cells)), tint, tip, rng.random() < 0.5, facing, shade)
    return b, timber


def bloom(skeleton, tier, spec):
    """Blossom in place of leaves on the winter wood; light passes through petals, so the crown stays pale inside."""
    b, timber = leafy(skeleton, tier, spec, "bloom")
    first = b.faces[timber][0]
    b.colours[first:] = [tuple(1 - (1 - c) * 0.45 for c in colour) for colour in b.colours[first:]]
    return b, timber


def bare(skeleton, tier, spec):
    """Twig cards fan out from each branch end to where the leaves were, so both looks share one outline."""
    b = builder(skeleton, spec.TWIG_CELLS, {"near": 21, "mid": 22, "far": 23}[tier], spec)
    wood(b, tier, "bare", getattr(spec, "shape_trunk", None))
    timber, rng = len(b.faces), b.rng
    far, per = tier == "far", spec.BARE[tier]
    for base, tip, rh, rv in skeleton.clusters:
        axis = unit(tip - base)
        for i in range(per):
            # Far away the cards also stand for the branch, so they start on the limb.
            start = base if far else base + (tip - base) * (0.05 + 0.85 * i / max(1, per - 1))
            d = unit(rng.normal(size=3))
            if d @ axis < 0:
                d = d - 2 * (d @ axis) * axis
            stem = tip + d * V(rh, max(rv, 0.75 * rh), rh) * (0.75 + 0.35 * rng.random()) - start
            length = max(0.6, np.linalg.norm(stem))
            t = 0.8 + rng.random() * 0.4
            centre = start + unit(stem) * length / 2
            b.card(centre, stem, length / 1.5, length, int(rng.integers(spec.TWIG_CELLS)), (t, t, t), start, rng.random() < 0.5)
    return b, timber


def visible_extent(b, timber, alpha, cells):
    """Crown radius and height of what the cards show: their corners are transparent and reach further."""
    radius = height = 0.0
    grid = [(i / 12, j / 18) for i in range(1, 12) for j in range(1, 18)]
    for first, second in zip(b.faces[timber::2], b.faces[timber + 1 :: 2]):
        ids = (first[0], first[1], first[2], second[2])
        p, uv = [b.points[i] for i in ids], [b.uvs[i] for i in ids]
        for s, t in grid:
            weights = ((1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t)
            u, v = sum(w * a[0] for w, a in zip(weights, uv)), sum(w * a[1] for w, a in zip(weights, uv))
            if alpha[int(v * ATLAS_H), int(u * cells * CELL_W)] < 0.5:
                continue
            q = sum(w * a for w, a in zip(weights, p))
            radius, height = max(radius, math.hypot(q[0], q[2])), max(height, q[1])
    return radius, height


def build(spec, folder, export):
    """Writes the mip PNGs and one GLB per look; returns the facts for the manifest."""
    skeleton = spec.skeleton()
    looks, scale = {}, None
    summer = getattr(spec, "LEAFY_LOOKS", {})
    crown = getattr(spec, "leafy", leafy)
    makers = {"leafy": crown}
    if hasattr(spec, "TWIG_CELLS"):
        makers["bare"] = bare
    if hasattr(spec, "BLOOM"):
        makers["bloom"] = bloom
    makers.update({look: lambda k, tier, spec, look=look: crown(k, tier, spec, look + "-on-leaves") for look in summer})
    for look, make in makers.items():
        name = f"{spec.ID}-{look}"
        rng = np.random.default_rng({"leafy": 71, "bare": 72, "bloom": 73, "fruit": 74}[look])
        if look == "leafy":
            drawings = [spec.leaf_spray(rng, i) for i in range(spec.LEAF_CELLS)]
            texture, alpha = leaf_texture(folder, name, drawings, spec.bark(rng, spec.LEAF_CELLS * CELL_W))
        elif look in summer:
            drawings = [summer[look](rng, i) for i in range(spec.LEAF_CELLS)]
            texture, _ = leaf_texture(folder, name, drawings, spec.bark(rng, spec.LEAF_CELLS * CELL_W))
        elif look == "bloom":
            drawings = [spec.blossom_spray(rng, i) for i in range(spec.BLOOM_CELLS)]
            texture, _ = leaf_texture(folder, name, drawings, spec.bark(rng, spec.BLOOM_CELLS * CELL_W))
        else:
            cells = [spec.twig_spray(rng, i) for i in range(spec.TWIG_CELLS)]
            texture = twig_texture(folder, name, cells, spec.bark(rng, spec.TWIG_CELLS * CELL_W))
        tiers, objects = {}, []
        for tier in ("near", "mid", "far"):
            b, timber = make(skeleton, tier, spec)
            if scale is None:
                # Every tier and look is fitted by the near summer crown, so the wood stands still between them.
                radius, height = visible_extent(b, timber, alpha, spec.LEAF_CELLS)
                scale = V(spec.EXTENT["radius"] / radius, spec.EXTENT["height"] / height, spec.EXTENT["radius"] / radius)
                print(f"[trees] {spec.ID}: grown {radius:.2f} x {height:.2f} m, fitted by {scale.round(3)}")
            b.points = [p * (scale if p[1] > 0 else scale * V(1, 0, 1) + V(0, 1, 0)) for p in b.points]
            objects.append(b.mesh(f"{name}-{tier}"))
            tiers[tier] = {
                "node": f"{name}-{tier}",
                "triangles": len(b.faces),
                "vertices": len(b.points),
                "cards": (len(b.faces) - timber) // 2,
            }
        export(objects, os.path.join(folder, f"{name}.glb"))
        looks[look] = {"file": f"{name}.glb", "texture": texture, "extent": spec.EXTENT, "tiers": tiers}
    return {"id": spec.ID, "colourScale": COLOUR_SCALE, "looks": looks}
