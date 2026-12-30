"""Fittings of the rear works (MV families `medieval.trade-workshop.rear-works.<trade>`): the furnaces, ovens, benches
and stock of the workshop a craftsman kept at the back of his burgage (docs/plan/ce-town-trade-rear-works.md).

The sources of each trade are those of the earlier layout (opusRearWorks.ts and the trades' own models in
mv-blender-models.md: §4 the bakehouse's oven, §10 the pewterer's furnace, §11 the smithy's hearth and anvil, §15 the
fishmonger's salt and stockfish, §20 the chandler's copper and dipping frame, §23 the butcher's beam and windlass,
§24 the cutler's grindstone). The shed itself changes with every plot and stays CE's (the kit's way, see
mv-blender-variable-kits.md §3); these fittings are made at a canonical size, each with its floor centre at the
origin and its front toward +z, and blenderRearWorks.ts places and stretches them to the layout. All parts are written
to one file per level: `rear-works-parts.<level>.json`, `{part: {positions, normals, colors, triangles}}`.
"""

import json
import math
import os

import bmesh
from mathutils import Matrix

import props
from kit import _link, box, cylinder, dome, finish, log, mv, prism
from masonry import sharp

MODEL_ID = "rear-works-parts"
SEED = 110
LEVELS = ("low", "high")
AO_DISTANCE = 0.8
PART = "oven"

BRICK = {"rgb": (0.55, 0.31, 0.22), "vary": 0.14, "grime": 0.3, "freq": 7.0}
PLASTER = {"rgb": (0.82, 0.77, 0.67), "vary": 0.07, "grime": 0.5, "freq": 3.0}
STONE = {"rgb": (0.62, 0.59, 0.53), "vary": 0.12, "grime": 0.2, "freq": 5.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.5, 0.4, 0.28), "vary": 0.12, "grime": 0.15, "freq": 5.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
DARK = {"rgb": (0.07, 0.06, 0.05), "vary": 0.0, "grime": 0.0, "ao": 0.0}
EMBER = {"rgb": (1.0, 0.5, 0.15), "vary": 0.1, "grime": 0.0, "ao": 0.0}
COPPER = {"rgb": (0.55, 0.32, 0.2), "vary": 0.08, "grime": 0.0, "ao": 0.6}
PEWTER = {"rgb": (0.64, 0.65, 0.64), "vary": 0.06, "grime": 0.0, "ao": 0.6}
TALLOW = {"rgb": (0.86, 0.8, 0.6), "vary": 0.05, "grime": 0.0, "ao": 0.5}
LEATHER = {"rgb": (0.34, 0.22, 0.14), "vary": 0.08, "grime": 0.0}
GLASS = {"rgb": (0.36, 0.5, 0.48), "vary": 0.1, "grime": 0.0, "ao": 0.5}
CHARCOAL = {"rgb": (0.1, 0.09, 0.09), "vary": 0.2, "grime": 0.0, "freq": 14.0}
SALT = {"rgb": (0.88, 0.87, 0.82), "vary": 0.05, "grime": 0.0, "freq": 20.0}
FISH = {"rgb": (0.6, 0.6, 0.56), "vary": 0.06, "grime": 0.0, "ao": 0.6}
STOCKFISH = {"rgb": (0.74, 0.66, 0.5), "vary": 0.1, "grime": 0.0, "freq": 8.0}
MEAT = {"rgb": (0.55, 0.2, 0.16), "vary": 0.1, "grime": 0.0, "freq": 6.0}
FAT = {"rgb": (0.86, 0.78, 0.64), "vary": 0.08, "grime": 0.0}
WATER = {"rgb": (0.2, 0.24, 0.23), "vary": 0.04, "grime": 0.0, "ao": 0.3}


