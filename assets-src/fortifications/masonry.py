"""The shared masonry texture: individual high-poly ashlar stones baked to a seamless tile.

The tile covers TILE_METERS x TILE_METERS. Stones are laid in courses on the XY plane facing +Z; every stone
and the mortar bed are repeated in the eight neighbouring tiles, so the bake rays and the ambient occlusion
see the same surroundings at opposite edges and the images repeat without a seam.
"""

import math
import os
import random
import time

import bpy
import numpy as np

from common import TILE_METERS

COURSES = 5
GAP = 0.02  # mortar joint, metres
DEPTH = 0.3
# Linear-light stone colours: warm limestone and a cooler grey, mixed per stone.
WARM = (0.46, 0.37, 0.25)
COOL = (0.34, 0.33, 0.30)
MORTAR = (0.22, 0.20, 0.17)
# Seconds each map took in the last bake (the first includes building the stones' modifier stacks).
TIMINGS = {}


def _course_heights(rng):
    raw = [rng.uniform(0.34, 0.46) for _ in range(COURSES)]
    scale = TILE_METERS / sum(raw)
    return [h * scale for h in raw]


def _course_stones(rng):
    """Stone spans along one course, wrapping across the tile so the course closes seamlessly."""
    start = rng.uniform(0, TILE_METERS)
    spans, x = [], start
    while x < start + TILE_METERS - 1e-6:
        length = rng.uniform(0.45, 0.95)
        remaining = start + TILE_METERS - x
        if remaining - length < 0.4:
            length = remaining if remaining < 1.05 else remaining / 2
        spans.append((x, length))
        x += length
    return spans


def _noise_texture(name, scale, depth):
    texture = bpy.data.textures.new(name, "CLOUDS")
    texture.noise_scale = scale
    texture.noise_depth = depth
    return texture


def _stone_material():
    material = bpy.data.materials.new("bake-stone")
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes["Principled BSDF"]
    info = nodes.new("ShaderNodeObjectInfo")
    coords = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 6.0
    links.new(coords.outputs["Object"], noise.inputs["Vector"])
    shade = nodes.new("ShaderNodeMapRange")
    shade.inputs["To Min"].default_value = 0.72
    shade.inputs["To Max"].default_value = 1.18
    links.new(noise.outputs["Fac"], shade.inputs["Value"])
    tint = nodes.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.blend_type = "MULTIPLY"
    tint.inputs["Factor"].default_value = 1.0
    links.new(info.outputs["Color"], tint.inputs["A"])
    links.new(shade.outputs["Result"], tint.inputs["B"])
    links.new(tint.outputs["Result"], bsdf.inputs["Base Color"])
    rough = nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.74
    rough.inputs["To Max"].default_value = 0.9
    links.new(noise.outputs["Fac"], rough.inputs["Value"])
    links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    return material


def _mortar_material():
    material = bpy.data.materials.new("bake-mortar")
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*MORTAR, 1)
    bsdf.inputs["Roughness"].default_value = 0.96
    return material


def _stone(name, width, height, rng, material, chip, swell):
    bpy.ops.mesh.primitive_cube_add(size=1)
    stone = bpy.context.active_object
    stone.name = name
    # The face sits at z = 0 give or take a few millimetres, so adjacent stones stand slightly proud.
    stone.scale = (width, height, DEPTH)
    stone.location = (0, 0, -DEPTH / 2 + rng.uniform(-0.008, 0.008))
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    stone.data.materials.append(material)
    bevel = stone.modifiers.new("bevel", "BEVEL")
    bevel.width = rng.uniform(0.02, 0.04)
    bevel.segments = 2
    subsurf = stone.modifiers.new("subsurf", "SUBSURF")
    subsurf.levels = subsurf.render_levels = 4
    for texture, strength in ((swell, 0.018), (chip, 0.012)):
        displace = stone.modifiers.new("displace", "DISPLACE")
        displace.texture = texture
        displace.texture_coords = "LOCAL"
        displace.strength = strength
    tone = rng.random()
    value = rng.uniform(0.7, 1.15)
    stone.color = (*[value * (WARM[i] * (1 - tone) + COOL[i] * tone) for i in range(3)], 1)
    return stone


