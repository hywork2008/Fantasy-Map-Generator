"""Market-town parish church (MV family `medieval.town-church-parish`), the late medieval form.

Designed from the record, not from any other MV model:
- The principal church of a small market town: a west tower, an aisleless nave, a lower and narrower chancel and a
  south porch over the main door. Sussex churches keep this form with a low west tower under a pyramidal tiled cap:
  East Chiltington ("chancel, nave and small west tower with pyramidal tiled roof", Historic England list entry
  1043970), Newick (early 15th-century tower with a pyramidal cap) and Hamsey (tower of the last years of the 14th
  century, its pyramidal roof behind an early 16th-century parapet) (Victoria County History, Sussex vol. 7).
- Rubble walls with dressed quoins and buttresses between the bays; two-light windows in the nave, three lights in
  the east window; a gabled porch with an outer arch and benches; a louvred belfry stage.

CE's contract (townChurch.ts `MARKET_TOWN_PARISH_CHURCH` and `townChurchEntrances`): west front at -x with the tower
door, the south porch at +z in the third bay; the four-bay nave 12.8 x 7 m, the chancel 4.4 x 5 m, the 4.2 m tower of
7 + 2.6 m under a 3.2 m pyramid, the 3 x 2.7 m porch; the plan of the earlier model (21.845 x 10.54 m, centred).
"""

import math

import bmesh

from burgage import roof as pitched
from chapel import ASHLAR, GLASS, IRON, RUBBLE, TILE, cross, opening, quoins
from kit import _link, box, cut, finish, mv, prism, prism_z
from masonry import arch_wall, sharp

MODEL_ID = "town-church-parish"
SEED = 14
LEVELS = ("low", "high")
LOUVRE = {"rgb": (0.3, 0.25, 0.19), "vary": 0.08, "grime": 0.0}

DX, DZ = -6.65, -1.3  # the contract's frame (nave west end at x 0, nave axis at z 0) to the centred model
NX0, NX1, NH, NT = 0 + DX, 12.8 + DX, 3.5, 0.8  # nave
CX1, CH, CT = 17.2 + DX, 2.5, 0.7  # chancel
TX0, TX1, TH = 0.3 - 4.2 + DX, 0.3 + DX, 2.1  # tower
N_EAVE, N_RIDGE, C_EAVE, C_RIDGE = 5.0, 8.0, 4.0, 6.2
T_TOP, T_PEAK = 9.6, 12.8
PX, PW, PD = (2.5 * 3.2) + DX, 3.0, 2.7  # porch centre x, width, depth
P_EAVE, P_RIDGE = 3.2, 4.8
XMIN, XMAX, ZMIN, ZMAX = -10.9225, 10.9225, -5.27, 5.27


def z_(z):
    return z + DZ


