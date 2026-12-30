"""Builds the Blender MV models (docs/plan/mv-blender-models.md).

blender --background --factory-startup --python assets-src/models/build.py -- [model ...]

Each model module builds its objects for a quality level; the result is written to
src/buildings/blender/models/<id>.json (one level "default") or <id>.<level>.json, as flat vertex arrays that MV
and CE load synchronously.
"""

import importlib
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import common  # noqa: E402

MODELS = {
    "plain-stone-grave-marker": "grave_marker",
    "trade-workshop.dedicated-bakehouse": "bakehouse",
    "well.medieval": "well",
    "ale-brewhouse": "brewhouse",
    "trade-workshop.dedicated-wet-tannery": "tannery",
    "cemetery.high_stone_wall": "churchyard_wall",
    "trade-workshop.dedicated-metalwares": "metalwares",
    "trade-workshop.dedicated-smithy": "smithy",
    "trade-workshop.dedicated-cooperage": "cooperage",
    "trade-workshop.dedicated-horse-mill": "horsemill",
    "trade-workshop.dedicated-fishmongery": "fishmongery",
    "market-produce-stall": "marketproduce",
    "market-bread-stall": "marketbread",
    "trade-workshop.dedicated-lime-tile-yard": "limetile",
    "trade-workshop.dedicated-chandlery": "chandlery",
    "village-chapel": "chapel",
    "trade-workshop.dedicated-butchery": "butchery",
    "trade-workshop.dedicated-cutlery": "cutlery",
    "cemetery.mourning_cloister": "cemetery_gallery",
    "lych-gate": "lychgate",
    "churchyard-cross": "churchyard_cross",
    "market-grain-table": "marketgrain",
    "market-cross-canopied": "marketcross",
    "market-goods-booth": "marketcloth",
    "stone-cottage": "stonecottage",
    "town-church-large": "townchurch",
    "trade-workshop.dedicated-ropewalk": "ropewalk",
    "trade-workshop.dedicated-ropewalk-108": "ropewalk",
    "trade-workshop.dedicated-ropewalk-180": "ropewalk",
    "trade-workshop.dedicated-ropewalk-300": "ropewalk",
    "permanent-town-gallows": "gallows",
    "market-fish-table": "marketfish",
    "market-fish-booth": "marketfish",
    "guild-market-arcade": "guildhall",
    "early-printing-workshop": "printing",
    "guild-market-arcade-goods.textiles": "guildhall",
    "guild-market-arcade-goods.leather": "guildhall",
    "guild-market-arcade-goods.baking": "guildhall",
    "guild-market-arcade-goods.brewing": "guildhall",
    "guild-market-arcade-goods.victualling": "guildhall",
    "guild-market-arcade-goods.woodworking": "guildhall",
    "guild-market-arcade-goods.metallurgy": "guildhall",
    "guild-market-arcade-goods.glassware-pottery": "guildhall",
    "guild-market-arcade-goods.masonry": "guildhall",
    "guild-market-arcade-goods.book-trades": "guildhall",
}
OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "src", "buildings", "blender", "models"))


def build(model_id):
    common.check_version()
    module = importlib.import_module(MODELS[model_id])
    importlib.reload(module)
    if hasattr(module, "configure"):  # one script for several models (the ropewalk's lengths)
        module.configure(model_id)
    levels = getattr(module, "LEVELS", ("default",))
    for level in levels:
        common.reset_scene()
        started = time.time()
        if levels == ("default",):
            objects, colour_of, meta = module.build()
            name = f"{model_id}.json"
        else:
            objects, soot, meta = module.build(level)
            common.bake_ambient_occlusion(objects, rays=getattr(module, "AO_RAYS", 48), distance=getattr(module, "AO_DISTANCE", 1.5))
            colour_of = common.paint_of(module.SEED, soot)
            name = f"{model_id}.{level}.json"
        path = os.path.join(OUT_DIR, name)
        triangles = common.export_vertices(objects, colour_of, path, meta)
        print(f"[models] {model_id} {level}: {triangles} triangles in {time.time() - started:.1f}s -> {path}", flush=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    for model_id in argv or list(MODELS):
        build(model_id)


if __name__ == "__main__":
    main()
