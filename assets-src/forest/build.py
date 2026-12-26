"""Builds the forest floor of CE's 3D view in Blender: the Blender stage of `npm run assets:forest`.

Pictures from straight above that repeat both ways, and small models without textures:
- `litter`, `needles`: what lies under broadleaves and under conifers; alpha is 1 on a leaf or needle, 0 on the soil.
- `earth`: bare forest soil with surface roots, stones and moss; alpha is its height.
- `crowns`, `spires`: a closed canopy from above, broadleaved and coniferous. Data, not colour: red is the light on the
  foliage, green a number per crown, blue the cover of bare twigs, alpha the height.
- `rock*`, `fern`, `shrub`, `grass`, `log`: instanced beside the camera.

    blender --background --factory-startup --python assets-src/forest/build.py -- --out temp/forest/raw [--only litter,crowns]
"""

import argparse
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
# The studio, the PNG writer and the mip chains are the crops' and the trees'.
for folder in (HERE, os.path.join(HERE, "..", "crops"), os.path.join(HERE, "..", "trees")):
    if folder not in sys.path:
        sys.path.insert(0, folder)

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import crop_kit  # noqa: E402
from atlas import half, write_png  # noqa: E402
from crop_kit import Piece, Studio, export_pieces, painted_mesh, rounded, srgb, unit, write_plain  # noqa: E402
from ground import BALL, Weed, field_noise, ground_mesh  # noqa: E402

FLOOR_M, FLOOR_PX, CANOPY_M, CANOPY_PX = 3.0, 768, 64.0, 1024
HUMUS, HUMUS_DRY, HUMUS_DEEP = srgb("5a4634"), srgb("7a6048"), srgb("3a2c20")
LEAF_TONES = [srgb(c) for c in ("8a5f3c", "9c6f45", "754d31", "a98055", "68452e", "93694a")]
NEEDLE_TONES = [srgb(c) for c in ("8a5a36", "74492c", "9b6d45", "5f3f29")]
BARK, STONE, STONE_LIGHT = srgb("5d5047"), srgb("7f7d76"), srgb("a19e95")
MOSS, MOSS_LIGHT = srgb("5c6b2f"), srgb("7f8d42")
FERN, FERN_LIGHT, SHRUB, BLADE = srgb("5b7a35"), srgb("7f9c4c"), srgb("567338"), srgb("738a49")


# ------------------------------------------------------------------ materials


