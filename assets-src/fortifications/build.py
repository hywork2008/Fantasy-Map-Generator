"""Build fortification parts in Blender: the Blender stage of `npm run assets:fortifications`.

Writes, for each part, an uncompressed `<part>.glb` with its LODs and sockets, and `<part>.json` with the
facts the finishing stage puts into manifest.json. The shared masonry PNGs go to `<out>/textures/`.

Terminal:
    blender --background --factory-startup --python assets-src/fortifications/build.py -- \
        --part late-medieval.d-tower --out temp/fortifications/raw
Interactive (the Blender MCP plugin):
    import sys; sys.path.insert(0, "<repo>/assets-src/fortifications"); import build
    build.build("late-medieval.d-tower", "<repo>/temp/fortifications/raw")
"""

import argparse
import importlib
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bpy  # noqa: E402

import artillery  # noqa: E402
import common  # noqa: E402
import masonry  # noqa: E402
import high_medieval  # noqa: E402
import late_roman  # noqa: E402
import material  # noqa: E402
import roman  # noqa: E402
import timber  # noqa: E402
import towers  # noqa: E402
import water_gate  # noqa: E402

PART_CLASSES = (
    towers.DTower,
    towers.SquareTower,
    towers.Gatehouse,
    roman.RomanTower,
    roman.RomanGate,
    late_roman.UTower,
    late_roman.LateRomanGate,
    high_medieval.OpenSquareTower,
    high_medieval.RoundTower,
    high_medieval.SquareGateTower,
    high_medieval.TwinRoundGate,
    artillery.Roundel,
    artillery.ArtilleryGate,
    timber.PalisadeGate,
    timber.Watchtower,
    timber.TimberGateTower,
    *water_gate.PART_CLASSES,
)
PARTS = {cls.PART_ID: cls for cls in PART_CLASSES}
SOURCES = [
    {"title": "Wikipedia · Fortified tower", "url": "https://en.wikipedia.org/wiki/Fortified_tower"},
    {"title": "Wikipedia · Machicolation", "url": "https://en.wikipedia.org/wiki/Machicolation"},
    {"title": "Wikipedia · Arrowslit", "url": "https://en.wikipedia.org/wiki/Arrowslit"},
    {"title": "Wikipedia · Gatehouse", "url": "https://en.wikipedia.org/wiki/Gatehouse"},
]
ROMAN_SOURCES = [
    {"title": "Wikipedia · Opus quadratum", "url": "https://en.wikipedia.org/wiki/Opus_quadratum"},
    {"title": "Wikipedia · Porta Palatina", "url": "https://en.wikipedia.org/wiki/Porta_Palatina"},
    {"title": "Wikipedia · Aurelian Walls", "url": "https://en.wikipedia.org/wiki/Aurelian_Walls"},
]
LATE_ROMAN_SOURCES = [
    {"title": "Wikipedia · Opus mixtum", "url": "https://en.wikipedia.org/wiki/Opus_mixtum"},
    {"title": "Wikipedia · Roman walls of Lugo", "url": "https://en.wikipedia.org/wiki/Roman_walls_of_Lugo"},
    {"title": "Wikipedia · Walls of Constantinople", "url": "https://en.wikipedia.org/wiki/Walls_of_Constantinople"},
]
HIGH_MEDIEVAL_SOURCES = [
    {"title": "Wikipedia · Hoarding (castle)", "url": "https://en.wikipedia.org/wiki/Hoarding_(castle)"},
    {"title": "Wikipedia · Rubble masonry", "url": "https://en.wikipedia.org/wiki/Rubble_masonry"},
    {"title": "Wikipedia · Walls of Ávila", "url": "https://en.wikipedia.org/wiki/Walls_of_%C3%81vila"},
    {"title": "Wikipedia · Wall of Philip II Augustus", "url": "https://en.wikipedia.org/wiki/Wall_of_Philip_II_Augustus"},
]
ARTILLERY_SOURCES = [
    {"title": "Wikipedia · Roundel (fortification)", "url": "https://en.wikipedia.org/wiki/Roundel_(fortification)"},
    {"title": "Wikipedia · Battery tower", "url": "https://en.wikipedia.org/wiki/Battery_tower"},
    {"title": "Wikipedia · City walls of Nuremberg", "url": "https://en.wikipedia.org/wiki/City_walls_of_Nuremberg"},
]
TIMBER_SOURCES = [
    {"title": "Wikipedia · Palisade", "url": "https://en.wikipedia.org/wiki/Palisade"},
    {"title": "Wikipedia · Motte-and-bailey castle", "url": "https://en.wikipedia.org/wiki/Motte-and-bailey_castle"},
    {"title": "Wikipedia · Ringwork", "url": "https://en.wikipedia.org/wiki/Ringwork"},
    {"title": "Wikipedia · Ostrog (fortress)", "url": "https://en.wikipedia.org/wiki/Ostrog_(fortress)"},
]
STYLE_SOURCES = {
    "timber-palisade": TIMBER_SOURCES,
    "timber-towered": TIMBER_SOURCES,
    "roman": ROMAN_SOURCES,
    "late-roman": LATE_ROMAN_SOURCES,
    "high-medieval-square": HIGH_MEDIEVAL_SOURCES,
    "high-medieval-round": HIGH_MEDIEVAL_SOURCES,
    "artillery": ARTILLERY_SOURCES,
}


