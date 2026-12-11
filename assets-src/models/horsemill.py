"""Horse mill (MV family `medieval.trade-workshop.dedicated-horse-mill`), the late medieval town form.

Designed from the record, not from any other MV model:
- Horse mills were cheaper to build than wind or water mills but dearer to run, and suited towns, castles and the
  grinding of malt for brewing; they multiplied after the Black Death. St Albans Abbey built one beside its brewery in
  the 13th century, Westonzoyland kept one for malt into the 1330s, and in 1455 the abbot's bailiff seized the stones
  of an unlicensed one at Watford (Mills Archive, "Medieval mills and milling"). Great Horwood's lord's horse mill
  (named in 1320) stood on a small plot by the churchyard wall (Buckinghamshire HER 0421000000).
- The machine, as the 15th- and 16th-century engineers drew it (Taccola c. 1430; Ramelli 1588, pl. 122: horse whim,
  spur or crown wheel and lantern pinion, the stone raised and lowered by wedges): an upright oak shaft turning on an
  iron pin in a footstep stone, its head held in a beam; horses walking a ring at the end of the sweeps; a great
  wheel on the shaft above them whose pegs turn a lantern, and the drive taken to a pair of stones on a hurst.
  Surviving English horse mills keep the same parts: the chamfered upright spindle on its pin and socket stone, the
  raking struts to the arms, the harness arms and the upper drive wheel (Waterton Hall, HE list entry 1161823). A
  draught sweep is at least about 5 m for a mine whim (de.wikipedia "Göpel"); a mill sweep is shorter.
- So: a timber-framed mill house on a stone plinth under a plain tiled roof, the upright shaft with a crown wheel
  over the ring of two sweeps, a layshaft from the crown wheel's lantern to a face wheel over the stones, the stones
  overdriven inside their tun on a raised hurst with the hopper above and the meal ark below, sacks, a spare stone,
  and a manger and bucket for the horses.

The model keeps CE's contract (horseMill.ts `HORSE_MILL`): the 12 x 11 m house centred on the origin with the cart
door on the +Z wall (2.2 m clear), the same placement envelope (x +-6.3, z -6.1..5.874), and Low and High agreeing.
"""

import math

import bmesh

import props
from frame import OAK, PLASTER, framed_wall
from kit import _link, box, cylinder, finish, log, mv, prism_z, slab

MODEL_ID = "trade-workshop.dedicated-horse-mill"
SEED = 61
LEVELS = ("low", "high")

