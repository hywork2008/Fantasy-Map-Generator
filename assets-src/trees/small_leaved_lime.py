"""Small-leaved lime (Tilia cordata): alpha-cut leaf sprays and winter twigs on real branches.

The branch skeleton follows src/buildings/landscape/smallLeavedLime.ts (same generator and seed), so the crown keeps the
height, radius and silhouette of the tree it stands beside. Leaves, twigs and bark are drawn here; nothing third-party.
Metres, y up, the trunk on the origin with its roots below y = 0.
"""

import colorsys
import math
import os

import bpy
import numpy as np

from atlas import to_linear, write_atlas

ID = "small-leaved-lime"
BARK = to_linear(np.array([0x63, 0x57, 0x47]) / 255)
# Lime shoots of the year are redder than the old bark, and red-brown at the buds.
SHOOT = to_linear(np.array([0x6E, 0x54, 0x42]) / 255)
CELL_W, CELL_H, STRIP_H = 512, 768, 256
ATLAS_H = CELL_H + STRIP_H
LEAF_CELLS, TWIG_CELLS = 4, 2
# Vertex colours are stored below 1 and scaled back up in the material, since glTF viewers expect 0..1.
COLOUR_SCALE = 0.7
# The visible size of the tree each look stands beside (its measured vertices). Card corners are transparent and reach
# further, so the bounding box is not the crown.
EXTENT = {"leafy": {"radius": 5.6785, "height": 11.2436}, "bare": {"radius": 5.4722, "height": 10.9293}}


def V(*p):
    return np.array(p, float)


def unit(a):
    return a / max(1e-9, np.linalg.norm(a))


def hsl(h, s, l):
    """three.js Color.setHSL works in the linear working space, so the other tiers' HSL values are linear too."""
    return np.array(colorsys.hls_to_rgb(h, l, s))


# ------------------------------------------------------------------ flat drawings for the atlas cells


class Drawing:
    """Flat coloured polygons in a card's own metres: x across, y up from the stem."""

    def __init__(self):
        self.verts, self.faces, self.colours = [], [], []

    def strip(self, a, b, wide, narrow, z, colour):
        a, b = np.array(a), np.array(b)
        d = (b - a) / max(1e-6, np.linalg.norm(b - a))
        n = np.array([-d[1], d[0]])
        base = len(self.verts)
        for p in (a - n * wide, a + n * wide, b + n * narrow, b - n * narrow):
            self.verts.append((p[0], p[1], z))
            self.colours.append(colour)
        self.faces.append((base, base + 1, base + 2, base + 3))

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        rgba = np.c_[np.array(self.colours), np.ones(len(self.colours))]
        attribute.data.foreach_set("color", rgba.astype(np.float32).ravel())
        return mesh


# Half outline of a cordate leaf: notch at the petiole, drawn-out tip; length 1 along +y.
LEAF = [(0, 0.0), (0.13, -0.07), (0.30, -0.06), (0.43, 0.08), (0.47, 0.27), (0.40, 0.48), (0.26, 0.68), (0.11, 0.85), (0, 1.0)]


