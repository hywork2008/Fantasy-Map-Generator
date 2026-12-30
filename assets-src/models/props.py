"""Shared small props for the MV model scripts (docs/plan/mv-blender-models.md §13), built once with care and reused:
casks, split firewood and woodpiles, round logs, buckets and tubs, sacks and a two-wheeled handcart.

Every function returns a list of objects already placed in the MV frame (x right, y up, z front), resting on the
given base height. `high` chooses the detailed form; the low form keeps the silhouette for CE's distance tier.

Sources for the forms:
- Casks: riven oak staves, a bulge to the middle, the heads set in a groove (the croze) a little inside the stave
  ends (the chime), bound with flat iron hoops, a pair at the chimes and one at each quarter (Kilby, "The Cooper and
  His Trade", 1971). Many medieval casks had hoops of split hazel or willow instead; HY chose iron (2026-12-11), which
  reads as what holds the staves together. Sizes after the English ale measures: barrel 36 gallons, kilderkin
  18, hogshead 54.
- Firewood: billets split from cordwood into halves, thirds and quarters, about 0.5 m long and 8-15 cm across, the
  bark on their outer face; stacked ends-out in a pile on the ground, each piece lying on those below it. Left free a
  pile slumps to a ridge (each course narrower than the one below); held between stakes at its ends it stands square.
- Buckets and tubs: staved like casks, open, with wooden hoops; a bucket has two staves left long as ears for its bail.
- Handcart: a two-wheeled cart pushed or pulled by hand, a plank bed with side boards on an axle and spoked wheels,
  two shafts for handles, resting on a prop stick when left (as in the Luttrell Psalter, c. 1330).
"""

import math
import random

import bmesh
from mathutils import Matrix, Vector

from kit import _link, mv

CASK_OAK = {"rgb": (0.55, 0.41, 0.26), "vary": 0.12, "grime": 0.15, "freq": 14.0}
CASK_HEAD = {"rgb": (0.6, 0.47, 0.31), "vary": 0.1, "grime": 0.0, "freq": 9.0}
IRON_HOOP = {"rgb": (0.22, 0.2, 0.18), "vary": 0.08, "grime": 0.0, "freq": 9.0}
STAKE = {"rgb": (0.42, 0.33, 0.23), "vary": 0.14, "grime": 0.2, "freq": 8.0}
SEAM = {"rgb": (0.12, 0.09, 0.07), "vary": 0.0, "grime": 0.0, "ao": 0.4}
SPLIT = {"rgb": (0.76, 0.63, 0.45), "vary": 0.12, "grime": 0.0, "freq": 16.0}
BARK = {"rgb": (0.33, 0.26, 0.19), "vary": 0.18, "grime": 0.0, "freq": 18.0}
END_GRAIN = {"rgb": (0.72, 0.58, 0.4), "vary": 0.1, "grime": 0.0, "freq": 10.0}
SACKCLOTH = {"rgb": (0.64, 0.56, 0.42), "vary": 0.1, "grime": 0.2, "freq": 6.0}
CORD = {"rgb": (0.5, 0.42, 0.3), "vary": 0.05, "grime": 0.0}
CART_WOOD = {"rgb": (0.47, 0.37, 0.25), "vary": 0.14, "streak": 0.15, "grime": 0.2, "freq": 7.0}
WATER = {"rgb": (0.2, 0.24, 0.23), "vary": 0.04, "grime": 0.0, "ao": 0.3}
WICKER = {"rgb": (0.62, 0.5, 0.32), "vary": 0.15, "grime": 0.0, "freq": 16.0}
WEAVE = {"rgb": (0.5, 0.39, 0.24), "vary": 0.1, "grime": 0.0}

CASK_SIZES = {  # height, head radius, belly radius (m)
    "firkin": (0.46, 0.15, 0.18),
    "kilderkin": (0.6, 0.19, 0.23),
    "barrel": (0.76, 0.24, 0.29),
    "hogshead": (0.9, 0.28, 0.34),
    "puncheon": (1.02, 0.32, 0.38),
}