EARTH = {"rgb": (0.44, 0.38, 0.3), "vary": 0.16, "grime": 0.0, "freq": 5.0}
TROD = {"rgb": (0.36, 0.31, 0.25), "vary": 0.2, "grime": 0.0, "freq": 9.0}
STONE = {"rgb": (0.6, 0.57, 0.5), "vary": 0.12, "grime": 0.3, "freq": 6.0}
MILLSTONE = {"rgb": (0.66, 0.63, 0.58), "vary": 0.1, "grime": 0.1, "freq": 12.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
WHEEL = {"rgb": (0.5, 0.38, 0.26), "vary": 0.12, "grime": 0.15, "freq": 8.0}
COG = {"rgb": (0.6, 0.48, 0.33), "vary": 0.1, "grime": 0.0, "freq": 10.0}
TILE = {"rgb": (0.58, 0.32, 0.23), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.48, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.06, "grime": 0.0}
HAY = {"rgb": (0.72, 0.64, 0.38), "vary": 0.18, "grime": 0.0, "freq": 14.0}
MEAL = {"rgb": (0.88, 0.85, 0.78), "vary": 0.05, "grime": 0.0}

W, D = 12.0, 11.0  # the house, centred on the origin
PLINTH, EAVE, RIDGE_Y = 0.4, 2.7, 7.2
RZ = -0.113  # the ridge over the middle of the placed envelope (z -6.1..5.874)
EAVE_B, EAVE_F = -6.0359, 5.8117  # roof undersides at the eaves; the slab's top reaches -6.1 / 5.874
VERGE = 6.3
DOOR = (-1.1, 1.1)
SHAFT = (-1.0, -0.8)  # the upright shaft; the horses walk a ring round it clear of the cart door
SWEEP = 3.6
CROWN_R, CROWN_Y = 1.6, 1.95
LAY_Y = 2.3  # the layshaft, under the tie beams
STONES = (4.5, -0.5)
HURST_Y = 0.85


def sharp(obj):
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def ring(name, centre, r_in, r_out, y0, y1, paint, segments):
    """A flat ring (annulus prism) round a vertical axis: a wheel rim, a trodden walk."""
    cx, cz = centre
    bm = bmesh.new()
    loops = []
    for r, y in ((r_in, y0), (r_out, y0), (r_out, y1), (r_in, y1)):
        loops.append([bm.verts.new(mv(cx + math.cos(2 * math.pi * k / segments) * r, y,
                                      cz + math.sin(2 * math.pi * k / segments) * r)) for k in range(segments)])
    for i in range(4):
        a, b = loops[i], loops[(i + 1) % 4]
        for k in range(segments):
            j = (k + 1) % segments
            bm.faces.new([a[k], a[j], b[j], b[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint))


def disc_x(name, x0, x1, y, z, radius, paint, segments):
    """A disc on a horizontal axis along x: a face wheel, a lantern's end."""
    return sharp(log(name, (x0, y, z), (x1, y, z), radius, paint, segments))


def frustum(name, lo, hi, top_half, bottom_half, paint):
    """A square funnel (the hopper): wide at the top, narrow at the bottom, centred on (x, z)."""
    x, z = lo
    y0, y1 = hi
    bm = bmesh.new()
    rings = []
    for y, h in ((y0, bottom_half), (y1, top_half)):
        rings.append([bm.verts.new(mv(x + sx * h, y, z + sz * h)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for k in range(4):
        j = (k + 1) % 4
        bm.faces.new([rings[0][k], rings[0][j], rings[1][j], rings[1][k]])
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint))


def house(objects, high):
    add = objects.append
    x0, x1, z0, z1 = -W / 2, W / 2, -D / 2, D / 2
    # Stone plinth under the frame, broken at the cart door.
    for a, b in ((x0, DOOR[0]), (DOOR[1], x1)):
        add(sharp(box(f"plinth-front{a:+.1f}", (a, 0, z1 - 0.3), (b, PLINTH, z1 + 0.02), STONE)))
    add(sharp(box("plinth-back", (x0, 0, z0 - 0.02), (x1, PLINTH, z0 + 0.3), STONE)))
    for x, s in ((x0, 1), (x1, -1)):
        lo, hi = sorted((x - s * 0.02, x + s * 0.3))
        add(sharp(box(f"plinth-side{s}", (lo, 0, z0 + 0.3), (hi, PLINTH, z1 - 0.3), STONE)))
    add(sharp(box("threshold", (DOOR[0], 0, z1 - 0.3), (DOOR[1], 0.06, z1 + 0.02), STONE)))
    # Framed walls: the cart door in front, small shuttered openings for light and air.
    framed_wall("wall-front", "x", x0, x1, z1, 1, PLINTH, EAVE,
                [(DOOR[0], DOOR[1], PLINTH, 2.35, True), (3.3, 4.1, 1.35, 1.95)], objects, high)
    framed_wall("wall-back", "x", x0, x1, z0, -1, PLINTH, EAVE, [(-3.6, -2.8, 1.35, 1.95), (3.9, 4.7, 1.35, 1.95)],
                objects, high)
    framed_wall("wall-west", "z", z0 + 0.16, z1 - 0.16, x0, -1, PLINTH, EAVE, [(-1.2, -0.4, 1.35, 1.95)], objects, high)
    framed_wall("wall-east", "z", z0 + 0.16, z1 - 0.16, x1, 1, PLINTH, EAVE, [(-2.6, -1.8, 1.35, 1.95)], objects, high)
    # Cart door leaves folded back against the front.
    for a, b in ((DOOR[0] - 1.1, DOOR[0] - 0.02), (DOOR[1] + 0.02, DOOR[1] + 1.1)):
        add(sharp(box(f"door-leaf{a:+.1f}", (a, 0.1, z1 + 0.04), (b, 2.25, z1 + 0.1), BOARD)))
        if high:
            for y in (0.45, 1.85):
                add(sharp(box(f"door-ledge{a:+.1f}{y}", (a + 0.06, y, z1 + 0.1), (b - 0.06, y + 0.12, z1 + 0.13), BOARD)))
    # Gables: plaster in a frame, with a collar and a king strut.
    for x, out in ((x0, -1), (x1, 1)):
        g0, g1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(z0, EAVE), (z1, EAVE), (RZ, RIDGE_Y)], g0, g1, PLASTER))
        f0, f1 = sorted((x - out * 0.13, x + out * 0.03))
        for (za, ya), (zb, yb) in (((z0, EAVE), (RZ, RIDGE_Y)), ((z1, EAVE), (RZ, RIDGE_Y))):
            # Kept under the roof's underside, which meets the gable's top edge.
            add(sharp(log(f"gable-rafter{out}{za:+.0f}", ((f0 + f1) / 2, ya - 0.12, za), ((f0 + f1) / 2, yb - 0.14, zb), 0.09, OAK, 4)))
        cy = EAVE + (RIDGE_Y - EAVE) * 0.55
        # The collar ends under the rafters on each side (the ridge is a little off the walls' middle).
        zb_, zf_ = RZ - (RZ - z0) * 0.45 + 0.12, RZ + (z1 - RZ) * 0.45 - 0.12
        add(sharp(box(f"gable-collar{out}", (f0, cy - 0.08, zb_), (f1, cy + 0.08, zf_), OAK)))
        add(sharp(box(f"gable-strut{out}", (f0, EAVE, RZ - 0.08), (f1, cy, RZ + 0.08), OAK)))
        if high:
            # A small loft opening in each gable for air.
            add(sharp(box(f"gable-vent{out}", (f0 - out * 0.005, cy + 0.35, RZ - 0.3), (f1 + out * 0.005, cy + 0.85, RZ + 0.3),
                          {"rgb": (0.07, 0.06, 0.05), "vary": 0.0, "grime": 0.0, "ao": 0.0})))
    # Plain tiled roof, its eaves and verges at the placed envelope.
    slope_b = (RIDGE_Y - EAVE) / (RZ - z0)
    slope_f = (RIDGE_Y - EAVE) / (z1 - RZ)
    add(slab("roof-back", [(-VERGE, RIDGE_Y, RZ), (VERGE, RIDGE_Y, RZ), (VERGE, EAVE - slope_b * (z0 - EAVE_B), EAVE_B),
                           (-VERGE, EAVE - slope_b * (z0 - EAVE_B), EAVE_B)], 0.1, TILE, up=True))
    add(slab("roof-front", [(-VERGE, RIDGE_Y, RZ), (VERGE, RIDGE_Y, RZ), (VERGE, EAVE - slope_f * (EAVE_F - z1), EAVE_F),
                            (-VERGE, EAVE - slope_f * (EAVE_F - z1), EAVE_F)], 0.1, TILE, up=True))
    for obj in objects[-2:]:
        obj["bevel"] = False  # Low and High keep the same eave and verge lines (the placed envelope)
    add(box("ridge", (-VERGE, RIDGE_Y + 0.02, RZ - 0.14), (VERGE, RIDGE_Y + 0.2, RZ + 0.14), RIDGE))
    objects[-1]["bevel"] = False
    if high:
        # Tile courses: thin lap lines down each slope.
        for side, (zs, slope) in ((-1, (z0, slope_b)), (1, (z1, slope_f))):
            n = 14
            for k in range(1, n):
                t = k / n
                z = RZ + (zs - RZ) * t
                y = RIDGE_Y - (RIDGE_Y - EAVE) * t + 0.115
                add(sharp(box(f"course{side}{k}", (-VERGE, y - 0.015, z - 0.02), (VERGE, y + 0.01, z + 0.02), RIDGE)))
    # Inside: the earth floor, the tie beams and the beam that holds the shaft's head.
    add(sharp(box("floor", (x0 + 0.16, 0, z0 + 0.16), (x1 - 0.16, 0.03, z1 - 0.16), EARTH)))
    objects[-1]["max_edge"] = 3.0
    for x in (-4.0, 2.2):
        add(sharp(box(f"tie{x:+.1f}", (x - 0.13, EAVE - 0.26, z0 + 0.05), (x + 0.13, EAVE, z1 - 0.05), OAK)))
    add(sharp(box("spindle-beam", (SHAFT[0] - 0.15, EAVE - 0.3, z0 + 0.05), (SHAFT[0] + 0.15, EAVE, z1 - 0.05), OAK)))