def emission(name, output, of="ShaderNodeObjectInfo"):
    """What a pass reads off an object: its `Color` (marked in `lay`) or its `Random` number."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    info, glow, out = tree.nodes.new(of), tree.nodes.new("ShaderNodeEmission"), tree.nodes.new("ShaderNodeOutputMaterial")
    tree.links.new(info.outputs[output], glow.inputs["Color"])
    tree.links.new(glow.outputs[0], out.inputs["Surface"])
    return material


def lay(studio, rng, meshes, count, meters, height, size_of, mark=(0, 0, 0), where=None, tilt=0.3, lift=0.0):
    """Objects at random over the period, with copies past its sides so that the picture repeats."""
    n = len(height)
    for _ in range(count):
        u, v = rng.random(2)
        row, column = int(v * n), int(u * n)
        if where is not None and rng.random() > where[row, column]:
            continue
        mesh, turn, size = meshes[rng.integers(len(meshes))], rng.random() * 6.28, size_of(rng)
        lean = ((rng.random() - 0.5) * tilt, (rng.random() - 0.5) * tilt)
        put(studio, mesh, (u - 0.5) * meters, (v - 0.5) * meters, height[row, column] + lift * (1 + rng.random()), turn, size, lean, meters, mark, 0.4)


def put(studio, mesh, x, y, z, turn, size, lean, meters, mark, reach):
    for wx in (-meters, 0, meters):
        for wy in (-meters, 0, meters):
            if max(abs(x + wx), abs(y + wy)) < meters / 2 + reach:
                studio.place(mesh, x + wx, y + wy, turn, size, lean)
                studio.objects[-1].location.z = z
                studio.objects[-1].color = (*mark, 1)


def mesh_of(name, plant):
    return painted_mesh(name, plant.verts, plant.faces, plant.colours)


# ------------------------------------------------------------------ litter


def beech_leaf(rng, tone):
    """An oval leaf 5 to 9 cm long, curled along its middle."""
    p, length, wide, curl = Weed(rng), 0.05 + 0.04 * rng.random(), 0.3 + 0.08 * rng.random(), rng.random() * 0.35 + 0.05
    pts, cols, faces = [], [], []
    for k in range(6):
        t = k / 5
        w = wide * length * math.sin(math.pi * min(0.97, 0.05 + t * 0.92)) ** 0.75
        z = 0.01 * math.sin(t * math.pi) * (1 if rng.random() < 0.7 else -0.3)
        x = (t - 0.5) * length
        pts += [np.array([x, -w, z + w * curl]), np.array([x, 0, z]), np.array([x, w, z + w * curl])]
        shade = 0.85 + 0.25 * rng.random()
        cols += [tone * shade, tone * 0.72, tone * shade * 1.06]
        if k:
            b = 3 * k
            faces += [(b - 3, b, b + 1), (b - 3, b + 1, b - 2), (b - 2, b + 1, b + 2), (b - 2, b + 2, b - 1)]
    p.add(pts, faces, cols)
    return p


def oak_leaf(rng, tone):
    """8 to 12 cm, with four or five rounded lobes a side."""
    p, length, curl = Weed(rng), 0.08 + 0.04 * rng.random(), rng.random() * 0.3
    pts, cols, faces = [], [], []
    steps = 14
    for k in range(steps + 1):
        t = k / steps
        env = 0.3 * length * math.sin(math.pi * min(0.98, 0.04 + t ** 0.8 * 0.9)) ** 0.7
        w = env * (0.62 + 0.38 * math.cos(t * 4.5 * 2 * math.pi + math.pi))
        z, x = 0.012 * math.sin(t * math.pi), (t - 0.5) * length
        pts += [np.array([x, -w, z + w * curl]), np.array([x, 0, z]), np.array([x, w, z + w * curl])]
        shade = 0.88 + 0.2 * rng.random()
        cols += [tone * shade, tone * 0.7, tone * shade]
        if k:
            b = 3 * k
            faces += [(b - 3, b, b + 1), (b - 3, b + 1, b - 2), (b - 2, b + 1, b + 2), (b - 2, b + 2, b - 1)]
    p.add(pts, faces, cols)
    return p


def twigs(rng, count=8, long=0.25):
    out = []
    for i in range(count):
        p, length = Weed(rng), long * (0.4 + 0.6 * rng.random())
        colour = BARK * (0.7 + 0.5 * rng.random())
        points = [np.array([(k / 4 - 0.5) * length, (rng.random() - 0.5) * 0.12 * length, 0.004]) for k in range(5)]
        p.tube(points, 0.0035, 0.0015, colour, colour)
        out.append(mesh_of(f"twig{i}", p))
    return out


def humus(studio, rng, meters, rough=1.0, tone=1.0):
    n = 384
    height = rough * (0.03 * field_noise(rng, n, 1, 8, 1.0) + 0.012 * field_noise(rng, n, 8, 60, 0.7) + 0.004 * field_noise(rng, n, 40, 190, 0.3))
    dry = np.clip(0.4 + 0.6 * field_noise(rng, n, 1, 16, 0.8), 0, 1)[..., None]
    grit = 0.88 + 0.35 * field_noise(rng, n, 30, 190, 0.2)[..., None]
    mesh = ground_mesh("humus", meters, height, (HUMUS_DEEP * (1 - dry) + HUMUS_DRY * dry) * grit * tone)
    mesh.materials.append(studio.painted)
    studio.place(mesh, 0, 0)
    studio.objects[-1].color = (0, 0, 0, 1)
    return height


def picture(studio, name, samples=40, alpha="mark"):
    """The colour under an even sky, with the marked objects or the height in its alpha."""
    size, above = (FLOOR_PX, FLOOR_PX), (0, 0, 10)
    rgb, _ = studio.render(size, FLOOR_M, above, (0, 0, 0), samples)
    data, _ = studio.render(size, FLOOR_M, above, (0, 0, 0), 12, studio.height if alpha == "height" else studio.mark)
    studio.clear()
    data = data[..., 0]
    if alpha == "height":
        low, high = np.percentile(data, (0.5, 99.5))
        data = (data - low) / (high - low)
    data = np.clip(data, 0, 1)
    write_plain(studio.folder, name, rgb, data)
    print(f"[forest] {name}: alpha {data.mean():.3f}, colour {rgb.mean((0, 1))}", flush=True)
    return {"name": name, "width": FLOOR_PX, "height": FLOOR_PX, "meters": [FLOOR_M] * 2, "meanColour": rounded(rgb.mean((0, 1))), "meanAlpha": round(float(data.mean()), 3)}


def litter(studio):
    rng = np.random.default_rng(7101)
    height = humus(studio, rng, FLOOR_M)
    leaves = [mesh_of(f"leaf{i}", (beech_leaf if i % 5 < 3 else oak_leaf)(rng, LEAF_TONES[i % 6] * (0.8 + 0.4 * rng.random()))) for i in range(40)]
    thick = np.clip(0.72 + 0.8 * field_noise(rng, 384, 2, 12, 0.8), 0.08, 1)
    for layer in range(3):
        lay(studio, rng, leaves, 3600, FLOOR_M, height, lambda r: 0.85 + 0.35 * r.random(), (1, 1, 1), thick, 0.7, 0.006 * (layer + 1))
    lay(studio, rng, twigs(rng), 60, FLOOR_M, height, lambda r: 0.6 + r.random(), tilt=0.1, lift=0.018)
    return picture(studio, "litter")


def needles(studio):
    rng = np.random.default_rng(7102)
    height = humus(studio, rng, FLOOR_M)
    mats = []
    for i in range(16):
        p = Weed(rng)
        for _ in range(26):
            tone = NEEDLE_TONES[rng.integers(4)] * (0.75 + 0.6 * rng.random())
            a, at, length = rng.random() * 6.28, (rng.random(2) - 0.5) * 0.09, 0.018 + 0.03 * rng.random()
            d, w = np.array([math.cos(a), math.sin(a), 0]) * length / 2, np.array([-math.sin(a), math.cos(a), 0]) * 0.0011
            c = np.array([at[0], at[1], 0.004 * rng.random()])
            p.add([c - d - w, c - d + w, c + d + w, c + d - w], [(0, 1, 2), (0, 2, 3)], tone)
        mats.append(mesh_of(f"needles{i}", p))
    thick = np.clip(0.8 + 0.7 * field_noise(rng, 384, 2, 14, 0.8), 0.15, 1)
    lay(studio, rng, mats, 9000, FLOOR_M, height, lambda r: 0.8 + 0.5 * r.random(), (1, 1, 1), thick, 0.4, 0.004)
    cones = []
    for i in range(3):
        p, tone = Weed(rng), srgb("7d5a3c")
        p.lathe(np.array([-0.03, 0, 0.012]), np.array([1.0, 0, 0]), tuple((x, 0.013 * math.sin(math.pi * min(0.95, 0.12 + x / 0.075)) * (1 + 0.25 * (k % 2)), tone * (0.6 + 0.6 * (k % 2)), tone * 0.7) for k, x in enumerate(np.linspace(0, 0.07, 9))), 8)
        cones.append(mesh_of(f"cone{i}", p))
    lay(studio, rng, cones, 26, FLOOR_M, height, lambda r: 0.8 + 0.4 * r.random(), tilt=0.2, lift=0.004)
    lay(studio, rng, twigs(rng), 90, FLOOR_M, height, lambda r: 0.5 + r.random(), tilt=0.1, lift=0.008)
    moss(studio, rng, height, 260, 0.62)
    return picture(studio, "needles")


def moss(studio, rng, height, count, least):
    cushions = []
    for i in range(8):
        p = Weed(rng)
        for _ in range(110):
            a, r = rng.random() * 6.28, 0.05 * math.sqrt(rng.random())
            top = np.array([math.cos(a) * r, math.sin(a) * r, 0.014 * (1 - (r / 0.05) ** 2) + 0.004 * rng.random()])
            k = rng.random()
            p.ribbon(top * np.array([1, 1, 0.3]), rng.random() * 6.28, 0.013, 0.003, MOSS * 0.55, (MOSS * (1 - k) + MOSS_LIGHT * k) * (0.7 + 0.5 * rng.random()), 1.1, 0.8, 1)
        cushions.append(mesh_of(f"moss{i}", p))
    n = len(height)
    patches = np.clip((field_noise(rng, n, 1, 6, 0.6) * 0.5 + 0.5 - least) * 8, 0, 1)
    lay(studio, rng, cushions, count * 8, FLOOR_M, height, lambda r: 0.8 + r.random(), where=patches, tilt=0.2)


def earth(studio):
    rng = np.random.default_rng(7103)
    height = humus(studio, rng, FLOOR_M, 1.3)
    n = len(height)
    for i in range(7):
        # A root that runs over the soil and dives again; its ends lie inside the period or wrap.
        p, at, turn, points = Weed(rng), np.zeros(2), rng.random() * 6.28, []
        length, radius = 0.8 + 1.0 * rng.random(), 0.014 + 0.016 * rng.random()
        for k in range(12):
            t = k / 11
            points.append(np.array([at[0], at[1], radius * (1.1 * math.sin(math.pi * t) - 0.75)]))
            turn += (rng.random() - 0.5) * 0.5
            at = at + np.array([math.cos(turn), math.sin(turn)]) * length / 11
        p.tube(points, radius, radius * 0.5, BARK * 0.85, BARK * 1.15, 8)
        u, v = rng.random(2)
        put(studio, mesh_of(f"root{i}", p), (u - 0.5) * FLOOR_M, (v - 0.5) * FLOOR_M, height[int(v * n), int(u * n)], 0, 1, (0, 0), FLOOR_M, (0, 0, 0), 2)
    stones = []
    for i in range(14):
        pts, faces, colours = boulder(rng, 1, 0)
        # Stained by the soil they lie in.
        stones.append(painted_mesh(f"stone{i}", pts, faces, colours * (0.3 + 0.35 * rng.random()) + HUMUS * 0.3))
    lay(studio, rng, stones, 260, FLOOR_M, height, lambda r: 0.008 + 0.03 * r.random() ** 3, tilt=0.8)
    lay(studio, rng, stones, 7, FLOOR_M, height, lambda r: 0.05 + 0.05 * r.random(), tilt=0.5, lift=-0.012)
    leaves = [mesh_of(f"leaf{i}", beech_leaf(rng, LEAF_TONES[i % 6] * 0.8)) for i in range(16)]
    lay(studio, rng, leaves, 300, FLOOR_M, height, lambda r: 0.8 + 0.4 * r.random(), tilt=0.6, lift=0.004)
    lay(studio, rng, twigs(rng), 70, FLOOR_M, height, lambda r: 0.5 + r.random(), tilt=0.1, lift=0.004)
    moss(studio, rng, height, 200, 0.6)
    return picture(studio, "earth", alpha="height")


# ------------------------------------------------------------------ the canopy from above


def leaf_quads(centres, normals, size, rng, low):
    """Small tilted quads; the vertex colour falls towards the crown's inside."""
    verts, faces, colours = [], [], []
    for c, n, l in zip(centres, normals, low):
        a = unit(np.cross(n, rng.normal(size=3)))
        b, s = np.cross(n, a), size * (0.7 + 0.6 * rng.random())
        base = len(verts)
        verts += [c - a * s, c - b * s * 0.7, c + a * s, c + b * s * 0.7]
        faces.append((base, base + 1, base + 2, base + 3))
        colours += [np.ones(3) * l * (0.8 + 0.4 * rng.random())] * 4
    return np.array(verts), faces, np.array(colours)


