"""What every crop of the open fields is made with: a stalk of corn, the studio its pictures are taken in, and the pieces
that are instanced (docs/plan/ce-meshless-crop-fields.md).

One set of modelled stalks is the source of everything: rendered from the side it becomes the cut-out cards and the
field's edge, from above the canopy seen at a distance, and a light version of it is instanced beside the camera.
Pictures and pieces are drawn at the crop's tallest height. A shorter crop is the same with its foot cut off
(src/city3d/three/cropMaterials.ts), so that ears, awns and leaves keep their size.
Nothing third-party. Metres, z up here; the exporter turns the pieces to y up.
"""

import json
import math
import os

import bpy
import numpy as np

from atlas import to_linear, write_atlas

# Vertex colours are stored below 1 and scaled back up in the material.
COLOUR_SCALE = 0.7
SIDE = (math.pi / 2, 0, 0)


def srgb(value):
    return to_linear(np.array([int(value[i : i + 2], 16) for i in (0, 2, 4)]) / 255)


def unit(a):
    return a / max(1e-9, np.linalg.norm(a))


class Stalk:
    """A stalk as geometry: `verts`, `faces` and linear vertex `colours`. `light` builds the few-triangle version."""

    # Soil to the top of the ear: mean, spread and the most a stalk differs.
    HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 1.6, 0.07, 0.16
    # The straw bends over in its last stretch under the ear, whatever its length.
    BENDING = 0.36
    # How far the head bends over (least, spread, power of the spread), and the head's length (least, spread).
    NOD, HEAD = (0.2, 1.2, 1.8), (0.085, 0.035)
    # Half the width of a leaf, metres.
    LEAF_WIDTH = 0.005
    BEARDED = 0.4
    STEM = STEM_LOW = EAR = EAR_WARM = AWN = LEAF = LEAF_GREY = GREEN = None  # colours

    def __init__(self, rng, light=False, height=None, bearded=None):
        self.verts, self.faces, self.colours, self.light = [], [], [], light
        h = height or float(np.clip(rng.normal(self.HEIGHT, self.HEIGHT_SPREAD), self.HEIGHT - self.HEIGHT_REACH, self.HEIGHT + self.HEIGHT_REACH))
        turn = rng.random() * 2 * math.pi
        side = np.array([math.cos(turn), math.sin(turn), 0])
        lean, nod = rng.random() * 0.07, self.NOD[0] + rng.random() ** self.NOD[2] * self.NOD[1]
        ear = self.HEAD[0] + rng.random() * self.HEAD[1]
        steps, length = 5 if light else 24, h
        # Nodding costs height: lengthen the straw until the top of the ear stands at `h`.
        for _ in range(4):
            points, angle = self.spine(side, lean, nod, length - ear, steps)
            tip = points[-1][2] + max(0, math.cos(angle + nod * 0.12)) * ear
            length += h - max(tip, max(p[2] for p in points))
        green = self.greenness(rng)
        tone = 0.86 + rng.random() * 0.28
        low, high = (self.STEM_LOW * (1 - green) + self.GREEN * green) * tone, (self.STEM * (1 - green * 0.6) + self.GREEN * green * 0.6) * tone
        self.tube(points, [0.0024 - 0.0009 * i / steps for i in range(steps + 1)], low, high)
        self.leaves(rng, points, green, tone)
        self.head(rng, points, angle, nod, side, ear, tone, rng.random() < self.BEARDED if bearded is None else bearded)

    def greenness(self, rng):
        """Most of the straw is ripe; a stalk here and there is still green."""
        return max(0, rng.random() - 0.82) * 2.2

    def head(self, rng, points, angle, nod, side, length, tone, bearded):
        self.ear(rng, points[-1], angle, nod, side, length, tone, bearded)

    def spine(self, side, lean, nod, length, steps):
        """Straight straw that bends over in its last BENDING metres; half the steps go there."""
        straight = max(0.1, length - self.BENDING)
        low = steps // 2
        ends = [straight * (k + 1) / low for k in range(low)]
        ends += [straight + (length - straight) * (k + 1) / (steps - low) for k in range(steps - low)]
        points, angle, before = [np.zeros(3)], lean, 0.0
        for end in ends:
            angle = lean + nod * max(0, (end - straight) / self.BENDING) ** 1.6 * 0.75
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
            colour = (self.LEAF * (1 - green) + self.GREEN * green) * tone * (0.8 + rng.random() * 0.35)
            if rng.random() < 0.35:
                colour = self.LEAF_GREY * tone
            pts, faces = [], []
            for k in range(n + 1):
                t = k / n
                width = self.LEAF_WIDTH * (0.6 + t * 1.6 if t < 0.25 else 1.0 * (1 - t) ** 0.7 * 1.2) + 0.0006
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
        colour = (self.EAR * (1 - warm * 0.6) + self.EAR_WARM * warm * 0.6) * tone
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
                self.add([centre + axis * size * 0.6 - w, centre + axis * size * 0.6 + w, tip], [(0, 1, 2)], self.AWN * tone)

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
        return painted_mesh(name, self.verts, self.faces, self.colours)


