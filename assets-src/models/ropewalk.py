"""Hand ropewalk with its hemp house (MV families `medieval.trade-workshop.dedicated-ropewalk[-108|-180|-300]`).

Designed from the record (docs/plan/opus-ropewalk.md §2), not from any other MV model:
- A long, level, fenced strip of ground, lightly roofed at most (Luke Hebert, The Engineer's and Mechanic's
  Encyclopaedia, "Rope-Making": some 600 ft; Hamburg's Reeperbahn ran some 300 m outside the gate).
- At the head, the spinning wheel turned by a handle, its band driving the whirls whose hooks take the hemp; the
  spinner walks backwards down the walk drawing out the yarn from the hemp round his waist.
- For laying, a breast-board of oak held by stout posts and braces at the head, with iron cranks (heavers); at the
  foot a sledge (traveller) held back by weights; between them the top, a grooved cone on a handle that runs
  ahead of the twist. Yarns too long to hang free rest on stakes (Seilerböcke) along the walk.
- Hemp was broken and hackled (combed) before spinning; the hackling bench stood in the hemp house.

CE's contract (opusTradeProfiles.ts `OPUS_ROPEWALK`): the 6 m wide walk of 54, 108, 180 or 300 m along z, the head
and the door (1.6 m clear) at +z on the road; height as the earlier model (under 5.3 m), the same for both levels.
"""

import math

from burgage import BOARD, EARTH, IRON, OAK, PLINTH, roof
from kit import box, cylinder, dome, finish, log, prism, slab
from masonry import sharp

MODEL_ID = "trade-workshop.dedicated-ropewalk"
SEED = 56
LEVELS = ("low", "high")
LENGTH = 54.0

HEMP = {"rgb": (0.72, 0.64, 0.45), "vary": 0.1, "grime": 0.0, "freq": 9.0}
TOW = {"rgb": (0.66, 0.58, 0.42), "vary": 0.16, "grime": 0.0, "freq": 14.0}
YARN = {"rgb": (0.68, 0.6, 0.43), "vary": 0.05, "grime": 0.0}
PATH = {"rgb": (0.4, 0.35, 0.28), "vary": 0.16, "grime": 0.0, "freq": 5.0}
STONE = {"rgb": (0.55, 0.53, 0.49), "vary": 0.15, "grime": 0.0, "freq": 6.0}
GROUND = 0.03
HW = 3.0  # half width of the walk
LANES = (-1.25, 1.25)  # spinning lane (west), laying lane (east)


def configure(model_id):
    """The walk's length from the model id: the 54 m walk keeps the original id."""
    global LENGTH, MODEL_ID
    MODEL_ID = model_id
    tail = model_id.rsplit("-", 1)[-1]
    LENGTH = float(tail) if tail.isdigit() else 54.0


def line(name, a, b, radius, paint, objects, high):
    """A yarn, strand or rope from a to b, never cut for colour."""
    obj = log(name, a, b, radius, paint, 6 if high else 4)
    obj["max_edge"] = 999
    obj["bevel"] = False
    objects.append(obj)