def broad_crown(rng):
    """A crown one metre in radius: a dozen leafy boughs, domed towards the middle."""
    centres, normals, low = [], [], []
    for k in range(13):
        a, r = k * 2.39996 + rng.random() * 0.5, 0.68 * math.sqrt((k + 0.3) / 13)
        middle, radius = np.array([math.cos(a) * r, math.sin(a) * r, 0.95 - 0.8 * r * r + 0.15 * rng.random()]), 0.27 + 0.1 * rng.random()
        for _ in range(130):
            n = unit(rng.normal(size=3) + np.array([0, 0, 0.7]))
            centres.append(middle + n * radius * (0.85 + 0.25 * rng.random()) * np.array([1, 1, 0.7]))
            normals.append(unit(n + rng.normal(size=3) * 0.45))
            low.append(0.85)
    return leaf_quads(centres, normals, 0.055, rng, low)


def spire(rng):
    """A conifer one metre in radius: whorls of drooping boughs round a pointed top."""
    centres, normals, low = [], [], []
    for ring in range(8):
        reach, z = 1 - ring / 8.2, 0.35 * ring
        boughs = max(4, 11 - ring)
        for k in range(boughs):
            a = k / boughs * 6.283 + ring * 1.1 + rng.random() * 0.3
            out, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
            for _ in range(24):
                t = rng.random() ** 0.7
                spread = (rng.random() - 0.5) * 0.42 * reach * (1.1 - t)
                centres.append(out * t * reach + side * spread + np.array([0, 0, z - 0.45 * t * reach]))
                normals.append(unit(np.array([0, 0, 1]) + out * 0.5 + rng.normal(size=3) * 0.35))
                low.append(0.6 + 0.4 * t)
    return leaf_quads(centres, normals, 0.05, rng, low)