def horse_engine(objects, high):
    add = objects.append
    cx, cz = SHAFT
    # The walk: a trodden ring round the sweeps' ends.
    add(ring("horse-walk", SHAFT, SWEEP - 0.6, SWEEP + 0.45, 0.03, 0.045, TROD, 40 if high else 12))
    add(sharp(box("footstep-stone", (cx - 0.35, 0.0, cz - 0.35), (cx + 0.35, 0.2, cz + 0.35), STONE)))
    add(cylinder("upright-shaft", (cx, 0.2, cz), 0.2, EAVE - 0.3 - 0.2, OAK, segments=8))
    objects[-1]["max_edge"] = 99
    # Crown wheel: a rim on four compass arms, its pegs standing up to turn the lantern.
    add(ring("crown-rim", SHAFT, CROWN_R - 0.12, CROWN_R + 0.04, CROWN_Y - 0.08, CROWN_Y + 0.08, WHEEL, 32 if high else 12))
    for a in (0.0, math.pi / 2):
        dx, dz = math.cos(a) * (CROWN_R - 0.05), math.sin(a) * (CROWN_R - 0.05)
        add(sharp(box(f"crown-arm{a:.1f}", (cx - abs(dx) - 0.07 if dx else cx - 0.07, CROWN_Y - 0.07, cz - abs(dz) - 0.07 if dz else cz - 0.07),
                      (cx + abs(dx) + 0.07 if dx else cx + 0.07, CROWN_Y + 0.07, cz + abs(dz) + 0.07 if dz else cz + 0.07), WHEEL)))
    if high:
        for k in range(48):
            a = 2 * math.pi * k / 48
            px, pz = cx + math.cos(a) * (CROWN_R - 0.04), cz + math.sin(a) * (CROWN_R - 0.04)
            add(sharp(box(f"crown-cog{k}", (px - 0.03, CROWN_Y + 0.08, pz - 0.03), (px + 0.03, CROWN_Y + 0.2, pz + 0.03), COG)))
        # Raking struts from the shaft to the arms.
        for a in (0.0, math.pi / 2, math.pi, 3 * math.pi / 2):
            add(sharp(log(f"crown-strut{a:.1f}", (cx, CROWN_Y - 0.75, cz),
                          (cx + math.cos(a) * 1.0, CROWN_Y - 0.07, cz + math.sin(a) * 1.0), 0.05, OAK, 5)))
    # Two sweeps for two horses, braced to the shaft, with a swingletree at each end.
    for s in (1, -1):
        end = cx + s * SWEEP
        add(sharp(box(f"sweep{s}", (min(cx, end), 1.08, cz - 0.08), (max(cx, end), 1.24, cz + 0.08), OAK)))
        add(sharp(log(f"sweep-brace{s}", (cx + s * 0.2, 1.75, cz), (cx + s * 2.0, 1.24, cz), 0.05, OAK, 5)))
        add(sharp(log(f"swingletree{s}", (end - s * 0.1, 0.95, cz - 0.45), (end - s * 0.1, 0.95, cz + 0.45), 0.04, OAK, 6)))
        add(sharp(log(f"sweep-hanger{s}", (end - s * 0.1, 1.08, cz), (end - s * 0.1, 0.95, cz), 0.025, IRON, 4)))
        if high:
            # Traces lying on the walk, ready to hook to a collar.
            for t in (-0.4, 0.4):
                add(sharp(log(f"trace{s}{t}", (end - s * 0.1, 0.95, cz + t), (end - s * 0.1 - s * 0.05, 0.05, cz + t + s * 1.3 * (1 if t > 0 else 0.9)),
                              0.015, IRON, 4)))
    # Layshaft from the lantern over the crown wheel's pegs to the face wheel over the stones.
    lx = cx + CROWN_R - 0.04
    add(sharp(log("layshaft", (lx - 0.25, LAY_Y, cz), (STONES[0] + 0.15, LAY_Y, cz), 0.09, OAK, 8)))
    for x in (lx - 0.17, lx + 0.17):
        add(disc_x(f"lantern-end{x:+.2f}", x - 0.025, x + 0.025, LAY_Y, cz, 0.2, WHEEL, 12 if high else 8))
    if high:
        for k in range(8):
            a = 2 * math.pi * k / 8
            y, z = LAY_Y + math.cos(a) * 0.14, cz + math.sin(a) * 0.14
            add(sharp(log(f"lantern-stave{k}", (lx - 0.17, y, z), (lx + 0.17, y, z), 0.022, COG, 5)))
    # Hangers from the tie beam carry the layshaft's bearing.
    for z in (cz - 0.12, cz + 0.12):
        add(sharp(box(f"bearing-hanger{z:+.2f}", (2.12, LAY_Y - 0.12, z - 0.05), (2.28, EAVE - 0.26, z + 0.05), OAK)))
    add(sharp(box("bearing-block", (2.1, LAY_Y - 0.2, cz - 0.17), (2.3, LAY_Y - 0.08, cz + 0.17), OAK)))