def oven(o, high):
    """A domed brick oven 2 m across on its plinth, the mouth to the front; scaled across to each oven's size."""
    o.append(box("plinth", (-1.1, 0, -1.1), (1.1, 0.8, 1.1), BRICK))
    o.append(dome("dome", (0, 0.8, 0), 1.0, 1.0, 0.7, BRICK, segments=16 if high else 8, rings=4 if high else 2))
    o.append(sharp(box("mouth", (-0.3, 0.83, 0.95), (0.3, 1.17, 1.13), DARK)))
    o.append(sharp(box("mouth-arch", (-0.38, 1.17, 0.95), (0.38, 1.27, 1.14), BRICK)))


def forge(o, high):
    o.append(box("hearth", (-0.55, 0, -0.45), (0.55, 0.8, 0.45), BRICK))
    o.append(sharp(box("fire", (-0.2, 0.8, -0.05), (0.2, 0.84, 0.25), EMBER)))
    o.append(sharp(dome("coals", (0, 0.8, 0.05), 0.3, 0.25, 0.08, CHARCOAL, segments=8, rings=2)))
    o.append(prism("hood", [(-0.5, 1.5), (0.5, 1.5), (0.3, 2.3), (-0.3, 2.3)], -0.45, 0.25, PLASTER))


def furnace(o, high):
    o.append(box("furnace", (-0.45, 0, -0.45), (0.45, 1.0, 0.45), BRICK))
    o.append(sharp(box("furnace-mouth", (-0.18, 0.15, 0.45), (0.18, 0.45, 0.47), DARK)))
    o.append(sharp(cylinder("crucible", (0, 1.0, 0), 0.2, 0.25, IRON, segments=12 if high else 6)))
    o.append(sharp(cylinder("melt", (0, 1.25, 0), 0.17, 0.015, EMBER, segments=12 if high else 6)))


def copper(o, high):
    o.append(box("hearth", (-0.55, 0, -0.45), (0.55, 0.7, 0.45), BRICK))
    o.extend(props.vessel("copper", (0, 0.7, 0), 0.36, 0.4, 0.42, high, water=False))
    o.append(sharp(cylinder("tallow", (0, 1.05, 0), 0.38, 0.03, TALLOW, segments=12 if high else 6)))
    o.append(prism("hood", [(-0.5, 1.6), (0.5, 1.6), (0.3, 2.3), (-0.3, 2.3)], -0.45, 0.25, PLASTER))


def stove(o, high):
    o.append(box("stove", (-0.35, 0, -0.3), (0.35, 0.9, 0.3), BRICK))
    o.append(sharp(box("stove-mouth", (-0.12, 0.2, 0.3), (0.12, 0.42, 0.32), DARK)))
    o.append(sharp(cylinder("lead-pot", (0, 0.9, 0), 0.14, 0.14, IRON, segments=10 if high else 6)))


def chimney(o, high):
    """A brick stack 1 m high on a 1 m square, its flue open at the top; stretched to each stack."""
    stack = box("stack", (-0.5, 0, -0.5), (0.5, 0.96, 0.5), BRICK)
    stack["max_edge"] = 99
    o.append(stack)
    o.append(sharp(box("cap", (-0.56, 0.96, -0.56), (0.56, 1.0, 0.56), BRICK)))
    o.append(sharp(box("flue", (-0.25, 0.97, -0.25), (0.25, 1.001, 0.25), DARK)))


def bellows(o, high):
    """Lever bellows 0.75 m long, the nozzle toward +x, on a stand."""
    o.append(prism("bellows", [(-0.45, 0.62), (0.3, 0.75), (-0.45, 0.92)], -0.25, 0.25, LEATHER))
    o.append(sharp(log("nozzle", (0.25, 0.75, 0), (0.45, 0.72, 0), 0.03, IRON, 6)))
    o.append(box("stand", (-0.35, 0, -0.1), (-0.15, 0.62, 0.1), OAK))
    if high:
        o.append(sharp(box("board", (-0.48, 0.92, -0.27), (0.2, 0.95, 0.27), OAK)))
        o.append(sharp(log("lever", (-0.48, 0.95, 0), (-0.9, 1.4, 0), 0.03, OAK, 6)))