def bare_crown(rng):
    """The same crown without leaves: boughs, branches and twigs."""
    p = Weed(rng)

    def branch(at, direction, length, radius, depth):
        points = [at]
        for k in range(3):
            direction = unit(direction + rng.normal(size=3) * 0.16)
            points.append(points[-1] + direction * length / 3)
        p.tube(points, radius, radius * 0.55, np.ones(3), np.ones(3), 3)
        if depth:
            for k in range(5):
                foot = points[1 + k % 3]
                turn = unit(direction + rng.normal(size=3) * np.array([0.8, 0.8, 0.35]))
                branch(foot, turn, length * (0.45 + 0.2 * rng.random()), radius * 0.5, depth - 1)

    for k in range(10):
        a = k * 2.39996
        branch(np.zeros(3), unit(np.array([math.cos(a), math.sin(a), 0.3 + 1.2 * rng.random()])), 0.62, 0.016, 2)
    return np.array(p.verts), p.faces, np.array(p.colours)


def crowded(rng, meters, spacing):
    """Crowns' places on the torus, no two nearer than `spacing` times what their radii ask for."""
    out = []
    for _ in range(30000):
        x, y, r = (rng.random() - 0.5) * meters, (rng.random() - 0.5) * meters, 2.7 + 1.5 * rng.random()
        if all(math.hypot((x - a + meters / 2) % meters - meters / 2, (y - b + meters / 2) % meters - meters / 2) > spacing * (r + c) for a, b, c in out):
            out.append((x, y, r))
    return out


