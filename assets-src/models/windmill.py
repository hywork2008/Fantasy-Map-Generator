"""Post mill and tower mill (MV families `object.postMill`, `object.towerMill`), each as the body and its sails.

Designed from the record, not from any other MV model:
- Post mill: the windmill of medieval England from the late 12th century (Weedley, Yorkshire, about 1185) and the
  common type to the end of the period. The whole body (the buck), weatherboarded, carries the stones and the
  windshaft, and turns on a single upright post held by two crossed trees on the ground and four raking quarterbars;
  the miller turns it into the wind with the tailpole at the back, where a ladder rises to the door. Four common
  sails: a stock (whip) with a lattice of bars on which canvas is spread and reefed (Mills Archive, "Medieval mills and
  milling"; the Windmill Psalter of about 1270-80 draws the type).
- Tower mill: from the 14th century a fixed tower of masonry carried a cap that alone turned to the wind, with the
  windshaft and sails, again by a tailpole to the ground; the tower tapers, with a door and small windows.

CE turns the sails by the named group `sail-assembly` about the windshaft (facilityMeshes.ts), so each mill is two
models: the body and the sails about the hub (the sails cross as an X at rest). The earlier models' sizes, hub
heights and sail radii are kept (millDimensions.ts): post mill 14 x 13 x 15 m, hub 8.1 m, sails 6.3 m; tower mill
17 x 12 x 21 m, hub 12.2 m, sails 7.3 m.
"""

import math

import bmesh
from mathutils import Matrix

from kit import _link, box, cylinder, finish, log, mv, prism, slab
from masonry import sharp

MODEL_ID = "object.postMill"
SEED = 75
LEVELS = ("high",)  # CE draws the one default form
AO_DISTANCE = 1.5

