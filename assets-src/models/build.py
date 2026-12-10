"""Builds the Blender MV models (docs/plan/mv-blender-models.md).

blender --background --factory-startup --python assets-src/models/build.py -- [model ...]

Each model module returns its objects, a per-corner colour function and metadata; the result is written to
src/buildings/blender/models/<id>.json as flat vertex arrays that MV and CE load synchronously.
"""

import importlib
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import common  # noqa: E402

MODELS = {"plain-stone-grave-marker": "grave_marker"}
OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "src", "buildings", "blender", "models"))


def build(model_id):
    common.check_version()
    common.reset_scene()
    module = importlib.import_module(MODELS[model_id])
    importlib.reload(module)
    started = time.time()
    objects, colour_of, meta = module.build()
    path = os.path.join(OUT_DIR, f"{model_id}.json")
    triangles = common.export_vertices(objects, colour_of, path, meta)
    print(f"[models] {model_id}: {triangles} triangles in {time.time() - started:.1f}s -> {path}", flush=True)
    return triangles


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    for model_id in argv or list(MODELS):
        build(model_id)


if __name__ == "__main__":
    main()
