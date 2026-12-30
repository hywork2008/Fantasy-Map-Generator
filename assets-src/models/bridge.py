"""Bridge parts (MV family `bridge.modular`): the repeated bays, piers and trestles CE lays across each river.

Designed from the record, not from any other MV model:
- Stone: the medieval town bridge of several arches on piers with pointed cutwaters toward the stream, the roadway
  between parapets with a coping; the arch rings of dressed voussoirs, the spandrels of coursed rubble (Old London
  Bridge of 1176-1209 on nineteen arches with starlings; Pont Valentré at Cahors, 1308-78; the English county bridges
  surveyed by Historic England's listing, e.g. segmental and pointed arches with cutwaters carried up as refuges).
- Timber: a plank deck on longitudinal stringers over trestle bents (posts with a cap and cross braces) set in the
  river bed, the handrail on posts; the common bridge where stone was dear and the crossing short.

CE builds each bridge to its crossing (modularBridge.ts): the bay length, the arch's rise, the pier width and height
and the deck width all change. So the parts are made at a canonical size and createModularBridge scales them (a
stone bay 12 m long under a 6 m deck with a 3 m arch, a pier 1.8 m wide and 1 m high, a timber bay 6 m long, a bent
for 2 m of drop, a post 1 m high); the parapet is its own part so its thickness never scales with the deck's width.
"""

import math

import bmesh

from kit import _link, box, cylinder, finish, log, mv, prism
from masonry import sharp

MODEL_ID = "bridge.modular-stone-bay"
PART = "stone-bay"
SEED = 100
LEVELS = ("low", "high")
AO_DISTANCE = 1.5

RUBBLE = {"rgb": (0.62, 0.58, 0.5), "vary": 0.18, "grime": 0.55, "streak": 0.3, "freq": 5.0}
ASHLAR = {"rgb": (0.7, 0.65, 0.55), "vary": 0.08, "grime": 0.4, "streak": 0.2, "freq": 4.0}
PAVING = {"rgb": (0.6, 0.57, 0.5), "vary": 0.14, "grime": 0.0, "freq": 3.0}
OAK = {"rgb": (0.42, 0.33, 0.24), "vary": 0.14, "grime": 0.25, "freq": 6.0}
WET_OAK = {"rgb": (0.3, 0.25, 0.19), "vary": 0.12, "grime": 0.0, "freq": 6.0}
JOINT = {"rgb": (0.42, 0.4, 0.36), "vary": 0.04, "grime": 0.0}

T = 0.45  # deck thickness
L, W = 12.0, 6.0  # canonical stone bay length and deck width
PIER = 1.8
RISE = 3.0
RING = 0.35


def configure(model_id):
    global MODEL_ID, PART, SEED
    MODEL_ID = model_id
    PART = model_id.split("-", 1)[1]
    SEED = 100 + ["stone-bay", "stone-arch", "stone-parapet", "stone-pier", "timber-bay", "timber-bent", "timber-post"].index(PART)


def stone_bay(objects, high):
    """The roadway of a stone bay: its slab, the paving, kerbs."""
    add = objects.append
    slab = box("deck", (-L / 2, -T, -W / 2), (L / 2, 0, W / 2), PAVING)
    slab["max_edge"] = 2.0
    add(slab)
    if high:
        for k in range(1, 18):
            x = -L / 2 + L * k / 18
            add(sharp(box(f"paving-joint{k}", (x - 0.01, 0, -W / 2 + 0.3), (x + 0.01, 0.006, W / 2 - 0.3), JOINT)))


def stone_parapet(objects, high):
    """One parapet the length of a stone bay, centred on z = 0: a wall 0.3 m thick and 0.95 m high with a coping."""
    add = objects.append
    wall = box("parapet", (-L / 2, 0, -0.15), (L / 2, 0.85, 0.15), RUBBLE)
    wall["max_edge"] = 1.5
    add(wall)
    add(box("coping", (-L / 2, 0.85, -0.19), (L / 2, 0.95, 0.19), ASHLAR))
    if high:
        for k in range(1, 12):
            x = -L / 2 + L * k / 12
            add(sharp(box(f"coping-joint{k}", (x - 0.008, 0.85, -0.195), (x + 0.008, 0.952, 0.195), JOINT)))