def hemp_house(objects, high, z1):
    """The boarded hemp house at the head, on the road; door to the road, wide opening to the walk."""
    add = objects.append
    z0 = z1 - 5.4
    x0, x1, eave, ridge = -2.6, 2.6, 2.45, 4.6
    add(box("house-sill", (x0, 0, z0), (x1, 0.3, z1), PLINTH))
    add(box("house-floor", (x0 + 0.1, 0.3, z0 + 0.1), (x1 - 0.1, 0.32, z1 - 0.1), BOARD))
    t = 0.08

    def wall(name, lo, hi, openings, axis):
        """Boards with openings (a, b, y0, y1) along the wall's own axis."""
        u0, u1 = (lo[0], hi[0]) if axis == "x" else (lo[2], hi[2])
        cuts = sorted({u0, u1, *[c for o in openings for c in o[:2]]})
        for a, b in zip(cuts, cuts[1:]):
            inside = [o for o in openings if o[0] <= a and b <= o[1]]
            spans = [(lo[1], hi[1])] if not inside else [(lo[1], inside[0][2]), (inside[0][3], hi[1])]
            for ya, yb in spans:
                if yb - ya > 0.01:
                    p, q = ((a, ya, lo[2]), (b, yb, hi[2])) if axis == "x" else ((lo[0], ya, a), (hi[0], yb, b))
                    add(box(f"{name}{a:+.2f}{ya:.1f}", p, q, BOARD))
        if high:  # the boards' joints, one every 0.25 m
            n = int((u1 - u0) / 0.25)
            out = 1 if (lo[2] if axis == "x" else lo[0]) > 0 else -1
            for k in range(1, n):
                u = u0 + (u1 - u0) * k / n
                if any(o[0] - 0.02 < u < o[1] + 0.02 for o in openings):
                    continue
                f = hi[2] if (axis == "x" and out > 0) else lo[2] if axis == "x" else hi[0] if out > 0 else lo[0]
                p, q = ((u - 0.015, lo[1], f), (u + 0.015, hi[1], f + out * 0.012)) if axis == "x" else (
                    (f, lo[1], u - 0.015), (f + out * 0.012, hi[1], u + 0.015))
                add(sharp(box(f"{name}-joint{k}", tuple(map(min, p, q)), tuple(map(max, p, q)), OAK)))

    wall("house-road", (x0, 0.3, z1 - t), (x1, eave, z1), [(-0.8, 0.8, 0.3, 2.3)], "x")
    wall("house-walk", (x0, 0.3, z0), (x1, eave, z0 + t), [(-2.0, 2.0, 0.3, 2.2)], "x")
    for x, name in ((x0, "house-west"), (x1 - t, "house-east")):
        wall(name, (x, 0.3, z0), (x + t, eave, z1), [(z0 + 2.2, z0 + 3.2, 1.3, 2.0)], "z")
    zr = (z0 + z1) / 2
    for z, name in ((z1 - t, "gable-road"), (z0, "gable-walk")):
        add(prism(name, [(x0, eave), (x1, eave), (0, ridge)], z, z + t, BOARD))
    for x in (x0, x1 - 0.16):
        for z in (z0, z1 - 0.16):
            add(sharp(box(f"corner-post{x:+.1f}{z:+.1f}", (x, 0.3, z), (x + 0.16, eave, z + 0.16), OAK)))
    add(box("road-lintel", (-0.95, 2.3, z1 - 0.12), (0.95, 2.45, z1 + 0.02), OAK))
    add(box("walk-lintel", (-2.15, 2.2, z0 - 0.02), (2.15, 2.4, z0 + 0.12), OAK))
    roof("house", "z", z0, z1, x0, x1, eave, ridge, 0.25, 0.2, objects, high)
    # The door swung in against the east wall of its bay.
    add(box("door-leaf", (0.82, 0.32, z1 - 1.7), (0.88, 2.25, z1 - 0.12), BOARD))
    add(box("door-step", (-0.9, 0, z1), (0.9, 0.3, LENGTH / 2), PLINTH))
    # Inside: bales of hemp along the west wall, the hackling bench, tow, hanks drying on a pole.
    for i in range(3):
        bz = z0 + 0.6 + i * 1.15
        add(box(f"hemp-bale{i}", (x0 + 0.15, 0.32, bz), (x0 + 1.05, 0.95, bz + 1.0), HEMP))
        if high:
            for dz in (0.25, 0.75):
                add(sharp(box(f"bale-cord{i}{dz}", (x0 + 0.14, 0.31, bz + dz - 0.02), (x0 + 1.06, 0.96, bz + dz + 0.02), IRON)))
    add(box("hackle-bench", (0.6, 0.6, z0 + 1.4), (2.4, 0.68, z0 + 1.85), OAK))
    for x in (0.75, 2.25):
        add(sharp(box(f"bench-leg{x}", (x - 0.05, 0.32, z0 + 1.45), (x + 0.05, 0.6, z0 + 1.8), OAK)))
    for i, x in enumerate((1.05, 1.95)):
        add(box(f"hackle{i}", (x - 0.2, 0.68, z0 + 1.5), (x + 0.2, 0.74, z0 + 1.75), OAK))
        if high:
            for k in range(25):
                px, pz = x - 0.16 + (k % 5) * 0.08, z0 + 1.53 + (k // 5) * 0.045
                add(sharp(box(f"hackle-tooth{i}-{k}", (px - 0.006, 0.74, pz - 0.006), (px + 0.006, 0.86, pz + 0.006), IRON)))
    tow = dome("tow-heap", (1.6, 0.32, z0 + 0.6), 0.55, 0.4, 0.35, TOW, segments=10 if high else 6, rings=3 if high else 2)
    add(tow)
    line("hank-pole", (x1 - 0.2, 1.9, z0 + 2.4), (x1 - 0.2, 1.9, z1 - 0.6), 0.03, OAK, objects, high)
    for k in range(6):
        z = z0 + 2.7 + k * 0.32
        add(box(f"hemp-hank{k}", (x1 - 0.32, 1.25, z - 0.05), (x1 - 0.08, 1.9, z + 0.05), HEMP))
    return z0


def pentice(objects, high, zh):
    """The light roof over the wheel and the breast-board, from the house's walk gable down to two posts."""
    z0 = zh - 3.0
    for x in (-2.6, 2.6):
        add = objects.append
        add(sharp(cylinder(f"pentice-post{x:+.1f}", (x, GROUND, z0 + 0.1), 0.09, 2.2 - GROUND, OAK, segments=8)))
    objects.append(box("pentice-plate", (-2.75, 2.05, z0), (2.75, 2.2, z0 + 0.2), OAK))
    objects.append(slab("pentice-roof", [(-2.85, 2.55, zh), (2.85, 2.55, zh), (2.85, 2.13, z0 - 0.2), (-2.85, 2.13, z0 - 0.2)],
                        0.06, BOARD, up=True))
    return z0


def wheel(objects, high, zh):
    """The spinning wheel in the west lane: a great wheel between two standards, its band driving the whirls."""
    add = objects.append
    x, zc, r, yc = LANES[0], zh - 0.9, 0.85, 1.15
    for dx in (-0.28, 0.28):
        add(box(f"wheel-standard{dx:+.1f}", (x + dx - 0.07, 0, zc - 0.08), (x + dx + 0.07, yc + 0.15, zc + 0.08), OAK))
        add(box(f"wheel-foot{dx:+.1f}", (x + dx - 0.08, 0, zc - 0.5), (x + dx + 0.08, 0.14, zc + 0.5), OAK))
    line("wheel-axle", (x - 0.4, yc, zc), (x + 0.4, yc, zc), 0.04, IRON, objects, high)
    n = 16 if high else 8
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        p0 = (x, yc + r * math.sin(a0), zc + r * math.cos(a0))
        p1 = (x, yc + r * math.sin(a1), zc + r * math.cos(a1))
        line(f"wheel-rim{k}", p0, p1, 0.045, OAK, objects, high)
    for k in range(4):
        a = math.pi * k / 4
        line(f"wheel-spoke{k}", (x, yc - r * math.sin(a), zc - r * math.cos(a)), (x, yc + r * math.sin(a), zc + r * math.cos(a)),
             0.025, OAK, objects, high)
    line("wheel-crank", (x - 0.4, yc, zc), (x - 0.4, yc - 0.35, zc + 0.1), 0.025, IRON, objects, high)
    line("wheel-handle", (x - 0.4, yc - 0.35, zc + 0.1), (x - 0.65, yc - 0.35, zc + 0.1), 0.03, OAK, objects, high)
    # The whirl head facing down the walk: a board on two legs, four whirls with hooks.
    hz = zh - 2.4
    add(box("whirl-board", (x - 0.55, 1.05, hz - 0.05), (x + 0.55, 1.45, hz + 0.05), OAK))
    for dx in (-0.5, 0.5):
        add(box(f"whirl-leg{dx:+.1f}", (x + dx - 0.05, 0, hz - 0.05), (x + dx + 0.05, 1.05, hz + 0.05), OAK))
    hooks = []
    for k in range(4):
        wx = x - 0.36 + k * 0.24
        line(f"whirl-spindle{k}", (wx, 1.32, hz + 0.25), (wx, 1.32, hz - 0.12), 0.012, IRON, objects, high)
        line(f"whirl-pulley{k}", (wx, 1.32, hz + 0.14), (wx, 1.32, hz + 0.2), 0.05, OAK, objects, high)
        hooks.append((wx, 1.32, hz - 0.12))
    # The band from the wheel's rim to the whirls.
    line("wheel-band-top", (x, yc + r, zc), (x, 1.37, hz + 0.17), 0.008, YARN, objects, high)
    line("wheel-band-bottom", (x, yc - r + 0.1, zc - 0.3), (x, 1.27, hz + 0.17), 0.008, YARN, objects, high)
    return hooks


def breast_board(objects, high, zh):
    """The breast-board in the east lane: an oak board on two stout braced posts, three heavers through it."""
    add = objects.append
    x, bz = LANES[1], zh - 1.6
    for dx in (-0.6, 0.6):
        add(box(f"breast-post{dx:+.1f}", (x + dx - 0.1, 0, bz - 0.1), (x + dx + 0.1, 1.6, bz + 0.1), OAK))
        add(sharp(prism(f"breast-brace{dx:+.1f}", [(x + dx - 0.05, 0), (x + dx + 0.05, 0), (x + dx + 0.05, 1.1), (x + dx - 0.05, 1.1)],
                        bz + 0.1, bz + 0.12, OAK)))
        obj = log(f"breast-strut{dx:+.1f}", (x + dx, 1.2, bz + 0.08), (x + dx, 0.05, bz + 1.0), 0.06, OAK, 6)
        obj["max_edge"] = 99
        add(obj)
    add(box("breast-board", (x - 0.75, 1.0, bz - 0.06), (x + 0.75, 1.45, bz + 0.06), OAK))
    hooks = []
    for k in range(3):
        hx = x - 0.35 + k * 0.35
        line(f"heaver{k}", (hx, 1.22, bz + 0.3), (hx, 1.22, bz - 0.2), 0.018, IRON, objects, high)
        line(f"heaver-crank{k}", (hx, 1.22, bz + 0.3), (hx, 1.47, bz + 0.3), 0.016, IRON, objects, high)
        hooks.append((hx, 1.22, bz - 0.2))
    return hooks


def stake(name, z, objects, high):
    """A stake across both lanes: a post with a crossbar; pegs keep the yarns and strands apart."""
    add = objects.append
    add(box(f"{name}-post", (-0.08, 0, z - 0.08), (0.08, 1.25, z + 0.08), OAK))
    add(box(f"{name}-bar", (-2.3, 1.25, z - 0.06), (2.3, 1.37, z + 0.06), OAK))
    if high:
        for k in range(10):
            px = -2.1 + k * 0.4 + (0.2 if k >= 5 else 0.0) - 0.1
            add(sharp(box(f"{name}-peg{k}", (px - 0.012, 1.37, z - 0.012), (px + 0.012, 1.5, z + 0.012), OAK)))


def top_sledge(objects, high, z):
    """The top: a grooved cone on its handle, riding a small sledge in the laying lane."""
    add = objects.append
    x = LANES[1]
    for dx in (-0.3, 0.3):
        add(box(f"top-runner{dx:+.1f}", (x + dx - 0.05, 0, z - 0.45), (x + dx + 0.05, 0.12, z + 0.45), OAK))
    add(box("top-bed", (x - 0.36, 0.12, z - 0.2), (x + 0.36, 0.2, z + 0.2), OAK))
    for dx in (-0.25, 0.25):
        add(box(f"top-cheek{dx:+.1f}", (x + dx - 0.04, 0.2, z - 0.06), (x + dx + 0.04, 1.3, z + 0.06), OAK))
    cone = log("top-cone", (x, 1.22, z + 0.22), (x, 1.22, z - 0.22), 0.2, OAK, 12 if high else 6)
    # Taper the cone toward the foot by scaling its far ring.
    me = cone.data
    for v in me.vertices:
        if v.co.y > -(z) + 0.0:  # Blender y = -z; the far (foot) end has the larger Blender y
            v.co.x = x + (v.co.x - x) * 0.45
            v.co.z = 1.22 + (v.co.z - 1.22) * 0.45
    cone["max_edge"] = 99
    add(cone)
    if high:
        for k in range(3):
            a = 2 * math.pi * k / 3 + math.pi / 2
            gx, gy = x + 0.17 * math.cos(a), 1.22 + 0.17 * math.sin(a)
            add(sharp(box(f"top-groove{k}", (gx - 0.02, gy - 0.02, z - 0.23), (gx + 0.02, gy + 0.02, z + 0.23), IRON)))
    line("top-handle", (x, 1.22, z), (x + 0.0, 1.22, z - 1.4), 0.03, OAK, objects, high)
    return (x, 1.22, z + 0.22), (x, 1.22, z - 0.22)


def traveller(objects, high, z):
    """The traveller at the foot: runners, a platform weighed down with stones, an upright braced board, one hook."""
    add = objects.append
    x = LANES[1]
    for dx in (-0.45, 0.45):
        add(box(f"traveller-runner{dx:+.1f}", (x + dx - 0.07, 0, z - 0.9), (x + dx + 0.07, 0.16, z + 0.9), OAK))
    add(box("traveller-bed", (x - 0.55, 0.16, z - 0.85), (x + 0.55, 0.24, z + 0.85), OAK))
    add(box("traveller-board", (x - 0.45, 0.24, z + 0.6), (x + 0.45, 1.35, z + 0.72), OAK))
    obj = log("traveller-strut", (x, 1.2, z + 0.62), (x, 0.26, z - 0.2), 0.05, OAK, 6)
    obj["max_edge"] = 99
    add(obj)
    line("traveller-hook", (x, 1.22, z + 0.72), (x, 1.22, z + 0.95), 0.02, IRON, objects, high)
    for k, (dx, dz) in enumerate(((-0.25, -0.5), (0.22, -0.45), (0.0, 0.05))):
        stone = dome(f"weight-stone{k}", (x + dx, 0.24, z + dz), 0.24, 0.2, 0.22, STONE, segments=8 if high else 5, rings=2)
        add(stone)
    return (x, 1.22, z + 0.95)


def reel(objects, high, z):
    """The yarn reel in the spinning lane at the foot: four arms on an axle between two standards, yarn wound on."""
    add = objects.append
    x, y, r = LANES[0], 0.85, 0.5
    for dz in (-0.3, 0.3):
        add(box(f"reel-standard{dz:+.1f}", (x - 0.06, 0, z + dz - 0.06), (x + 0.06, y + 0.1, z + dz + 0.06), OAK))
        add(box(f"reel-foot{dz:+.1f}", (x - 0.45, 0, z + dz - 0.07), (x + 0.45, 0.12, z + dz + 0.07), OAK))
    line("reel-axle", (x, y, z - 0.4), (x, y, z + 0.4), 0.035, OAK, objects, high)
    for k in range(4):
        a = math.pi * k / 4
        for dz in (-0.2, 0.2):
            line(f"reel-arm{k}{dz:+.1f}", (x - r * math.cos(a), y - r * math.sin(a), z + dz), (x + r * math.cos(a), y + r * math.sin(a), z + dz),
                 0.02, OAK, objects, high)
    yarn = log("reel-yarn", (x, y, z - 0.18), (x, y, z + 0.18), r - 0.05, YARN, 8)
    yarn["max_edge"] = 99
    add(yarn)


def fences(objects, high, zf, zh):
    """Post-and-rail fences down both sides and across the foot; the head is closed by the hemp house."""
    add = objects.append
    rails = (0.55, 1.05)
    for side in (-1, 1):
        x = side * (HW - 0.06)
        for y in rails:
            r = box(f"rail{side}{y}", (x - 0.04, y - 0.05, zf), (x + 0.04, y + 0.05, zh), OAK)
            r["max_edge"] = 6.0 if high else 999
            add(r)
        n = max(1, int((zh - zf) / 3.0))
        for k in range(n + 1):
            z = zf + 0.06 + (zh - zf - 0.12) * k / n
            add(sharp(box(f"fence-post{side}{k}", (x - 0.06, 0, z - 0.06), (x + 0.06, 1.2, z + 0.06), OAK)))
    for y in rails:
        add(box(f"foot-rail{y}", (-HW, y - 0.05, zf), (HW, y + 0.05, zf + 0.08), OAK))
    for x in (-1.5, 0.0, 1.5):
        add(sharp(box(f"foot-post{x:+.1f}", (x - 0.06, 0, zf), (x + 0.06, 1.2, zf + 0.12), OAK)))
    # Between the hemp house and the fences at the head.
    for side in (-1, 1):
        add(box(f"head-fence{side}", (min(side * 2.6, side * HW), 0, zh), (max(side * 2.6, side * HW), 1.2, LENGTH / 2), BOARD))


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    zhead, zfoot = LENGTH / 2, -LENGTH / 2
    ground = box("walk", (-HW, 0, zfoot), (HW, GROUND, zhead), EARTH)
    ground["max_edge"] = 4.0 if high else 999
    ground["bevel"] = False
    add(ground)
    for x in LANES:
        p = box(f"trodden{x:+.1f}", (x - 0.45, GROUND, zfoot + 0.5), (x + 0.45, GROUND + 0.006, zhead - 6.0), PATH)
        p["max_edge"] = 4.0 if high else 999
        p["bevel"] = False
        add(p)
    zh = hemp_house(objects, high, zhead - 0.25)  # the roof's verge reaches the road edge
    zp = pentice(objects, high, zh)
    whirls = wheel(objects, high, zh)
    heavers = breast_board(objects, high, zh)
    # Stakes from below the pentice to the foot, about 6.6 m apart.
    first, last = zp - 3.0, zfoot + 9.0
    n = max(1, round((first - last) / 6.6))
    stakes = [first - (first - last) * k / n for k in range(n + 1)]
    for k, z in enumerate(stakes):
        stake(f"stake{k}", z, objects, high)
    # Spinning: the yarns run from the whirl hooks over the stakes to the spinner at the middle stake.
    mid = stakes[len(stakes) // 2]
    for k, (hx, hy, hz) in enumerate(whirls):
        px = -2.2 + k * 0.4
        line(f"yarn{k}", (hx, hy, hz), (px, 1.42, mid), 0.008 if high else 0.02, YARN, objects, high)
    # Laying: three strands from the heavers to the top, then the laid rope to the traveller at the foot.
    tz = (mid + zfoot + 4.0) / 2
    front, back = top_sledge(objects, high, tz)
    for k, (hx, hy, hz) in enumerate(heavers):
        line(f"strand{k}", (hx, hy, hz), (front[0] + (k - 1) * 0.12, 1.22 + 0.1 * (k % 2), front[2]), 0.014 if high else 0.025,
             YARN, objects, high)
    hook = traveller(objects, high, zfoot + 2.2)
    line("laid-rope", back, hook, 0.03, YARN, objects, high)
    reel(objects, high, zfoot + 2.4)
    fences(objects, high, zfoot, zh)
    finish(objects, max_edge=1.4 if high else 999, bevel_width=0.015 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/ropewalk.py", "length": LENGTH}
    return objects, [], meta