def _obj(name, bm, paint, matrix, smooth=False, sharp=True):
    bm.transform(matrix)
    obj = _link(name, bm, paint, smooth=smooth)
    if sharp:
        obj["max_edge"] = 99
        obj["bevel"] = False
    return obj


def _pose(at, yaw=0.0, axis=None):
    """Blender-space matrix: the prop's own +y (Blender Z) laid along `axis` ('x' or 'z') if given, turned by `yaw`
    (radians, about the vertical) and moved to `at` (MV frame)."""
    m = Matrix.Translation(mv(*at)) @ Matrix.Rotation(yaw, 4, "Z")
    if axis == "x":
        m = m @ Matrix.Rotation(math.pi / 2, 4, "Y")
    elif axis == "z":
        m = m @ Matrix.Rotation(-math.pi / 2, 4, "X")
    return m


def _ring(bm, y, r, segments, phase=0.0):
    return [bm.verts.new(mv(math.cos(phase + 2 * math.pi * k / segments) * r, y,
                            math.sin(phase + 2 * math.pi * k / segments) * r)) for k in range(segments)]


def _bridge(bm, a, b):
    n = len(a)
    for k in range(n):
        j = (k + 1) % n
        bm.faces.new([a[k], a[j], b[j], b[k]])


def _band(name, profile, y0, y1, out, depth, segments, paint, matrix, closed=True):
    """A hoop: a flat band of rectangular section lying on a surface of revolution `profile(y) -> radius`.
    closed=False leaves out the inner face, which lies buried in the body anyway (for the coarse level)."""
    bm = bmesh.new()
    rings = [_ring(bm, y0, profile(y0) - depth, segments), _ring(bm, y0, profile(y0) + out, segments),
             _ring(bm, y1, profile(y1) + out, segments), _ring(bm, y1, profile(y1) - depth, segments)]
    for i in range(4 if closed else 3):
        _bridge(bm, rings[i], rings[(i + 1) % 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _obj(name, bm, paint, matrix)


def cask(name, at, size="barrel", high=True, yaw=0.0, lying=None):
    """A cask standing on its head at `at`, or lying along `lying` ('x' or 'z') on its belly."""
    height, r_end, r_mid = CASK_SIZES[size]

    def radius(y):
        t = y / height
        return r_end + (r_mid - r_end) * (1 - (2 * t - 1) ** 2)

    x, y, z = at
    matrix = _pose((x, y + (r_mid if lying else 0.0), z), yaw, lying)
    if lying:
        matrix = matrix @ Matrix.Translation((0, 0, -height / 2))
    staves = 16 if high else 8
    rings = 6 if high else 3
    chime, wall = 0.03, 0.022
    bm = bmesh.new()
    loops = []
    for i in range(rings + 1):
        yy = height * i / rings
        r = radius(yy)
        if high:
            # Each stave a little flat between its joints, the joints a hair deeper: the staves read in the light.
            ring = []
            for k in range(staves):
                a0 = 2 * math.pi * k / staves
                a1 = 2 * math.pi * (k + 1) / staves
                for a, rr in ((a0, r - 0.004), (a0 + 0.012, r), (a1 - 0.012, r)):
                    ring.append(bm.verts.new(mv(math.cos(a) * rr, yy, math.sin(a) * rr)))
            loops.append(ring)
        else:
            loops.append(_ring(bm, yy, r, staves))
    for a, b in zip(loops, loops[1:]):
        _bridge(bm, a, b)
    # The chimes: the stave ends stand above the heads, which sit in the croze a little inside.
    n = len(loops[0])
    for top, ends, sign in ((loops[-1], height, -1), (loops[0], 0.0, 1)):
        inner_r = r_end - wall
        lip = [bm.verts.new(mv(v.co.x * inner_r / r_end, (v.co.z), -v.co.y * inner_r / r_end)) for v in top]
        head = [bm.verts.new(mv(v.co.x * inner_r / r_end, ends + sign * chime, -v.co.y * inner_r / r_end)) for v in top]
        if sign < 0:
            _bridge(bm, top, lip)
            _bridge(bm, lip, head)
            bm.faces.new(list(reversed(head)))
        else:
            _bridge(bm, lip, top)
            _bridge(bm, head, lip)
            bm.faces.new(head)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects = [_obj(f"{name}-body", bm, CASK_OAK, matrix, smooth=True)]
    # Iron hoops: flat bands, the chime hoops near each end and the quarter hoops.
    if high:
        for g, (t, w) in enumerate(((0.035, 0.05), (0.23, 0.045), (0.725, 0.045), (0.915, 0.05))):
            y0 = height * t
            objects.append(_band(f"{name}-hoop{g}", radius, y0, y0 + w, 0.006, 0.004, 24, IRON_HOOP, matrix, closed=False))
        # Head boards: the joints between three boards, and the bung on the belly.
        for yy, s in ((height - chime + 0.002, 1), (chime - 0.002, -1)):
            for dx in (-0.06, 0.06):
                bm2 = bmesh.new()
                half = math.sqrt(max(0.0, (r_end - wall) ** 2 - dx * dx)) - 0.01
                bmesh.ops.create_cube(bm2, size=1.0)
                bmesh.ops.scale(bm2, vec=(0.006, 2 * half, 0.003), verts=bm2.verts[:])
                bmesh.ops.translate(bm2, vec=mv(dx, yy, 0), verts=bm2.verts[:])
                objects.append(_obj(f"{name}-headjoint{s}{dx:+.2f}", bm2, SEAM, matrix))
        bm3 = bmesh.new()
        bmesh.ops.create_cone(bm3, cap_ends=True, segments=8, radius1=0.022, radius2=0.022, depth=0.012)
        bmesh.ops.rotate(bm3, verts=bm3.verts[:], cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"))
        bmesh.ops.translate(bm3, vec=mv(r_mid + 0.002, height / 2, 0), verts=bm3.verts[:])
        objects.append(_obj(f"{name}-bung", bm3, SEAM, matrix))
    else:
        # The same four hoops as the detailed cask, on its coarser rings.
        for g, (t, w) in enumerate(((0.035, 0.05), (0.23, 0.045), (0.725, 0.045), (0.915, 0.05))):
            objects.append(_band(f"{name}-hoop{g}", radius, height * t, height * t + w, 0.008, 0.006, staves, IRON_HOOP, matrix,
                                closed=False))
    return objects


def vessel(name, at, r_bottom, r_top, height, high=True, ears=False, water=True, yaw=0.0):
    """An open staved vessel: a bucket (narrowing upward, with ears and a bail) or a tub (widening upward)."""
    matrix = _pose(at, yaw)
    seg = 16 if high else 8
    wall = 0.02

    def radius(y):
        return r_bottom + (r_top - r_bottom) * y / height

    bm = bmesh.new()
    outer = [_ring(bm, 0.0, r_bottom, seg), _ring(bm, height, r_top, seg)]
    inner = [_ring(bm, height, r_top - wall, seg), _ring(bm, 0.05, r_bottom - wall, seg)]
    _bridge(bm, outer[0], outer[1])
    _bridge(bm, outer[1], inner[0])
    _bridge(bm, inner[0], inner[1])
    bm.faces.new(list(reversed(inner[1])))
    bm.faces.new(outer[0])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects = [_obj(f"{name}-staves", bm, CASK_OAK, matrix, smooth=True)]
    for t in (0.12, 0.72):  # the same two hoops at both levels, like the casks
        objects.append(_band(f"{name}-hoop{t}", radius, height * t, height * t + 0.03, 0.005, 0.004, seg, IRON_HOOP, matrix,
                             closed=False))
    if water:
        bm2 = bmesh.new()
        ring = _ring(bm2, height * 0.8, radius(height * 0.8) - wall, seg)
        bm2.faces.new(ring)
        objects.append(_obj(f"{name}-water", bm2, WATER, matrix))
    if ears:
        for s in (-1, 1):
            bm3 = bmesh.new()
            bmesh.ops.create_cube(bm3, size=1.0)
            bmesh.ops.scale(bm3, vec=(0.06, 0.02, 0.1), verts=bm3.verts[:])
            bmesh.ops.translate(bm3, vec=mv(s * (r_top - 0.008), height + 0.04, 0), verts=bm3.verts[:])
            objects.append(_obj(f"{name}-ear{s}", bm3, CASK_OAK, matrix))
        if high:
            bm4 = bmesh.new()
            pts = [mv(math.cos(math.pi * k / 8) * (r_top + 0.01), height + 0.06 + math.sin(math.pi * k / 8) * r_top * 0.8, 0)
                   for k in range(9)]
            for p0, p1 in zip(pts, pts[1:]):
                d = p1 - p0
                c = bmesh.ops.create_cone(bm4, cap_ends=True, segments=5, radius1=0.006, radius2=0.006, depth=d.length)
                rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
                bmesh.ops.transform(bm4, matrix=Matrix.Translation((p0 + p1) / 2) @ rot, verts=c["verts"])
            objects.append(_obj(f"{name}-bail", bm4, CORD, matrix))
    return objects


def _billet_section(kind, R, rng, arc_points):
    """The cross-section (u, v) of a split billet about its log's axis: a sector of the round with bark on the arc."""
    span = {"half": math.pi, "third": 2 * math.pi / 3, "quarter": math.pi / 2, "round": 2 * math.pi}[kind]
    a0 = rng.uniform(0, 2 * math.pi)
    if kind == "round":
        return [(math.cos(a0 + 2 * math.pi * k / 7) * R, math.sin(a0 + 2 * math.pi * k / 7) * R) for k in range(7)], None
    arc = [(math.cos(a0 + span * k / arc_points) * R, math.sin(a0 + span * k / arc_points) * R) for k in range(arc_points + 1)]
    heart = (0.0, 0.0) if kind != "half" else (math.cos(a0 + span / 2) * R * 0.05, math.sin(a0 + span / 2) * R * 0.05)
    return [heart] + arc, (a0, span)


def _prism_along(bm, section, length, axis):
    """Extrude a (u, v) section along `axis` ('x' or 'z') from 0 to length; v is up, u across."""
    def p(u, v, w):
        return mv(w, v, u) if axis == "x" else mv(u, v, w)
    a = [bm.verts.new(p(u, v, 0.0)) for u, v in section]
    b = [bm.verts.new(p(u, v, length)) for u, v in section]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    _bridge(bm, a, b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])


def woodpile(name, x0, x1, z0, z1, height, high=True, base=0.0, along="z", seed=1, stakes=False):
    """Split billets piled ends-out over the rectangle, their length along `along`, each resting on what is under it:
    the pile is built piece by piece on a height map across its width, so nothing hangs in the air. Free, the pile
    rises to a ridge (no course wider than the one below); with `stakes` it is held square between pairs of stakes."""
    rng = random.Random(seed)
    objects = []
    w0, w1 = (x0, x1) if along == "z" else (z0, z1)
    l0, l1 = (z0, z1) if along == "z" else (x0, x1)
    if stakes:
        # Two stakes at each side of the pile near both ends of the billets.
        for u in (w0 + 0.04, w1 - 0.04):
            for l in (l0 + 0.08, l1 - 0.08):
                bm = bmesh.new()
                bmesh.ops.create_cone(bm, cap_ends=True, segments=6 if high else 4, radius1=0.035, radius2=0.03,
                                      depth=height + 0.15)
                p = mv(u, base + (height + 0.15) / 2, l) if along == "z" else mv(l, base + (height + 0.15) / 2, u)
                objects.append(_obj(f"{name}-stake{u:+.2f}{l:+.2f}", bm, STAKE, Matrix.Translation(p)))
        w0, w1 = w0 + 0.08, w1 - 0.08
    bins = 0.01
    cells = max(1, int((w1 - w0) / bins))
    mid, half = (w0 + w1) / 2, (w1 - w0) / 2

    def allowed(u):
        if stakes:
            return base + height
        # A free pile slopes at about 45 degrees from its foot to the ridge.
        return base + min(height, max(0.14, (half - abs(u - mid)) * 1.0))

    hmap = [base] * cells
    arc_points = 3 if high else 1
    count = 0
    for _ in range(900):
        kind = rng.choices(["half", "third", "quarter", "round"], weights=[2, 3, 4, 1])[0]
        R = rng.uniform(0.06, 0.13) if kind != "round" else rng.uniform(0.035, 0.055)
        if not high:
            R *= 1.5  # fewer, larger pieces at the coarse level: the pile keeps its shape at half the triangles
        section, bark = _billet_section(kind, R, rng, arc_points)
        us = [u for u, _ in section]
        vs = [v for _, v in section]
        width, rise = max(us) - min(us), max(vs) - min(vs)
        span = int(width / bins) + 1
        if span >= cells:
            continue
        candidates = []
        for c in range(0, cells - span):
            support = max(hmap[c:c + span])
            if support + rise <= allowed(w0 + (c + span / 2) * bins):
                candidates.append((support + rng.uniform(0, 0.03), c, support))
        if not candidates:
            continue
        _, start, support = min(candidates)
        du = w0 + start * bins - min(us)
        dv = support - min(vs)
        placed = [(u + du, v + dv) for u, v in section]
        for c in range(start, start + span):
            hmap[c] = max(hmap[c], support + rise)
        length = rng.uniform(0.42, 0.58)
        start_l = (l0 + l1) / 2 - length / 2 + rng.uniform(-0.03, 0.03)
        bm = bmesh.new()
        _prism_along(bm, placed, length, along)
        mat = Matrix.Translation(mv(0, 0, start_l) if along == "z" else mv(start_l, 0, 0))
        objects.append(_obj(f"{name}-billet{count}", bm, SPLIT if kind != "round" else BARK, mat))
        if high and bark:
            a0, sp = bark
            outer = [(math.cos(a0 + sp * k / 6) * (R + 0.008) + du, math.sin(a0 + sp * k / 6) * (R + 0.008) + dv)
                     for k in range(7)]
            inner = [(math.cos(a0 + sp * k / 6) * (R - 0.002) + du, math.sin(a0 + sp * k / 6) * (R - 0.002) + dv)
                     for k in reversed(range(7))]
            bm2 = bmesh.new()
            _prism_along(bm2, outer + inner, length, along)
            objects.append(_obj(f"{name}-bark{count}", bm2, BARK, mat))
        count += 1
    return objects


def round_log(name, a, b, radius, high=True):
    """A round log with its bark and pale sawn ends, lying from `a` to `b` (MV frame, on its own underside)."""
    pa, pb = mv(*a), mv(*b)
    axis = pb - pa
    rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    seg = 12 if high else 7
    objects = []
    for part, (r, depth, centre, paint) in {
        "bark": (radius, axis.length - 0.01, (pa + pb) / 2, BARK),
        "end-a": (radius - 0.012, 0.012, pa + axis.normalized() * 0.002, END_GRAIN),
        "end-b": (radius - 0.012, 0.012, pb - axis.normalized() * 0.002, END_GRAIN),
    }.items():
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=depth)
        objects.append(_obj(f"{name}-{part}", bm, paint, Matrix.Translation(centre) @ rot, smooth=True))
    return objects


def sack(name, at, high=True, yaw=0.0, height=0.62, girth=0.24):
    """A filled sack standing, slumped and full at the bottom, its mouth gathered and tied."""
    matrix = _pose(at, yaw)
    rng = random.Random(len(name))
    seg = 12 if high else 7
    # (height fraction, radius fraction): a rounded foot, the full body bulging a little, the shoulder, the gathered neck.
    profile = [(0.0, 0.8), (0.04, 0.97), (0.15, 1.05), (0.4, 1.06), (0.62, 1.0), (0.76, 0.82), (0.86, 0.45),
               (0.9, 0.2), (0.93, 0.17)]
    if not high:
        profile = [(0.0, 0.85), (0.15, 1.05), (0.62, 1.0), (0.8, 0.6), (0.93, 0.17)]
    bm = bmesh.new()
    wobble = [1 + 0.05 * rng.uniform(-1, 1) for _ in range(seg)]
    rings = []
    for t, f in profile:
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            r = girth * f * wobble[k]
            ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r * 0.82, t * height)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        _bridge(bm, a, b)
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects = [_obj(f"{name}-cloth", bm, SACKCLOTH, matrix, smooth=True)]
    bm2 = bmesh.new()
    bmesh.ops.create_cone(bm2, cap_ends=True, segments=8, radius1=girth * 0.2, radius2=girth * 0.2, depth=0.03)
    bmesh.ops.translate(bm2, vec=(0, 0, height * 0.9), verts=bm2.verts[:])
    objects.append(_obj(f"{name}-tie", bm2, CORD, matrix))
    if high:
        # The gathered mouth above the tie, flaring a little.
        bm3 = bmesh.new()
        bmesh.ops.create_cone(bm3, cap_ends=True, segments=8, radius1=girth * 0.17, radius2=girth * 0.3, depth=0.07)
        bmesh.ops.translate(bm3, vec=(0, 0, height * 0.93 + 0.035), verts=bm3.verts[:])
        objects.append(_obj(f"{name}-mouth", bm3, SACKCLOTH, matrix, smooth=True))
    return objects


