"""Ripe wheat of the old landraces: tall straw with nodding ears, some bearded, sown broadcast (no drill rows).

The pictures and pieces are drawn at the tallest height, MEAN_HEIGHT. A shorter crop is the same with its foot cut off
(src/city3d/three/wheatMaterials.ts), so that ears, awns and leaves keep their size.

One set of modelled stalks is the source of everything: rendered from the side it becomes the cut-out cards and the
field's edge, from above the canopy seen at a distance, and a light version of it is instanced beside the camera.
Nothing third-party. Metres, z up here; the exporter turns the pieces to y up.
"""

import json
import math
import os

import bpy
import numpy as np

import weeds
from atlas import to_linear, write_atlas

ID = "wheat"
# Straw before short-strawed breeding, soil to the top of the ear (docs/plan/ce-meshless-wheat-field.md §2). Everything
# below that depends on the height follows from it.
MEAN_HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 1.6, 0.07, 0.16
# The straw bends over in its last stretch under the ear, whatever its length.
BENDING = 0.36
CARD_W, CARD_H, CARD_CELLS = 0.9375, 1.875, 3
CELL_PX = (640, 1280)
EDGE_W, EDGE_H, EDGE_PX = 2.4, 1.8, 1024
CANOPY_M, CANOPY_PX = 3.0, 1024
# Stalks per square metre seen from above: thin beside the 400-600 of a modern crop.
STAND = 300
# Vertex colours are stored below 1 and scaled back up in the material.
COLOUR_SCALE = 0.7


def srgb(value):
    return to_linear(np.array([int(value[i : i + 2], 16) for i in (0, 2, 4)]) / 255)


STEM, STEM_LOW = srgb("d9bb74"), srgb("b89a5c")
EAR, EAR_WARM, AWN = srgb("dcb768"), srgb("c79a52"), srgb("ead39a")
LEAF, LEAF_GREY = srgb("cdb27a"), srgb("a9956a")
GREEN = srgb("8f9a52")


def unit(a):
    return a / max(1e-9, np.linalg.norm(a))