def stones(objects, high):
    add = objects.append
    sx, sz = STONES
    lay_z = SHAFT[1]
    # The hurst: four posts carry the staging for the stones and, at the top, the bearings of the spindle and layshaft.
    for dx in (-0.85, 0.85):
        for dz in (-0.85, 0.85):
            add(sharp(box(f"hurst-post{dx:+.1f}{dz:+.1f}", (sx + dx - 0.09, 0.03, sz + dz - 0.09), (sx + dx + 0.09, 2.82, sz + dz + 0.09), OAK)))
    add(sharp(box("hurst-staging", (sx - 0.94, HURST_Y - 0.1, sz - 0.94), (sx + 0.94, HURST_Y, sz + 0.94), BOARD)))
    for dz in (-0.85, 0.85):
        add(sharp(box(f"hurst-head{dz:+.1f}", (sx - 0.94, 2.7, sz + dz - 0.09), (sx + 0.94, 2.82, sz + dz + 0.09), OAK)))
    add(sharp(box("spindle-bridge", (sx - 0.09, 2.7, sz - 0.85), (sx + 0.09, 2.82, sz + 0.85), OAK)))
    # The stones inside their tun.
    add(cylinder("bed-stone", (sx, HURST_Y, sz), 0.6, 0.2, MILLSTONE, segments=20 if high else 10))
    add(cylinder("runner-stone", (sx, HURST_Y + 0.21, sz), 0.58, 0.2, MILLSTONE, segments=20 if high else 10))
    objects.extend(props.vessel("tun", (sx, HURST_Y, sz), 0.68, 0.68, 0.48, high, water=False))
    add(cylinder("stone-spindle", (sx, HURST_Y + 0.41, sz), 0.04, 2.7 - HURST_Y - 0.41, IRON, segments=6))
    # Face wheel on the layshaft's end; its pegs turn the lantern on the stone spindle.
    add(disc_x("face-wheel", sx - 0.12, sx - 0.04, LAY_Y, lay_z, 0.35, WHEEL, 20 if high else 10))
    add(cylinder("spindle-lantern", (sx, LAY_Y - 0.16, sz), 0.13, 0.3, COG, segments=8))
    if high:
        for k in range(16):
            a = 2 * math.pi * k / 16
            y, z = LAY_Y + math.cos(a) * 0.3, lay_z + math.sin(a) * 0.3
            add(sharp(box(f"face-cog{k}", (sx - 0.04, y - 0.025, z - 0.025), (sx + 0.06, y + 0.025, z + 0.025), COG)))
    # Hopper and shoe above the runner's eye, on a light frame.
    add(frustum("hopper", (sx, sz), (HURST_Y + 0.95, HURST_Y + 1.4), 0.36, 0.08, BOARD))
    for dx in (-0.4, 0.4):
        add(sharp(box(f"horse-frame{dx:+.1f}", (sx + dx - 0.03, HURST_Y + 0.48, sz - 0.45), (sx + dx + 0.03, HURST_Y + 1.2, sz - 0.39), OAK)))
        add(sharp(box(f"horse-rail{dx:+.1f}", (sx + dx - 0.03, HURST_Y + 1.14, sz - 0.45), (sx + dx + 0.03, HURST_Y + 1.2, sz + 0.45), OAK)))
    add(sharp(box("shoe", (sx - 0.06, HURST_Y + 0.72, sz - 0.04), (sx + 0.06, HURST_Y + 0.96, sz + 0.25), BOARD)))
    # Meal spout from the tun to the ark on the floor, with meal in it.
    add(sharp(log("meal-spout", (sx, HURST_Y + 0.05, sz + 0.68), (sx, 0.72, sz + 1.25), 0.07, BOARD, 4)))
    ax0, ax1, az0, az1 = sx - 0.55, sx + 0.55, sz + 1.05, sz + 1.7
    add(sharp(box("meal-ark", (ax0, 0.03, az0), (ax1, 0.7, az1), BOARD)))
    add(sharp(box("meal", (ax0 + 0.05, 0.6, az0 + 0.05), (ax1 - 0.05, 0.68, az1 - 0.05), MEAL)))
    # Steps up to the staging from the back, away from the walk.
    for k, y in enumerate((0.3, 0.58)):
        add(sharp(box(f"step{k}", (sx - 0.3, 0.03, sz - 1.55 + k * 0.28), (sx + 0.3, y, sz - 0.94), BOARD)))