def _beam(bm, p0, p1, w, h):
    """A rectangular timber from p0 to p1 (Blender vectors), w wide (horizontal) and h deep."""
    d = p1 - p0
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    c = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d.length), verts=c["verts"])
    bmesh.ops.transform(bm, matrix=Matrix.Translation((p0 + p1) / 2) @ rot, verts=c["verts"])


def handcart(name, at, high=True, yaw=0.0):
    """A two-wheeled handcart: wheels at +z, the shafts running back to -z onto a prop stick so the bed stands level."""
    matrix = _pose(at, yaw)
    R, axle_y = 0.42, 0.42
    bed_y, hw, z_front, z_back = 0.6, 0.42, 0.35, -0.9
    objects = []
    bm = bmesh.new()
    planks = 5 if high else 1
    for i in range(planks):
        a = -hw + 2 * hw * i / planks + (0.006 if high else 0.0)
        b = -hw + 2 * hw * (i + 1) / planks - (0.006 if high else 0.0)
        c = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(b - a, z_front - z_back, 0.035), verts=c["verts"])
        bmesh.ops.translate(bm, vec=mv((a + b) / 2, bed_y, (z_front + z_back) / 2), verts=c["verts"])
    for s in (-1, 1):
        # Side boards and the two shafts, which are the bed's side bearers run on into handles.
        c = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.03, z_front - z_back, 0.22), verts=c["verts"])
        bmesh.ops.translate(bm, vec=mv(s * (hw + 0.015), bed_y + 0.13, (z_front + z_back) / 2), verts=c["verts"])
        _beam(bm, mv(s * (hw - 0.04), bed_y - 0.05, z_front + 0.05), mv(s * (hw - 0.12), bed_y - 0.03, z_back - 0.85), 0.06, 0.07)
    # Cross bearer and the axle bed.
    _beam(bm, mv(-hw, bed_y - 0.06, z_back + 0.1), mv(hw, bed_y - 0.06, z_back + 0.1), 0.06, 0.06)
    _beam(bm, mv(-hw - 0.12, axle_y, 0.0), mv(hw + 0.12, axle_y, 0.0), 0.06, 0.06)
    # The prop stick under the handles.
    _beam(bm, mv(0, 0, z_back - 0.55), mv(0, bed_y - 0.03, z_back - 0.55), 0.05, 0.05)
    _beam(bm, mv(-0.35, bed_y - 0.06, z_back - 0.55), mv(0.35, bed_y - 0.06, z_back - 0.55), 0.05, 0.05)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects.append(_obj(f"{name}-body", bm, CART_WOOD, matrix))
    for s in (-1, 1):
        x = s * (hw + 0.12)
        bmw = bmesh.new()
        seg = 16 if high else 8
        spokes = 8 if high else 4
        # Felloes: a rim of rectangular section; spokes; the hub.
        for k in range(seg):
            a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
            p0 = mv(x, axle_y + math.sin(a0) * (R - 0.03), math.cos(a0) * (R - 0.03))
            p1 = mv(x, axle_y + math.sin(a1) * (R - 0.03), math.cos(a1) * (R - 0.03))
            _beam(bmw, p0, p1, 0.06, 0.06)
        for k in range(spokes):
            a = 2 * math.pi * k / spokes + 0.2
            p0 = mv(x, axle_y + math.sin(a) * 0.07, math.cos(a) * 0.07)
            p1 = mv(x, axle_y + math.sin(a) * (R - 0.05), math.cos(a) * (R - 0.05))
            _beam(bmw, p0, p1, 0.035, 0.035)
        _beam(bmw, mv(x - 0.1, axle_y, 0.0), mv(x + 0.1, axle_y, 0.0), 0.13, 0.13)
        bmesh.ops.recalc_face_normals(bmw, faces=bmw.faces[:])
        objects.append(_obj(f"{name}-wheel{s}", bmw, CART_WOOD, matrix))
    return objects