def anvil(o, high):
    o.append(cylinder("block", (0, 0, 0), 0.32, 0.55, OAK, segments=10 if high else 6))
    o.append(box("anvil", (-0.25, 0.55, -0.1), (0.2, 0.8, 0.1), IRON))
    o.append(prism("horn", [(0.2, 0.68), (0.45, 0.76), (0.2, 0.8)], -0.07, 0.07, IRON))


def tub(o, high):
    o.extend(props.vessel("tub", (0, 0, 0), 0.25, 0.28, 0.45, high, water=True))


def offal_tub(o, high):
    o.extend(props.vessel("tub", (0, 0, 0), 0.3, 0.34, 0.6, high, water=False))
    o.append(sharp(dome("offal", (0, 0.5, 0), 0.3, 0.3, 0.08, MEAT, segments=10, rings=2)))


def barrel(o, high):
    o.extend(props.cask("barrel", (0, 0, 0), "barrel", high))


def tun(o, high):
    o.extend(props.cask("tun", (0, 0, 0), "hogshead", high, lying="z"))


def table(o, high):
    """A trestle bench 1 m long and 0.6 m deep, its top at 0.85 m; stretched to each bench."""
    o.append(box("top", (-0.5, 0.8, -0.3), (0.5, 0.85, 0.3), BOARD))
    for x in (-0.38, 0.38):
        for s in (-1, 1):
            o.append(sharp(log(f"leg{x}{s}", (x + s * 0.12, 0.025, -0.2), (x, 0.8, -0.2), 0.025, OAK, 5)))
            o.append(sharp(log(f"leg{x}{s}b", (x + s * 0.12, 0.025, 0.2), (x, 0.8, 0.2), 0.025, OAK, 5)))
        o.append(sharp(box(f"head{x}", (x - 0.04, 0.72, -0.28), (x + 0.04, 0.8, 0.28), OAK)))


def mould(o, high):
    o.append(box("mould", (-0.15, 0, -0.12), (0.15, 0.06, 0.12), STONE))
    o.append(box("mould-top", (-0.15, 0.06, -0.12), (0.15, 0.12, 0.12), STONE))


def flagon(o, high):
    for k, (r, y0, y1) in enumerate(((0.07, 0.0, 0.16), (0.05, 0.16, 0.25), (0.06, 0.25, 0.28))):
        o.append(sharp(cylinder(f"flagon{k}", (0, y0, 0), r, y1 - y0, PEWTER, segments=10 if high else 6)))


def panel(o, high):
    o.append(sharp(box("glass", (-0.25, 0, -0.35), (0.25, 0.01, 0.35), GLASS)))
    if high:
        for z in (-0.17, 0.0, 0.17):
            o.append(sharp(box(f"came{z}", (-0.25, 0.01, z - 0.01), (0.25, 0.022, z + 0.01), IRON)))
        for x in (-0.12, 0.12):
            o.append(sharp(box(f"came-x{x}", (x - 0.01, 0.01, -0.35), (x + 0.01, 0.022, 0.35), IRON)))


def fish(o, high):
    o.append(sharp(dome("fish", (0, 0, 0), 0.07, 0.15, 0.04, FISH, segments=8, rings=2)))


def grind(o, high):
    """The grindstone turning in its water trough, with its crank."""
    o.append(box("trough", (-0.5, 0, -0.25), (0.5, 0.45, 0.25), BOARD))
    o.append(sharp(box("trough-water", (-0.44, 0.38, -0.2), (0.44, 0.42, 0.2), WATER)))
    o.append(sharp(log("stone", (0, 0.7, -0.07), (0, 0.7, 0.07), 0.4, STONE, 16 if high else 8)))
    o.append(sharp(log("axle", (0, 0.7, -0.3), (0, 0.7, 0.3), 0.03, IRON, 6)))
    o.append(sharp(log("crank", (0, 0.7, 0.3), (0, 0.95, 0.35), 0.025, IRON, 6)))