def stores(objects, high):
    add = objects.append
    # Grain in sacks by the door and by the stones; a spare runner stone against the east wall for dressing.
    spots = [(3.1, 3.9), (3.55, 4.25), (3.0, 4.6), (4.1, 4.5), (5.3, 1.9), (5.35, 2.5)]
    for i, (x, z) in enumerate(spots if high else spots[:2]):
        objects.extend(props.sack(f"sack{i}", (x, 0.03, z), high, yaw=0.5 * i, height=0.62, girth=0.24))
    add(sharp(log("spare-stone", (5.62, 0.6, -3.9), (5.82, 0.6, -3.9), 0.58, MILLSTONE, 18 if high else 10)))
    add(sharp(box("stone-chock", (5.4, 0.03, -4.15), (5.6, 0.12, -3.65), OAK)))
    # The horses' manger and water against the west wall, out of the walk.
    mx0, mx1, mz0, mz1 = -5.84, -5.25, 2.4, 4.6
    add(sharp(box("manger", (mx0, 0.45, mz0), (mx1, 0.85, mz1), BOARD)))
    for z in (mz0 + 0.1, mz1 - 0.1):
        add(sharp(box(f"manger-leg{z:+.1f}", (mx1 - 0.1, 0.03, z - 0.05), (mx1, 0.45, z + 0.05), OAK)))
    add(sharp(box("manger-hay", (mx0 + 0.05, 0.8, mz0 + 0.05), (mx1 - 0.05, 0.92, mz1 - 0.05), HAY)))
    if high:
        objects.extend(props.vessel("water-bucket", (-5.2, 0.03, 1.7), 0.17, 0.15, 0.32, high, ears=True))
        add(sharp(box("hay-heap", (-5.8, 0.03, 4.75), (-4.6, 0.45, 5.3), HAY)))
        objects[-1]["max_edge"] = 0.6


def build(level="high"):
    high = level == "high"
    objects = []
    house(objects, high)
    horse_engine(objects, high)
    stones(objects, high)
    stores(objects, high)
    finish(objects, max_edge=1.2 if high else 4.0, bevel_width=0.015 if high else 0.0)
    soot = []
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/horsemill.py"}
    return objects, soot, meta