def leaf_spray(rng, index):
    """A leafy spray, 0.9 x 1.35 m."""
    drawing = Drawing()

    def leaf(at, angle, size, z, shade):
        # Each leaf takes its own light: deep green in the shade of the spray to pale where it faces the sky.
        colour = hsl(0.23 + rng.random() * 0.055, 0.33 + rng.random() * 0.18, 0.22 + rng.random() * 0.16)
        colour = colour * shade * (0.45 + rng.random() * 1.0)
        foreshorten = 0.72 + rng.random() * 0.28
        ca, sa = math.cos(angle), math.sin(angle)
        for side, tone in ((1, 1.16), (-1, 0.82)):
            base = len(drawing.verts)
            for x, y in LEAF:
                x, y = x * side * size * foreshorten, y * size
                drawing.verts.append((at[0] + x * ca + y * sa, at[1] - x * sa + y * ca, z))
                drawing.colours.append(colour * tone * (1.14 if abs(x) < 1e-6 else 0.95))
            ring = list(range(base, base + len(LEAF)))
            drawing.faces.append(tuple(ring if side < 0 else ring[::-1]))

    bend = (rng.random() - 0.5) * 0.16
    stem = [(0.0, 0.02), (bend * 0.5, 0.42), (bend, 0.80), (bend * 0.6, 1.10)]
    shoots = []
    for a, b in zip(stem, stem[1:]):
        drawing.strip(a, b, 0.011, 0.008, 0.0, BARK)
        shoots.append((a, b))
    for k in range(5):
        t = 0.12 + k * 0.17
        side = 1 if (k + index) % 2 else -1
        a = (np.interp(t, [0, 0.42, 0.8, 1.1], [p[0] for p in stem]), t)
        angle = side * (0.75 + rng.random() * 0.35)
        length = 0.36 - k * 0.03
        b = (a[0] + math.sin(angle) * length, a[1] + math.cos(angle) * length)
        drawing.strip(a, b, 0.007, 0.004, 0.0, BARK)
        shoots.append((a, b))
    count = 46
    for i in range(count):
        a, b = shoots[i % len(shoots)]
        t = rng.random() ** 0.8
        p = np.array(a) * (1 - t) + np.array(b) * t
        layer = i / count
        heading = math.atan2(b[0] - a[0], b[1] - a[1]) + (rng.random() - 0.5) * 2.6
        size = 0.20 + rng.random() * 0.09
        tip = p + np.array([math.sin(heading), math.cos(heading)]) * size
        # Keep whole leaves inside the card.
        if abs(tip[0]) > 0.42 or tip[1] > 1.31 or tip[1] < 0.03:
            heading = math.atan2(-p[0] * 1.5, 0.75 - p[1])
        leaf(p, heading, size, 0.01 + layer * 0.2, 0.58 + 0.52 * layer)
    return drawing


def twig_spray(rng, index):
    """The same spray in winter: a zigzag shoot, alternate side twigs and plump buds."""
    drawing = Drawing()

    def shoot(at, angle, length, width, order):
        steps = max(3, int(length / 0.085))
        p, heading = np.array(at, float), angle
        for k in range(steps):
            t = k / steps
            heading += (0.22 if k % 2 else -0.22) + (rng.random() - 0.5) * 0.16 - heading * 0.03
            q = p + np.array([math.sin(heading), math.cos(heading)]) * length / steps
            if abs(q[0]) > 0.43 or q[1] > 1.32:
                break
            thick = width * (1 - 0.72 * t)
            colour = (BARK * (1 - t) + SHOOT * t if order == 0 else SHOOT) * (0.75 + rng.random() * 0.5)
            drawing.strip(p, q, thick, width * (1 - 0.72 * (t + 1 / steps)), 0.01 * order, colour)
            side = 1 if (k + index) % 2 else -1
            if k > 0 and rng.random() < (0.95, 0.22, 0)[order]:
                shoot(q, heading + side * (0.62 + rng.random() * 0.35), length * (0.5 - 0.22 * t), width * 0.62, order + 1)
            else:
                bud = q + np.array([math.sin(heading + side * 0.6), math.cos(heading + side * 0.6)]) * 0.016
                drawing.strip(q, bud, 0.0055, 0.003, 0.01 * order + 0.005, SHOOT * np.array([1.1, 0.85, 0.8]))
            p = q

    shoot((0.0, 0.01), 0.0, 1.28, 0.0135, 0)
    return drawing


