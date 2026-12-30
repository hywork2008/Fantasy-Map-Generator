"""Timber harbour cranes (MV families `medieval.harbor-treadwheel-crane` and `medieval.harbor-winch-crane`,
docs/plan/mv-blender-variable-kits.md §4.2b).

CE sets each crane's reach, sheave height and hook height from the quay's cargo plan, so the jib, the post and the
ropes change with every crane: CE builds them from these parts (blenderHarborCrane.ts), the post and timbers stretched
to length, the ropes from unit lengths. The fixed parts are made at their own size: the stone plinth (the crane's
footprint in CE, x -3.7 to 2.5 m and 2 m to each side), the cross sills with their four raking struts, the treadwheel
or the hand winch, the post's cap, the sheave and the hook. MV frame: x along the jib, y up, z across.

Sources:
- The open post crane of the medieval quays: an oak post on cross sills braced by four raking struts (like a post
  mill's trestle), a jib carried on the post with a strut beneath it, a sheave at the jib head (the crane at Bruges in
  the Master of the St Lucy Legend's view, c. 1480-90; the crane of Lüneburg, first recorded 1330; Matthies, "Medieval
  treadwheels", Technology and Culture 33, 1992).
- The treadwheel: a wheel of about 3.4 m with two rims on spokes and a floor of treads between them, walked from inside,
  its axle carried on two trestles and the rope wound on the axle (Matthies 1992; the Guildford treadwheel crane).
- The hand winch: a drum on two A-frames turned by two iron cranks (the windlass of building sites in the Maciejowski
  Bible, c. 1250, and of smaller quays).

All parts are written to one file per level: `harbor-crane-parts.<level>.json`, `{part: {positions, normals, colors,
triangles, bounds}}`.
"""

import json
import math
import os

import bmesh
from mathutils import Matrix

from kit import _link, box, finish, mv, prism
from masonry import sharp

MODEL_ID = "harbor-crane-parts"
SEED = 170
LEVELS = ("low", "high")
AO_DISTANCE = 1.0
PART = "plinth"

STONE = {"rgb": (0.6, 0.57, 0.52), "vary": 0.12, "grime": 0.3, "freq": 4.0}
OAK = {"rgb": (0.42, 0.32, 0.22), "vary": 0.14, "grime": 0.2, "freq": 6.0, "streak": 0.3}
TREAD = {"rgb": (0.5, 0.4, 0.28), "vary": 0.14, "grime": 0.1, "freq": 7.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
ROPE = {"rgb": (0.62, 0.53, 0.38), "vary": 0.06, "grime": 0.0, "ao": 0.4}

WHEEL_X, WHEEL_Y, WHEEL_R = -2.0, 1.95, 1.7
# The wheel's middle across the jib's plane: it stands to one side, its drum on the axle in the plane (z = 0).
WHEEL_Z = 1.1
WINCH_X, WINCH_Y = -1.6, 1.05


def timber(name, a, b, size, paint=OAK, sides=4):
    """A squared timber from a to b (x, y, z), `size` across; set diamond-wise if sides is 4 with a turn of 45."""
    bm = bmesh.new()
    ax, ay, az = a
    bx, by, bz = b
    d = (bx - ax, by - ay, bz - az)
    length = math.sqrt(sum(c * c for c in d))
    r = size / 2 / math.cos(math.pi / sides)
    ring = [(r * math.cos(math.pi / sides + 2 * math.pi * k / sides), r * math.sin(math.pi / sides + 2 * math.pi * k / sides))
            for k in range(sides)]
    low = [bm.verts.new((u, v, 0.0)) for u, v in ring]
    high = [bm.verts.new((u, v, length)) for u, v in ring]
    bm.faces.new(list(reversed(low)))
    bm.faces.new(high)
    for k in range(sides):
        j = (k + 1) % sides
        bm.faces.new([low[k], low[j], high[j], high[k]])
    # Along local z, then turned to the MV direction a->b (Blender frame).
    start, end = mv(ax, ay, az), mv(bx, by, bz)
    direction = (end - start).normalized()
    rotation = direction.to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(start) @ rotation, verts=bm.verts[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint))