def canopy(studio, name, make, seed, bare):
    rng, size, above = np.random.default_rng(seed), (CANOPY_PX, CANOPY_PX), (0, 0, 60)
    places = crowded(rng, CANOPY_M, 0.6)
    shapes = [painted_mesh(f"{name}{i}", *make(rng)) for i in range(10)]
    twiggy = [painted_mesh(f"{name}-bare{i}", *bare_crown(rng)) for i in range(8)] if bare else []
    floor = painted_mesh("under", [(-60, -60, -1), (60, -60, -1), (60, 60, -1), (-60, 60, -1)], [(0, 1, 2, 3)], np.ones((4, 3)) * 0.16)

    def stand(meshes, under):
        spin = np.random.default_rng(seed + 1)
        if under:
            studio.place(floor, 0, 0)
            studio.objects[-1].color = (0.5, 0, 0, 1)
        for i, (x, y, r) in enumerate(places):
            number = spin.random()
            put(studio, meshes[i % len(meshes)], x, y, 0.6 * spin.random() * r, spin.random() * 6.28, r * 1.12, (0, 0), CANOPY_M, (number, 0, 0), 6)

    stand(shapes, True)
    light, _ = studio.render(size, CANOPY_M, above, (0, 0, 0), 48)
    number, _ = studio.render(size, CANOPY_M, above, (0, 0, 0), 12, studio.mark)
    level, _ = studio.render(size, CANOPY_M, above, (0, 0, 0), 12, studio.height)
    studio.clear()
    cover = np.zeros(size)
    if bare:
        stand(twiggy, False)
        _, cover = studio.render(size, CANOPY_M, above, (0, 0, 0), 24)
        studio.clear()
    low, high = np.percentile(level[..., 0], (1, 99.5))
    planes = np.dstack([light[..., 0], number[..., 0], cover, (level[..., 0] - low) / (high - low)]).clip(0, 1)
    means = rounded(planes.mean((0, 1)))
    print(f"[forest] {name}: {len(places)} crowns, means {means}", flush=True)
    for k in range(9):
        write_png(f"{studio.folder}/{name}-mip{k}.png", (planes * 255 + 0.5).clip(0, 255))
        planes = half(planes)
    return {"name": name, "width": CANOPY_PX, "height": CANOPY_PX, "meters": [CANOPY_M] * 2, "means": means, "data": True}