def basket(name, at, r_bottom, r_top, height, high=True, contents=None, rim=True):
    """An open round wicker basket (a market basket, a fish pad): a flared woven wall with a rolled rim and, in the
    detailed form, the weave's rows; `contents` heaps it with that paint."""
    matrix = _pose(at)
    seg = 14 if high else 7
    wall = 0.022
    bm = bmesh.new()
    rings = [_ring(bm, 0.0, r_bottom, seg), _ring(bm, height, r_top, seg), _ring(bm, height, r_top - wall, seg),
             _ring(bm, wall, r_bottom - wall, seg)]
    for a, b in zip(rings, rings[1:]):
        _bridge(bm, a, b)
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[3])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    objects = [_obj(f"{name}-wall", bm, WICKER, matrix)]

    def radius(y):
        return r_bottom + (r_top - r_bottom) * y / height

    if rim:
        objects.append(_band(f"{name}-rim", radius, height - 0.03, height + 0.005, 0.012, 0.004, seg, WEAVE, matrix,
                             closed=False))
    if high:
        for k in range(1, int(height / 0.09)):
            y = k * 0.09
            objects.append(_band(f"{name}-row{k}", radius, y - 0.006, y + 0.006, 0.004, 0.002, seg, WEAVE, matrix,
                                 closed=False))
    if contents:
        bm2 = bmesh.new()
        top = height - 0.02
        ring = _ring(bm2, top, r_top - wall - 0.005, seg)
        crown = bm2.verts.new(mv(0, top + 0.06, 0))
        for k in range(seg):
            bm2.faces.new([ring[k], ring[(k + 1) % seg], crown])
        bm2.faces.new(list(reversed(ring)))
        bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces[:])
        objects.append(_obj(f"{name}-fill", bm2, contents, matrix))
    return objects