def _build_tile(seed):
    rng = random.Random(seed)
    stone_material, mortar_material = _stone_material(), _mortar_material()
    chip = _noise_texture("chip", 0.03, 2)
    swell = _noise_texture("swell", 0.22, 1)
    sources = []
    y = 0.0
    for course, height in enumerate(_course_heights(rng)):
        for index, (x, length) in enumerate(_course_stones(rng)):
            stone = _stone(f"stone-{course}-{index}", length - GAP, height - GAP, rng, stone_material, chip, swell)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    copy = stone if dx == 0 and dy == 0 else stone.copy()
                    if copy is not stone:
                        bpy.context.scene.collection.objects.link(copy)
                    copy.location.x = (x % TILE_METERS) + length / 2 + dx * TILE_METERS
                    copy.location.y = y + height / 2 + dy * TILE_METERS
                    sources.append(copy)
        y += height
    bpy.ops.mesh.primitive_plane_add(size=TILE_METERS * 3, location=(TILE_METERS / 2, TILE_METERS / 2, -0.035))
    mortar = bpy.context.active_object
    mortar.name = "mortar"
    mortar.data.materials.append(mortar_material)
    sub = mortar.modifiers.new("subsurf", "SUBSURF")
    sub.subdivision_type = "SIMPLE"
    sub.levels = sub.render_levels = 9
    displace = mortar.modifiers.new("displace", "DISPLACE")
    displace.texture = chip
    displace.strength = 0.01
    sources.append(mortar)
    # Apply the modifier stacks once: every bake otherwise evaluates the subdivided, displaced stones again.
    bpy.ops.object.select_all(action="DESELECT")
    for source in sources:
        source.select_set(True)
    bpy.context.view_layer.objects.active = sources[0]
    bpy.ops.object.convert(target="MESH")
    return list(bpy.context.selected_objects)


def _target(size):
    bpy.ops.mesh.primitive_plane_add(size=TILE_METERS, location=(TILE_METERS / 2, TILE_METERS / 2, 0.08))
    target = bpy.context.active_object
    target.name = "bake-target"
    material = bpy.data.materials.new("bake-target")
    target.data.materials.append(material)
    node = material.node_tree.nodes.new("ShaderNodeTexImage")
    material.node_tree.nodes.active = node
    return target, node


def _image(name, size, data):
    image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    image.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return image


def bake(out_dir, seed=1, size=1024, samples=32):
    """Bake the tile to base colour, tangent normal and ORM PNGs in out_dir. Returns their paths."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        scene.cycles.device = "GPU"
    except (TypeError, ValueError):
        scene.cycles.device = "CPU"
    scene.cycles.seed = seed
    scene.world.light_settings.distance = 0.25
    sources = _build_tile(seed)
    target, node = _target(size)
    bpy.ops.object.select_all(action="DESELECT")
    for source in sources:
        source.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    settings = scene.render.bake
    settings.use_selected_to_active = True
    settings.cage_extrusion = 0.0
    settings.max_ray_distance = 0.5
    settings.margin = 0
    images = {}
    TIMINGS.clear()
    for key, kind, data, count in (
        ("color", "DIFFUSE", False, 1),
        ("normal", "NORMAL", True, 4),
        ("ao", "AO", True, samples),
        ("rough", "ROUGHNESS", True, 1),
    ):
        image = _image(f"masonry-{key}", size, data)
        node.image = image
        scene.cycles.samples = count
        kwargs = {"type": kind, "use_selected_to_active": True, "margin": 0}
        if kind == "DIFFUSE":
            kwargs["pass_filter"] = {"COLOR"}
        if kind == "NORMAL":
            kwargs["normal_space"] = "TANGENT"
        started = time.time()
        bpy.ops.object.bake(**kwargs)
        TIMINGS[key] = round(time.time() - started, 1)
        images[key] = image
    os.makedirs(out_dir, exist_ok=True)
    paths = {}
    for key in ("color", "normal"):
        path = os.path.join(out_dir, f"masonry-{key}.png")
        images[key].filepath_raw = path
        images[key].file_format = "PNG"
        images[key].save()
        paths[key] = path
    ao = np.array(images["ao"].pixels[:], dtype=np.float32).reshape(-1, 4)
    rough = np.array(images["rough"].pixels[:], dtype=np.float32).reshape(-1, 4)
    orm = np.zeros_like(ao)
    orm[:, 0] = ao[:, 0]
    orm[:, 1] = rough[:, 0]
    orm[:, 3] = 1.0
    image = _image("masonry-orm", size, True)
    image.pixels[:] = orm.ravel()
    image.filepath_raw = os.path.join(out_dir, "masonry-orm.png")
    image.file_format = "PNG"
    image.save()
    paths["orm"] = image.filepath_raw
    for source in sources:
        bpy.data.objects.remove(source)
    bpy.data.objects.remove(target)
    return paths