class Stalk:
    """A stalk as geometry: `verts`, `faces` and linear vertex `colours`. `light` builds the few-triangle version."""

    def __init__(self, rng, light=False, height=None, bearded=None):
        self.verts, self.faces, self.colours, self.light = [], [], [], light
        h = height or float(np.clip(rng.normal(MEAN_HEIGHT, HEIGHT_SPREAD), MEAN_HEIGHT - HEIGHT_REACH, MEAN_HEIGHT + HEIGHT_REACH))
        turn = rng.random() * 2 * math.pi
        side = np.array([math.cos(turn), math.sin(turn), 0])
        lean, nod = rng.random() * 0.07, 0.2 + rng.random() ** 1.8 * 1.2
        ear = 0.085 + rng.random() * 0.035
        steps, length = 5 if light else 24, h
        # Nodding costs height: lengthen the straw until the top of the ear stands at `h`.
        for _ in range(4):
            points, angle = self.spine(side, lean, nod, length - ear, steps)
            tip = points[-1][2] + max(0, math.cos(angle + nod * 0.12)) * ear
            length += h - max(tip, max(p[2] for p in points))
        green = max(0, rng.random() - 0.82) * 2.2
        tone = 0.86 + rng.random() * 0.28
        low, high = (STEM_LOW * (1 - green) + GREEN * green) * tone, (STEM * (1 - green * 0.6) + GREEN * green * 0.6) * tone
        self.tube(points, [0.0024 - 0.0009 * i / steps for i in range(steps + 1)], low, high)
        self.leaves(rng, points, green, tone)
        self.ear(rng, points[-1], angle, nod, side, ear, tone, rng.random() < 0.4 if bearded is None else bearded)

    @staticmethod
    def spine(side, lean, nod, length, steps):
        """Straight straw that bends over in its last BENDING metres; half the steps go there."""
        straight = max(0.1, length - BENDING)
        low = steps // 2
        ends = [straight * (k + 1) / low for k in range(low)]
        ends += [straight + (length - straight) * (k + 1) / (steps - low) for k in range(steps - low)]
        points, angle, before = [np.zeros(3)], lean, 0.0
        for end in ends:
            angle = lean + nod * max(0, (end - straight) / BENDING) ** 1.6 * 0.75
            points.append(points[-1] + (side * math.sin(angle) + np.array([0, 0, math.cos(angle)])) * (end - before))
            before = end
        return points, angle

    def add(self, points, faces, colour):
        base = len(self.verts)
        self.verts += [tuple(p) for p in points]
        colour = np.asarray(colour)
        self.colours += [tuple(c) for c in (colour if colour.ndim == 2 else np.tile(colour, (len(points), 1)))]
        self.faces += [tuple(base + i for i in f) for f in faces]

    def tube(self, points, radii, low, high):
        sides, pts, cols, faces = (3 if self.light else 5), [], [], []
        for k, (p, r) in enumerate(zip(points, radii)):
            for s in range(sides):
                a = 2 * math.pi * s / sides
                pts.append(p + np.array([math.cos(a), math.sin(a), 0]) * r)
                t = k / (len(points) - 1)
                cols.append(low * (1 - t) + high * t)
        for k in range(len(points) - 1):
            for s in range(sides):
                a, b = k * sides + s, k * sides + (s + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        self.add(pts, faces, np.array(cols))

    def leaves(self, rng, points, green, tone):
        """Dried leaves: they rise from a node, fold over and hang, and curl as they go."""
        for _ in range(1 if self.light else int(rng.integers(1, 4))):
            level = points[-1][2] * (0.22 + rng.random() * 0.5)
            k = next(k for k in range(1, len(points)) if points[k][2] >= level or k == len(points) - 1)
            at = points[k - 1] + (points[k] - points[k - 1]) * np.clip((level - points[k - 1][2]) / max(1e-6, points[k][2] - points[k - 1][2]), 0, 1)
            turn, length = rng.random() * 2 * math.pi, 0.14 + rng.random() * 0.17
            out, rise = np.array([math.cos(turn), math.sin(turn), 0]), 0.9 - rng.random() * 0.5
            across, p, n = np.array([-math.sin(turn), math.cos(turn), 0]), at.copy(), 3 if self.light else 8
            curl = (rng.random() - 0.5) * 2.4
            colour = (LEAF * (1 - green) + GREEN * green) * tone * (0.8 + rng.random() * 0.35)
            if rng.random() < 0.35:
                colour = LEAF_GREY * tone
            pts, faces = [], []
            for k in range(n + 1):
                t = k / n
                width = 0.005 * (0.6 + t * 1.6 if t < 0.25 else 1.0 * (1 - t) ** 0.7 * 1.2) + 0.0006
                twist = curl * t
                wide = across * math.cos(twist) + np.array([0, 0, 1]) * math.sin(twist)
                pts += [p - wide * width, p + wide * width]
                bend = rise - 2.5 * t
                p = p + (out * math.cos(bend) + np.array([0, 0, 1]) * math.sin(bend)) * length / n
                if k:
                    faces.append((2 * k - 2, 2 * k - 1, 2 * k + 1, 2 * k))
            self.add(pts, faces, colour)

    def ear(self, rng, at, angle, nod, side, length, tone, bearded):
        """Two ranks of overlapping spikelets on a bending spine; a bearded ear carries long stiff awns."""
        warm = rng.random()
        colour = (EAR * (1 - warm * 0.6) + EAR_WARM * warm * 0.6) * tone
        rows = 5 if self.light else 11
        flat = unit(np.cross(side, [0, 0, 1.0]))
        spin = rng.random() * math.pi
        for k in range(rows * 2):
            t = (k // 2 + (k % 2) * 0.5) / rows
            a = angle + nod * 0.25 * t
            d = side * math.sin(a) + np.array([0, 0, math.cos(a)])
            up = unit(np.cross(flat, d))
            rank = unit(flat * math.cos(spin) + up * math.sin(spin)) * (1 if k % 2 else -1)
            centre = at + d * length * t + rank * 0.0042
            axis = unit(d + rank * 0.32)
            size = (0.0082 if not self.light else 0.0125) * (1.08 - 0.45 * abs(t - 0.4))
            shade = colour * (0.82 + rng.random() * 0.36)
            self.grain(centre, axis, unit(np.cross(axis, rank)), size, shade)
            if bearded and (not self.light or k % 2 == 0 or k > rows):
                tip = centre + unit(d + rank * (0.22 + rng.random() * 0.2) + (rng.random(3) - 0.5) * 0.16) * (0.055 + rng.random() * 0.045)
                w = np.cross(axis, rank) * (0.00055 if not self.light else 0.0011)
                self.add([centre + axis * size * 0.6 - w, centre + axis * size * 0.6 + w, tip], [(0, 1, 2)], AWN * tone)

    def grain(self, centre, axis, wide, size, colour):
        deep = np.cross(axis, wide)
        if self.light:
            ring = [centre + wide * size * 0.42, centre + deep * size * 0.36, centre - wide * size * 0.42, centre - deep * size * 0.36]
            pts = [centre - axis * size * 0.75, *ring, centre + axis * size]
            faces = [(0, b, a) for a, b in ((1, 2), (2, 3), (3, 4), (4, 1))] + [(5, a, b) for a, b in ((1, 2), (2, 3), (3, 4), (4, 1))]
            self.add(pts, faces, np.array([colour * 0.7] + [colour] * 4 + [colour * 1.12]))
            return
        pts, cols, faces, sides = [], [], [], 6
        profile = ((-0.8, 0.12, 0.62), (-0.45, 0.36, 0.8), (0.0, 0.47, 1.0), (0.5, 0.34, 1.1), (1.0, 0.04, 1.2))
        for z, r, shade in profile:
            for s in range(sides):
                a = 2 * math.pi * s / sides
                pts.append(centre + axis * z * size + (wide * math.cos(a) + deep * math.sin(a) * 0.8) * r * size)
                cols.append(colour * shade)
        for k in range(len(profile) - 1):
            for s in range(sides):
                a, b = k * sides + s, k * sides + (s + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        self.add(pts, faces, np.array(cols))

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(map(float, v)) for v in self.verts], [], self.faces)
        attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        attribute.data.foreach_set("color", np.c_[np.array(self.colours), np.ones(len(self.colours))].astype(np.float32).ravel())
        return mesh


# ------------------------------------------------------------------ renders


def material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tree = m.node_tree
    tree.nodes.clear()
    shader = build(tree)
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    tree.links.new(shader, out.inputs["Surface"])
    return m


def straw_shader(tree, spread_of=(0.78, 1.18)):
    """The painted colour, a little lighter or darker from stalk to stalk, letting some light through."""
    colour = tree.nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "Col"
    info = tree.nodes.new("ShaderNodeObjectInfo")
    spread = tree.nodes.new("ShaderNodeMapRange")
    spread.inputs["To Min"].default_value, spread.inputs["To Max"].default_value = spread_of
    scale = tree.nodes.new("ShaderNodeVectorMath")
    scale.operation = "SCALE"
    diffuse, through = tree.nodes.new("ShaderNodeBsdfDiffuse"), tree.nodes.new("ShaderNodeBsdfTranslucent")
    mix = tree.nodes.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.22
    tree.links.new(info.outputs["Random"], spread.inputs["Value"])
    tree.links.new(colour.outputs["Color"], scale.inputs[0])
    tree.links.new(spread.outputs["Result"], scale.inputs["Scale"])
    for node in (diffuse, through):
        tree.links.new(scale.outputs["Vector"], node.inputs["Color"])
    tree.links.new(diffuse.outputs[0], mix.inputs[1])
    tree.links.new(through.outputs[0], mix.inputs[2])
    return mix.outputs[0]


def height_shader(tree):
    where, split, emit = (tree.nodes.new(f"ShaderNode{n}") for n in ("NewGeometry", "SeparateXYZ", "Emission"))
    tree.links.new(where.outputs["Position"], split.inputs[0])
    tree.links.new(split.outputs["Z"], emit.inputs["Color"])
    return emit.outputs[0]


class Studio:
    """An orthographic camera under an even sky: what comes out is colour times how much sky reaches it."""

    def __init__(self, folder):
        self.folder, scene = folder, bpy.context.scene
        self.scene = scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.seed = 0
        scene.cycles.use_denoising = False
        scene.cycles.max_bounces = 3
        scene.render.film_transparent = True
        scene.render.resolution_percentage = 100
        scene.view_settings.view_transform = "Raw"  # linear values; atlas.py encodes them
        scene.render.image_settings.file_format = "OPEN_EXR"
        scene.render.image_settings.color_mode = "RGBA"
        world = bpy.data.worlds.new("sky")
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
        scene.world = world
        self.camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        self.camera.data.type = "ORTHO"
        self.camera.data.clip_end = 100
        scene.collection.objects.link(self.camera)
        scene.camera = self.camera
        self.straw, self.height = material("straw", straw_shader), material("height", height_shader)
        self.painted = material("painted", lambda tree: straw_shader(tree, (1.0, 1.0)))
        self.objects = []

    def place(self, mesh, x, y, turn=0.0, scale=1.0, tilt=(0.0, 0.0)):
        obj = bpy.data.objects.new("stalk", mesh)
        if not mesh.materials:
            mesh.materials.append(self.straw)
        obj.location, obj.rotation_euler, obj.scale = (x, y, 0), (tilt[0], tilt[1], turn), (scale,) * 3
        self.scene.collection.objects.link(obj)
        self.objects.append(obj)

    def clear(self):
        for obj in self.objects:
            bpy.data.objects.remove(obj)
        self.objects = []

    def render(self, size, width, location, rotation, samples, override=None):
        """RGBA rows from the top, colour with straight alpha."""
        scene = self.scene
        scene.render.resolution_x, scene.render.resolution_y = size
        self.camera.data.ortho_scale = width * max(1, size[1] / size[0])
        self.camera.location, self.camera.rotation_euler = location, rotation
        scene.cycles.samples = samples
        scene.view_layers[0].material_override = override
        path = os.path.join(self.folder, "_render.exr")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(path)
        image.colorspace_settings.name = "Non-Color"
        pixels = np.empty(size[0] * size[1] * 4, np.float32)
        image.pixels.foreach_get(pixels)
        bpy.data.images.remove(image)
        os.remove(path)
        pixels = pixels.reshape(size[1], size[0], 4)[::-1]
        alpha = np.clip(pixels[..., 3], 0, 1)
        return np.where(alpha[..., None] > 1e-3, pixels[..., :3] / np.maximum(alpha, 1e-3)[..., None], 0), alpha


def standing_shade(size, tall):
    """How much lighter the ears are than the foot of the stand, which stands in its neighbours' shade."""
    z = (1 - (np.arange(size[1]) + 0.5) / size[1]) * tall
    t = np.clip((z - (MEAN_HEIGHT - 1.2)) / 1.0, 0, 1)
    return (0.42 + 0.58 * t * t * (3 - 2 * t))[:, None, None]


SIDE = (math.pi / 2, 0, 0)


def weed_sprites(studio):
    """The weeds one by one, for the last cell: two upright pictures of each, square to each other, then those from above."""
    grid, (width, height) = weeds.SPRITE_GRID, CELL_PX
    wide, tall = width // grid, height // grid
    linear, alpha, cells = np.zeros((height, width, 3), np.float32), np.zeros((height, width), np.float32), []

    def draw(x, y, size, location, rotation):
        rows, columns = slice(y, y + size[1]), slice(x, x + size[0])
        linear[rows, columns], a = studio.render(size, weeds.SPRITE_W, location, rotation, 96)
        # A stem is about a texel thick: without help it would fail the alpha test in places.
        alpha[rows, columns] = np.minimum(1, a * 1.8)
        cells.append((y, y + size[1], x, x + size[0]))

    middle = weeds.SPRITE_TOP - weeds.SPRITE_H / 2
    plants = weeds.build_plants()
    for i, (kind, state, (verts, _, colours, faces)) in enumerate(plants):
        mesh = bpy.data.meshes.new(f"{kind}-{state}")
        mesh.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
        attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        attribute.data.foreach_set("color", np.c_[colours, np.ones(len(colours))].astype(np.float32).ravel())
        mesh.materials.append(studio.painted)
        mesh.shade_smooth()
        studio.place(mesh, 0, 0)
        for view, (location, rotation) in enumerate((((0, -5, middle), SIDE), ((5, 0, middle), (math.pi / 2, 0, math.pi / 2)))):
            slot = 2 * i + view
            draw(slot % grid * wide, slot // grid * tall, (wide, tall), location, rotation)
        slot = 2 * len(plants) + i // 2
        draw(slot % grid * wide, slot // grid * tall + i % 2 * wide, (wide, wide), (0, 0, 10), (0, 0, 0))
        studio.clear()
    return linear, alpha, cells


def card_textures(studio, stalks, rng):
    width, height = CELL_PX
    linear = np.zeros((height, width * CARD_CELLS, 3), np.float32)
    alpha = np.zeros((height, width * CARD_CELLS), np.float32)
    count = 56
    poses = [
        [
            (((i + rng.random()) / count - 0.5) * (CARD_W - 0.4), rng.integers(len(stalks)), rng.random() * 0.2, rng.random() * 6.28, 0.97 + rng.random() * 0.1)
            for i in range(count)
        ]
        for _ in range(CARD_CELLS)
    ]
    for cell in range(CARD_CELLS - 1):
        for x, stalk, y, turn, scale in poses[cell]:
            studio.place(stalks[stalk], x, y, turn, scale)
        rgb, a = studio.render(CELL_PX, CARD_W, (0, -5, CARD_H / 2), SIDE, 32)
        studio.clear()
        columns = slice(cell * width, (cell + 1) * width)
        linear[:, columns], alpha[:, columns] = rgb * standing_shade(CELL_PX, CARD_H), a
    # The last cell holds no wheat.
    left = (CARD_CELLS - 1) * width
    linear[:, left:], alpha[:, left:], sprites = weed_sprites(studio)
    cells = [(0, height, i * width, (i + 1) * width) for i in range(CARD_CELLS - 1)]
    cells += [(y0, y1, x0 + left, x1 + left) for y0, y1, x0, x1 in sprites]
    write_atlas(studio.folder, f"{ID}-cards", linear, alpha, cells, 1.12)
    return linear, alpha


def edge_texture(studio, stalks, rng):
    """The crop's side as one sees it at the headland: dense, dark between the stalks, repeating every EDGE_W."""
    for depth in range(5):
        for i in range(110):
            x = ((i + rng.random()) / 110 - 0.5) * EDGE_W
            pose = (stalks[rng.integers(len(stalks))], depth * 0.09 + rng.random() * 0.09, rng.random() * 6.28, 0.93 + rng.random() * 0.1)
            for wrap in (-EDGE_W, 0, EDGE_W):
                if abs(x + wrap) < EDGE_W / 2 + 0.35:
                    studio.place(pose[0], x + wrap, pose[1], pose[2], pose[3])
    size = (EDGE_PX, round(EDGE_PX * EDGE_H / EDGE_W))
    rgb, alpha = studio.render(size, EDGE_W, (0, -5, EDGE_H / 2), SIDE, 32)
    studio.clear()
    rgb = rgb * standing_shade(size, EDGE_H)
    # What shows between the stalks is the inside of the stand, up to where the ears thin out.
    z = (1 - (np.arange(size[1]) + 0.5) / size[1]) * EDGE_H
    column = np.arange(size[0]) / size[0] * 2 * math.pi
    limit = MEAN_HEIGHT - 0.22 + sum(0.05 * np.sin(column * k + p) for k, p in ((3, 0.4), (7, 2.1), (17, 4.4), (41, 1.3)))
    filled = np.clip((limit[None] - z[:, None]) / 0.05, 0, 1)
    whole = alpha + (1 - alpha) * filled
    inside = (STEM_LOW * 0.22)[None, None] * np.clip(1 - (MEAN_HEIGHT - 0.3 - z[:, None, None]) * 0.45, 0.4, 1)
    rgb = (rgb * alpha[..., None] + inside * ((1 - alpha) * filled)[..., None]) / np.maximum(whole, 1e-3)[..., None]
    alpha = whole
    # 768 rows: eight halvings.
    write_atlas(studio.folder, f"{ID}-edge", rgb, alpha, [(0, size[1], 0, size[0])], 1.0)
    return rgb, alpha


def canopy_texture(studio, stalks, rng):
    """The stand from straight above, repeating both ways; its alpha is the height of what is seen."""
    count = int(STAND * CANOPY_M**2)
    side = math.ceil(math.sqrt(count))
    waves = [(rng.integers(1, 3), rng.integers(1, 3) * rng.choice([-1, 1]), rng.random() * 6.28) for _ in range(4)]
    for i in range(side * side):
        u, v = ((i % side) + rng.random()) / side, ((i // side) + rng.random()) / side
        # Wind and rain comb the stand into gentle swirls.
        tilt = [0.13 * math.sin(2 * math.pi * (a * u + b * v) + c) for a, b, c in waves]
        pose = (stalks[rng.integers(len(stalks))], rng.random() * 6.28, 0.93 + rng.random() * 0.12, (tilt[0] + tilt[1], tilt[2] + tilt[3]))
        for wx in (-1, 0, 1):
            for wy in (-1, 0, 1):
                x, y = (u + wx - 0.5) * CANOPY_M, (v + wy - 0.5) * CANOPY_M
                if max(abs(x), abs(y)) < CANOPY_M / 2 + 0.6:
                    studio.place(pose[0], x, y, pose[1], pose[2], pose[3])
    size, above = (CANOPY_PX, CANOPY_PX), (0, 0, 10)
    rgb, alpha = studio.render(size, CANOPY_M, above, (0, 0, 0), 32)
    level, _ = studio.render(size, CANOPY_M, above, (0, 0, 0), 8, studio.height)
    studio.clear()
    rgb = rgb * alpha[..., None] + (STEM_LOW * 0.16)[None, None] * (1 - alpha[..., None])
    # The relief of the upper 1.2 m, which wheatMaterials.ts reads very coarsely as thick and thin patches.
    height = np.clip((level[..., 0] - (MEAN_HEIGHT - 1.26)) * alpha / 1.5, 0, 1)
    print(f"[crops] canopy height: mean {height.mean():.3f}, colour {rgb.mean((0, 1))}", flush=True)
    write_plain(studio.folder, f"{ID}-canopy", rgb, height)
    return rgb


def write_plain(folder, name, linear, extra, levels=11):
    """Mip levels of a tiling map whose alpha is data, not a cut-out."""
    from atlas import half, to_srgb, write_png

    for k in range(levels):
        rgba = np.dstack([to_srgb(linear) * 255 + 0.5, extra * 255 + 0.5]).clip(0, 255)
        write_png(f"{folder}/{name}-mip{k}.png", rgba)
        if min(extra.shape) > 1:
            linear, extra = half(linear), half(extra)


# ------------------------------------------------------------------ instanced pieces


class Piece:
    def __init__(self):
        self.points, self.normals, self.uvs, self.colours, self.faces = [], [], [], [], []

    def object(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(map(float, p)) for p in self.points], [], self.faces)
        loops = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get("vertex_index", loops)
        mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(self.uvs)[loops].astype(np.float32).ravel())
        colours = np.array(self.colours) * COLOUR_SCALE
        assert colours.max() <= 1
        attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        attribute.data.foreach_set("color", np.c_[colours, np.ones(len(colours))].astype(np.float32).ravel())
        mesh.color_attributes.active_color = attribute
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices([tuple(map(float, n)) for n in self.normals])
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def cards(rng):
    """A clump of cards at many angles, bending over at the ears, so that it also closes when seen from above."""
    piece = Piece()
    order = [0, 1, 0, 1, 0, 1]
    for i, cell in enumerate(order):
        turn = math.pi * (i + rng.random() * 0.7) / len(order) + (math.pi if rng.random() < 0.5 else 0)
        along = np.array([math.cos(turn), math.sin(turn), 0])
        out = np.array([-math.sin(turn), math.cos(turn), 0]) * (1 if rng.random() < 0.5 else -1)
        at = out * (rng.random() - 0.65) * 0.5 + along * (rng.random() - 0.5) * 0.25
        sunk, tone = rng.random() * 0.08, 0.88 + rng.random() * 0.24
        rows = ((sunk, 0.0), (MEAN_HEIGHT - 0.44, 0.06), (CARD_H, 0.22 + rng.random() * 0.26))
        ids = []
        for z, reach in rows:
            for s in (-1, 1):
                piece.points.append(at + along * s * CARD_W / 2 * 0.96 + out * reach + np.array([0, 0, z - reach * reach * 0.3 - sunk]))
                piece.normals.append(unit(out * 0.35 + along * s * 0.2 + np.array([0, 0, 1.0])))
                piece.uvs.append(((cell + 0.5 + s * 0.48) / CARD_CELLS, z / CARD_H * 0.998 + 0.001))
                piece.colours.append((tone,) * 3)
                ids.append(len(piece.points) - 1)
        for k in (0, 2):
            piece.faces += [(ids[k], ids[k + 1], ids[k + 3]), (ids[k], ids[k + 3], ids[k + 2])]
    return piece


def stand(rng):
    """Modelled stalks that rise among the cards beside the camera."""
    piece = Piece()
    count = 9
    for i in range(count):
        stalk = Stalk(rng, light=True)
        turn, reach = i * 2.39996, 0.42 * math.sqrt((i + 0.5) / count)
        at, base = np.array([math.cos(turn) * reach, math.sin(turn) * reach, 0]), len(piece.points)
        verts = np.array(stalk.verts, float)
        normals = np.zeros_like(verts)
        triangles = [t for f in stalk.faces for t in ([f] if len(f) == 3 else [(f[0], f[1], f[2]), (f[0], f[2], f[3])])]
        for a, b, c in triangles:
            n = np.cross(verts[b] - verts[a], verts[c] - verts[a])
            for v in (a, b, c):
                normals[v] += n
        shade = np.interp(verts[:, 2], [MEAN_HEIGHT - 1.2, MEAN_HEIGHT - 0.2], [0.4, 0.95])
        for p, n, c, s in zip(verts, normals, stalk.colours, shade):
            piece.points.append(p + at)
            piece.normals.append(unit(unit(n) * 0.7 + np.array([0, 0, 0.6])))
            piece.uvs.append((0.0, 0.0))
            piece.colours.append(tuple(np.array(c) * s))
        piece.faces += [(a + base, b + base, c + base) for a, b, c in triangles]
    return piece


def weed(plant):
    verts, normals, colours, faces = plant
    piece = Piece()
    piece.points, piece.normals, piece.colours, piece.faces = list(verts), list(normals), list(colours), faces
    piece.uvs = [(0.0, 0.0)] * len(verts)
    return piece


def build(folder, pieces_only=False):
    """Writes the model and, unless `pieces_only`, the textures; returns the facts for the manifest."""
    if pieces_only:
        with open(os.path.join(folder, f"{ID}.json"), encoding="utf-8") as file:
            textures = json.load(file)["textures"]
    else:
        textures = build_textures(folder)
    return {**build_pieces(folder), "textures": textures}


def build_textures(folder):
    rng = np.random.default_rng(1206)
    studio = Studio(folder)
    stalks = [Stalk(rng).mesh(f"stalk{i}") for i in range(32)]
    # Numbers an earlier version used up: without them every picture of the wheat would change.
    rng.random(36)
    card, card_alpha = card_textures(studio, stalks, rng)
    edge_texture(studio, stalks, rng)
    canopy = canopy_texture(studio, stalks, rng)
    top = slice(0, int(CELL_PX[1] * 0.4))
    cover = card_alpha[top, : 2 * CELL_PX[0], None]
    ears = (card[top, : 2 * CELL_PX[0]] * cover).sum((0, 1)) / cover.sum()

    def mean(c):
        return [round(float(v), 4) for v in c]

    edge_rows = round(EDGE_PX * EDGE_H / EDGE_W)
    return {
        "cards": {"name": f"{ID}-cards", "width": CELL_PX[0] * CARD_CELLS, "height": CELL_PX[1], "meters": [CARD_W, CARD_H], "cells": CARD_CELLS, "meanColour": mean(ears)},
        "edge": {"name": f"{ID}-edge", "width": EDGE_PX, "height": edge_rows, "meters": [EDGE_W, EDGE_H], "meanColour": mean(ears)},
        "canopy": {"name": f"{ID}-canopy", "width": CANOPY_PX, "height": CANOPY_PX, "meters": [CANOPY_M, CANOPY_M], "meanColour": mean(canopy.mean((0, 1)))},
    }


def build_pieces(folder):
    rng = np.random.default_rng(1207)
    pieces, objects = {}, []
    for name, make in (("cards", cards), ("stand", stand)):
        piece = make(rng)
        objects.append(piece.object(f"{ID}-{name}"))
        pieces[name] = {"node": f"{ID}-{name}", "triangles": len(piece.faces), "vertices": len(piece.points)}
    plants = []
    for kind, state, plant in weeds.build_plants():
        piece, node = weed(plant), f"weed-{kind}-{state}"
        objects.append(piece.object(node))
        plants.append({"kind": kind, "node": node, "triangles": len(piece.faces), "vertices": len(piece.points)})
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(folder, f"{ID}.glb"),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
    )
    return {
        "id": ID,
        "colourScale": COLOUR_SCALE,
        "heightMeters": MEAN_HEIGHT,
        "file": f"{ID}.glb",
        "pieces": pieces,
        "weeds": {
            "heightMeters": weeds.HEIGHT,
            "sprite": {"meters": [weeds.SPRITE_W, weeds.SPRITE_H], "topMeters": weeds.SPRITE_TOP, "grid": weeds.SPRITE_GRID},
            "plants": plants,
        },
    }
