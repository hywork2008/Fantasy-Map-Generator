"""Builds the textured crops in Blender: the Blender stage of `npm run assets:crops`.

Writes, for each crop, one uncompressed GLB (its instanced pieces as nodes, no materials), the mip levels of its textures
as PNG, and `<crop>.json` with the facts scripts/buildCropAssets.mjs puts into the manifest.

    blender --background --factory-startup --python assets-src/crops/build.py -- --out temp/crops/raw [--only barley,oats]
"""

import argparse
import importlib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
# The PNG writer and mip chains are the trees'.
for folder in (HERE, os.path.join(HERE, "..", "trees")):
    if folder not in sys.path:
        sys.path.insert(0, folder)

import bpy  # noqa: E402

CROPS = ("wheat", "barley", "oats", "beans", "rice", "greenrice", "ground")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--pieces-only", action="store_true", help="keep the textures of the last run")
    parser.add_argument("--only", help="names out of CROPS, by commas")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    for name in args.only.split(",") if args.only else CROPS:
        started = time.time()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        info = importlib.import_module(name).CROP.build(out, args.pieces_only)
        info["blender"] = bpy.app.version_string
        with open(os.path.join(out, f"{name}.json"), "w", encoding="utf-8") as file:
            json.dump(info, file, indent=2)
        print(f"[crops] {name}: built in {time.time() - started:.1f}s", flush=True)


main()