def ring_x(name, centre, radius, width, thick, segments, paint, z0, z1):
    """A wheel rim: a ring of `segments` blocks round x/y centre, between z0 and z1, `thick` deep radially."""
    objs = []
    cx, cy = centre
    for k in range(segments):
        a0, a1 = 2 * math.pi * k / segments, 2 * math.pi * (k + 1) / segments
        pts = [(cx + (radius - thick) * math.cos(a0), cy + (radius - thick) * math.sin(a0)),
               (cx + radius * math.cos(a0), cy + radius * math.sin(a0)),
               (cx + radius * math.cos(a1), cy + radius * math.sin(a1)),
               (cx + (radius - thick) * math.cos(a1), cy + (radius - thick) * math.sin(a1))]
        objs.append(sharp(prism(f"{name}{k}", pts, z0, z1, paint)))
    return objs


def plinth(o, high):
    """The crane's stone plinth, its footprint in CE: x -3.7 to 2.5 m, 2 m to each side, 0.25 m high, with a raised
    pad for each end of the cross sills."""
    o.append(box("plinth", (-3.7, 0, -2.0), (2.5, 0.22, 2.0), STONE))
    pads = [(-1.9, 0), (1.9, 0), (0, -1.9), (0, 1.9)]
    for i, (x, z) in enumerate(pads):
        o.append(sharp(box(f"pad{i}", (x - 0.3, 0.22, z - 0.3), (x + 0.3, 0.32, z + 0.3), STONE)))


def sills(o, high):
    """Cross sills on the pads, four raking struts to the post at 2.6 m, and the post's foot block between them."""
    o.append(timber("sill-x", (-2.0, 0.47, 0), (2.0, 0.47, 0), 0.3))
    o.append(timber("sill-z", (0, 0.77, -2.0), (0, 0.77, 2.0), 0.3))
    for i, (x, z) in enumerate(((-1.75, 0), (1.75, 0), (0, -1.75), (0, 1.75))):
        y = 0.62 if z == 0 else 0.92
        o.append(timber(f"strut{i}", (x, y, z), (x * 0.1, 2.6, z * 0.1), 0.22))
    if high:
        for i, (x, z) in enumerate(((-1.6, 0), (1.6, 0), (0, -1.6), (0, 1.6))):
            o.append(sharp(box(f"strap{i}", (x - 0.08, 0.6 if z == 0 else 0.9, z - 0.17), (x + 0.08, 0.68 if z == 0 else 0.98, z + 0.17), IRON)))


def post(o, high):
    """A metre of the oak post, 0.4 m square with chamfered arrises; CE stretches it from the sills to the jib."""
    o.append(timber("post", (0, 0, 0), (0, 1.0, 0), 0.4, OAK, 8 if high else 4))


def beam(o, high):
    """A metre of squared oak along +x, 0.28 m across; CE turns and stretches it into the jib and its strut."""
    o.append(timber("beam", (0, 0, 0), (1.0, 0, 0), 0.28, OAK, 8 if high else 4))


def cap(o, high):
    """The post's head: an iron-bound cap with the fairlead sheave over which the rope comes up from the drive."""
    o.append(sharp(box("cap", (-0.3, 0, -0.3), (0.3, 0.22, 0.3), OAK)))
    o.append(sharp(box("band", (-0.31, 0.03, -0.31), (0.31, 0.09, 0.31), IRON)))
    o.append(timber("fairlead-wheel", (-0.24, 0.32, -0.06), (-0.24, 0.32, 0.06), 0.36, OAK, 10 if high else 6))


def sheave(o, high):
    """A sheave: a grooved wheel 0.46 m across on its pin, its centre at the origin, open to view (its pin is carried
    by the jib head's cheek plates, or by a block's)."""
    seg = 14 if high else 8
    o.append(timber("wheel", (0, 0, -0.06), (0, 0, 0.06), 0.46, OAK, seg))
    o.append(timber("groove", (0, 0, -0.02), (0, 0, 0.02), 0.5, IRON, seg))
    o.append(timber("pin", (0, 0, -0.14), (0, 0, 0.14), 0.05, IRON, 6))


