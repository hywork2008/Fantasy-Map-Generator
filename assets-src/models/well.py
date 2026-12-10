"""Town draw well (MV family `well.medieval`), the late medieval form for CE's squares and streets.

Designed from the record, not from any other MV model:
- The shaft: town wells of the later Middle Ages and after were round shafts lined with stone or brick (inner
  diameter 1.2-1.5 m) or square timber boxes (about 1 m inside), 5-9 m deep (M. Müller, "Wasserversorgung" in
  Berlin-Mitte, Landesdenkmalamt Berlin, Archäologentag 2008). Here a 1.2 m round shaft in a coursed stone curb.
- The head: the water was drawn with a bucket on a rope wound on a windlass (a drum on an axle turned by a crank)
  between two posts set beside the curb, under a small gabled roof that kept rain and dirt out of the shaft; a
  fully enclosed well-house was the rarer, grander form (e.g. the 14th-15th century well house in Northamptonshire,
  HER MNN108660: small, rectangular, gabled). Oak frame, cleft oak shingles.
- Town ordinance (e.g. a 1672 Berlin fire rule) kept a full bucket by each well; a second bucket stands on the curb.

The model keeps CE's well contract: the origin at the shaft's centre on the ground, inside the Codex well's 3.8 x
3.3 m footprint and 3.8 m height. The windlass runs along x; the roof slopes to the front and back.
"""

import math

import bmesh

from common import bake_ambient_occlusion, paint_of
from kit import _link, box, cylinder, finish, log, mv, slab

MODEL_ID = "well.medieval"
SEED = 7

