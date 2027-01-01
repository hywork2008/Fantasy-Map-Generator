"""Build the fort's parts in Blender: the Blender stage of `npm run assets:fort`.

Writes `<part>.glb` (its LODs, one mesh per shared material) and `<part>.json` for each part, and the roof and plaster
PNGs to `<out>/textures/`. The masonry and timber maps are the town walls' own (../fortifications).

    blender --background --factory-startup --python assets-src/fort-facilities/build.py -- \
        [--part fort.keep-tower.large] [--preview <folder>] --out temp/fort-facilities/raw
"""

import argparse
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "fortifications")]

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import common  # noqa: E402
import surfaces  # noqa: E402
from buildings import BUILDINGS as WARD_BUILDINGS  # noqa: E402
from castles import CASTLE_BUILDINGS  # noqa: E402
from part_export import bounds, write_part  # noqa: E402
from shiro import SHIRO_BUILDINGS, SHIRO_WORKS  # noqa: E402
from show_castles import SHOW_CASTLES  # noqa: E402
from works import WORKS as CASTLE_WORKS  # noqa: E402
from yama import YAMA_BUILDINGS, YAMA_WORKS  # noqa: E402

BUILDINGS = {**WARD_BUILDINGS, **CASTLE_BUILDINGS, **SHIRO_BUILDINGS, **YAMA_BUILDINGS}
WORKS = {**CASTLE_WORKS, **SHIRO_WORKS, **YAMA_WORKS}
SHARED = ("masonry", "high-medieval-rubble", "timber")
MATERIALS = (*SHARED, *surfaces.SURFACES)
SEED = 1
SIZES = {"thatch": 512, "kawara": 1024, "shikkui": 512, "ishigaki": 1024, "roof-tile": 1024, "roof-slate": 1024, "lime-plaster": 512, "limestone": 1024}
# Grid the large faces are cut to, metres, per LOD.
EDGES = (3.2, 5.5, 0)
# A head's corbels shade only the wall just under them.
HEAD_EDGES = (1.5, 1.5, 0)
# A show castle's walls are tens of metres long, and its courts lie at several levels: no damp from one ground.
SHOW_EDGES = (3.6, 9, 0)


def textures(out):
    folder = os.path.join(out, "textures")
    paths = {}
    for material, size in SIZES.items():
        names = {key: os.path.join(folder, f"{material}-{key}.png") for key in ("color", "normal", "orm")}
        if not all(os.path.exists(path) for path in names.values()):
            surfaces.bake(folder, SEED, size, material)
        paths[material] = names
    return paths


def plain_materials():
    return {name: bpy.data.materials.new(name) for name in MATERIALS}


def build(part_id, out):
    common.reset_scene()
    if part_id in SHOW_CASTLES:
        make, size, ground = SHOW_CASTLES[part_id], None, False
    elif part_id in BUILDINGS:
        make, size = BUILDINGS[part_id]
        ground = True
    else:
        make, size, ground = WORKS[part_id], None, part_id.endswith((".foot", ".passage"))
    edges = SHOW_EDGES if part_id in SHOW_CASTLES else HEAD_EDGES if ".head" in part_id else EDGES
    return write_part(part_id, make, edges, ground, out, plain_materials(), SEED, size)


def preview(part_id, objects, folder, maps):
    """A quick render of LOD0 with the shared maps, for looking at while modelling."""
    import material as shared
    scene = bpy.context.scene
    shown = [obj for obj in objects if ".lod0." in obj.name]
    for obj in objects:
        obj.hide_render = obj not in shown
    for obj in shown:
        name = obj.name.split(".lod0.")[1]
        if name in maps:
            obj.data.materials.clear()
            obj.data.materials.append(shared.masonry_material(maps[name], f"{name}-preview"))
    show = part_id in SHOW_CASTLES
    size = bounds(shown)
    low, high = [max(a, b) for a, b in zip(size["min"], (-99, -99 if show else -0.6, -99))], size["max"]
    centre = Vector(((low[0] + high[0]) / 2, -(low[2] + high[2]) / 2, (low[1] + high[1]) / 2))
    reach = max(h - l for l, h in zip(low, high))
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.lens = 50
    camera.location = centre + Vector((0.75, -1.25, 0.6)) * reach * 1.45
    camera.rotation_euler = (centre - camera.location).to_track_quat("-Z", "Y").to_euler()
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.6, 0.02
    sun.rotation_euler = (math.radians(48), 0, math.radians(38))
    if not show:
        bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, low[1] if low[1] > -0.5 else 0))
    for obj in (camera, sun):
        scene.collection.objects.link(obj)
    scene.camera = camera
    world = scene.world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.74, 0.9, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.75
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = (1500, 1000) if show else (900, 760)
    if show:
        # A castle is looked at from the air on all four sides.
        camera.data.clip_end = 2000
        for name, degrees in (("front", 25), ("right", 115), ("back", 205), ("left", 295)):
            angle = math.radians(degrees)
            camera.location = centre + Vector((math.sin(angle), -math.cos(angle), 0.42)) * reach * 1.2
            camera.rotation_euler = (centre - camera.location).to_track_quat("-Z", "Y").to_euler()
            sun.rotation_euler = (math.radians(50), 0, angle - math.radians(40))
            scene.render.filepath = os.path.join(folder, f"{part_id}-{name}.png")
            bpy.ops.render.render(write_still=True)
        return
    scene.render.filepath = os.path.join(folder, f"{part_id}.png")
    bpy.ops.render.render(write_still=True)


def main(argv):
    parser = argparse.ArgumentParser(description="Build the fort's parts")
    parser.add_argument("--part", action="append")
    parser.add_argument("--out", required=True)
    parser.add_argument("--preview")
    args = parser.parse_args(argv)
    common.check_version()
    out = os.path.abspath(args.out)
    maps = textures(out)
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
        shared = os.path.join(HERE, "..", "..", "temp", "fortifications", "raw", "textures")
        for name in SHARED:
            maps[name] = {key: os.path.join(shared, f"{name}-{key}.png") for key in ("color", "normal", "orm")}
    for part_id in args.part or [*WORKS, *BUILDINGS, *SHOW_CASTLES]:
        objects = build(part_id, out)
        if args.preview:
            preview(part_id, objects, os.path.abspath(args.preview), maps)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