def jib_head(o, high):
    """The jib's head: a pair of iron cheek plates bolted to each side of the jib's end and running out beyond it to
    carry the sheave's pin, so the sheave stands clear in front of the timber and the rope runs over it without
    chafing on the jib (HY, 2026-12-30). The sheave's centre is the origin; the jib's end lies 0.42 m behind it."""
    for z in (-0.17, 0.17):
        # Bolted along the jib's end, then narrowing to a strap that reaches the pin, so the wheel shows.
        o.append(sharp(box(f"plate{z}", (-0.9, -0.15, z - 0.015), (-0.3, 0.15, z + 0.015), IRON)))
        o.append(sharp(prism(f"strap{z}", [(-0.3, -0.15), (-0.3, 0.15), (0.06, 0.05), (0.06, -0.05)], z - 0.015, z + 0.015,
                             IRON)))
        if high:
            for x in (-0.8, -0.58):
                o.append(timber(f"bolt{z}{x}", (x, 0.0, z - 0.04), (x, 0.0, z + 0.04), 0.05, IRON, 6))
    o.append(timber("pin", (0, 0, -0.2), (0, 0, 0.2), 0.05, IRON, 6))


def hook(o, high):
    """The lifting hook under its block; the rope comes down to the block's top at the origin."""
    o.append(sharp(box("block", (-0.1, -0.24, -0.08), (0.1, 0.0, 0.08), OAK)))
    o.append(timber("shank", (0, -0.24, 0), (0, -0.42, 0), 0.05, IRON, 6))
    seg = 8 if high else 5
    pts = []
    for k in range(seg + 1):
        t = math.pi * 1.25 * k / seg
        pts.append((0.12 * math.sin(t) - 0.0, -0.54 - 0.12 * math.cos(t) + 0.0))
    for k in range(seg):
        (x0, y0), (x1, y1) = pts[k], pts[k + 1]
        o.append(timber(f"hook{k}", (x0, y0, 0), (x1, y1, 0), 0.05, IRON, 6))
    o.append(timber("hook-top", (0, -0.42, 0), pts[0] + (0,), 0.05, IRON, 6))


def rope(o, high):
    """A metre of hemp rope along +y; CE stretches it between its ends."""
    o.append(timber("rope", (0, 0, 0), (0, 1.0, 0), 0.04, ROPE, 6 if high else 4))


def treadwheel(o, high):
    """The treadwheel, 3.4 m across and 1.4 m wide, walked from inside. It stands to one side of the jib's plane and
    its axle runs out across to the drum, which stands in that plane straight behind the post (z = 0): the rope winds
    off the drum in line with the post and the jib, front to back, and never across the wheel (the treadwheel crane of
    the medieval building site, its drum on the wheel's axle beside the frame; HY, from the illustration at
    buffaloah.com/a/DCTNRY/c/crane6.jpg)."""
    seg = 24 if high else 12
    spokes = 8 if high else 4
    for z in (WHEEL_Z - 0.7, WHEEL_Z + 0.7):
        o.extend(ring_x(f"rim{z}-", (WHEEL_X, WHEEL_Y), WHEEL_R, 0.12, 0.14, seg, OAK, z - 0.06, z + 0.06))
        for k in range(spokes):
            a = math.pi * k / spokes
            dx, dy = math.cos(a) * (WHEEL_R - 0.1), math.sin(a) * (WHEEL_R - 0.1)
            o.append(timber(f"spoke{z}{k}", (WHEEL_X - dx, WHEEL_Y - dy, z), (WHEEL_X + dx, WHEEL_Y + dy, z), 0.1))
    for k in range(seg):
        a = 2 * math.pi * (k + 0.5) / seg
        x, y = WHEEL_X + math.cos(a) * (WHEEL_R - 0.17), WHEEL_Y + math.sin(a) * (WHEEL_R - 0.17)
        # A tread board across the rims; square in section at Low, the same width at High.
        o.append(timber(f"tread{k}", (x, y, WHEEL_Z - 0.76), (x, y, WHEEL_Z + 0.76), min(0.18, math.pi * WHEEL_R / seg * 0.9),
                        TREAD))
    # The axle from the bearing beyond the drum, through the drum and the wheel, to the bearing beyond the wheel.
    o.append(timber("axle", (WHEEL_X, WHEEL_Y, -0.62), (WHEEL_X, WHEEL_Y, WHEEL_Z + 0.9), 0.26, OAK, 8 if high else 6))
    o.append(timber("drum", (WHEEL_X, WHEEL_Y, -0.32), (WHEEL_X, WHEEL_Y, 0.32), 0.42, OAK, 10 if high else 6))
    o.append(timber("wound-rope", (WHEEL_X, WHEEL_Y, -0.24), (WHEEL_X, WHEEL_Y, 0.24), 0.48, ROPE, 10 if high else 6))
    for z in (-0.5, WHEEL_Z + 0.82):
        for dx in (-0.55, 0.55):
            o.append(timber(f"trestle{z}{dx}", (WHEEL_X + dx, 0.22, z), (WHEEL_X, WHEEL_Y + 0.1, z), 0.16))
        o.append(sharp(box(f"bearing{z}", (WHEEL_X - 0.18, WHEEL_Y - 0.2, z - 0.08), (WHEEL_X + 0.18, WHEEL_Y + 0.25, z + 0.08), OAK)))