def reload():
    """Pick up edited modules in a long-running Blender session."""
    for module in (common, masonry, material, towers, roman, late_roman, high_medieval, artillery, timber, water_gate):
        importlib.reload(module)
    PARTS.clear()
    PARTS.update({
        cls.PART_ID: cls
        for cls in (
            towers.DTower,
            towers.SquareTower,
            towers.Gatehouse,
            roman.RomanTower,
            roman.RomanGate,
            late_roman.UTower,
            late_roman.LateRomanGate,
            high_medieval.OpenSquareTower,
            high_medieval.RoundTower,
            high_medieval.SquareGateTower,
            high_medieval.TwinRoundGate,
            artillery.Roundel,
            artillery.ArtilleryGate,
            timber.PalisadeGate,
            timber.Watchtower,
            timber.TimberGateTower,
            *water_gate.PART_CLASSES,
        )
    })


def log(out_dir, message):
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "build.log"), "a", encoding="utf-8") as handle:
        handle.write(f"{time.strftime('%H:%M:%S')} {message}\n")
    print(message, flush=True)


def textures(out_dir, material_id, seed, size, samples, rebake):
    folder = os.path.join(out_dir, "textures")
    paths = {key: os.path.join(folder, f"{material_id}-{key}.png") for key in ("color", "normal", "orm")}
    if not rebake and all(os.path.exists(path) for path in paths.values()):
        return paths, False
    return masonry.bake(folder, seed, size, samples, material_id), True


def build(part_id, out_dir, seed=1, texture_size=1024, samples=32, rebake=False):
    common.check_version()
    started = time.time()
    common.reset_scene()
    part = PARTS[part_id]()
    material_id = getattr(part, "MATERIAL", "masonry")
    log(out_dir, f"{part_id}: {material_id}")
    paths, baked = textures(out_dir, material_id, seed, texture_size, samples, rebake)
    timings = dict(masonry.TIMINGS) if baked else {}
    trim_id = getattr(part, "TRIM", None)
    if trim_id:
        log(out_dir, f"{part_id}: trim {trim_id}")
        trim_paths, trim_baked = textures(out_dir, trim_id, seed, texture_size, samples, rebake)
        if trim_baked:
            timings[trim_id] = dict(masonry.TIMINGS)
    bake_seconds = time.time() - started
    common.reset_scene()
    log(out_dir, f"{part_id}: geometry")
    shared = material.masonry_material(paths, material_id)
    if trim_id:
        material.masonry_material(trim_paths, trim_id).name = towers.TRIM_MATERIAL
    lods, objects, trim_lods = [], [], []

    def stats(obj, name):
        obj.data.calc_loop_triangles()
        return {"name": name, "node": obj.name, "triangles": len(obj.data.loop_triangles),
                "vertices": len(obj.data.vertices)}

    for name, settings in part.LODS.items():
        obj = part.build_lod(f"{part_id}.{name}", settings, shared)
        lods.append(stats(obj, name))
        objects.append(obj)
        trim = bpy.data.objects.get(f"{obj.name}-trim")
        if trim_id and trim is not None:
            trim_lods.append(stats(trim, name))
            objects.append(trim)
    sockets = part.sockets()
    objects += towers.add_sockets(sockets)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    glb = os.path.join(out_dir, f"{part_id}.glb")
    log(out_dir, f"{part_id}: export")
    bpy.ops.export_scene.gltf(
        filepath=glb,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_extras=True,
        export_normals=True,
        export_tangents=False,
        export_texcoords=True,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_image_format="AUTO",
        export_animations=False,
    )
    bounds = part_bounds([obj for obj in objects if obj.type == "MESH" and obj.name.split("-trim")[0].endswith("lod0")])
    info = {
        "id": part_id,
        "style": part.STYLE,
        "kind": part.KIND,
        "file": os.path.basename(glb),
        "lods": lods,
        "material": material_id,
        **({"trim": {"material": trim_id, "lods": trim_lods}} if trim_lods else {}),
        "bounds": bounds,
        "sockets": sockets,
        "footprint": part.footprint(),
        "textureTileMeters": common.TILE_METERS,
        "textures": {key: os.path.basename(path) for key, path in paths.items()},
        "blender": bpy.app.version_string,
        "seed": seed,
        "sources": getattr(part, "SOURCES", None) or STYLE_SOURCES.get(part.STYLE, SOURCES),
        "seconds": {
            "masonry": round(bake_seconds, 1),
            "maps": timings,
            "baked": baked,
            "total": round(time.time() - started, 1),
        },
    }
    common.write_json(os.path.join(out_dir, f"{part_id}.json"), info)
    log(out_dir, f"{part_id}: done in {info['seconds']['total']} s")
    return info


def part_bounds(objects):
    """Axis-aligned bounds of the finest LOD in the glTF frame (+Y up, +Z toward the field)."""
    xs, ys, zs = [], [], []
    for obj in objects:
        for vertex in obj.data.vertices:
            co = obj.matrix_world @ vertex.co
            xs.append(co.x)
            ys.append(co.z)
            zs.append(-co.y)
    return {
        "min": [round(min(xs), 3), round(min(ys), 3), round(min(zs), 3)],
        "max": [round(max(xs), 3), round(max(ys), 3), round(max(zs), 3)],
    }


def main(argv):
    parser = argparse.ArgumentParser(description="Build fortification parts")
    parser.add_argument("--part", action="append", help="part id; repeat for several (default: all)")
    parser.add_argument("--out", required=True)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--texture-size", type=int, default=1024)
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--rebake", action="store_true", help="bake the masonry even if its PNGs exist")
    args = parser.parse_args(argv)
    out = os.path.abspath(args.out)
    for part_id in args.part or sorted(PARTS):
        build(part_id, out, args.seed, args.texture_size, args.samples, args.rebake)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