def painted_mesh(name, verts, faces, colours):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attribute.data.foreach_set("color", np.c_[np.array(colours), np.ones(len(colours))].astype(np.float32).ravel())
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


def write_plain(folder, name, linear, extra):
    """Mip levels of a tiling map whose alpha is data, not a cut-out, for as long as its side halves."""
    from atlas import half, to_srgb, write_png

    k = 0
    while True:
        rgba = np.dstack([to_srgb(linear) * 255 + 0.5, extra * 255 + 0.5]).clip(0, 255)
        write_png(f"{folder}/{name}-mip{k}.png", rgba)
        if extra.shape[0] % 2:
            break
        linear, extra, k = half(linear), half(extra), k + 1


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

    def size(self):
        return {"triangles": len(self.faces), "vertices": len(self.points)}

    def plant(self, stalk, at, shade):
        """A stalk's geometry moved to `at`, its colours times `shade` by vertex; the normals lean towards the sky."""
        verts, base = np.array(stalk.verts, float), len(self.points)
        normals = np.zeros_like(verts)
        triangles = [t for f in stalk.faces for t in ([f] if len(f) == 3 else [(f[0], f[1], f[2]), (f[0], f[2], f[3])])]
        for a, b, c in triangles:
            n = np.cross(verts[b] - verts[a], verts[c] - verts[a])
            for v in (a, b, c):
                normals[v] += n
        for p, n, c, s in zip(verts, normals, stalk.colours, shade):
            self.points.append(p + at)
            self.normals.append(unit(unit(n) * 0.7 + np.array([0, 0, 0.6])))
            self.uvs.append((0.0, 0.0))
            self.colours.append(tuple(np.array(c) * s))
        self.faces += [(a + base, b + base, c + base) for a, b, c in triangles]


