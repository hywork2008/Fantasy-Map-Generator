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

DEPTH = 0.3
# Each material's stonework. Colours are linear light: a warm and a cool stone, mixed per stone, and the mortar.
STYLES = {
    # Late-medieval coursed ashlar: five courses of uneven height, stones of mixed length, worn and chipped.
    "masonry": {
        "courses": 5,
        "course": (0.34, 0.46),
        "length": (0.45, 0.95),
        "min_end": 0.4,
        "split": 1.05,
        "gap": 0.02,
        "bevel": (0.02, 0.04),
        "swell": 0.018,
        "chip": 0.012,
        "warm": (0.46, 0.37, 0.25),
        "cool": (0.34, 0.33, 0.30),
        "mortar": (0.22, 0.20, 0.17),
    },
    # Roman opus quadratum: four even courses of long dressed blocks, laid almost dry, in pale travertine and tuff.
    "roman-ashlar": {
        "courses": 4,
        "course": (0.47, 0.53),
        "length": (0.95, 1.45),
        "min_end": 0.6,
        "split": 1.6,
        "gap": 0.008,
        "bevel": (0.008, 0.016),
        "swell": 0.008,
        "chip": 0.006,
        "warm": (0.58, 0.50, 0.37),
        "cool": (0.47, 0.45, 0.40),
        "mortar": (0.30, 0.28, 0.24),
    },
    # Late-Roman opus mixtum (Le Mans, Lugo, the Theodosian Walls): bands of small squared stones (petit appareil)
    # in thick lime mortar, laced through with courses of flat brick. `pattern` lists the courses bottom to top,
    # each overriding the shared settings.
    "late-roman-mixtum": {
        "pattern": [
            *[{"height": 0.28, "kind": "stone"}] * 5,
            *[{"height": 0.1, "kind": "brick"}] * 6,
        ],
        "kinds": {
            "stone": {
                "length": (0.22, 0.38),
                "min_end": 0.15,
                "split": 0.45,
                "gap": 0.025,
                "bevel": (0.01, 0.02),
                "swell": 0.01,
                "chip": 0.008,
                "warm": (0.50, 0.44, 0.34),
                "cool": (0.42, 0.40, 0.36),
            },
            "brick": {
                "length": (0.42, 0.6),
                "min_end": 0.25,
                "split": 0.7,
                "gap": 0.04,
                "bevel": (0.004, 0.008),
                "swell": 0.004,
                "chip": 0.006,
                "warm": (0.42, 0.17, 0.09),
                "cool": (0.34, 0.15, 0.09),
            },
        },
        "mortar": (0.42, 0.39, 0.33),
    },
    # High-medieval coursed rubble: roughly squared, rounded stones of uneven size in thick lime mortar.
    "high-medieval-rubble": {
        "courses": 6,
        "course": (0.26, 0.4),
        "length": (0.35, 0.75),
        "min_end": 0.3,
        "split": 0.85,
        "gap": 0.03,
        "bevel": (0.035, 0.055),
        "swell": 0.025,
        "chip": 0.015,
        "warm": (0.42, 0.38, 0.31),
        "cool": (0.34, 0.34, 0.32),
        "mortar": (0.38, 0.35, 0.29),
    },
    # Gunpowder-age rusticated sandstone (Nuremberg's roundels and gates): large squared blocks with rough bossed
    # faces and drafted, rounded edges, in fine joints, red to yellow-grey.
    "rusticated-sandstone": {
        "courses": 4,
        "course": (0.42, 0.56),
        "length": (0.6, 1.1),
        "min_end": 0.45,
        "split": 1.2,
        "gap": 0.018,
        "bevel": (0.05, 0.08),
        "swell": 0.045,
        "chip": 0.02,
        "warm": (0.5, 0.33, 0.24),
        "cool": (0.45, 0.39, 0.31),
        "mortar": (0.34, 0.3, 0.26),
    },
    # Weathered oak boards for hoardings and roofs (the trim material of timbered parts): courses are boards about
    # 0.25 m wide with butt joints, `grain` streaks each board along its length. Parts map the boards upright on
    # walls and squeeze them into shingles on roofs.
    "timber": {
        "courses": 8,
        "course": (0.2, 0.3),
        "length": (0.6, 1.5),
        "min_end": 0.4,
        "split": 1.7,
        "gap": 0.014,
        "bevel": (0.004, 0.01),
        "swell": 0.006,
        "chip": 0.004,
        "grain": True,
        "warm": (0.33, 0.25, 0.17),
        "cool": (0.29, 0.27, 0.24),
        "mortar": (0.035, 0.03, 0.025),
    },
    # Peeled, weathered logs for palisades (docs/plan/timber-town-walls.md): four logs side by side along u, each the
    # full length of the tile and nearly without a gap, because the geometry gives the round. Parts and curtains map
    # one course round a log and stretch the tile to 6 m of its height, so the grain is baked that much shorter.
    "palisade-log": {
        "courses": 4,
        "course": (0.5, 0.5),
        "length": (2.0, 2.0),
        # Every log ends at the tile's edge, which the parts keep at the footing.
        "start": 0.0,
        "min_end": 0.4,
        "split": 2.5,
        "gap": 0.004,
        "bevel": (0.004, 0.008),
        "swell": 0.012,
        "chip": 0.006,
        "grain": True,
        "grain_along": 0.3,
        "warm": (0.36, 0.26, 0.165),
        "cool": (0.31, 0.275, 0.225),
        "mortar": (0.05, 0.04, 0.03),
    },
}
# Seconds each map took in the last bake (the first includes building the stones' modifier stacks).
TIMINGS = {}