# ------------------------------------------------------------------ models


def boulder(rng, levels, mossy):
    """A weathered block about two across, cut by planes, with moss on what faces the sky."""
    verts, faces = BALL
    for _ in range(levels - 1):
        middle, points, out = {}, list(verts), []

        def between(a, b):
            key = (min(a, b), max(a, b))
            if key not in middle:
                middle[key] = len(points)
                points.append(unit(points[a] + points[b]))
            return middle[key]

        for a, b, c in faces:
            ab, bc, ca = between(a, b), between(b, c), between(c, a)
            out += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        verts, faces = np.array(points), out
    pts = verts.copy()
    for _ in range(11):
        normal, limit = unit(rng.normal(size=3)), 0.55 + 0.3 * rng.random()
        pts -= np.outer(np.maximum(0, pts @ normal - limit) * 0.9, normal)
    waves = [(rng.normal(size=3) * 3, rng.random() * 6.28) for _ in range(5)]
    pts *= 1 + 0.035 * sum(np.sin(verts @ w + s) for w, s in waves)[:, None]
    pts *= np.array([1.05, 0.7 + 0.25 * rng.random(), 0.55 + 0.25 * rng.random()])
    k = np.clip(0.45 + 0.22 * sum(np.sin(verts @ (w * 1.7) + s) for w, s in waves), 0, 1)[:, None]
    colours = (STONE * (1 - k) + STONE_LIGHT * k) * (0.85 + 0.25 * rng.random((len(pts), 1)))
    normal = np.zeros_like(pts)
    for a, b, c in faces:
        n = np.cross(pts[b] - pts[a], pts[c] - pts[a])
        for v in (a, b, c):
            normal[v] += n
    up = normal[:, 2] / np.maximum(1e-9, np.linalg.norm(normal, axis=1))
    green = np.clip((up - 0.35 + 0.18 * sum(np.sin(verts @ (w * 1.2) + s) for w, s in waves[:3])) * 2.2, 0, 1)[:, None] * mossy
    colours = colours * (1 - green) + (MOSS * (0.8 + 0.5 * rng.random((len(pts), 1)))) * green
    return pts, faces, colours * (0.55 + 0.45 * np.clip(pts[:, 2:] * 1.6 + 0.7, 0, 1))


def rock(seed):
    rng, plant = np.random.default_rng(seed), Weed(np.random.default_rng(seed))
    pts, faces, colours = boulder(rng, 2, 0.85)
    kept = [f for f in faces if pts[list(f)][:, 2].max() > -0.2]
    # Every face with corners of its own: stone breaks at edges.
    corners = np.array(kept).ravel()
    plant.verts = list(pts[corners] / 2 + np.array([0, 0, 0.1]))
    plant.colours = list(colours[corners] * (0.86 + 0.28 * np.repeat(rng.random(len(kept)), 3))[:, None])
    plant.faces = [(3 * k, 3 * k + 1, 3 * k + 2) for k in range(len(kept))]
    return plant


def fern(seed):
    """A shuttlecock of nine arching fronds, 0.7 m high, their leaflets single triangles."""
    p = Weed(np.random.default_rng(seed))
    rng = p.rng
    for i in range(9):
        a = i * 2.39996 + 0.3 * rng.random()
        out, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        at, rise, length = out * 0.03, 1.25 - 0.35 * rng.random(), 0.75 + 0.3 * rng.random()
        k = rng.random()
        tone = FERN * (1 - k) + FERN_LIGHT * k
        for j in range(13):
            t = j / 13
            bend = rise - 1.7 * t ** 1.4
            step = (out * math.cos(bend) + np.array([0, 0, 1]) * math.sin(bend)) * length / 13
            reach = 0.2 * math.sin(math.pi * min(1, 0.18 + t * 0.82)) ** 0.9 * length
            for s in (-1, 1):
                tip = at + step * 1.4 + side * s * reach - np.array([0, 0, 0.12 * reach])
                p.add([at - step * 0.1, at + step * 1.05, tip], [(0, 1, 2) if s < 0 else (1, 0, 2)], [tone * 0.7, tone * 0.8, tone * (1 + 0.15 * rng.random())])
            at = at + step
    return p


