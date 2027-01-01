"""Build the buildings of a Japanese town in Blender: the Blender stage of `npm run assets:japanese-town`.

Writes `<part>.glb` (its LODs, one mesh per shared material) and `<part>.json` for each part, and the maps of
town_surfaces.py to `<out>/textures/`. Stone, plaster, thatch and tiles are the castles' maps (../fort-facilities),
timber the town walls' (../fortifications).

    blender --background --factory-startup --python assets-src/japanese-town/build.py -- \
        [--part jp.farmhouse.a] [--sheet <png> [--turn 30] [--up 22]] --out temp/japanese-town/raw
"""

import argparse
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FORT, WALLS = (os.path.join(HERE, "..", name) for name in ("fort-facilities", "fortifications"))
sys.path[:0] = [HERE, FORT, WALLS]

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import common  # noqa: E402
import surfaces  # noqa: E402
import town_surfaces  # noqa: E402
from catalogue import PARTS  # noqa: E402
from part_export import bounds, write_part  # noqa: E402

SHARED = ("timber", *surfaces.SURFACES)
SEED = 1
# Grid the large faces are cut to, metres, per LOD.
EDGES = (1.9, 4.5, 0)


def textures(out):
    folder = os.path.join(out, "textures")
    for material in town_surfaces.TOWN_SURFACES:
        if not all(os.path.exists(os.path.join(folder, f"{material}-{key}.png")) for key in ("color", "normal", "orm")):
            town_surfaces.bake(folder, SEED, material)
    return folder


def build(part_id, out):
    spec = PARTS[part_id]
    materials = {name: bpy.data.materials.new(name) for name in (*SHARED, *town_surfaces.TOWN_SURFACES)}
    return write_part(part_id, spec["make"], EDGES, True, out, materials, SEED, spec["size"],
                      {key: spec[key] for key in ("kind", "use") if key in spec})


def sheet(parts, out, path, folder, turn, up, lod):
    """A render of the given parts side by side, with the real maps, for looking at while modelling."""
    import material as shared
    common.reset_scene()
    temp = os.path.join(HERE, "..", "..", "temp")
    folders = {"timber": os.path.join(temp, "fortifications", "raw", "textures"), **{name: folder for name in town_surfaces.TOWN_SURFACES}}
    made, x, tallest = {}, 0.0, 0.0
    for part_id in parts:
        before = set(bpy.data.objects)
        objects = [obj for obj in build(part_id, out)]
        size = bounds([obj for obj in objects if f".lod{lod}." in obj.name])
        for obj in set(bpy.data.objects) - before:
            if f".lod{lod}." not in obj.name:
                bpy.data.objects.remove(obj)
                continue
            name = obj.name.split(f".lod{lod}.")[1]
            if name not in made:
                source = folders.get(name, os.path.join(temp, "fort-facilities", "raw", "textures"))
                made[name] = shared.masonry_material({key: os.path.join(source, f"{name}-{key}.png") for key in ("color", "normal", "orm")}, f"{name}-sheet")
            obj.data.materials.clear()
            obj.data.materials.append(made[name])
            obj.location.x = x - size["min"][0]
        x += size["max"][0] - size["min"][0] + 2.0
        tallest = max(tallest, size["max"][1])
    scene = bpy.context.scene
    centre = Vector((x / 2 - 1, 0, tallest * 0.42))
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    a, e, reach = math.radians(turn), math.radians(up), max(x * 0.98, tallest * 2.3) * 1.2
    camera.data.lens = 42
    camera.location = centre + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * reach
    camera.rotation_euler = (centre - camera.location).to_track_quat("-Z", "Y").to_euler()
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.4, 0.02
    sun.rotation_euler = (math.radians(46), 0, math.radians(turn - 48))
    bpy.ops.mesh.primitive_plane_add(size=400)
    ground = bpy.data.materials.new("ground")
    ground.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.3, 0.25, 0.18, 1)
    bpy.context.object.data.materials.append(ground)
    for obj in (camera, sun):
        scene.collection.objects.link(obj)
    scene.camera = camera
    world = scene.world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.62, 0.74, 0.9, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1800, 760
    scene.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


def main(argv):
    parser = argparse.ArgumentParser(description="Build the buildings of a Japanese town")
    parser.add_argument("--part", action="append")
    parser.add_argument("--out", required=True)
    parser.add_argument("--sheet")
    parser.add_argument("--turn", type=float, default=28)
    parser.add_argument("--up", type=float, default=20)
    parser.add_argument("--lod", type=int, default=0)
    args = parser.parse_args(argv)
    common.check_version()
    out = os.path.abspath(args.out)
    folder = textures(out)
    chosen = args.part or list(PARTS)
    if args.sheet:
        sheet(chosen, out, args.sheet, folder, args.turn, args.up, args.lod)
        return
    for part_id in chosen:
        common.reset_scene()
        build(part_id, out)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