def stone_arch(objects, high):
    """The arch and spandrels under a stone bay: a segmental arch over the clear span between half piers, from the
    deck's underside (y = -T) down to the springing; the voussoirs proud on both faces."""
    add = objects.append
    run = (L - PIER) / 2
    radius = (run * run + RISE * RISE) / (2 * RISE)
    crown = -T - RING
    centre = crown - radius
    spring = crown - RISE
    theta = math.asin(run / radius)
    n = 16 if high else 8
    arc = [(-radius * math.sin(theta - 2 * theta * k / n), centre + radius * math.cos(theta - 2 * theta * k / n)) for k in range(n + 1)]
    outline = [(-L / 2, -T), (-L / 2, spring)] + [(x, y) for x, y in arc] + [(L / 2, spring), (L / 2, -T)]
    spandrel = prism("spandrel", list(reversed(outline)), -W / 2, W / 2, RUBBLE)
    spandrel["max_edge"] = 1.5
    add(spandrel)
    # Voussoirs on both faces, and the soffit of the arch.
    for side in (-1, 1):
        z0, z1 = sorted((side * W / 2, side * (W / 2 + 0.06)))
        for k in range(n):
            a0 = theta - 2 * theta * k / n + 0.004
            a1 = theta - 2 * theta * (k + 1) / n - 0.004
            pts = [(-radius * math.sin(a0), centre + radius * math.cos(a0)), (-(radius + RING) * math.sin(a0), centre + (radius + RING) * math.cos(a0)),
                   (-(radius + RING) * math.sin(a1), centre + (radius + RING) * math.cos(a1)), (-radius * math.sin(a1), centre + radius * math.cos(a1))]
            add(sharp(prism(f"voussoir{side}{k}", pts, z0, z1, ASHLAR)))
    # A string course at the deck's edge on both faces.
    for side in (-1, 1):
        z0, z1 = sorted((side * W / 2, side * (W / 2 + 0.1)))
        add(sharp(box(f"string{side}", (-L / 2, -T - 0.15, z0), (L / 2, -T + 0.05, z1), ASHLAR)))


def stone_pier(objects, high):
    """A pier 1 m high with its pointed cutwaters both ways, 1.8 m wide under a 6 m deck; CE stretches it to height."""
    add = objects.append
    h = PIER / 2
    # The body between the faces and a pointed cutwater at each end, up and down stream (+-z).
    body = box("pier", (-h, 0, -W / 2), (h, 1.0, W / 2), RUBBLE)
    body["max_edge"] = 99
    add(body)
    for s in (-1, 1):
        bm = bmesh.new()
        base = [(-h, s * W / 2), (h, s * W / 2), (0.0, s * (W / 2 + 0.8))]
        lo = [bm.verts.new(mv(x, 0.0, z)) for x, z in base]
        hi = [bm.verts.new(mv(x, 1.0, z)) for x, z in base]
        bm.faces.new(lo)
        bm.faces.new(list(reversed(hi)))
        for i in range(3):
            j = (i + 1) % 3
            bm.faces.new([lo[i], lo[j], hi[j], hi[i]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        cut = _link(f"cutwater{s}", bm, ASHLAR)
        add(sharp(cut))
    if high:
        for y in (0.33, 0.66):
            add(sharp(box(f"course{y}", (-h - 0.004, y - 0.008, -W / 2), (h + 0.004, y + 0.008, W / 2), JOINT)))


def timber_bay(objects, high):
    """A timber bay 6 m long under a 6 m deck: planks on stringers, the handrail on posts at both edges."""
    add = objects.append
    l = 6.0
    n = 24 if high else 1
    for k in range(n):
        x0 = -l / 2 + l * k / n
        add(sharp(box(f"plank{k}", (x0 + (0.01 if high else 0), -0.1, -W / 2), (x0 + l / n - (0.01 if high else 0), 0, W / 2), OAK)))
    for z in (-W / 2 + 0.3, -0.8, 0.8, W / 2 - 0.3):
        add(box(f"stringer{z:+.1f}", (-l / 2, -T, z - 0.15), (l / 2, -0.1, z + 0.15), WET_OAK))
    for side in (-1, 1):
        z = side * (W / 2 - 0.15)
        for x in (-l / 2 + 0.1, 0.0, l / 2 - 0.1):
            add(sharp(box(f"rail-post{side}{x:+.1f}", (x - 0.07, 0, z - 0.07), (x + 0.07, 0.95, z + 0.07), OAK)))
        for y in (0.45, 0.9):
            add(sharp(box(f"rail{side}{y}", (-l / 2, y - 0.06, z - 0.06), (l / 2, y + 0.06, z + 0.06), OAK)))
        if high:
            add(sharp(log(f"brace{side}a", (-l / 2, -0.8, z), (0, -1.6, z), 0.08, WET_OAK, 6)))
            add(sharp(log(f"brace{side}b", (0, -1.6, z), (l / 2, -0.8, z), 0.08, WET_OAK, 6)))


def timber_bent(objects, high):
    """A trestle bent under a 6 m deck: the cap beam at the top (y 0) and cross braces down 2 m."""
    add = objects.append
    add(box("cap", (-0.18, -0.24, -W / 2), (0.18, 0.0, W / 2), WET_OAK))
    z = W / 2 - 0.45
    for s in (-1, 1):
        add(sharp(log(f"brace{s}", (0, -2.0, s * z), (0, -0.2, -s * z), 0.08, WET_OAK, 6)))


def timber_post(objects, high):
    """A trestle post 1 m high from the river bed; CE stretches it to the bent."""
    post = cylinder("post", (0, 0, 0), 0.18, 1.0, WET_OAK, segments=8 if high else 6)
    objects.append(sharp(post))


def build(level="high"):
    high = level == "high"
    objects = []
    {"stone-bay": stone_bay, "stone-arch": stone_arch, "stone-parapet": stone_parapet, "stone-pier": stone_pier,
     "timber-bay": timber_bay, "timber-bent": timber_bent, "timber-post": timber_post}[PART](objects, high)
    finish(objects, max_edge=99 if not high else 1.5, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": "bridge.modular", "seed": SEED, "level": level, "source": "assets-src/models/bridge.py"}
    return objects, [], meta