OAK = {"rgb": (0.38, 0.29, 0.2), "vary": 0.14, "grime": 0.25, "freq": 6.0}
WEATHERBOARD = {"rgb": (0.52, 0.42, 0.3), "vary": 0.12, "streak": 0.2, "grime": 0.3, "freq": 4.0}
SHINGLE = {"rgb": (0.42, 0.38, 0.31), "vary": 0.14, "streak": 0.15, "grime": 0.0, "freq": 6.0}
STONE = {"rgb": (0.66, 0.62, 0.53), "vary": 0.14, "grime": 0.45, "streak": 0.25, "freq": 4.0}
DARK = {"rgb": (0.1, 0.09, 0.08), "vary": 0.0, "grime": 0.0, "ao": 0.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
CANVAS = {"rgb": (0.86, 0.81, 0.68), "vary": 0.05, "grime": 0.1, "freq": 4.0}
BAR = {"rgb": (0.6, 0.48, 0.32), "vary": 0.1, "grime": 0.0, "freq": 6.0}

KIND = "post"
SAILS = False
HUB = {"post": (8.1, 3.3), "tower": (12.2, 4.0)}  # hub height and hub z of the body
RADIUS = {"post": 6.3, "tower": 7.3}


def configure(model_id):
    global MODEL_ID, KIND, SAILS, SEED
    MODEL_ID = model_id
    KIND = "post" if "postMill" in model_id else "tower"
    SAILS = model_id.endswith("-sails")
    SEED = 75 + (KIND == "tower") * 2 + SAILS


def sails(objects, high):
    """Four common sails about the hub at the origin, crossing as an X, the canvas on the lattice before the stocks."""
    add = objects.append
    r = RADIUS[KIND]
    add(sharp(log("hub", (0, 0, -0.35), (0, 0, 0.35), 0.4, OAK, 12 if high else 6)))
    add(sharp(log("hub-cap", (0, 0, 0.35), (0, 0, 0.5), 0.25, IRON, 12 if high else 6)))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        part = []
        part.append(box(f"stock{i}", (-0.09, 0.0, -0.11), (0.09, r, 0.11), OAK))
        inner, w = 1.6, 1.4 if KIND == "post" else 1.55
        for k, x in enumerate((0.1, w / 2 + 0.05, w)):
            part.append(box(f"sail-bar{i}{k}", (x - 0.035, inner, 0.11), (x + 0.035, r - 0.1, 0.17), BAR))
        n = 10 if high else 5
        for j in range(n + 1):
            y = inner + (r - 0.1 - inner) * j / n
            part.append(box(f"sail-rung{i}{j}", (0.0, y - 0.03, 0.12), (w + 0.04, y + 0.03, 0.18), BAR))
        part.append(slab(f"canvas{i}", [(0.12, inner + 0.1, 0.2), (w - 0.02, inner + 0.1, 0.2), (w - 0.02, r - 0.25, 0.2),
                                        (0.12, r - 0.25, 0.2)], 0.012, CANVAS))
        for y in (0.6, 1.8, 3.2):
            part.append(box(f"stock-band{i}{y}", (-0.12, y, -0.14), (0.12, y + 0.12, 0.14), IRON))
        for obj in part:
            obj.data.transform(Matrix.Rotation(-a, 4, "Y"))  # about the windshaft (MV z), as three.js rotation.z = a
            add(sharp(obj))


def post_mill(objects, high):
    add = objects.append
    # The trestle: stone pads, two crosstrees, four quarterbars, the post.
    for s in (-1, 1):
        add(box(f"pad-x{s}", (s * 2.6 - 0.3, 0, -0.3), (s * 2.6 + 0.3, 0.35, 0.3), STONE))
        add(box(f"pad-z{s}", (-0.3, 0, s * 2.6 - 0.3), (0.3, 0.35, s * 2.6 + 0.3), STONE))
    add(box("crosstree-x", (-2.8, 0.35, -0.17), (2.8, 0.7, 0.17), OAK))
    add(box("crosstree-z", (-0.17, 0.7, -2.8), (0.17, 1.05, 2.8), OAK))
    add(box("post", (-0.3, 0.35, -0.3), (0.3, 4.4, 0.3), OAK))
    for ax, s in ((0, -1), (0, 1), (1, -1), (1, 1)):
        a = (s * 2.3, 0.75, 0.0) if ax == 0 else (0.0, 1.05, s * 2.3)
        b = (s * 0.3, 3.2, 0.0) if ax == 0 else (0.0, 3.2, s * 0.3)
        add(sharp(log(f"quarterbar{ax}{s}", a, b, 0.12, OAK, 6)))
    # The buck: weatherboarded body on the crown tree, pitched roof with its ridge front to back, the windshaft.
    x0, x1, z0, z1, y0, y1 = -1.85, 1.85, -2.5, 2.5, 4.4, 9.0
    add(box("crown-tree", (-2.0, 4.2, -0.25), (2.0, 4.45, 0.25), OAK))
    body = box("buck", (x0, y0, z0), (x1, y1, z1), WEATHERBOARD)
    body["max_edge"] = 1.0
    add(body)
    if high:
        for k in range(1, 24):
            y = y0 + (y1 - y0) * k / 24
            for name, lo, hi in (("w", (x0 - 0.02, y - 0.015, z0), (x0, y + 0.015, z1)), ("e", (x1, y - 0.015, z0), (x1 + 0.02, y + 0.015, z1)),
                                 ("b", (x0, y - 0.015, z0 - 0.02), (x1, y + 0.015, z0))):
                add(sharp(box(f"board-lap{name}{k}", lo, hi, OAK)))
    for x in (x0, x1):
        for z in (z0, z1):
            add(sharp(box(f"corner{x:+.0f}{z:+.0f}", (x - 0.06, y0, z - 0.06), (x + 0.06, y1, z + 0.06), OAK)))
    ridge = y1 + 1.6
    for side in (-1, 1):
        add(slab(f"roof{side}", [(0, ridge, z0 - 0.25), (0, ridge, z1 + 0.25), (side * (x1 + 0.25), y1 - 0.2, z1 + 0.25),
                                 (side * (x1 + 0.25), y1 - 0.2, z0 - 0.25)], 0.08, SHINGLE, up=True))
    for z, out in ((z1, 1), (z0, -1)):
        add(prism(f"gable{out}", [(x0, y1), (x1, y1), (0, ridge)], min(z, z - out * 0.06), max(z, z - out * 0.06), WEATHERBOARD))
    hub_y, hub_z = HUB["post"]
    add(sharp(log("windshaft", (0, hub_y, 1.9), (0, hub_y, hub_z - 0.3), 0.22, OAK, 8)))
    # The door at the back, its landing and ladder to the ground, the tailpole beside it.
    add(sharp(box("door", (-0.45, y0 + 0.05, z0 - 0.03), (0.45, y0 + 1.95, z0 - 0.01), DARK)))
    add(box("landing", (-0.8, y0 - 0.1, z0 - 1.0), (0.8, y0 + 0.06, z0), OAK))
    foot_z = -6.4
    for x in (-0.6, 0.6):
        add(sharp(log(f"ladder-side{x:+.1f}", (x, 0.05, foot_z), (x, y0, z0 - 1.0), 0.06, OAK, 6)))
    for k in range(13):
        t = (k + 0.5) / 13
        add(sharp(box(f"ladder-step{k}", (-0.6, 0.05 + (y0 - 0.05) * t - 0.04, foot_z + (z0 - 1.0 - foot_z) * t - 0.13),
                      (0.6, 0.05 + (y0 - 0.05) * t + 0.04, foot_z + (z0 - 1.0 - foot_z) * t + 0.13), OAK)))
    add(sharp(log("tailpole", (1.4, y0 + 0.2, z0), (1.9, 0.9, -6.3), 0.13, OAK, 8)))
    add(sharp(log("tailpole-bar", (1.3, 0.9, -6.3), (2.5, 0.9, -6.3), 0.07, OAK, 6)))


def tower_mill(objects, high):
    add = objects.append
    seg = 20 if high else 10
    h, r0, r1 = 11.7, 3.5, 2.25
    bm = bmesh.new()
    rings = []
    for r, y in ((r0, 0.0), (r1, h)):
        rings.append([bm.verts.new(mv(math.cos(2 * math.pi * k / seg) * r, y, math.sin(2 * math.pi * k / seg) * r)) for k in range(seg)])
    for k in range(seg):
        bm.faces.new([rings[0][k], rings[0][(k + 1) % seg], rings[1][(k + 1) % seg], rings[1][k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    tower = _link("tower", bm, STONE)
    tower["max_edge"] = 1.5
    add(tower)
    if high:
        for k in range(1, 14):
            y = h * k / 14
            r = r0 + (r1 - r0) * y / h
            add(sharp(cylinder(f"course{k}", (0, y - 0.015, 0), r + 0.01, 0.03, {"rgb": (0.5, 0.47, 0.42), "vary": 0.05, "grime": 0.0}, segments=seg)))
    # Door and windows set into the taper (dark recesses on the face), the curb at the top.
    def on_face(name, a, y0, y1, width):
        r = r0 + (r1 - r0) * ((y0 + y1) / 2) / h
        c, s = math.cos(a), math.sin(a)
        ym = (y0 + y1) / 2
        obj = box(name, (-width / 2, y0 - ym, -0.06), (width / 2, y1 - ym, 0.03), DARK)
        # Lean the recess with the tower's taper, then set it on the face at its height.
        lean = math.atan((r0 - r1) / h)
        obj.data.transform(Matrix.Rotation(-lean, 4, "X"))
        obj.data.transform(Matrix.Translation((c * (r - 0.02), -s * (r - 0.02), ym)) @ Matrix.Rotation(-a + math.pi / 2, 4, "Z"))
        add(sharp(obj))
    on_face("door", -math.pi / 2, 0.05, 2.2, 1.1)
    on_face("door-2", math.pi / 2, 0.05, 2.2, 1.1)
    for k, (a, y) in enumerate(((0.3, 4.2), (2.4, 6.8), (-2.0, 8.9), (-0.9, 5.6))):
        on_face(f"window{k}", a, y, y + 0.8, 0.5)
    add(sharp(cylinder("curb", (0, h, 0), r1 + 0.15, 0.25, OAK, segments=seg)))
    # The cap: a pointed timber cap boarded and shingled, the windshaft out to the front, the tailpole to the ground.
    bm = bmesh.new()
    capr, caph = r1 + 0.3, 2.7
    ring = [bm.verts.new(mv(math.cos(2 * math.pi * k / seg) * capr, h + 0.25, math.sin(2 * math.pi * k / seg) * capr)) for k in range(seg)]
    apex = bm.verts.new(mv(0, h + 0.25 + caph, 0))
    for k in range(seg):
        bm.faces.new([ring[k], ring[(k + 1) % seg], apex])
    bm.faces.new(list(reversed(ring)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    cap = _link("cap", bm, SHINGLE)
    cap["max_edge"] = 1.0
    add(cap)
    add(sharp(log("finial", (0, h + 0.25 + caph - 0.1, 0), (0, h + caph + 0.75, 0), 0.06, IRON, 6)))
    hub_y, hub_z = HUB["tower"]
    add(sharp(log("windshaft", (0, hub_y, 1.5), (0, hub_y, hub_z - 0.35), 0.23, OAK, 8)))
    add(sharp(box("cap-frame", (-0.5, hub_y - 0.4, 1.2), (0.5, hub_y + 0.3, 2.6), WEATHERBOARD)))
    add(sharp(log("tailpole", (0, h + 0.3, -2.4), (0, 1.15, -6.4), 0.12, OAK, 8)))
    add(sharp(log("tailpole-bar", (-0.7, 1.15, -6.4), (0.7, 1.15, -6.4), 0.07, OAK, 6)))
    for s in (-1, 1):
        add(sharp(log(f"tail-brace{s}", (s * 1.6, h + 0.3, -1.2), (0, 6.5, -4.3), 0.07, OAK, 6)))


def build(level="high"):
    high = level == "high"
    objects = []
    if SAILS:
        sails(objects, high)
    elif KIND == "post":
        post_mill(objects, high)
    else:
        tower_mill(objects, high)
    finish(objects, max_edge=1.0 if high else 99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": MODEL_ID.replace("-sails", ""), "seed": SEED, "level": level,
            "source": "assets-src/models/windmill.py"}
    return objects, [], meta