def pyramid(name, x0, x1, z0, z1, y0, apex, over, paint):
    """A four-sided tiled cap over the tower: its eaves `over` past the walls."""
    bm = bmesh.new()
    corners = [(x0 - over, z0 - over), (x1 + over, z0 - over), (x1 + over, z1 + over), (x0 - over, z1 + over)]
    s = (apex - y0) / ((x1 - x0) / 2)
    y_eave = y0 - s * over
    base = [bm.verts.new(mv(x, y_eave, z)) for x, z in corners]
    top = bm.verts.new(mv((x0 + x1) / 2, apex, (z0 + z1) / 2))
    under = [bm.verts.new(mv(x, y_eave - 0.12, z)) for x, z in corners]
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new([base[i], base[j], top])
        bm.faces.new([base[j], base[i], under[i], under[j]])
    bm.faces.new(list(reversed(under)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = _link(name, bm, paint)
    obj["max_edge"] = 1.2
    return obj


def buttress(name, x, z, along, out, height, objects, depth=0.47, width=0.55):
    """A stepped buttress at (x, z) on a wall facing `out` along `along` ('z' for the side walls, 'x' for the ends)."""
    add = objects.append
    for k, (y0, y1, d) in enumerate(((0, height * 0.55, depth), (height * 0.55, height, depth * 0.62))):
        if along == "z":
            add(box(f"{name}-{k}", (x - width / 2, y0, min(z, z + out * d)), (x + width / 2, y1, max(z, z + out * d)), RUBBLE if k == 0 else ASHLAR))
        else:
            add(box(f"{name}-{k}", (min(x, x + out * d), y0, z - width / 2), (max(x, x + out * d), y1, z + width / 2), RUBBLE if k == 0 else ASHLAR))
    # The weathered set-off at the top of each stage.
    for y, d in ((height * 0.55, depth), (height, depth * 0.62)):
        if along == "z":
            add(prism_z(f"{name}-weather{y:.1f}", [(z, y), (z + out * d, y), (z, y + d * 0.8)] if out > 0 else
                        [(z + out * d, y), (z, y), (z, y + d * 0.8)], x - width / 2, x + width / 2, ASHLAR))
        else:
            pts = [(x, y), (x + out * d, y), (x, y + d * 0.8)]
            add(prism(f"{name}-weather{y:.1f}", sorted(pts, key=lambda p: (p[1], p[0] * out)), z - width / 2, z + width / 2, ASHLAR))


def two_light(name, wall, axis, face, out, thick, u, sill, spring, objects, high, lights=2, width=0.42, gap=0.22):
    """Lancets side by side under one hood: the two- and three-light windows."""
    n = lights
    total = n * width + (n - 1) * gap
    for k in range(n):
        c = u - total / 2 + width / 2 + k * (width + gap)
        opening(f"{name}-{k}", wall, axis, face, out, thick, c, width, sill, spring, "glass", objects, high)


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    nz0, nz1 = z_(-NH), z_(NH)
    cz0, cz1 = z_(-CH), z_(CH)
    tz0, tz1 = z_(-TH), z_(TH)
    # Plinths.
    add(box("nave-plinth", (NX0, 0, nz0 - 0.06), (NX1, 0.35, nz1 + 0.06), ASHLAR))
    add(box("chancel-plinth", (NX1, 0, cz0 - 0.06), (CX1 + 0.06, 0.35, cz1 + 0.06), ASHLAR))
    add(box("tower-plinth", (TX0 - 0.06, 0, tz0 - 0.06), (TX1, 0.35, tz1 + 0.06), ASHLAR))
    # Walls.
    south = box("nave-south", (NX0, 0, nz1 - NT), (NX1, N_EAVE, nz1), RUBBLE)
    north = box("nave-north", (NX0, 0, nz0), (NX1, N_EAVE, nz0 + NT), RUBBLE)
    east = prism_z("nave-east", [(nz0, 0), (nz1, 0), (nz1, N_EAVE), (z_(0), N_RIDGE), (nz0, N_EAVE)], NX1 - NT, NX1, RUBBLE)
    west = prism_z("nave-west", [(nz0, 0), (nz1, 0), (nz1, N_EAVE), (z_(0), N_RIDGE), (nz0, N_EAVE)], NX0, NX0 + NT, RUBBLE)
    c_south = box("chancel-south", (NX1, 0, cz1 - CT), (CX1, C_EAVE, cz1), RUBBLE)
    c_north = box("chancel-north", (NX1, 0, cz0), (CX1, C_EAVE, cz0 + CT), RUBBLE)
    c_east = prism_z("chancel-east", [(cz0, 0), (cz1, 0), (cz1, C_EAVE), (z_(0), C_RIDGE), (cz0, C_EAVE)], CX1 - CT, CX1, RUBBLE)
    tower = box("tower", (TX0, 0, tz0), (TX1, T_TOP, tz1), RUBBLE)
    for w in (south, north, east, west, c_south, c_north, c_east, tower):
        w["max_edge"] = 1.2 if high else 99
    # Nave windows (two lights) in the bays; the third bay of the south wall has the door inside the porch.
    bays = [NX0 + 1.6 + 3.2 * k for k in range(4)]
    for k, x in enumerate(bays):
        two_light(f"n-win{k}", north, "x", nz0, -1, NT, x, 2.3, 3.7, objects, high)
        if abs(x - PX) > 0.5:
            two_light(f"s-win{k}", south, "x", nz1, 1, NT, x, 2.3, 3.7, objects, high)
    opening("s-door", south, "x", nz1, 1, NT, PX, 1.2, 0.35, 1.95, "door", objects, high)
    # Chancel: a light each side, three lights in the east wall.
    opening("cs-win", c_south, "x", cz1, 1, CT, NX1 + 2.2, 0.45, 1.8, 3.0, "glass", objects, high)
    opening("cn-win", c_north, "x", cz0, -1, CT, NX1 + 2.2, 0.45, 1.8, 3.0, "glass", objects, high)
    two_light("e-win", c_east, "z", CX1, 1, CT, z_(0), 1.6, 3.0, objects, high, lights=3)
    # Tower: west door with a window over it, louvred two-light belfry openings on all four faces.
    opening("t-door", tower, "z", TX0, -1, 0.9, z_(0), 1.5, 0.35, 1.2, "door", objects, high)
    opening("t-win", tower, "z", TX0, -1, 0.9, z_(0), 0.5, 4.2, 5.2, "glass", objects, high)
    for side, (axis, face, out, u) in enumerate((("z", TX0, -1, z_(0)), ("x", tz0, -1, (TX0 + TX1) / 2), ("x", tz1, 1, (TX0 + TX1) / 2))):
        for k, du in enumerate((-0.4, 0.4)):
            name = f"belfry{side}{k}"
            a, b = u + du - 0.22, u + du + 0.22
            lo, hi = ((a, 7.5, min(face, face - out * 0.9) - 0.01), (b, 9.0, max(face, face - out * 0.9) + 0.01)) if axis == "x" else (
                (min(face, face - out * 0.9) - 0.01, 7.5, a), (max(face, face - out * 0.9) + 0.01, 9.0, b))
            cut(tower, lo, hi)
            for j in range(5 if high else 2):
                y = 7.65 + j * (0.28 if high else 0.6)
                m = face - out * 0.45
                lo2, hi2 = ((a, y, m - 0.02), (b, y + 0.06, m + 0.06)) if axis == "x" else ((m - 0.02, y, a), (m + 0.06, y + 0.06, b))
                add(sharp(box(f"{name}-louvre{j}", lo2, hi2, LOUVRE)))
            dark_lo, dark_hi = ((a, 7.5, m - 0.2), (b, 9.0, m - 0.18)) if axis == "x" else ((m - 0.2, 7.5, a), (m - 0.18, 9.0, b))
            add(sharp(box(f"{name}-dark", dark_lo, dark_hi, GLASS)))
    add(sharp(box("tower-string", (TX0 - 0.06, 7.3, tz0 - 0.06), (TX1 + 0.02, 7.42, tz1 + 0.06), ASHLAR)))
    add(sharp(box("tower-cornice", (TX0 - 0.08, T_TOP - 0.15, tz0 - 0.08), (TX1 + 0.08, T_TOP, tz1 + 0.08), ASHLAR)))
    objects.extend([south, north, east, west, c_south, c_north, c_east, tower])
    # Buttresses: between the nave bays on both sides, angle buttresses at the tower's west corners and the chancel's
    # east corners, which give the plan its ends.
    for x in bays[:-1]:
        xb = x + 1.6
        buttress(f"bn{xb:+.1f}", xb, nz0, "z", -1, 3.8, objects, depth=nz0 - ZMIN)
        if abs(xb - PX) > 2.0:
            buttress(f"bs{xb:+.1f}", xb, nz1, "z", 1, 3.8, objects, depth=0.47)
    for z in (tz0 + 0.3, tz1 - 0.3):
        buttress(f"bt{z:+.1f}", TX0, z, "x", -1, 6.0, objects, depth=TX0 - XMIN)
    for z in (cz0 + 0.3, cz1 - 0.3):
        buttress(f"bc{z:+.1f}", CX1, z, "x", 1, 3.2, objects, depth=XMAX - CX1)
    if high:
        for s, zz in ((-1, nz0), (1, nz1)):
            quoins(f"nave-quoin{s}", NX1, zz, 1, s, N_EAVE, objects)
            quoins(f"tower-quoin{s}", TX0, tz0 if s < 0 else tz1, -1, s, T_TOP, objects)
    # The south porch: walls, the outer arch, benches, its roof along z, and the step that gives the plan its south line.
    px0, px1, pz0, pz1 = PX - PW / 2, PX + PW / 2, nz1, nz1 + PD
    pt = 0.45
    for x0, x1 in ((px0, px0 + pt), (px1 - pt, px1)):
        add(box(f"porch-side{x0:+.1f}", (x0, 0, pz0), (x1, P_EAVE, pz1), RUBBLE))
        add(box(f"porch-bench{x0:+.1f}", (x0 + (pt if x0 < PX else -0.4), 0, pz0 + 0.2), (x1 + (0.4 if x0 < PX else -pt), 0.45, pz1 - 0.4), ASHLAR))
    front = prism("porch-front", [(px0, 0), (px1, 0), (px1, P_EAVE), (PX, P_RIDGE), (px0, P_EAVE)], pz1 - pt, pz1, RUBBLE)
    cut(front, (PX - 0.85, 0.35, pz1 - pt - 0.01), (PX + 0.85, 2.6, pz1 + 0.01))
    add(front)
    arch = arch_wall("porch-arch", PX - 0.85, PX + 0.85, 1.65, 2.6, pz1 - pt, pz1, ASHLAR, k=0.75)
    add(arch)
    pitched("porch", "z", pz0 - 0.3, pz1, px0, px1, P_EAVE, P_RIDGE, 0.15, 0.12, objects, high)
    add(box("porch-step", (PX - 1.0, 0, pz1), (PX + 1.0, 0.2, ZMAX), ASHLAR))
    add(box("porch-floor", (px0 + pt, 0, pz0), (px1 - pt, 0.35, pz1), ASHLAR))
    # Roofs and copings, gable crosses, the tower's pyramid with a weathervane.
    pitched("nave", "x", NX0 + NT / 2, NX1, nz0, nz1, N_EAVE, N_RIDGE, 0.25, 0.0, objects, high)
    pitched("chancel", "x", NX1 - 0.2, CX1, cz0, cz1, C_EAVE, C_RIDGE, 0.25, 0.12, objects, high)
    cross("nave-cross", NX1 - NT / 2, N_RIDGE + 0.12, z_(0), objects)
    cross("chancel-cross", CX1 - CT / 2, C_RIDGE + 0.12, z_(0), objects)
    add(pyramid("tower-cap", TX0, TX1, tz0, tz1, T_TOP, T_PEAK, 0.2, TILE))
    add(sharp(box("vane-rod", (-0.03 + (TX0 + TX1) / 2, T_PEAK, z_(0) - 0.03), (0.03 + (TX0 + TX1) / 2, T_PEAK + 0.9, z_(0) + 0.03), IRON)))
    finish(objects, max_edge=1.2 if high else 99, bevel_width=0.015 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/townparish.py"}
    return objects, [], meta