def woodstack(o, high):
    """Split firewood 1.6 m long and 0.9 m high between stakes, its length along x; stretched to each stack."""
    o.extend(props.woodpile("wood", -0.8, 0.8, -0.35, 0.35, 0.9, high, base=0.015, along="z", seed=4, stakes=True))


def heap(o, high):
    o.append(dome("heap", (0, 0, 0), 0.5, 0.5, 0.5, CHARCOAL, segments=12 if high else 6, rings=3 if high else 2))


def cullet(o, high):
    o.append(dome("heap", (0, 0, 0), 0.5, 0.5, 0.5, GLASS, segments=12 if high else 6, rings=3 if high else 2))


def crate(o, high):
    o.append(box("crate", (-0.35, 0, -0.25), (0.35, 0.6, 0.25), BOARD))
    if high:
        for y in (0.15, 0.45):
            o.append(sharp(box(f"batten{y}", (-0.36, y - 0.04, -0.26), (0.36, y + 0.04, 0.26), OAK)))


def came_rack(o, high):
    o.append(box("rack", (-0.05, 0.8, -0.7), (0.05, 2.0, 0.7), OAK))
    for k in range(5 if high else 2):
        z = -0.55 + k * (0.275 if high else 1.1)
        o.append(sharp(log(f"came{k}", (0.07, 1.95, z), (0.07, 0.9, z), 0.012, IRON, 4)))


def kneading(o, high):
    o.append(prism("trough", [(-0.35, 0.6), (0.35, 0.6), (0.4, 0.9), (-0.4, 0.9)], -0.6, 0.6, BOARD))
    for x in (-0.28, 0.28):
        for z in (-0.5, 0.5):
            o.append(sharp(box(f"leg{x}{z}", (x - 0.04, 0, z - 0.04), (x + 0.04, 0.6, z + 0.04), OAK)))


def peel(o, high):
    o.append(sharp(log("handle", (0, 0.1, 0), (0, 2.0, -0.4), 0.025, OAK, 6)))
    o.append(sharp(box("blade", (-0.15, 0.0, 0.0), (0.15, 0.35, 0.02), OAK)))


def dipping(o, high):
    """The dipping frame 1.8 m long: two trestles, broaches with rows of setting candles; stretched to each frame."""
    for x in (-0.9, 0.9):
        o.append(box(f"trestle{x}", (x - 0.05, 0, -0.25), (x + 0.05, 1.6, 0.25), OAK))
    for dz in ((-0.15, 0.0, 0.15) if high else (0.0,)):
        o.append(sharp(log(f"broach{dz}", (-0.9, 1.6, dz), (0.9, 1.6, dz), 0.015, OAK, 6)))
        n = 8 if high else 3
        for i in range(n):
            x = -0.75 + 1.5 * i / (n - 1)
            o.append(sharp(cylinder(f"candle{dz}{i}", (x, 1.28, dz), 0.015, 0.3, TALLOW, segments=5)))


def saltbin(o, high):
    o.append(box("bin", (-0.4, 0, -0.35), (0.4, 0.8, 0.35), BOARD))
    o.append(sharp(box("salt", (-0.34, 0.8, -0.29), (0.34, 0.84, 0.29), SALT)))


def rack(o, high):
    """A pole 2.4 m long at 2.2 m with stockfish hung from it; stretched to each pole."""
    o.append(sharp(log("pole", (-1.2, 2.2, 0), (1.2, 2.2, 0), 0.03, OAK, 6)))
    n = 8 if high else 3
    for i in range(n):
        x = -1.0 + 2.0 * i / (n - 1)
        o.append(sharp(box(f"fish{i}", (x - 0.06, 1.58, -0.01), (x + 0.06, 2.18, 0.01), STOCKFISH)))


