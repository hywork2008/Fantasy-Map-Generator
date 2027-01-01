"""What the textured trees share: flat drawings rendered into an atlas, and wood and cards collected into meshes.

An atlas has a row of cells with sprays or twigs (CELL_W x CELL_H each) over a strip of bark. Metres, y up, the trunk on
the origin with its roots below y = 0.
"""

import colorsys
import math
import os

import bpy
import numpy as np

from atlas import write_atlas

CELL_W, CELL_H, STRIP_H = 512, 768, 256
ATLAS_H = CELL_H + STRIP_H
# Vertex colours are stored below 1 and scaled back up in the material, since glTF viewers expect 0..1.
COLOUR_SCALE = 0.7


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


def bark_strip(rng, width, bark):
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
    return np.clip(bark[None, None] * (tone / tone.mean())[..., None], 0, 1)


def finish_texture(folder, name, linear, alpha, strip, growth):
    """Adds the bark strip under the rendered cells and writes the atlas; returns its facts for the manifest."""
    width = linear.shape[1]
    linear[CELL_H:], alpha[CELL_H:] = strip, 1
    cells = [(0, CELL_H, x, x + CELL_W) for x in range(0, width, CELL_W)] + [(CELL_H, ATLAS_H, 0, width)]
    write_atlas(folder, name, linear, alpha, cells, growth)
    return texture_facts(name, linear, alpha)


def texture_facts(name, linear, alpha):
    cover = alpha[:CELL_H, :, None]
    mean = (linear[:CELL_H] * cover).sum((0, 1)) / cover.sum()
    bark = linear[CELL_H:].reshape(-1, 3).mean(0)
    colours = {"cardColour": mean, "barkColour": bark}
    return {"name": name, "width": linear.shape[1], "height": ATLAS_H, **{k: [round(float(c), 4) for c in v] for k, v in colours.items()}}


class Builder:
    """Collects one tier's wood and cards. `skeleton.light(p, outward, mix)` gives a card corner its normal and its share of sky."""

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

    def tube(self, rings, sides, shaded=True, along=None):
        """rings: [(centre, radius)]; u runs along the wood, v once round it. `along`: where u starts on a trunk that goes
        on from its `bole`; its rings then lie level and start from the same side, so the bark runs on."""
        level, along, rows = along is not None, along or 0.0, []
        metres = 4 * self.cells * CELL_W / 2048
        for k, (p, r) in enumerate(rings):
            a, b = rings[max(0, k - 1)][0], rings[min(len(rings) - 1, k + 1)][0]
            d = unit(b - a)
            side = unit(np.cross(d, V(0, 0, 1) if abs(d[2]) < 0.9 else V(1, 0, 0)))
            up = np.cross(d, side)
            if level:
                side, up = V(1, 0, 0), V(0, 0, 1)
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

    def card(self, centre, stem, w, h, cell, tint, spray_centre, flip, facing=None, shade=None):
        """`facing`: roughly where the card's face points, else anywhere; `shade(p)`: a corner's light within its spray."""
        stem = unit(stem)
        face = unit(np.cross(stem, self.rng.normal(size=3) if facing is None else np.cross(facing, stem)))
        side = np.cross(stem, face)
        ids = []
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p = centre + side * sx * w / 2 + stem * sy * h / 2
            n, sky = self.skeleton.light(p, unit(p - spray_centre + 1e-6), 0.55)
            if shade:
                sky *= shade(p)
            u = (cell + 0.5 + sx * 0.4925 * (-1 if flip else 1)) / self.cells
            v = CELL_H * (0.5 - sy * 0.494) / ATLAS_H
            ids.append(self.add(p, n, (u, v), tuple(np.array(tint) * sky)))
        self.faces += [(ids[0], ids[1], ids[2]), (ids[0], ids[2], ids[3])]

    def bole(self, trunk, ribs, heights, sides):
        """The foot of a trunk as one skin: it widens into the ground in uneven ribs, and no root lies on the grass.

        `trunk`: rings (centre, radius) that climb. `ribs`: (direction, half width in radians, how far it stands out of the
        bole, how far its foot spreads at the ground, height over which that spread dies away, turn per metre of height).
        `heights`: levels of the skin from below the ground up; the ribs have died away at the last. Returns the u it ends at."""
        ys, top = [p[1] for p, _ in trunk], heights[-1]
        grid, relief = np.zeros((len(heights), sides, 3)), np.zeros((len(heights), sides))
        for i, y in enumerate(heights):
            centre = V(np.interp(y, ys, [p[0] for p, _ in trunk]), y, np.interp(y, ys, [p[2] for p, _ in trunk]))
            radius, above = np.interp(y, ys, [r for _, r in trunk]), max(0.0, y)
            fade = float(np.clip((top - y) / (0.6 * top), 0, 1))
            for s in range(sides):
                angle, out = 2 * math.pi * s / sides, 0.0
                for towards, wide, stand, spread, dies, turn in ribs:
                    off = (angle - towards - turn * y + math.pi) % (2 * math.pi) - math.pi
                    out += math.exp(-((off / wide) ** 2)) * (stand * fade + spread * math.exp(-above / dies) * fade)
                relief[i, s] = out
                grid[i, s] = centre + V(math.cos(angle), 0, math.sin(angle)) * (radius + out)
        metres, along, rows = 4 * self.cells * CELL_W / 2048, 0.0, []
        for i in range(len(heights)):
            if i:
                along += np.linalg.norm((grid[i] - grid[i - 1]).mean(0)) / metres
            up = grid[min(i + 1, len(heights) - 1)] - grid[max(i - 1, 0)]
            round_ = np.roll(grid[i], -1, 0) - np.roll(grid[i], 1, 0)
            hollow = relief[i] - relief[i].mean()
            row = []
            for s in range(sides + 1):
                k = s % sides
                fade = float(np.clip((top - heights[i]) / (0.6 * top), 0, 1))
                tone = float(np.clip(1 - 0.06 * fade + hollow[k] * 2.2, 0.62, 1.1)) * (0.80 if heights[i] <= 0 else 1)
                row.append(self.add(grid[i, k], unit(np.cross(up[k], round_[k])), (along, (CELL_H + 4 + 248 * s / sides) / ATLAS_H), (tone,) * 3))
            rows.append(row)
        for r0, r1 in zip(rows, rows[1:]):
            for s in range(sides):
                self.faces += [(r0[s], r1[s + 1], r0[s + 1]), (r0[s], r1[s], r1[s + 1])]
        return along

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