def shrub(seed):
    """Low leafy stems: a beech seedling or a bramble, half a metre high."""
    p = Weed(np.random.default_rng(seed))
    rng = p.rng
    for i in range(6):
        a = i * 2.39996
        top = np.array([math.cos(a) * 0.28, math.sin(a) * 0.28, 0.3 + 0.3 * rng.random()])
        points = p.stalk(np.zeros(3), top, 0.04, 0.005, 0.002, BARK * 0.8, BARK, 3)
        for k in range(13):
            t, turn = 0.25 + 0.75 * k / 12, k * 2.39996
            p.leaf(points[0] + (points[-1] - points[0]) * t, turn, 0.12, 0.066, SHRUB * (0.8 + 0.5 * rng.random()), 0.5, 0.7, 0, 0, 2)
    return p


def grass(seed):
    p = Weed(np.random.default_rng(seed))
    rng = p.rng
    for i in range(34):
        a, r = i * 2.39996, 0.16 * math.sqrt(i / 34)
        tone = BLADE * (0.75 + 0.5 * rng.random())
        p.ribbon(np.array([math.cos(a) * r, math.sin(a) * r, 0]), a + rng.random() - 0.5, 0.3 + 0.2 * rng.random(), 0.006, tone * 0.5, tone, 1.4 - 0.3 * rng.random(), 1.5, 3)
    return p


def log(seed):
    """A fallen stem three metres long, mossy above."""
    p = Weed(np.random.default_rng(seed))
    rng, points = p.rng, [np.array([(k / 7 - 0.5) * 3, 0.06 * math.sin(k), 0.13]) for k in range(8)]
    p.tube(points, 0.17, 0.11, BARK, BARK, 9)
    for k in (2, 5):
        p.tube([points[k], points[k] + np.array([0.15, 0.3 * (-1) ** k, 0.22])], 0.045, 0.03, BARK * 0.9, BARK, 5)
    p.colours = [np.array(c) * (0.7 + 0.4 * rng.random()) if v[2] < 0.2 else MOSS * (0.8 + 0.5 * rng.random()) for v, c in zip(p.verts, p.colours)]
    return p


MODELS = {"rock0": lambda: rock(7201), "rock1": lambda: rock(7202), "rock2": lambda: rock(7203), "fern": lambda: fern(7204), "shrub": lambda: shrub(7205), "grass": lambda: grass(7206), "log": lambda: log(7207)}
PICTURES = {
    "litter": litter,
    "needles": needles,
    "earth": earth,
    "crowns": lambda studio: canopy(studio, "crowns", broad_crown, 7301, True),
    "spires": lambda studio: canopy(studio, "spires", spire, 7302, False),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--only", help="pictures by commas, or `models`")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    facts = os.path.join(out, "forest.json")
    info = {"textures": {}}
    if args.only and os.path.exists(facts):
        with open(facts, encoding="utf-8") as file:
            info = json.load(file)
    wanted = args.only.split(",") if args.only else [*PICTURES, "models"]
    for name in wanted:
        started = time.time()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if name == "models":
            pieces = {}
            for key, make in MODELS.items():
                plant, pieces[key] = make(), Piece()
                pieces[key].plant(plant, np.zeros(3), np.ones(len(plant.verts)))
            export_pieces(out, "forest", [(piece, key) for key, piece in pieces.items()])
            info["pieces"] = {key: {"node": key, **piece.size()} for key, piece in pieces.items()}
        else:
            studio = Studio(out)
            studio.mark = emission("mark", "Color")
            info["textures"][name] = PICTURES[name](studio)
        print(f"[forest] {name}: built in {time.time() - started:.1f}s", flush=True)
    info |= {"file": "forest.glb", "colourScale": crop_kit.COLOUR_SCALE, "blender": bpy.app.version_string}
    with open(facts, "w", encoding="utf-8") as file:
        json.dump(info, file, indent=2)


main()
