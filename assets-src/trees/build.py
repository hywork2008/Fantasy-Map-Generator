"""Builds the textured trees in Blender: the Blender stage of `npm run assets:trees`.

Writes, for each tree, one uncompressed GLB per look (its distance tiers as nodes, no materials), the mip levels of its
atlases as PNG, and `<tree>.json` with the facts scripts/buildTreeAssets.mjs puts into the manifest.

    blender --background --factory-startup --python assets-src/trees/build.py -- --out temp/trees/raw [--only ginkgo,...]
"""

import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bpy  # noqa: E402

import black_alder  # noqa: E402
import canary_pine  # noqa: E402
import date_palm  # noqa: E402
import domestic_apple  # noqa: E402
import edo_higan_cherry  # noqa: E402
import european_beech  # noqa: E402
import european_hornbeam  # noqa: E402
import european_pear  # noqa: E402
import european_plum  # noqa: E402
import european_yew  # noqa: E402
import ginkgo  # noqa: E402
import italian_cypress  # noqa: E402
import japanese_maple  # noqa: E402
import japanese_zelkova  # noqa: E402
import kapok  # noqa: E402
import norway_spruce  # noqa: E402
import olive  # noqa: E402
import oriental_arborvitae  # noqa: E402
import pedunculate_oak  # noqa: E402
import red_mangrove  # noqa: E402
import rowan  # noqa: E402
import sacred_fig  # noqa: E402
import saxaul  # noqa: E402
import scots_pine  # noqa: E402
import silver_birch  # noqa: E402
import silver_fir  # noqa: E402
import small_leaved_lime  # noqa: E402
import tamarisk  # noqa: E402
import umbrella_thorn  # noqa: E402
import weeping_willow  # noqa: E402
import western_red_cedar  # noqa: E402

TREES = (
    black_alder,
    canary_pine,
    date_palm,
    domestic_apple,
    edo_higan_cherry,
    european_beech,
    european_hornbeam,
    european_pear,
    european_plum,
    european_yew,
    ginkgo,
    italian_cypress,
    japanese_maple,
    japanese_zelkova,
    kapok,
    norway_spruce,
    olive,
    oriental_arborvitae,
    pedunculate_oak,
    red_mangrove,
    rowan,
    sacred_fig,
    saxaul,
    scots_pine,
    silver_birch,
    silver_fir,
    small_leaved_lime,
    tamarisk,
    umbrella_thorn,
    weeping_willow,
    western_red_cedar,
)


def export(objects, path):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
    )
    for obj in objects:
        bpy.data.objects.remove(obj)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--only", help="ids of the trees to build, separated by commas")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    chosen = args.only.split(",") if args.only else [tree.ID for tree in TREES]
    for tree in (tree for tree in TREES if tree.ID in chosen):
        started = time.time()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        info = tree.build(out, export)
        info["blender"] = bpy.app.version_string
        with open(os.path.join(out, f"{tree.ID}.json"), "w", encoding="utf-8") as file:
            json.dump(info, file, indent=2)
        counts = {look: {tier: t["triangles"] for tier, t in entry["tiers"].items()} for look, entry in info["looks"].items()}
        print(f"[trees] {tree.ID}: {counts} in {time.time() - started:.1f}s", flush=True)


main()