def render_cells(drawings, folder, width):
    """Renders each drawing into its cell; returns the atlas's linear colour and alpha, top row first."""
    scene = bpy.context.scene
    material = bpy.data.materials.new("emit")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    colour = tree.nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "Col"
    emission = tree.nodes.new("ShaderNodeEmission")
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    tree.links.new(colour.outputs["Color"], emission.inputs["Color"])
    tree.links.new(emission.outputs[0], output.inputs["Surface"])
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.seed = 0
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 0
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = CELL_W, CELL_H, 100
    scene.view_settings.view_transform = "Raw"  # linear values; atlas.py encodes them
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_mode = "RGBA"
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 1.35
    camera.location = (0, 0.675, 5)
    linear, alpha = np.zeros((ATLAS_H, width, 3), np.float32), np.zeros((ATLAS_H, width), np.float32)
    for i, drawing in enumerate(drawings):
        obj = bpy.data.objects.new(f"cell{i}", drawing.mesh(f"cell{i}"))
        obj.data.materials.append(material)
        scene.collection.objects.link(obj)
        path = os.path.join(folder, f"_cell{i}.exr")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(path)
        image.colorspace_settings.name = "Non-Color"
        pixels = np.empty(CELL_W * CELL_H * 4, np.float32)
        image.pixels.foreach_get(pixels)
        pixels = pixels.reshape(CELL_H, CELL_W, 4)[::-1]  # EXR alpha is premultiplied
        a = np.clip(pixels[..., 3], 0, 1)
        cell = (slice(0, CELL_H), slice(i * CELL_W, (i + 1) * CELL_W))
        linear[cell] = np.where(a[..., None] > 1e-3, pixels[..., :3] / np.maximum(a, 1e-3)[..., None], 0)
        alpha[cell] = a
        bpy.data.objects.remove(obj)
        bpy.data.images.remove(image)
        os.remove(path)
    bpy.data.objects.remove(camera)
    return linear, alpha