def _course_heights(rng, style):
    raw = [rng.uniform(*style["course"]) for _ in range(style["courses"])]
    scale = TILE_METERS / sum(raw)
    return [h * scale for h in raw]


def _course_stones(rng, style):
    """Stone spans along one course, wrapping across the tile so the course closes seamlessly."""
    start = style["start"] if "start" in style else rng.uniform(0, TILE_METERS)
    spans, x = [], start
    while x < start + TILE_METERS - 1e-6:
        length = rng.uniform(*style["length"])
        remaining = start + TILE_METERS - x
        if remaining - length < style["min_end"]:
            length = remaining if remaining < style["split"] else remaining / 2
        spans.append((x, length))
        x += length
    return spans


def _courses(rng, style):
    """(height, settings) of every course, bottom to top."""
    if "pattern" in style:
        return [(band["height"], {**style, **style["kinds"][band["kind"]]}) for band in style["pattern"]]
    return [(height, style) for height in _course_heights(rng, style)]


def _noise_texture(name, scale, depth):
    texture = bpy.data.textures.new(name, "CLOUDS")
    texture.noise_scale = scale
    texture.noise_depth = depth
    return texture


def _stone_material(style):
    material = bpy.data.materials.new("bake-stone")
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes["Principled BSDF"]
    info = nodes.new("ShaderNodeObjectInfo")
    coords = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 6.0
    shade = nodes.new("ShaderNodeMapRange")
    shade.inputs["To Min"].default_value = 0.72
    shade.inputs["To Max"].default_value = 1.18
    if style.get("grain"):
        # Wood grain: noise stretched along the board (object X), in fine streaks across it.
        stretch = nodes.new("ShaderNodeVectorMath")
        stretch.operation = "MULTIPLY"
        stretch.inputs[1].default_value = (style.get("grain_along", 0.08), 3.5, 3.5)
        links.new(coords.outputs["Object"], stretch.inputs[0])
        links.new(stretch.outputs["Vector"], noise.inputs["Vector"])
        noise.inputs["Detail"].default_value = 10.0
        shade.inputs["To Min"].default_value = 0.6
        shade.inputs["To Max"].default_value = 1.25
    else:
        links.new(coords.outputs["Object"], noise.inputs["Vector"])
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


def _mortar_material(style):
    material = bpy.data.materials.new("bake-mortar")
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*style["mortar"], 1)
    bsdf.inputs["Roughness"].default_value = 0.96
    return material


def _stone(name, width, height, rng, material, chip, swell, style):
    bpy.ops.mesh.primitive_cube_add(size=1)
    stone = bpy.context.active_object
    stone.name = name
    # The face sits at z = 0 give or take a few millimetres, so adjacent stones stand slightly proud.
    stone.scale = (width, height, DEPTH)
    stone.location = (0, 0, -DEPTH / 2 + rng.uniform(-0.008, 0.008))
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    stone.data.materials.append(material)
    bevel = stone.modifiers.new("bevel", "BEVEL")
    bevel.width = rng.uniform(*style["bevel"])
    bevel.segments = 2
    subsurf = stone.modifiers.new("subsurf", "SUBSURF")
    subsurf.levels = subsurf.render_levels = 4
    for texture, strength in ((swell, style["swell"]), (chip, style["chip"])):
        displace = stone.modifiers.new("displace", "DISPLACE")
        displace.texture = texture
        displace.texture_coords = "LOCAL"
        displace.strength = strength
    tone = rng.random()
    value = rng.uniform(0.7, 1.15)
    warm, cool = style["warm"], style["cool"]
    stone.color = (*[value * (warm[i] * (1 - tone) + cool[i] * tone) for i in range(3)], 1)
    return stone


def _build_tile(seed, style):
    rng = random.Random(seed)
    stone_material, mortar_material = _stone_material(style), _mortar_material(style)
    chip = _noise_texture("chip", 0.03, 2)
    swell = _noise_texture("swell", 0.22, 1)
    sources = []
    y = 0.0
    for course, (height, spec) in enumerate(_courses(rng, style)):
        gap = spec["gap"]
        for index, (x, length) in enumerate(_course_stones(rng, spec)):
            stone = _stone(
                f"stone-{course}-{index}", length - gap, height - gap, rng, stone_material, chip, swell, spec
            )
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


def bake(out_dir, seed=1, size=1024, samples=32, material="masonry"):
    """Bake the material's tile to base colour, tangent normal and ORM PNGs `<material>-<map>.png` in out_dir.
    Returns their paths."""
    style = STYLES[material]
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
    sources = _build_tile(seed, style)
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
        image = _image(f"{material}-{key}", size, data)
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
        path = os.path.join(out_dir, f"{material}-{key}.png")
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
    image = _image(f"{material}-orm", size, True)
    image.pixels[:] = orm.ravel()
    image.filepath_raw = os.path.join(out_dir, f"{material}-orm.png")
    image.file_format = "PNG"
    image.save()
    paths["orm"] = image.filepath_raw
    for source in sources:
        bpy.data.objects.remove(source)
    bpy.data.objects.remove(target)
    return paths