PAVING = {"rgb": (0.6, 0.57, 0.51), "vary": 0.16, "grime": 0.25, "freq": 7.0}
CURB = {"rgb": (0.68, 0.65, 0.58), "vary": 0.12, "grime": 0.4, "streak": 0.15, "freq": 5.0}
COPING = {"rgb": (0.72, 0.69, 0.62), "vary": 0.1, "grime": 0.2, "freq": 6.0}
SHAFT = {"rgb": (0.05, 0.06, 0.06), "vary": 0.0, "grime": 0.0, "ao": 0.0}
OAK = {"rgb": (0.44, 0.32, 0.21), "vary": 0.12, "grime": 0.25, "freq": 6.0}
DARK_OAK = {"rgb": (0.3, 0.22, 0.15), "vary": 0.1, "grime": 0.1, "freq": 6.0}
SHINGLE = {"rgb": (0.47, 0.41, 0.34), "vary": 0.16, "streak": 0.25, "grime": 0.0, "freq": 8.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
ROPE = {"rgb": (0.66, 0.57, 0.4), "vary": 0.08, "grime": 0.0}
STAVE = {"rgb": (0.55, 0.41, 0.26), "vary": 0.12, "grime": 0.15, "freq": 14.0}

GROUND = 0.05
R_SHAFT, R_CURB, R_COPING = 0.6, 0.9, 0.98
CURB_TOP, COPING_TOP = 0.72, 0.84
POST_X, POST = 1.12, 0.2
RIDGE_Y, EAVE_Y, EAVE_Z, VERGE_X = 3.08, 2.3, 1.28, 1.52
AXLE_Y = 1.25


def blocks(name, r0, r1, y0, y1, paint, count=8, turn=0.0, gap=0.012, arc=3):
    """A course of `count` dressed blocks round the shaft, with open joints between them."""
    bm = bmesh.new()
    step = 2 * math.pi / count
    for b in range(count):
        a0 = turn + b * step + gap / r1
        a1 = turn + (b + 1) * step - gap / r1
        angles = [a0 + (a1 - a0) * i / arc for i in range(arc + 1)]
        rows = [[bm.verts.new(mv(r * math.cos(a), y, r * math.sin(a))) for a in angles]
                for r, y in ((r0, y0), (r1, y0), (r1, y1), (r0, y1))]
        for k in range(4):
            p, q = rows[k], rows[(k + 1) % 4]
            for i in range(arc):
                bm.faces.new([p[i], p[i + 1], q[i + 1], q[i]])
        bm.faces.new([rows[k][0] for k in range(4)])
        bm.faces.new([rows[k][-1] for k in reversed(range(4))])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = _link(name, bm, paint)
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def disc(name, r, y, paint, segments=16):
    """A level disc facing up."""
    bm = bmesh.new()
    verts = [bm.verts.new(mv(r * math.cos(2 * math.pi * i / segments), y, r * math.sin(2 * math.pi * i / segments)))
             for i in range(segments)]
    face = bm.faces.new(verts)
    face.normal_update()
    if face.normal.z < 0:
        face.normal_flip()
    obj = _link(name, bm, paint)
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def bucket(name, x, y, z, objects):
    """A staved bucket with two iron hoops and a bail."""
    body = cylinder(f"{name}-staves", (x, y, z), 0.17, 0.32, STAVE, segments=12)
    body["max_edge"] = 99
    objects.append(body)
    for h in (0.06, 0.25):
        hoop = cylinder(f"{name}-hoop{h}", (x, y + h, z), 0.178, 0.035, IRON, segments=12)
        hoop["max_edge"] = 99
        hoop["bevel"] = False
        objects.append(hoop)
    for a, b in (((x - 0.17, y + 0.3, z), (x - 0.08, y + 0.5, z)), ((x - 0.08, y + 0.5, z), (x + 0.08, y + 0.5, z)),
                 ((x + 0.08, y + 0.5, z), (x + 0.17, y + 0.3, z))):
        bail = log(f"{name}-bail", a, b, 0.012, IRON, segments=5)
        bail["max_edge"] = 99
        bail["bevel"] = False
        objects.append(bail)


def build():
    objects = []
    add = objects.append
    # Flagstone apron round the curb, with a little fall to shed spilt water.
    apron = box("apron", (-1.62, 0, -1.48), (1.62, GROUND, 1.48), PAVING)
    apron["bevel"] = False
    apron["max_edge"] = 0.35
    add(apron)
    # The shaft: dark water far down, seen past the inner face of the curb.
    add(disc("shaft", R_SHAFT + 0.01, GROUND + 0.02, SHAFT))
    # Curb: four courses of dressed stone, each turned half a block, and a projecting coping.
    courses = 4
    for c in range(courses):
        y0 = GROUND + (CURB_TOP - GROUND) * c / courses
        y1 = GROUND + (CURB_TOP - GROUND) * (c + 1) / courses
        add(blocks(f"curb-{c}", R_SHAFT, R_CURB - 0.008 * (c % 2), y0, y1 - 0.01, CURB, turn=(math.pi / 8) * (c % 2)))
    add(blocks("coping", R_SHAFT - 0.03, R_COPING, CURB_TOP, COPING_TOP, COPING, count=6, turn=0.2, gap=0.008, arc=4))

    # Frame: a post each side on a sole piece along z, braced to it; the posts carry the ridge beam, a tie beam
    # joins them under the roof, and two braces stiffen ridge and post.
    for side in (-1, 1):
        x = side * POST_X
        add(box(f"sole-{side}", (x - 0.12, GROUND, -0.75), (x + 0.12, GROUND + 0.18, 0.75), DARK_OAK))
        add(box(f"post-{side}", (x - POST / 2, GROUND, -POST / 2), (x + POST / 2, RIDGE_Y - 0.1, POST / 2), OAK))
        for dz in (-1, 1):
            brace = log(f"sole-brace-{side}{dz}", (x, GROUND + 0.16, dz * 0.62), (x, 0.82, dz * 0.08), 0.055, OAK, 6)
            brace["max_edge"] = 99
            add(brace)
        brace = log(f"ridge-brace-{side}", (x, 2.45, 0), (side * 0.55, RIDGE_Y - 0.14, 0), 0.05, OAK, 6)
        brace["max_edge"] = 99
        add(brace)
    add(box("tie-beam", (-POST_X - 0.1, EAVE_Y - 0.04, -0.09), (POST_X + 0.1, EAVE_Y + 0.14, 0.09), OAK))
    add(box("ridge-beam", (-VERGE_X, RIDGE_Y - 0.2, -0.1), (VERGE_X, RIDGE_Y, 0.1), OAK))
    # Rafters in pairs at the verges and over the posts, an eaves purlin along each side.
    slope = (RIDGE_Y - EAVE_Y) / EAVE_Z
    for x in (-VERGE_X + 0.08, -POST_X, POST_X, VERGE_X - 0.08):
        for dz in (-1, 1):
            rafter = log(f"rafter-{x:+.2f}{dz}", (x, RIDGE_Y - 0.06, 0), (x, EAVE_Y - 0.06, dz * EAVE_Z),
                         0.045, OAK, 6)
            rafter["max_edge"] = 99
            add(rafter)
    for dz in (-1, 1):
        z = dz * (EAVE_Z - 0.12)
        y = RIDGE_Y - slope * (EAVE_Z - 0.12) - 0.13
        add(box(f"purlin-{dz}", (-VERGE_X, y, z - 0.06), (VERGE_X, y + 0.11, z + 0.06), DARK_OAK))
    # Shingle roof on the rafters, and a ridge board over the joint.
    over = 0.1
    # Shingles in five lapped courses a side, each course's foot standing proud of the one below it.
    run, courses = EAVE_Z + over, 5
    for dz in (-1, 1):
        for c in range(courses):
            z0, z1 = run * c / courses, min(run, run * (c + 1) / courses + 0.06)
            lift = 0.035 * (courses - 1 - c) / (courses - 1)
            add(slab(f"roof-{dz}-{c}", [(-VERGE_X - over, RIDGE_Y - slope * z0 + lift, dz * z0),
                                        (VERGE_X + over, RIDGE_Y - slope * z0 + lift, dz * z0),
                                        (VERGE_X + over, RIDGE_Y - slope * z1 + lift + 0.025, dz * z1),
                                        (-VERGE_X - over, RIDGE_Y - slope * z1 + lift + 0.025, dz * z1)],
                     0.04, SHINGLE, up=True))
    for dz in (-1, 1):
        add(slab(f"ridge-board-{dz}", [(-VERGE_X - over, RIDGE_Y + 0.06, 0), (VERGE_X + over, RIDGE_Y + 0.06, 0),
                                       (VERGE_X + over, RIDGE_Y + 0.06 - slope * 0.16, dz * 0.16),
                                       (-VERGE_X - over, RIDGE_Y + 0.06 - slope * 0.16, dz * 0.16)], 0.03, DARK_OAK,
                 up=True))

    # Windlass: an axle through both posts, a drum with the rope wound on it, a crank outside the east post.
    axle = log("axle", (-POST_X - 0.16, AXLE_Y, 0), (POST_X + 0.22, AXLE_Y, 0), 0.07, OAK, 10)
    axle["max_edge"] = 99
    add(axle)
    drum = log("drum", (-0.5, AXLE_Y, 0), (0.5, AXLE_Y, 0), 0.15, DARK_OAK, 12)
    drum["max_edge"] = 99
    add(drum)
    coil = log("rope-coil", (-0.32, AXLE_Y, 0), (0.22, AXLE_Y, 0), 0.172, ROPE, 12)
    coil["max_edge"] = 99
    coil["bevel"] = False
    add(coil)
    for a, b, r in (((POST_X + 0.22, AXLE_Y, 0), (POST_X + 0.22, AXLE_Y - 0.4, 0), 0.03),
                    ((POST_X + 0.22, AXLE_Y - 0.4, 0), (POST_X + 0.45, AXLE_Y - 0.4, 0), 0.025)):
        crank = log("crank", a, b, r, IRON, 6)
        crank["max_edge"] = 99
        crank["bevel"] = False
        add(crank)
    handle = log("crank-handle", (POST_X + 0.3, AXLE_Y - 0.4, 0), (POST_X + 0.45, AXLE_Y - 0.4, 0), 0.04, OAK, 8)
    handle["max_edge"] = 99
    add(handle)
    # The rope runs off the front of the drum to a bucket hanging just above the curb.
    rope = log("rope", (0.22, AXLE_Y - 0.02, 0.17), (0.22, 1.05, 0.17), 0.016, ROPE, 5)
    rope["max_edge"] = 99
    rope["bevel"] = False
    add(rope)
    bucket("hanging-bucket", 0.22, 0.6, 0.17, objects)
    bucket("standing-bucket", -0.25, COPING_TOP, -0.8, objects)

    finish(objects, max_edge=0.8, bevel_width=0.015)
    bake_ambient_occlusion(objects, rays=64, distance=1.2)
    meta = {"id": MODEL_ID, "family": MODEL_ID, "seed": SEED, "source": "assets-src/models/well.py"}
    return objects, paint_of(SEED, []), meta