class Crop:
    """A crop's pictures and pieces, all made of its `stalk`s."""

    ID = None
    # Seeds of the pictures and of the pieces.
    SEED, PIECE_SEED = 0, 0
    # Soil to the top of the ear, at the tallest the crop is ever drawn.
    HEIGHT = 1.6
    # A card's size, the pictures of cards beside each other, and all the cells of their texture.
    CARD, CARD_PICTURES, CARD_CELLS, CELL_PX = (0.9375, 1.875), 2, 2, (640, 1280)
    EDGE, EDGE_PX = (2.4, 1.8), (1024, 768)
    CANOPY_M, CANOPY_PX = 3.0, 1024
    # Stalks per square metre seen from above, in a card and in each of the edge's five rows, and different ones.
    STAND, CARD_STALKS, EDGE_STALKS, STALKS = 300, 56, 110, 32
    # How much narrower than its picture the row of stalks in a card is; their heads fill the rest.
    CARD_INSET = 0.4
    # Light at the foot of the stand, beside 1 at the ears.
    FOOT_LIGHT = 0.42
    # Modelled stalks in a clump beside the camera.
    PIECE_STALKS = 9
    # What shows deep between the stalks.
    INSIDE = None

    def stalk(self, rng, light=False):
        raise NotImplementedError

    def standing_shade(self, size, tall):
        """How much lighter the ears are than the foot of the stand, which stands in its neighbours' shade."""
        z = (1 - (np.arange(size[1]) + 0.5) / size[1]) * tall
        t = np.clip((z - (self.HEIGHT - 1.2)) / 1.0, 0, 1)
        return (self.FOOT_LIGHT + (1 - self.FOOT_LIGHT) * t * t * (3 - 2 * t))[:, None, None]

    def last_cells(self, studio):
        """What the cells after the crop's own show: linear colour, alpha and the rectangles drawn; None without any."""

    # ---------------------------------------------------------------- pictures

    def card_textures(self, studio, stalks, rng):
        width, height = self.CELL_PX
        linear = np.zeros((height, width * self.CARD_CELLS, 3), np.float32)
        alpha = np.zeros((height, width * self.CARD_CELLS), np.float32)
        count = self.CARD_STALKS
        poses = [
            [
                (((i + rng.random()) / count - 0.5) * (self.CARD[0] - self.CARD_INSET), rng.integers(len(stalks)), rng.random() * 0.2, rng.random() * 6.28, 0.97 + rng.random() * 0.1)
                for i in range(count)
            ]
            for _ in range(self.CARD_CELLS)
        ]
        for cell in range(self.CARD_PICTURES):
            for x, stalk, y, turn, scale in poses[cell]:
                studio.place(stalks[stalk], x, y, turn, scale)
            rgb, a = studio.render(self.CELL_PX, self.CARD[0], (0, -5, self.CARD[1] / 2), SIDE, 32)
            studio.clear()
            columns = slice(cell * width, (cell + 1) * width)
            linear[:, columns], alpha[:, columns] = rgb * self.standing_shade(self.CELL_PX, self.CARD[1]), a
        cells = [(0, height, i * width, (i + 1) * width) for i in range(self.CARD_PICTURES)]
        last = self.last_cells(studio)
        if last:
            left = self.CARD_PICTURES * width
            linear[:, left:], alpha[:, left:] = last[0], last[1]
            cells += [(y0, y1, x0 + left, x1 + left) for y0, y1, x0, x1 in last[2]]
        write_atlas(studio.folder, f"{self.ID}-cards", linear, alpha, cells, 1.12)
        return linear, alpha

    def edge_texture(self, studio, stalks, rng):
        """The crop's side as one sees it at the headland: dense, dark between the stalks, repeating along it."""
        (edge_w, edge_h), size, row = self.EDGE, self.EDGE_PX, self.EDGE_STALKS
        for depth in range(5):
            for i in range(row):
                x = ((i + rng.random()) / row - 0.5) * edge_w
                pose = (stalks[rng.integers(len(stalks))], depth * 0.09 + rng.random() * 0.09, rng.random() * 6.28, 0.93 + rng.random() * 0.1)
                for wrap in (-edge_w, 0, edge_w):
                    if abs(x + wrap) < edge_w / 2 + 0.35:
                        studio.place(pose[0], x + wrap, pose[1], pose[2], pose[3])
        rgb, alpha = studio.render(size, edge_w, (0, -5, edge_h / 2), SIDE, 32)
        studio.clear()
        rgb = rgb * self.standing_shade(size, edge_h)
        # What shows between the stalks is the inside of the stand, up to where the ears thin out.
        z = (1 - (np.arange(size[1]) + 0.5) / size[1]) * edge_h
        column = np.arange(size[0]) / size[0] * 2 * math.pi
        limit = self.HEIGHT - 0.22 + sum(0.05 * np.sin(column * k + p) for k, p in ((3, 0.4), (7, 2.1), (17, 4.4), (41, 1.3)))
        filled = np.clip((limit[None] - z[:, None]) / 0.05, 0, 1)
        whole = alpha + (1 - alpha) * filled
        inside = (self.INSIDE * 0.22)[None, None] * np.clip(1 - (self.HEIGHT - 0.3 - z[:, None, None]) * 0.45, 0.4, 1)
        rgb = (rgb * alpha[..., None] + inside * ((1 - alpha) * filled)[..., None]) / np.maximum(whole, 1e-3)[..., None]
        # The rows halve eight times.
        write_atlas(studio.folder, f"{self.ID}-edge", rgb, whole, [(0, size[1], 0, size[0])], 1.0)

    def canopy_texture(self, studio, stalks, rng):
        """The stand from straight above, repeating both ways; its alpha is the height of what is seen."""
        across = self.CANOPY_M
        side = math.ceil(math.sqrt(int(self.STAND * across**2)))
        waves = [(rng.integers(1, 3), rng.integers(1, 3) * rng.choice([-1, 1]), rng.random() * 6.28) for _ in range(4)]
        for i in range(side * side):
            u, v = ((i % side) + rng.random()) / side, ((i // side) + rng.random()) / side
            # Wind and rain comb the stand into gentle swirls.
            tilt = [0.13 * math.sin(2 * math.pi * (a * u + b * v) + c) for a, b, c in waves]
            pose = (stalks[rng.integers(len(stalks))], rng.random() * 6.28, 0.93 + rng.random() * 0.12, (tilt[0] + tilt[1], tilt[2] + tilt[3]))
            for wx in (-1, 0, 1):
                for wy in (-1, 0, 1):
                    x, y = (u + wx - 0.5) * across, (v + wy - 0.5) * across
                    if max(abs(x), abs(y)) < across / 2 + 0.6:
                        studio.place(pose[0], x, y, pose[1], pose[2], pose[3])
        size, above = (self.CANOPY_PX, self.CANOPY_PX), (0, 0, 10)
        rgb, alpha = studio.render(size, across, above, (0, 0, 0), 32)
        level, _ = studio.render(size, across, above, (0, 0, 0), 8, studio.height)
        studio.clear()
        rgb = rgb * alpha[..., None] + (self.INSIDE * 0.16)[None, None] * (1 - alpha[..., None])
        # The relief of the upper 1.2 m, which cropMaterials.ts reads very coarsely as thick and thin patches.
        height = np.clip((level[..., 0] - (self.HEIGHT - 1.26)) * alpha / 1.5, 0, 1)
        print(f"[crops] canopy height: mean {height.mean():.3f}, colour {rgb.mean((0, 1))}", flush=True)
        write_plain(studio.folder, f"{self.ID}-canopy", rgb, height)
        return rgb, height

    def after_stalks(self, rng):
        """Draws numbers from the seed's row before the first picture."""

    def build_textures(self, folder):
        rng = np.random.default_rng(self.SEED)
        studio = Studio(folder)
        stalks = [self.stalk(rng).mesh(f"stalk{i}") for i in range(self.STALKS)]
        self.after_stalks(rng)
        card, card_alpha = self.card_textures(studio, stalks, rng)
        self.edge_texture(studio, stalks, rng)
        canopy, relief = self.canopy_texture(studio, stalks, rng)
        (width, height), drawn = self.CELL_PX, self.CARD_PICTURES * self.CELL_PX[0]
        top = slice(0, int(height * 0.4))
        cover = card_alpha[top, :drawn, None]
        ears = (card[top, :drawn] * cover).sum((0, 1)) / cover.sum()
        return {
            "cards": {"name": f"{self.ID}-cards", "width": width * self.CARD_CELLS, "height": height, "meters": list(self.CARD), "cells": self.CARD_CELLS, "meanColour": rounded(ears)},
            "edge": {"name": f"{self.ID}-edge", "width": self.EDGE_PX[0], "height": self.EDGE_PX[1], "meters": list(self.EDGE), "meanColour": rounded(ears)},
            "canopy": {"name": f"{self.ID}-canopy", "width": self.CANOPY_PX, "height": self.CANOPY_PX, "meters": [self.CANOPY_M] * 2, "meanColour": rounded(canopy.mean((0, 1))), "meanHeight": round(float(relief.mean()), 3)},
        }

    # ---------------------------------------------------------------- pieces

    def cards(self, rng):
        """A clump of cards at many angles, bending over at the ears, so that it also closes when seen from above."""
        piece = Piece()
        order = [0, 1, 0, 1, 0, 1]
        (card_w, card_h), cells = self.CARD, self.CARD_CELLS
        for i, cell in enumerate(order):
            turn = math.pi * (i + rng.random() * 0.7) / len(order) + (math.pi if rng.random() < 0.5 else 0)
            along = np.array([math.cos(turn), math.sin(turn), 0])
            out = np.array([-math.sin(turn), math.cos(turn), 0]) * (1 if rng.random() < 0.5 else -1)
            at = out * (rng.random() - 0.65) * 0.5 + along * (rng.random() - 0.5) * 0.25
            sunk, tone = rng.random() * 0.08, 0.88 + rng.random() * 0.24
            rows = ((sunk, 0.0), (self.HEIGHT - 0.44, 0.06), (card_h, 0.22 + rng.random() * 0.26))
            ids = []
            for z, reach in rows:
                for s in (-1, 1):
                    piece.points.append(at + along * s * card_w / 2 * 0.96 + out * reach + np.array([0, 0, z - reach * reach * 0.3 - sunk]))
                    piece.normals.append(unit(out * 0.35 + along * s * 0.2 + np.array([0, 0, 1.0])))
                    piece.uvs.append(((cell + 0.5 + s * 0.48) / cells, z / card_h * 0.998 + 0.001))
                    piece.colours.append((tone,) * 3)
                    ids.append(len(piece.points) - 1)
            for k in (0, 2):
                piece.faces += [(ids[k], ids[k + 1], ids[k + 3]), (ids[k], ids[k + 3], ids[k + 2])]
        return piece

    def stand(self, rng):
        """Modelled stalks that rise among the cards beside the camera."""
        piece, count = Piece(), self.PIECE_STALKS
        for i in range(count):
            stalk = self.stalk(rng, light=True)
            turn, reach = i * 2.39996, 0.42 * math.sqrt((i + 0.5) / count)
            shade = np.interp(np.array(stalk.verts, float)[:, 2], [self.HEIGHT - 1.2, self.HEIGHT - 0.2], [0.4, 0.95])
            piece.plant(stalk, np.array([math.cos(turn) * reach, math.sin(turn) * reach, 0]), shade)
        return piece

    def more_pieces(self):
        """Further pieces of the model, (piece, node), and facts for the manifest about them."""
        return [], {}

    def build(self, folder, pieces_only=False):
        """Writes the model and, unless `pieces_only`, the textures; returns the facts for the manifest."""
        if pieces_only:
            with open(os.path.join(folder, f"{self.ID}.json"), encoding="utf-8") as file:
                textures = json.load(file)["textures"]
        else:
            textures = self.build_textures(folder)
        rng = np.random.default_rng(self.PIECE_SEED)
        made = [(self.cards(rng), "cards"), (self.stand(rng), "stand")]
        more, facts = self.more_pieces()
        export_pieces(folder, self.ID, [(piece, f"{self.ID}-{name}") for piece, name in made] + more)
        return {
            "id": self.ID,
            "colourScale": COLOUR_SCALE,
            "heightMeters": self.HEIGHT,
            "file": f"{self.ID}.glb",
            "pieces": {name: {"node": f"{self.ID}-{name}", **piece.size()} for piece, name in made},
            **facts,
            "textures": textures,
        }


def rounded(colour):
    return [round(float(v), 4) for v in colour]


def export_pieces(folder, name, pieces):
    """One GLB whose nodes are the pieces, without materials."""
    objects = [piece.object(node) for piece, node in pieces]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(folder, f"{name}.glb"),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
    )
