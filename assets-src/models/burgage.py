"""Shared parts of a late medieval craftsman's burgage plot (docs/plan/mv-blender-models.md §23): the jettied
shop-house on the street, pitched and lean-to roofs, fences, hurdles and a cart gate. MV frame: +z is the street."""

import math

from chandlery import wall_pieces  # noqa: F401  (solid walls with open doors and windows, used by the plots)
from frame import framed_wall
from kit import box, cut, cylinder, log, prism, prism_z, slab
from masonry import sharp

EARTH = {"rgb": (0.46, 0.41, 0.33), "vary": 0.18, "grime": 0.0, "freq": 6.0}
COBBLE = {"rgb": (0.56, 0.53, 0.47), "vary": 0.2, "grime": 0.0, "freq": 11.0}
PLASTER = {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45, "streak": 0.15, "freq": 3.0}
OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
DARK_OAK = {"rgb": (0.27, 0.2, 0.14), "vary": 0.1, "grime": 0.1, "freq": 6.0}
BOARD = {"rgb": (0.45, 0.36, 0.26), "vary": 0.12, "streak": 0.2, "grime": 0.2, "freq": 5.0}
STONE = {"rgb": (0.64, 0.6, 0.52), "vary": 0.14, "grime": 0.45, "streak": 0.2, "freq": 3.0}
PLINTH = {"rgb": (0.6, 0.57, 0.5), "vary": 0.12, "grime": 0.5, "freq": 5.0}
BRICK = {"rgb": (0.55, 0.31, 0.22), "vary": 0.14, "grime": 0.2, "freq": 7.0}
TILE = {"rgb": (0.58, 0.32, 0.23), "vary": 0.12, "streak": 0.18, "grime": 0.0, "freq": 2.5}
RIDGE = {"rgb": (0.48, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
WATTLE = {"rgb": (0.5, 0.41, 0.28), "vary": 0.2, "grime": 0.1, "freq": 12.0}
GROUND = 0.04


def roof(name, axis, u0, u1, v0, v1, eave, ridge, over, verge, objects, high, paint=TILE, thick=0.1):
    """A pitched roof with its ridge along `axis` ('x' or 'z'): u along the ridge, v across it. The eaves run `over`
    past the walls, the verges `verge` past the gables. High shows the courses of the tiles."""
    vr, half = (v0 + v1) / 2, (v1 - v0) / 2
    s = (ridge - eave) / half
    a, b = u0 - verge, u1 + verge

    def p(u, y, v):
        return (u, y, v) if axis == "x" else (v, y, u)

    lift = thick * math.sqrt(1 + s * s)  # vertical height of the roof's upper face over its underside
    for side in (-1, 1):
        ve, ye = vr + side * (half + over), eave - s * over
        obj = slab(f"{name}-roof{side}", [p(a, ridge, vr), p(b, ridge, vr), p(b, ye, ve), p(a, ye, ve)], thick, paint, up=True)
        obj["max_edge"] = 1.2 if high else 99
        objects.append(obj)
        if high:
            n = max(2, int(math.hypot(half + over, ridge - ye) / 0.36))
            for k in range(1, n):
                t = k / n
                yc, vc = ridge - (ridge - ye) * t + lift, vr + side * (half + over) * t
                d = 0.045
                c = slab(f"{name}-course{side}{k}", [p(a, yc, vc), p(b, yc, vc), p(b, yc - s * d, vc + side * d),
                                                     p(a, yc - s * d, vc + side * d)], 0.022, paint, up=True)
                c["max_edge"] = 1.6
                c["bevel"] = False
                objects.append(c)
    lo, hi = p(a, ridge + 0.05, vr - 0.13), p(b, ridge + 0.24, vr + 0.13)
    objects.append(box(f"{name}-ridge", tuple(map(min, lo, hi)), tuple(map(max, lo, hi)), RIDGE if paint is TILE else paint))


def lean_to(name, x0, x1, z0, z1, y_back, y_front, objects, posts, paint=TILE, over=0.15):
    """A lean-to roof on posts along its open front (z1), its high side at z0."""
    for x in posts:
        objects.append(sharp(cylinder(f"{name}-post{x:+.1f}", (x, GROUND, z1 - 0.1), 0.08, y_front - GROUND, OAK, segments=8)))
    objects.append(box(f"{name}-plate", (x0, y_front - 0.15, z1 - 0.18), (x1, y_front, z1), OAK))
    s = (y_back - y_front) / (z1 - z0)
    objects.append(slab(f"{name}-roof", [(x0, y_back, z0), (x1, y_back, z0), (x1, y_front - s * over, z1 + over),
                                         (x0, y_front - s * over, z1 + over)], 0.07, paint, up=True))


def brace(name, x0, y0, x1, y1, z0, z1, objects, width=0.13):
    """A straight brace across a framed front in the x/y plane."""
    dx, dy = x1 - x0, y1 - y0
    n = math.hypot(dx, dy)
    ox, oy = -dy / n * width / 2, dx / n * width / 2
    objects.append(sharp(prism(name, [(x0 + ox, y0 + oy), (x0 - ox, y0 - oy), (x1 - ox, y1 - oy), (x1 + ox, y1 + oy)], z0, z1, OAK)))


def shop_house(objects, high, *, ridge_axis, x0, x1, zb, zf, zj, eave, ridge, door, shops, windows, back_door, chimney,
               ground_windows=(), sill=0.3, joist=2.75, upper=2.9):
    """A timber-framed, jettied shop-house of two storeys: ground-floor front at zf, the upper storey out to zj. `door`
    is (a, b); `shops` are unglazed windows (a, b, ya, yb) whose lower shutter is let down as a stall-board and whose
    upper one is propped as a hood; `windows` light the upper front; `chimney` is the centre x of the back stack."""
    add = objects.append
    add(box("house-plinth", (x0, 0, zb), (x1, sill, zf), PLINTH))
    add(box("shop-floor", (x0 + 0.15, sill, zb + 0.15), (x1 - 0.15, sill + 0.02, zf - 0.15), BOARD))
    openings = [(a, b, ya, yb, True) for a, b, ya, yb in shops] + [(door[0], door[1], sill, 2.4, True)] + list(ground_windows)
    framed_wall("front-ground", "x", x0, x1, zf, 1, sill, joist, openings, objects, high)
    framed_wall("back-ground", "x", x0, x1, zb, -1, sill, joist, [(back_door[0], back_door[1], sill, 2.3, True)], objects, high)
    for x, out in ((x0, -1), (x1, 1)):
        framed_wall(f"end-ground{out}", "z", zb, zf, x, out, sill, joist, [], objects, high)
        framed_wall(f"end-upper{out}", "z", zb, zj, x, out, upper, eave, [(zb + 1.6, zb + 2.5, 3.8, 4.6)] if out < 0 else [],
                    objects, high)
    add(box("jetty-floor", (x0, joist, zb), (x1, upper, zj), DARK_OAK))
    if high:
        n = round((x1 - x0) / 0.45)
        for k in range(n + 1):
            x = x0 + 0.1 + (x1 - x0 - 0.2) * k / n
            add(sharp(box(f"joist{k}", (x - 0.07, joist - 0.14, zf), (x + 0.07, joist, zj - 0.02), OAK)))
    add(box("bressumer", (x0, upper - 0.2, zj - 0.12), (x1, upper + 0.06, zj + 0.02), OAK))
    framed_wall("front-upper", "x", x0, x1, zj, 1, upper, eave, list(windows), objects, high)
    framed_wall("back-upper", "x", x0, x1, zb, -1, upper, eave, [(back_door[0], back_door[1], 3.8, 4.6)], objects, high)
    if high:
        for i, (a, b, ya, yb) in enumerate(windows):
            n = max(2, round((b - a) / 0.22))
            for k in range(1, n):
                u = a + (b - a) * k / n
                add(sharp(box(f"mullion{i}-{k}", (u - 0.035, ya, zj - 0.2), (u + 0.035, yb, zj - 0.12), OAK)))
        for s, x in ((1, x0), (-1, x1)):
            brace(f"front-brace{s}", x + s * 0.22, upper + 0.95, x + s * 0.85, upper + 0.05, zj - 0.02, zj + 0.035, objects)
    # Gables: plaster between a tie, a collar and studs, on the street (ridge along z) or at the sides (ridge along x).
    if ridge_axis == "z":
        ur, half = (x0 + x1) / 2, (x1 - x0) / 2
        for z, out in ((zj, 1), (zb, -1)):
            add(prism(f"gable{out}", [(x0, eave), (x1, eave), (ur, ridge)], *sorted((z, z - out * 0.16)), PLASTER))
            g0, g1 = sorted((z - out * 0.08, z + out * 0.03))
            add(sharp(box(f"gable-tie{out}", (x0, eave - 0.05, g0), (x1, eave + 0.15, g1), OAK)))
            for t in (0.36, 0.7):
                h = half * (1 - t)
                y = eave + (ridge - eave) * t
                add(sharp(box(f"gable-collar{out}{t}", (ur - h + 0.03, y - 0.08, g0), (ur + h - 0.03, y + 0.08, g1), OAK)))
            for f in ((-0.5, 0, 0.5) if high else (0,)):
                x = ur + f * half
                add(sharp(box(f"gable-stud{out}{f}", (x - 0.07, eave + 0.15, g0),
                              (x + 0.07, eave + (ridge - eave) * (1 - abs(f)) - 0.12, g1), OAK)))
        roof("house", "z", zb, zj, x0, x1, eave, ridge, 0.15, 0.04, objects, high)
    else:
        ur, half = (zb + zj) / 2, (zj - zb) / 2
        for x, out in ((x0, -1), (x1, 1)):
            add(prism_z(f"gable{out}", [(zb, eave), (zj, eave), (ur, ridge)], *sorted((x, x - out * 0.16)), PLASTER))
            g0, g1 = sorted((x - out * 0.08, x + out * 0.03))
            add(sharp(box(f"gable-tie{out}", (g0, eave - 0.05, zb), (g1, eave + 0.15, zj), OAK)))
            y = eave + (ridge - eave) * 0.5
            add(sharp(box(f"gable-collar{out}", (g0, y - 0.08, ur - half * 0.47), (g1, y + 0.08, ur + half * 0.47), OAK)))
            add(sharp(box(f"gable-post{out}", (g0, eave + 0.15, ur - 0.08), (g1, ridge - 0.12, ur + 0.08), OAK)))
        roof("house", "x", x0, x1, zb, zj, eave, ridge, 0.08, 0.15, objects, high)
    # The stack against the back wall, its flue open at the top.
    cx0, cx1, cz0, cz1 = chimney - 0.4, chimney + 0.4, zb + 0.05, zb + 0.75
    top = ridge + 0.75
    for obj in (box("house-chimney", (cx0, 0, cz0), (cx1, top, cz1), BRICK),
                box("house-chimney-cap", (cx0 - 0.06, top, cz0 - 0.06), (cx1 + 0.06, top + 0.12, cz1 + 0.06), BRICK)):
        cut(obj, (cx0 + 0.2, top - 0.6, cz0 + 0.18), (cx1 - 0.2, top + 0.5, cz1 - 0.18))
        add(obj)
    for i, (a, b, ya, yb) in enumerate(shops):
        add(box(f"stall-board{i}", (a, ya - 0.06, zf), (b, ya, zf + 0.45), BOARD))
        add(slab(f"shop-hood{i}", [(a, yb + 0.02, zf), (b, yb + 0.02, zf), (b, yb - 0.1, zf + 0.42), (a, yb - 0.1, zf + 0.42)],
                 0.04, BOARD, up=True))
        for x in (a + 0.2, b - 0.2):
            add(sharp(box(f"stall-bracket{i}{x:+.1f}", (x - 0.05, ya - 0.45, zf), (x + 0.05, ya - 0.06, zf + 0.12), OAK)))
            if high:
                add(sharp(log(f"hood-prop{i}{x:+.1f}", (x, ya, zf + 0.4), (x, yb - 0.12, zf + 0.38), 0.018, OAK, 5)))
    # The street door stands open inside against the shop's side; a stone step before it.
    add(box("door-leaf", (door[1] + 0.02, sill, zf - 1.1), (door[1] + 0.08, 2.35, zf - 0.18), DARK_OAK))
    add(box("door-step", (door[0] - 0.1, 0, zf), (door[1] + 0.1, sill, zf + 0.3), PLINTH))


def fence(name, a, b, objects, high, height=1.9):
    """A boarded fence between two points (x, z) of an axis-aligned line, with posts on it in the detailed form."""
    (xa, za), (xb, zb) = a, b
    lo, hi = (min(xa, xb), 0, min(za, zb)), (max(xa, xb), height, max(za, zb))
    along_x = hi[0] - lo[0] > hi[2] - lo[2]
    obj = box(name, lo, hi, BOARD)
    obj["max_edge"] = 2.0 if high else 99
    objects.append(obj)
    if not high:
        return
    length = (hi[0] - lo[0]) if along_x else (hi[2] - lo[2])
    n = max(1, round(length / 1.7))
    for k in range(n + 1):
        u = 0.07 + (length - 0.14) * k / n
        p, q = ((lo[0] + u - 0.06, 0, lo[2] - 0.0), (lo[0] + u + 0.06, height + 0.08, hi[2])) if along_x else (
            (lo[0], 0, lo[2] + u - 0.06), (hi[0], height + 0.08, lo[2] + u + 0.06))
        # The posts stand on the inner side of the boards, whichever side of the plot the fence is on.
        inward = -1 if (lo[2] if along_x else lo[0]) > 0 else 1
        if along_x:
            z = lo[2] if inward < 0 else hi[2]
            p, q = (p[0], 0, min(z, z + inward * 0.08)), (q[0], q[1], max(z, z + inward * 0.08))
        else:
            x = lo[0] if inward < 0 else hi[0]
            p, q = (min(x, x + inward * 0.08), 0, p[2]), (max(x, x + inward * 0.08), q[1], q[2])
        objects.append(sharp(box(f"{name}-post{k}", p, q, OAK)))


def cart_gate(a, b, z, objects, high, height=2.6):
    """A gateway between posts at the street: its inner faces at x = a and b, the leaves swung back into the yard."""
    add = objects.append
    for i, x in enumerate((a - 0.1, b + 0.1)):
        add(box(f"gate-post{i}", (x - 0.1, 0, z - 0.2), (x + 0.1, height, z), OAK))
    add(box("gate-head", (a - 0.2, height, z - 0.2), (b + 0.2, height + 0.18, z), OAK))
    leaf = (b - a) / 2
    for i, (x, s) in enumerate(((a - 0.12, 1), (b + 0.12, -1))):
        lo, hi = min(x, x + s * 0.06), max(x, x + s * 0.06)
        add(box(f"gate-leaf{i}", (lo, 0.08, z - 0.22 - leaf), (hi, 1.9, z - 0.22), BOARD))
        if high:
            for y in (0.4, 1.0, 1.6):
                add(sharp(box(f"gate-ledge{i}{y}", (lo - 0.02, y - 0.05, z - 0.24 - leaf + 0.04), (hi + 0.02, y + 0.05, z - 0.24), OAK)))


def hurdle(name, a, b, objects, high, height=1.15):
    """A wattle hurdle between two points (x, z): hazel rods woven on stakes."""
    length = math.dist(a, b)
    n = max(1, round(length / 0.9))
    ux, uz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    for k in range(n + 1):
        t = length * k / n
        objects.append(sharp(cylinder(f"{name}-stake{k}", (a[0] + ux * t, 0, a[1] + uz * t), 0.035, height + 0.08, OAK,
                                      segments=6 if high else 4)))
    if high:
        rows = int((height - 0.1) / 0.09)
        for r in range(rows):
            y = 0.12 + r * 0.09
            o = 0.022 if r % 2 else -0.022
            objects.append(sharp(log(f"{name}-rod{r}", (a[0] - uz * o, y, a[1] + ux * o), (b[0] + uz * o, y, b[1] - ux * o),
                                     0.043, WATTLE, 5)))
    else:
        lo = (min(a[0], b[0]) - 0.03, 0.1, min(a[1], b[1]) - 0.03)
        hi = (max(a[0], b[0]) + 0.03, height, max(a[1], b[1]) + 0.03)
        objects.append(sharp(box(f"{name}-panel", lo, hi, WATTLE)))


def furnace(name, x0, x1, z0, z1, stack_top, objects, high, liquid):
    """A brick furnace with a copper set in it, its stoke hole to the front (z1) and a stack at the back."""
    add = objects.append
    void = {"rgb": (0.08, 0.06, 0.05), "vary": 0.0, "grime": 0.0, "ao": 0.0}
    ember = {"rgb": (1.0, 0.5, 0.15), "vary": 0.1, "grime": 0.0, "ao": 0.0}
    copper = {"rgb": (0.55, 0.32, 0.2), "vary": 0.08, "grime": 0.0, "ao": 0.6}
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2 + 0.12
    add(box(f"{name}-base", (x0, 0, z0), (x1, 0.8, z1), BRICK))
    add(sharp(box(f"{name}-mouth", (cx - 0.25, 0.14, z1), (cx + 0.25, 0.48, z1 + 0.012), void)))
    add(sharp(box(f"{name}-embers", (cx - 0.2, 0.15, z1), (cx + 0.2, 0.23, z1 + 0.02), ember)))
    seg = 14 if high else 8
    r = min(x1 - x0, z1 - z0) / 2 - 0.12
    pan = cylinder(f"{name}-copper", (cx, 0.8, cz), r, 0.3, copper, segments=seg)
    add(sharp(pan))
    add(sharp(cylinder(f"{name}-liquid", (cx, 1.09, cz), r - 0.04, 0.02, liquid, segments=seg)))
    flue = box(f"{name}-stack", (cx - 0.3, 0.8, z0), (cx + 0.3, stack_top, z0 + 0.42), BRICK)
    cut(flue, (cx - 0.14, stack_top - 0.5, z0 + 0.1), (cx + 0.14, stack_top + 0.2, z0 + 0.32))
    add(flue)
