"""Leper hospital by a road out of a German town (MV family `medieval.leper-hospital`), 14th-16th century.

Designed from the record, not from any other MV model (docs/plan/ce-meshless-european-waysides.md §5):
- The parts are those Scheutz and Weiss give for the houses of Austria: a house for the sick, a farm building, a chapel
  of stone (often a single room), a well of its own, a garden and a wall, fence or ditch round them all; houses and farm
  buildings were often half-timbered, and one at Mittersill was stone below and timber above. An alms box stood by the
  road. Most held four to ten people.
- The house for the sick is cut down from the one at Schaffhausen (1470): two storeys, timber-framed, the upper one
  jettied by 0.4 m, under a tall roof. That house measured about 23 x 14 m; this one, for fewer people, 14 x 7.5 m.
- Men and women were kept apart, so the house has two doors. That, the measures of the rest and the lay-out of the yard
  are assumptions.

+z faces the road. The yard fills 30 x 24 m.
"""

import math

import props
from chapel import opening
from frame import framed_wall, piece
from kit import box, cut, finish, log, mv, prism, prism_z, slab
from masonry import chamfered_square, sharp, stack

MODEL_ID = "leper-hospital"
SEED = 67
LEVELS = ("low", "high")
AO_DISTANCE = 1.5

EARTH = {"rgb": (0.56, 0.48, 0.36), "vary": 0.12, "grime": 0.0, "freq": 0.9}
PATH = {"rgb": (0.64, 0.57, 0.45), "vary": 0.12, "grime": 0.0, "freq": 2.0}
RUBBLE = {"rgb": (0.6, 0.56, 0.48), "vary": 0.2, "grime": 0.5, "streak": 0.25, "freq": 6.0}
COPING = {"rgb": (0.66, 0.62, 0.53), "vary": 0.14, "grime": 0.0, "streak": 0.2, "freq": 5.0}
RENDER = {"rgb": (0.8, 0.75, 0.64), "vary": 0.07, "grime": 0.5, "streak": 0.2, "freq": 2.5}
TILE = {"rgb": (0.55, 0.33, 0.24), "vary": 0.16, "streak": 0.18, "grime": 0.0, "freq": 3.0}
RIDGE = {"rgb": (0.45, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
SHINGLE = {"rgb": (0.44, 0.38, 0.31), "vary": 0.16, "streak": 0.25, "grime": 0.0, "freq": 5.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
BOARD = {"rgb": (0.47, 0.37, 0.26), "vary": 0.13, "grime": 0.25, "streak": 0.2, "freq": 5.0}
PANE = {"rgb": (0.42, 0.44, 0.38), "vary": 0.08, "grime": 0.0, "ao": 0.5}
IRON = {"rgb": (0.2, 0.19, 0.18), "vary": 0.05, "grime": 0.0}
SOIL = {"rgb": (0.36, 0.28, 0.2), "vary": 0.18, "grime": 0.0, "freq": 6.0}
GREEN = {"rgb": (0.36, 0.45, 0.22), "vary": 0.25, "grime": 0.0, "freq": 7.0}

HX, HZ = 15.0, 12.0
WALL_Z = 11.3  # the front wall's outer face: the alms box stands before it
GATE = (-2.6, 0.4)
PITCH = math.tan(math.radians(50))


def roof(name, axis, a0, a1, centre, half, eave, over, paint, objects, high):
    """A pitched roof with its ridge along `axis` from a0 to a1, over walls `half` either side of `centre`."""
    ridge = eave + half * PITCH
    at = (lambda u, y, w: (u, y, centre + w)) if axis == "x" else (lambda u, y, w: (centre + w, y, u))
    rise = 0.1 * math.hypot(1, PITCH)  # the tiles' upper face over the slab's underside, upright
    low = half + over
    for s in (-1, 1):
        y = eave - over * PITCH
        objects.append(slab(f"{name}{s}", [at(a0, ridge, 0), at(a1, ridge, 0), at(a1, y, s * low), at(a0, y, s * low)], 0.1, paint, up=True))
        if high:
            n = int(low * math.hypot(1, PITCH) / 0.36)
            for k in range(1, n):
                d = low * k / n
                yk = ridge - d * PITCH + rise - 0.01
                e = d - 0.07
                ye = ridge - e * PITCH + rise - 0.01
                c = slab(f"{name}{s}-course{k}", [at(a0, ye, s * e), at(a1, ye, s * e), at(a1, yk, s * d), at(a0, yk, s * d)], 0.03, paint, up=True)
                c["max_edge"] = 1.5
                c["bevel"] = False
                objects.append(c)
    lo, hi = at(a0 - 0.01, ridge + 0.03, -0.14), at(a1 + 0.01, ridge + rise + 0.1, 0.14)
    objects.append(box(f"{name}-ridge", tuple(map(min, lo, hi)), tuple(map(max, lo, hi)), RIDGE if paint is TILE else paint))
    return ridge


def frame_wall(name, axis, u0, u1, face, out, y0, y1, openings, objects, high):
    """`framed_wall` with its members butted in the detailed form: where two lay in one plane, the hidden corners took
    no light and blackened the timbers about them."""
    first = len(objects)
    framed_wall(name, axis, u0, u1, face, out, y0, y1, openings, objects, high)
    if not high:
        return
    along, across = (0, 1) if axis == "x" else (1, 0)
    flip = 1 if axis == "x" else -1  # Blender's y is the model's -z
    for obj in objects[first:]:
        part = obj.name[len(name) + 1:]
        verts = obj.data.vertices
        if part.startswith("post"):
            for v in verts:
                v.co[across] += 0.008 * out * (1 if axis == "z" else -1)
        elif part.startswith("stud"):
            for v in verts:
                v.co.z = min(max(v.co.z, y0 + 0.18), y1 - 0.18)
        elif part.startswith(("sill", "head", "rail")):
            inset = 0.14 if part.startswith("rail") else 0.22
            mid = sum(v.co[along] for v in verts) / len(verts)
            for v in verts:
                u = v.co[along] * flip
                edge = part.startswith("rail") or abs(u - u0) < 0.01 or abs(u - u1) < 0.01
                if edge:
                    v.co[along] += inset if v.co[along] < mid else -inset


def framed_gable(name, axis, centre, half, eave, face, out, objects, infill):
    """The framed triangle over an end wall: infill, a collar and a king post."""
    ridge = eave + half * PITCH - 0.03
    w0, w1 = sorted((face - out * 0.16, face - out * 0.01))
    tri = [(centre - half, eave), (centre + half, eave), (centre, ridge)]
    solid = prism_z(f"{name}-infill", tri, w0, w1, infill) if axis == "z" else prism(f"{name}-infill", tri, w0, w1, infill)
    objects.append(solid)
    t0, t1 = face - out * 0.1, face + out * 0.03
    y = eave + (ridge - eave) * 0.48
    h = half * 0.5
    piece(f"{name}-king", axis, centre - 0.09, centre + 0.09, eave, ridge - 0.3, t0, t1, OAK, objects, True)
    piece(f"{name}-collar", axis, centre - h, centre + h, y - 0.09, y + 0.09, t0, t1 - out * 0.005, OAK, objects, True)
    for s in (-1, 1):
        u = centre + s * h * 0.9
        piece(f"{name}-stud{s}", axis, u - 0.08, u + 0.08, eave, y - 0.09, t0, t1, OAK, objects, True)


def leaf(name, axis, a, b, y0, y1, face, out, paint, objects, high, depth=0.1):
    """A door's boards or a window's small panes set in an opening."""
    piece(name, axis, a, b, y0, y1, face - out * (depth + 0.05), face - out * depth, paint, objects, True)
    if not high:
        return
    if paint is PANE:
        m = (a + b) / 2
        piece(f"{name}-mullion", axis, m - 0.035, m + 0.035, y0, y1, face - out * depth, face - out * (depth - 0.05), OAK, objects, True)
    else:
        for y in (y0 + 0.35, y1 - 0.35):
            piece(f"{name}-strap{y:.1f}", axis, a + 0.05, b - 0.15, y - 0.03, y + 0.03, face - out * depth, face - out * (depth - 0.02), IRON, objects, True)


def corner_posts(name, x0, x1, z0, z1, y0, y1, objects):
    """Posts closing the corners between the framed walls."""
    for i, x in enumerate((x0, x1)):
        for j, z in enumerate((z0, z1)):
            sx, sz = (-1, 1)[i], (-1, 1)[j]
            lo, hi = (x - sx * 0.2, y0, z - sz * 0.2), (x + sx * 0.045, y1, z + sz * 0.045)
            objects.append(sharp(box(f"{name}{i}{j}", tuple(map(min, lo, hi)), tuple(map(max, lo, hi)), OAK)))


def sickhouse(objects, high):
    """Two storeys, stone below and framed above, a door for the men and one for the women."""
    x0, x1, z0, z1, up, eave, jut = -8.0, 6.0, -10.6, -3.1, 2.7, 5.2, 0.35
    t = 0.5
    doors = [(-5.6, -4.5), (2.5, 3.6)]
    windows = [(-7.3, -6.5), (-3.3, -2.5), (-1.4, -0.6), (0.5, 1.3), (4.5, 5.3)]
    front = box("house-front", (x0, 0, z1 - t), (x1, up, z1), RENDER)
    back = box("house-back", (x0, 0, z0), (x1, up, z0 + t), RENDER)
    for k, (a, b) in enumerate(doors):
        cut(front, (a, 0.15, z1 - t - 0.1), (b, 2.1, z1 + 0.1))
        leaf(f"house-door{k}", "x", a, b, 0.15, 2.1, z1, 1, BOARD, objects, high, 0.15)
        objects.append(sharp(box(f"house-lintel{k}", (a - 0.2, 2.1, z1 - 0.2), (b + 0.2, 2.3, z1 + 0.03), OAK)))
        objects.append(box(f"house-step{k}", (a - 0.15, 0, z1), (b + 0.15, 0.15, z1 + 0.45), COPING))
    for k, (a, b) in enumerate(windows):
        cut(front, (a, 1.1, z1 - t - 0.1), (b, 1.9, z1 + 0.1))
        leaf(f"house-window{k}", "x", a, b, 1.1, 1.9, z1, 1, PANE, objects, high, 0.15)
        cut(back, (a, 1.2, z0 - 0.1), (b, 1.9, z0 + t + 0.1))
        leaf(f"house-rear{k}", "x", a, b, 1.2, 1.9, z0, -1, PANE, objects, high, 0.15)
    objects.extend([front, back])
    for s, x in ((-1, x0), (1, x1)):
        a, b = sorted((x, x - s * t))
        objects.append(box(f"house-end{s}", (a, 0, z0 + t), (b, up, z1 - t), RENDER))
    # The upper storey, jettied to the front over its joists' ends.
    zf = z1 + jut
    objects.append(sharp(box("house-floor", (x0, up, z0), (x1, up + 0.2, zf - 0.05), OAK)))
    for k in range(15 if high else 0):
        x = x0 + 0.2 + (x1 - x0 - 0.4) * k / 14
        objects.append(sharp(box(f"house-joist{k}", (x - 0.08, up - 0.16, z1 - 0.02), (x + 0.08, up, zf + 0.02), OAK)))
    y0, y1 = up + 0.2, eave
    lights = [(x0 + 1.1 + 1.9 * k, x0 + 1.9 + 1.9 * k, y0 + 0.75, y0 + 1.55) for k in range(7)]
    frame_wall("house-upper-front", "x", x0, x1, zf, 1, y0, y1, lights, objects, high)
    frame_wall("house-upper-back", "x", x0, x1, z0, -1, y0, y1, lights[::2], objects, high)
    side = [(-7.6, -6.8, y0 + 0.75, y0 + 1.55)]
    for s, x in ((-1, x0), (1, x1)):
        frame_wall(f"house-upper-end{s}", "z", z0 + 0.16, zf - 0.16, x, s, y0, y1, side, objects, high)
    for k, o in enumerate(lights):
        leaf(f"house-light{k}", "x", o[0], o[1], o[2], o[3], zf, 1, PANE, objects, high, 0.08 if high else -0.02)
        if k % 2 == 0:
            leaf(f"house-light-rear{k}", "x", o[0], o[1], o[2], o[3], z0, -1, PANE, objects, high, 0.08 if high else -0.02)
    for s, x in ((-1, x0), (1, x1)):
        a, b, c, d = side[0]
        leaf(f"house-light-end{s}", "z", a, b, c, d, x, s, PANE, objects, high, 0.08 if high else -0.02)
    corner_posts("house-corner", x0, x1, z0, zf, y0, y1, objects)
    centre, half = (z0 + zf) / 2, (zf - z0) / 2
    for s, x in ((-1, x0), (1, x1)):
        framed_gable(f"house-gable{s}", "z", centre, half, eave, x, s, objects, RENDER)
    ridge = roof("house-roof", "x", x0 - 0.3, x1 + 0.3, centre, half, eave, 0.3, TILE, objects, high)
    # The stove's chimney: one warm room served the whole house.
    objects.append(box("house-chimney", (-1.5, ridge - 1.6, centre - 1.1), (-0.7, ridge + 0.75, centre - 0.35), RENDER))
    objects.append(sharp(box("house-chimney-cap", (-1.58, ridge + 0.75, centre - 1.18), (-0.62, ridge + 0.87, centre - 0.27), COPING)))


def farm(objects, high):
    """The farm building: one framed storey, boarded doors to the yard, shingles."""
    x0, x1, z0, z1, eave = -13.6, -9.2, -0.8, 7.4, 2.6
    door = (2.0, 4.4, 0.0, 2.2)
    frame_wall("farm-east", "z", z0, z1, x1, 1, 0, eave, [door], objects, high)
    frame_wall("farm-west", "z", z0, z1, x0, -1, 0, eave, [], objects, high)
    for s, z in ((-1, z0), (1, z1)):
        frame_wall(f"farm-end{s}", "x", x0 + 0.16, x1 - 0.16, z, s, 0, eave, [], objects, high)
        framed_gable(f"farm-gable{s}", "x", (x0 + x1) / 2, (x1 - x0) / 2, eave, z, s, objects, BOARD)
    corner_posts("farm-corner", x0, x1, z0, z1, 0, eave, objects)
    for k, (a, b) in enumerate(((door[0], 3.19), (3.21, door[1]))):
        leaf(f"farm-door{k}", "z", a, b, 0.05, door[3], x1, 1, BOARD, objects, high, 0.06 if high else -0.02)
    roof("farm-roof", "z", z0 - 0.3, z1 + 0.3, (x0 + x1) / 2, (x1 - x0) / 2, eave, 0.3, SHINGLE, objects, high)
    objects.extend(props.woodpile("firewood", -8.95, -8.35, 5.0, 7.0, 0.9, high, base=0.03, along="x", seed=9, stakes=True))


def chapel(objects, high):
    """A single stone room, its door to the road, a turret for one bell."""
    x0, x1, z0, z1, eave, t = 7.6, 12.8, -0.6, 8.4, 3.5, 0.6
    c, half = (x0 + x1) / 2, (x1 - x0) / 2
    top = eave + half * PITCH
    west = box("chapel-west", (x0, 0, z0), (x0 + t, eave, z1), RUBBLE)
    east = box("chapel-east", (x1 - t, 0, z0), (x1, eave, z1), RUBBLE)
    gable = [(x0 + t, 0), (x1 - t, 0), (x1 - t, eave), (x0 + t, eave)]
    front = prism("chapel-front", gable, z1 - t, z1, RUBBLE)
    back = prism("chapel-back", gable, z0, z0 + t, RUBBLE)
    for name, a in (("front", z1 - t), ("back", z0)):
        objects.append(prism(f"chapel-gable-{name}", [(x0, eave), (x1, eave), (c, top)], a, a + t, RUBBLE))
    for w in (west, east, front, back):
        w["max_edge"] = 1.0 if high else 99
    opening("chapel-door", front, "x", z1, 1, t, c, 1.2, 0.15, 2.1, "door", objects, high)
    opening("chapel-altar-light", back, "x", z0, -1, t, c, 0.7, 1.2, 2.5, "glass", objects, high)
    for name, w, face, out in (("w", west, x0, -1), ("e", east, x1, 1)):
        for u in (1.6, 5.4):
            opening(f"chapel-light-{name}{u}", w, "z", face, out, t, u, 0.55, 1.3, 2.4, "glass", objects, high)
    objects.extend([west, east, front, back])
    objects.append(box("chapel-step", (c - 0.9, 0, z1), (c + 0.9, 0.15, z1 + 0.5), COPING))
    ridge = roof("chapel-roof", "z", z0 - 0.15, z1 + 0.15, c, half, eave, 0.25, TILE, objects, high)
    # The turret: four posts, boarded at the foot, a bell and a shingled spire.
    z, w, y = 6.6, 0.55, ridge + 1.5
    objects.append(box("turret-foot", (c - w, ridge - 0.7, z - w), (c + w, ridge + 0.55, z + w), BOARD))
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = c + sx * (w - 0.08), z + sz * (w - 0.08)
            objects.append(sharp(box(f"turret-post{sx}{sz}", (px - 0.08, ridge + 0.55, pz - 0.08), (px + 0.08, y, pz + 0.08), OAK)))
    bell = [(0.16, 0.3), (0.2, 0.14), (0.28, 0.0)]
    ring = lambda r, n=8: [(c + r * math.cos(2 * math.pi * k / n), z + r * math.sin(2 * math.pi * k / n)) for k in range(n)]
    objects.append(sharp(stack("turret-bell", [(ridge + 0.85 + h, ring(r)) for r, h in reversed(bell)], IRON)))
    objects.append(sharp(box("turret-beam", (c - w, ridge + 1.15, z - 0.05), (c + w, ridge + 1.25, z + 0.05), OAK)))
    square = lambda s: chamfered_square(s, s * 0.02, (c, z))
    objects.append(sharp(stack("turret-spire", [(y, square(1.5)), (y + 0.35, square(1.0)), (y + 2.0, square(0.06))], SHINGLE)))
    objects.append(sharp(box("turret-cross-shaft", (c - 0.03, y + 1.9, z - 0.03), (c + 0.03, y + 2.6, z + 0.03), IRON)))
    objects.append(sharp(box("turret-cross-arms", (c - 0.18, y + 2.3, z - 0.025), (c + 0.18, y + 2.36, z + 0.025), IRON)))


def yard(objects, high):
    """The ground, the wall round it, the gate, the well, the garden and the alms box by the road."""
    add = objects.append
    ground = box("yard", (-HX, 0, -HZ), (HX, 0.03, HZ), EARTH)
    ground["max_edge"] = 2.0 if high else 5.0
    ground["bevel"] = False
    add(ground)
    gx = sum(GATE) / 2
    add(sharp(box("path", (gx - 1.1, 0.03, -2.4), (gx + 1.1, 0.05, HZ), PATH)))
    add(sharp(box("path-chapel", (gx + 1.1, 0.03, 9.1), (10.9, 0.05, 10.4), PATH)))
    t, h = 0.45, 1.55
    runs = [("x", -HX, GATE[0], WALL_Z - t, WALL_Z), ("x", GATE[1], HX, WALL_Z - t, WALL_Z), ("x", -HX, HX, -HZ, -HZ + t),
            ("z", -HZ + t, WALL_Z - t, -HX, -HX + t), ("z", -HZ + t, WALL_Z - t, HX - t, HX)]
    for k, (axis, a, b, w0, w1) in enumerate(runs):
        piece(f"wall{k}", axis, a, b, 0, h, w0, w1, RUBBLE, objects)["max_edge"] = 1.2 if high else 99
        m = (w0 + w1) / 2
        # A saddle of stone on top, within the yard's edge.
        cap = [(w0, h), (w1, h), (m, h + 0.22)]
        solid = prism_z(f"wall{k}-cap", cap, a, b, COPING) if axis == "x" else prism(f"wall{k}-cap", cap, a, b, COPING)

        solid["bevel"] = False
        add(solid)
    for k, x in enumerate(GATE):
        add(box(f"gate-pier{k}", (x - 0.35, 0, WALL_Z - 0.55), (x + 0.35, 2.3, WALL_Z + 0.08), COPING))
        add(sharp(box(f"gate-pier-cap{k}", (x - 0.42, 2.3, WALL_Z - 0.62), (x + 0.42, 2.45, WALL_Z + 0.15), COPING)))
    # The gate stands open against the wall.
    add(sharp(box("gate-leaf", (GATE[1] + 0.4, 0.12, WALL_Z - 0.68), (GATE[1] + 2.5, 1.5, WALL_Z - 0.6), BOARD)))
    # The well: a stone kerb, two posts, a windlass under a little roof.
    wx, wz = 2.9, 3.4
    for k in range(8):
        a0, a1 = math.pi * k / 4, math.pi * (k + 1) / 4
        pts = [(wx + r * math.cos(a), wz + r * math.sin(a)) for r, a in ((0.95, a0), (0.95, a1), (0.65, a1), (0.65, a0))]
        add(sharp(stack(f"well{k}", [(0.0, pts), (0.85, pts)], COPING)))
    add(sharp(stack("well-water", [(0.04, [(wx + 0.66 * math.cos(math.pi * k / 4), wz + 0.66 * math.sin(math.pi * k / 4)) for k in range(8)]),
                                    (0.3, [(wx + 0.66 * math.cos(math.pi * k / 4), wz + 0.66 * math.sin(math.pi * k / 4)) for k in range(8)])], props.WATER)))
    for s in (-1, 1):
        add(sharp(box(f"well-post{s}", (wx + s * 1.05 - 0.08, 0, wz - 0.08), (wx + s * 1.05 + 0.08, 2.3, wz + 0.08), OAK)))
        add(slab(f"well-roof{s}", [(wx - 1.35, 2.75, wz), (wx + 1.35, 2.75, wz), (wx + 1.35, 2.2, wz + s * 0.85), (wx - 1.35, 2.2, wz + s * 0.85)], 0.06, SHINGLE, up=True))
    add(sharp(log("well-windlass", (wx - 1.0, 1.55, wz), (wx + 1.0, 1.55, wz), 0.11, OAK, 8)))
    # The garden: beds of pot-herbs beside the house.
    for i in range(2):
        for j in range(3):
            x, z = 7.5 + 3.5 * i, -10.6 + 2.5 * j
            add(box(f"bed{i}{j}", (x, 0.03, z), (x + 2.9, 0.2, z + 1.8), SOIL))
            for r in range(3):
                cz = z + 0.35 + 0.55 * r
                if high:
                    for k in range(6):
                        cx = x + 0.3 + 0.46 * k
                        plant = stack(f"herb{i}{j}{r}{k}", [(0.2, [(cx + 0.1 * math.cos(q), cz + 0.1 * math.sin(q)) for q in (0, 1.26, 2.51, 3.77, 5.03)]),
                                                          (0.33 + 0.05 * ((i + j + k) % 3), [(cx + 0.19 * math.cos(q), cz + 0.19 * math.sin(q)) for q in (0, 1.26, 2.51, 3.77, 5.03)]),
                                                          (0.5, [(cx + 0.06 * math.cos(q), cz + 0.06 * math.sin(q)) for q in (0, 1.26, 2.51, 3.77, 5.03)])], GREEN)
                        add(sharp(plant))
                else:
                    add(sharp(box(f"herb{i}{j}{r}", (x + 0.15, 0.2, cz - 0.15), (x + 2.75, 0.46, cz + 0.15), GREEN)))
    # The alms box on its post, before the wall where the travellers pass.
    ax, az = GATE[1] + 1.0, WALL_Z + 0.35
    add(sharp(box("alms-post", (ax - 0.09, 0, az - 0.09), (ax + 0.09, 1.0, az + 0.09), OAK)))
    add(box("alms-box", (ax - 0.22, 1.0, az - 0.18), (ax + 0.22, 1.36, az + 0.18), BOARD))
    for s in (-1, 1):
        add(sharp(box(f"alms-band{s}", (ax + s * 0.13 - 0.02, 0.99, az - 0.19), (ax + s * 0.13 + 0.02, 1.37, az + 0.19), IRON)))
    add(slab("alms-roof", [(ax - 0.3, 1.52, az - 0.26), (ax + 0.3, 1.52, az - 0.26), (ax + 0.3, 1.38, az + 0.28), (ax - 0.3, 1.38, az + 0.28)], 0.04, SHINGLE, up=True))


def build(level="high"):
    high = level == "high"
    objects = []
    yard(objects, high)
    sickhouse(objects, high)
    farm(objects, high)
    chapel(objects, high)
    finish(objects, max_edge=1.4 if high else 8.0, bevel_width=0.0)
    soot = [(mv(-1.1, 10.5, -6.9), 1.2, 0.5)]
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/leperhospital.py"}
    return objects, soot, meta