def winch(o, high):
    """The hand winch: a drum 0.5 m across on two A-frames, an iron crank each end, the rope wound in the middle."""
    seg = 10 if high else 6
    o.append(timber("drum", (WINCH_X, WINCH_Y, -0.7), (WINCH_X, WINCH_Y, 0.7), 0.5, OAK, seg))
    o.append(timber("wound-rope", (WINCH_X, WINCH_Y, -0.3), (WINCH_X, WINCH_Y, 0.3), 0.56, ROPE, seg))
    for z in (-0.8, 0.8):
        for dx in (-0.45, 0.45):
            o.append(timber(f"leg{z}{dx}", (WINCH_X + dx, 0.22, z), (WINCH_X, WINCH_Y + 0.12, z), 0.14))
        o.append(timber(f"rail{z}", (WINCH_X - 0.3, 0.6, z), (WINCH_X + 0.3, 0.6, z), 0.1))
        s = 1 if z > 0 else -1
        o.append(timber(f"crank{z}", (WINCH_X, WINCH_Y, z + s * 0.08), (WINCH_X, WINCH_Y + 0.45, z + s * 0.08), 0.06, IRON, 6))
        o.append(timber(f"grip{z}", (WINCH_X, WINCH_Y + 0.45, z + s * 0.08), (WINCH_X, WINCH_Y + 0.45, z + s * 0.4), 0.06, OAK, 6))


PARTS = {f.__name__.replace("_", "-"): f for f in (plinth, sills, post, beam, cap, sheave, jib_head, hook, rope,
                                                   treadwheel, winch)}


def build(level="high"):
    high = level == "high"
    objects = []
    PARTS[PART](objects, high)
    finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": f"harbor-crane-part-{PART}", "family": "medieval.harbor-crane", "seed": SEED, "level": level,
            "source": "assets-src/models/crane.py"}
    return objects, [], meta


def configure(model_id):
    global PART, SEED, MODEL_ID
    MODEL_ID = model_id
    PART = model_id.split(".", 1)[1]
    SEED = 170 + list(PARTS).index(PART)


def bundle(out_dir):
    """Gather the parts' files into one file per level and remove them."""
    for level in LEVELS:
        data = {}
        for name in PARTS:
            path = os.path.join(out_dir, f"harbor-crane-part.{name}.{level}.json")
            with open(path) as f:
                part = json.load(f)
            data[name] = {k: part[k] for k in ("positions", "normals", "colors", "triangles", "bounds")}
            os.remove(path)
        with open(os.path.join(out_dir, f"harbor-crane-parts.{level}.json"), "w") as f:
            json.dump(data, f, separators=(",", ":"))