def bark_strip(rng, width):
    """Ridged bark, periodic both ways; u runs along the wood."""
    y, x = np.mgrid[0:STRIP_H, 0:width].astype(np.float32)
    u, v = x / width, y / STRIP_H
    field = np.zeros_like(u)
    for octave in range(5):
        fu, fv = max(1, 3 * 2**octave * width // 2048), 5 * 2**octave
        for _ in range(4):
            ku = int(rng.integers(1, fu + 1))
            kv = int(rng.integers(max(1, fv // 2), fv + 1)) * int(rng.choice([-1, 1]))
            field += np.sin(2 * np.pi * (ku * u + kv * v) + rng.random() * 6.28) * 0.6**octave / 2
    ridge = 1 - np.abs(np.tanh(field * 1.1))
    tone = 0.62 + 0.62 * (1 - ridge) + (rng.random((STRIP_H, width)) - 0.5) * 0.12
    return np.clip(BARK[None, None] * (tone / tone.mean())[..., None], 0, 1)


def build_texture(folder, look):
    rng = np.random.default_rng(71 if look == "leafy" else 72)
    draw, count = (leaf_spray, LEAF_CELLS) if look == "leafy" else (twig_spray, TWIG_CELLS)
    width = count * CELL_W
    linear, alpha = render_cells([draw(rng, i) for i in range(count)], folder, width)
    linear[CELL_H:], alpha[CELL_H:] = bark_strip(rng, width), 1
    cells = [(0, CELL_H, i * CELL_W, (i + 1) * CELL_W) for i in range(count)] + [(CELL_H, ATLAS_H, 0, width)]
    cover = alpha[:CELL_H, :, None]
    mean = (linear[:CELL_H] * cover).sum((0, 1)) / cover.sum()
    name = f"{ID}-{look}"
    write_atlas(folder, name, linear, alpha, cells, 1.0 if look == "leafy" else 1.16)
    return {"name": name, "width": width, "height": ATLAS_H, "cardColour": [round(float(c), 4) for c in mean]}


# ------------------------------------------------------------------ branch skeleton


class Skeleton:
    """The branches of smallLeavedLime.ts: `limbs` and `twigs` as (from, to, radii), `sprays` as (base, tip, radius, leaves)."""

    def __init__(self):
        state = 6143

        def random():
            nonlocal state
            state = (state * 1664525 + 1013904223) % 4294967296
            return state / 4294967296

        self.limbs, self.twigs, self.sprays = [], [], []

        def spray(base, tip, radius, count=105):
            for _ in range(count * 10):
                random()  # the ten draws of each leaf there
            self.sprays.append((base, tip, radius, count))

        self.fork, self.leader, self.top = V(0.12, 3.3, -0.08), V(-0.25, 8.1, 0.15), V(0.08, 10.35, -0.12)
        for i in range(19):
            angle = i * 2.39996 + random() * 0.3
            level = i / 18
            reach = 3.7 * math.sin(0.55 + level * 2.25)
            start = self.fork + (self.leader - self.fork) * level
            end = V(math.cos(angle) * reach, 4.7 + level * 5.1, math.sin(angle) * reach)
            elbow = start + (end - start) * 0.48 + V(0, -0.25, 0)
            self.limbs += [(start, elbow, 0.18 * (1 - level * 0.65), 0.08), (elbow, end, 0.08, 0.018)]
            for j in range(5):
                theta = angle + (j - 2) * 0.62
                dx = math.cos(theta) * (0.5 + random() * 0.8)
                dy = (random() - 0.3) * 1.1
                dz = math.sin(theta) * (0.5 + random() * 0.8)
                tip = end + V(dx, dy, dz)
                base = elbow + (end - elbow) * (0.45 + j * 0.1)
                self.twigs.append((base, tip, 0.026, 0.005))
                spray(base, tip, 0.7 + random() * 0.3)
        spray(self.leader, self.top, 0.9, 240)
        for i in range(14):
            angle = i * 2.39996
            radius = 0.65 if i < 5 else 1.45
            tip = V(math.cos(angle) * radius, 10.25 - radius * 0.35 + (random() - 0.5) * 0.3, math.sin(angle) * radius)
            start = self.leader + (self.top - self.leader) * (0.35 + random() * 0.4)
            elbow = start + (tip - start) * 0.55
            self.twigs += [(start, elbow, 0.035, 0.018), (elbow, tip, 0.018, 0.004)]
            spray(elbow, tip, 0.8 + random() * 0.15, 200)
        points = np.array([s[1] for s in self.sprays])
        radii = np.array([s[2] for s in self.sprays])
        lo, hi = (points - radii[:, None]).min(0), (points + radii[:, None]).max(0)
        self.centre, self.half = (lo + hi) / 2, (hi - lo) / 2

    def light(self, p, outward, mix):
        """Normal of the crown envelope at `p`, and how much sky reaches that depth."""
        rel = (p - self.centre) / self.half
        n = unit(unit(rel / self.half) * mix + outward * (1 - mix))
        n = unit(n + V(0, 0.55, 0))
        t = np.clip((np.linalg.norm(rel) - 0.35) / 0.6, 0, 1)
        depth = t * t * (3 - 2 * t)
        return n, (0.60 + 0.40 * depth) * (0.88 + 0.12 * np.clip(rel[1] * 0.5 + 0.5, 0, 1))


class Builder:
    def __init__(self, skeleton, cells, seed):
        self.skeleton, self.cells = skeleton, cells
        self.rng = np.random.default_rng(seed)
        self.points, self.normals, self.uvs, self.colours, self.faces = [], [], [], [], []

    def add(self, p, n, uv, colour):
        self.points.append(p)
        self.normals.append(n)
        self.uvs.append(uv)
        self.colours.append(colour)
        return len(self.points) - 1

    def tube(self, rings, sides, shaded=True):
        """rings: [(centre, radius)]; u runs along the wood, v once round it."""
        along, rows = 0.0, []
        metres = 4 * self.cells * CELL_W / 2048
        for k, (p, r) in enumerate(rings):
            a, b = rings[max(0, k - 1)][0], rings[min(len(rings) - 1, k + 1)][0]
            d = unit(b - a)
            side = unit(np.cross(d, V(0, 0, 1) if abs(d[2]) < 0.9 else V(1, 0, 0)))
            up = np.cross(d, side)
            if k:
                along += np.linalg.norm(p - rings[k - 1][0]) / metres
            row = []
            for s in range(sides + 1):
                angle = 2 * math.pi * s / sides
                n = side * math.cos(angle) + up * math.sin(angle)
                sky = 1.0 if p[1] < 3.2 or not shaded else 0.55 + 0.45 * self.skeleton.light(p, n, 0.5)[1]
                row.append(self.add(p + n * r, n, (along, (CELL_H + 4 + 248 * s / sides) / ATLAS_H), (sky,) * 3))
            rows.append(row)
        for r0, r1 in zip(rows, rows[1:]):
            for s in range(sides):
                self.faces += [(r0[s], r1[s], r1[s + 1]), (r0[s], r1[s + 1], r0[s + 1])]

    def card(self, centre, stem, w, h, cell, tint, spray_centre, flip):
        stem = unit(stem)
        face = unit(np.cross(stem, self.rng.normal(size=3)))
        side = np.cross(stem, face)
        ids = []
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p = centre + side * sx * w / 2 + stem * sy * h / 2
            n, sky = self.skeleton.light(p, unit(p - spray_centre + 1e-6), 0.55)
            u = (cell + 0.5 + sx * 0.4925 * (-1 if flip else 1)) / self.cells
            v = CELL_H * (0.5 - sy * 0.494) / ATLAS_H
            ids.append(self.add(p, n, (u, v), tuple(np.array(tint) * sky)))
        self.faces += [(ids[0], ids[1], ids[2]), (ids[0], ids[2], ids[3])]

    def roots(self, count, radius, reach):
        for i in range(count):
            angle = i * 2.39996
            d = V(math.cos(angle), 0, math.sin(angle))
            self.tube([(d * radius * 0.55 + V(0, 0.42, 0), radius * 0.42), (d * reach + V(0, -0.16, 0), 0.05)], 4)

    def mesh(self, name):
        """z-up Blender mesh object; the exporter turns it back to y-up."""

        def zup(a):
            a = np.array(a)
            return np.c_[a[:, 0], -a[:, 2], a[:, 1]]

        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(zup(self.points).tolist(), [], self.faces)
        loops = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get("vertex_index", loops)
        uv = np.array(self.uvs)
        uv[:, 1] = 1 - uv[:, 1]
        mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", uv[loops].astype(np.float32).ravel())
        colours = np.array(self.colours) * COLOUR_SCALE
        assert colours.max() <= 1
        attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        attribute.data.foreach_set("color", np.c_[colours, np.ones(len(colours))].astype(np.float32).ravel())
        mesh.color_attributes.active_color = attribute
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices(zup(self.normals).tolist())
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def far_wood(b, look):
    """Trunk and limbs a few pixels wide: no roots, and in leaf each limb is one straight piece."""
    k = b.skeleton
    bare = look == "bare"
    trunk = [(V(0, -0.35, 0), 0.50), (V(0.04, 1.4, 0.06), 0.31), (k.fork, 0.25), (k.leader, 0.05)]
    b.tube(trunk + ([(k.top, 0.03)] if bare else []), 5, not bare)
    for (start, elbow, r0, r1), (_, end, _, _) in zip(k.limbs[::2], k.limbs[1::2]):
        b.tube([(start, r0), (elbow, r1), (end, 0.03)] if bare else [(start, r0), (end, 0.03)], 3, not bare)
    if bare:
        for a, c, r0, r1 in k.twigs:
            if r0 > 0.03:  # carries the top's shoots; the other shoots grow from the limbs
                b.tube([(a, r0), (c, r1)], 3, False)


def wood(b, tier, look):
    if tier == "far":
        return far_wood(b, look)
    k = b.skeleton
    trunk = [(V(0, -0.35, 0), 0.52), (V(0.01, 0.35, 0.01), 0.40), (V(0.04, 1.4, 0.06), 0.31), (k.fork, 0.25), (V(-0.06, 5.7, 0.03), 0.15), (k.leader, 0.05)]
    near, bare = tier == "near", look == "bare"
    b.tube(trunk + ([(k.top, 0.012)] if near or bare else []), 12 if near else 8, not bare)
    b.roots(7 if near else 5, 0.46, 0.9)
    for a, c, r0, r1 in k.limbs:
        b.tube([(a, r0), (c, r1)], 6 if near else 4, not bare)
    if near or bare:
        for a, c, r0, r1 in k.twigs:
            b.tube([(a, r0), (c, r1)], 3, not bare)


def build_leafy(skeleton, tier):
    b = Builder(skeleton, LEAF_CELLS, {"near": 11, "mid": 12, "far": 13}[tier])
    wood(b, tier, "leafy")
    timber = len(b.faces)
    rng = b.rng
    # Cards for a spray and for the next one, cards for a spray of the crown's top, their width, and how far they scatter.
    per, top, size, spread = {"near": ((24, 24), 40, 0.64, 0.72), "mid": ((7, 7), 12, 1.0, 0.6), "far": ((1, 2), 3, 2.0, 0.45)}[tier]
    for index, (_, c, r, count) in enumerate(skeleton.sprays):
        for _ in range(per[index % 2] if count == 105 else top):
            d = unit(rng.normal(size=3))
            offset = d * r * spread * np.cbrt(rng.random())
            outward = unit((c - skeleton.centre) / skeleton.half)
            stem = outward * rng.random() + unit(rng.normal(size=3)) * 0.85 + V(0, 0.15, 0)
            k = size * (0.85 + rng.random() * 0.3)
            t = 0.70 + rng.random() * 0.60
            warm = 0.94 + rng.random() * 0.12
            b.card(c + offset * V(1, 0.8, 1), stem, k, k * 1.5, int(rng.integers(LEAF_CELLS)), (t * warm, t, t * 0.97), c, rng.random() < 0.5)
    return b, timber


def build_bare(skeleton, tier):
    """Twig cards fan out along each shoot and end where the leaves did, so both looks share one outline."""
    b = Builder(skeleton, TWIG_CELLS, {"near": 21, "mid": 22, "far": 23}[tier])
    wood(b, tier, "bare")
    timber = len(b.faces)
    rng = b.rng
    far = tier == "far"
    per = {"near": (8, 12), "mid": (3, 5), "far": (1, 1)}[tier]
    for base, tip, r, count in skeleton.sprays:
        axis = unit(tip - base)
        cards = per[0] if count == 105 else per[1]
        for i in range(cards):
            # Far away the cards also stand for the twig itself, so they start on the limb.
            start = base if far else base + (tip - base) * (0.35 + 0.65 * (i + 1) / cards)
            d = unit(rng.normal(size=3))
            if np.dot(d, axis) < 0:
                d = d - 2 * np.dot(d, axis) * axis
            target = tip + d * r * (0.62 + 0.38 * rng.random()) * V(1, 0.8, 1)
            stem = target - start
            length = max(0.45, np.linalg.norm(stem))
            t = 0.75 + rng.random() * 0.5
            b.card(start + unit(stem) * length / 2, stem, length / 1.5, length, int(rng.integers(TWIG_CELLS)), (t, t, t), start, rng.random() < 0.5)
    return b, timber


def build(folder, export):
    """Writes the mip PNGs and one GLB per look; returns the facts for the manifest."""
    skeleton = Skeleton()
    looks = {}
    for look, make in (("leafy", build_leafy), ("bare", build_bare)):
        texture = build_texture(folder, look)
        tiers, objects = {}, []
        for tier in ("near", "mid", "far"):
            b, timber = make(skeleton, tier)
            node = f"{ID}-{look}-{tier}"
            objects.append(b.mesh(node))
            tiers[tier] = {"node": node, "triangles": len(b.faces), "vertices": len(b.points), "cards": (len(b.faces) - timber) // 2}
        file = f"{ID}-{look}.glb"
        export(objects, os.path.join(folder, file))
        looks[look] = {"file": file, "texture": texture, "extent": EXTENT[look], "tiers": tiers}
    return {"id": ID, "colourScale": COLOUR_SCALE, "looks": looks}