def beam(o, high):
    o.append(sharp(log("beam", (-0.5, 2.35, 0), (0.5, 2.35, 0), 0.08, OAK, 8)))


def ellipsoid(name, centre, radii, paint, high):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12 if high else 6, v_segments=8 if high else 4, radius=1.0)
    for v in bm.verts:
        v.co.x, v.co.y, v.co.z = v.co.x * radii[0], v.co.y * radii[2], v.co.z * radii[1]
    bm.transform(Matrix.Translation(mv(*centre)))
    obj = sharp(_link(name, bm, paint, smooth=True))
    obj["sharp_angle"] = 80
    return obj


def beef(o, high):
    """A side of beef hung from the gambrel to dress: the red flesh, the white fat over the outside."""
    o.append(sharp(log("gambrel", (-0.22, 2.2, 0), (0.22, 2.2, 0), 0.02, IRON, 6)))
    o.append(sharp(log("hook", (0, 2.2, 0), (0, 2.1, 0), 0.015, IRON, 4)))
    o.append(ellipsoid("side", (0, 1.38, 0), (0.27, 0.72, 0.13), MEAT, high))
    o.append(ellipsoid("fat", (0, 1.45, -0.04), (0.25, 0.62, 0.1), FAT, high))


def windlass(o, high):
    o.append(sharp(log("roller", (-0.35, 0.95, 0), (0.35, 0.95, 0), 0.1, OAK, 10)))
    for x in (-0.38, 0.38):
        o.append(box(f"post{x}", (x - 0.04, 0, -0.06), (x + 0.04, 1.05, 0.06), OAK))
    o.append(sharp(log("handspike", (0.2, 0.95, 0), (0.2, 1.5, 0.1), 0.025, OAK, 5)))


def block(o, high):
    o.append(cylinder("block", (0, 0, 0), 0.38, 0.8, OAK, segments=12 if high else 6))
    if high:
        o.append(sharp(box("cleaver", (-0.16, 0.8, -0.06), (0.16, 0.82, 0.06), IRON)))


def scald(o, high):
    """The scalding trough 1.6 m long; stretched to each trough."""
    o.append(box("trough", (-0.8, 0, -0.32), (0.8, 0.65, 0.32), BOARD))
    o.append(sharp(box("water", (-0.72, 0.6, -0.25), (0.72, 0.63, 0.25), WATER)))


PARTS = {f.__name__: f for f in (oven, forge, furnace, copper, stove, chimney, bellows, anvil, tub, offal_tub, barrel, tun, table,
                                  mould, flagon, panel, fish, grind, woodstack, heap, cullet, crate, came_rack, kneading, peel,
                                  dipping, saltbin, rack, beam, beef, windlass, block, scald)}


def build(level="high"):
    high = level == "high"
    objects = []
    PARTS[PART](objects, high)
    finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": f"rear-works-part-{PART}", "family": "medieval.trade-workshop.rear-works", "seed": SEED, "level": level,
            "source": "assets-src/models/rearparts.py"}
    return objects, [], meta


def configure(model_id):
    global PART, SEED, MODEL_ID
    MODEL_ID = model_id
    PART = model_id.split(".", 1)[1]
    SEED = 110 + list(PARTS).index(PART)


def bundle(out_dir):
    """Gather the parts' files into one file per level and remove them."""
    for level in LEVELS:
        data = {}
        for name in PARTS:
            path = os.path.join(out_dir, f"rear-works-part.{name}.{level}.json")
            with open(path) as f:
                part = json.load(f)
            data[name] = {k: part[k] for k in ("positions", "normals", "colors", "triangles", "bounds")}
            os.remove(path)
        with open(os.path.join(out_dir, f"rear-works-parts.{level}.json"), "w") as f:
            json.dump(data, f, separators=(",", ":"))
