"""Dressed stonework for the MV model scripts (docs/plan/mv-blender-models.md §23): polygonal steps, tapering shafts,
pointed arches and small stone crosses. MV frame: x right, y up, z front."""

import math

import bmesh
from mathutils import Matrix

from kit import _link, box, mv


def sharp(obj):
    """Leave an object as it is: no bevel, no cuts for the colour."""
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def turn(obj, degrees):
    """Turn an object about the model's vertical axis."""
    obj.data.transform(Matrix.Rotation(math.radians(degrees), 4, "Z"))
    return obj


def ngon(width, sides=8, centre=(0.0, 0.0), phase=None):
    """The plan (x, z) of a regular polygon `width` across its flats, a flat side to the front."""
    r = width / 2 / math.cos(math.pi / sides)
    a0 = math.pi / sides if phase is None else phase
    return [(centre[0] + r * math.sin(a0 + 2 * math.pi * k / sides), centre[1] + r * math.cos(a0 + 2 * math.pi * k / sides))
            for k in range(sides)]


def chamfered_square(width, chamfer, centre=(0.0, 0.0)):
    """The plan of a square with its corners cut off by `chamfer`: eight points, like an octagon's."""
    h, c = width / 2, width / 2 - max(chamfer, 1e-3)
    pts = [(c, h), (h, c), (h, -c), (c, -h), (-c, -h), (-h, -c), (-h, c), (-c, h)]
    return [(centre[0] + x, centre[1] + z) for x, z in pts]


def stack(name, levels, paint, smooth=False):
    """A solid through plan outlines at rising heights: `levels` is [(y, [(x, z), ...]), ...], all of one length."""
    bm = bmesh.new()
    rings = [[bm.verts.new(mv(x, y, z)) for x, z in pts] for y, pts in levels]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            j = (k + 1) % n
            bm.faces.new([a[k], a[j], b[j], b[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, paint, smooth=smooth)


def ring_step(name, outer, inner, y0, y1, paint, objects, joint=0.012, sides=8):
    """A step of dressed blocks: one block to each side of the polygon and each corner mitred, the joints open."""
    po, pi = ngon(outer, sides), ngon(inner, sides)
    for k in range(sides):
        j = (k + 1) % sides
        length = math.dist(po[k], po[j])
        t = joint / 2 / length
        lerp = lambda a, b, s: (a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s)
        # Two stones a side, broken off the middle in turn.
        m = 0.42 if k % 2 else 0.58
        for i, (s0, s1) in enumerate(((t, m - t), (m + t, 1 - t))):
            pts = [lerp(po[k], po[j], s0), lerp(po[k], po[j], s1), lerp(pi[k], pi[j], s1), lerp(pi[k], pi[j], s0)]
            obj = stack(f"{name}-{k}{i}", [(y0, pts), (y1, pts)], paint)
            obj["max_edge"] = 99
            objects.append(obj)


def pointed(a, b, spring, k=1.0, n=5):
    """The intrados of a pointed arch over a..b, left to right; its two arcs have the radius k * span (1 is equilateral,
    less is flatter towards a semicircle at 0.5)."""
    w = b - a
    r = k * w
    half = []
    for i in range(n + 1):
        end = math.acos(max(-1.0, min(1.0, (r - w / 2) / r)))
        t = end * i / n
        half.append((a + r - r * math.cos(t), spring + r * math.sin(t)))
    return half + [(a + b - x, y) for x, y in reversed(half[:-1])]


def arch_wall(name, a, b, spring, top, z0, z1, paint, k=1.0, n=5):
    """The wall over a pointed arch, from its intrados to `top`, between z0 and z1."""
    pts = pointed(a, b, spring, k, n)
    bm = bmesh.new()
    front = [(bm.verts.new(mv(x, y, z1)), bm.verts.new(mv(x, top, z1))) for x, y in pts]
    back = [(bm.verts.new(mv(x, y, z0)), bm.verts.new(mv(x, top, z0))) for x, y in pts]
    for i in range(len(pts) - 1):
        f0, f1, b0, b1 = front[i], front[i + 1], back[i], back[i + 1]
        bm.faces.new([f0[0], f1[0], f1[1], f0[1]])
        bm.faces.new([b0[1], b1[1], b1[0], b0[0]])
        bm.faces.new([b0[0], b1[0], f1[0], f0[0]])
        bm.faces.new([f0[1], f1[1], b1[1], b0[1]])
    for f, r in ((front[0], back[0]), (front[-1], back[-1])):
        if f[1].co.z - f[0].co.z > 1e-4:
            bm.faces.new([f[0], f[1], r[1], r[0]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = _link(name, bm, paint)
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def arch_band(name, a, b, spring, width, z0, z1, paint, k=1.0, n=5):
    """A moulding following a pointed arch: `width` outward from the intrados, between z0 and z1."""
    inner = pointed(a, b, spring, k, n)
    mid = (a + b) / 2
    outer = []
    for x, y in pointed(a - width, b + width, spring, k * (b - a) / (b - a + 2 * width) + width / (b - a + 2 * width), n):
        outer.append((x, y))
    bm = bmesh.new()
    rows = [[bm.verts.new(mv(x, y, z)) for x, y in pts] for pts, z in ((inner, z1), (outer, z1), (outer, z0), (inner, z0))]
    for i in range(len(inner) - 1):
        for r in range(4):
            q = (r + 1) % 4
            bm.faces.new([rows[r][i], rows[r][i + 1], rows[q][i + 1], rows[q][i]])
    for i in (0, len(inner) - 1):
        bm.faces.new([rows[r][i] for r in range(4)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = _link(name, bm, paint)
    obj["max_edge"] = 99
    obj["bevel"] = False
    return obj


def stone_cross(name, y, height, span, thick, paint, objects, high, x=0.0, z=0.0):
    """A cross in the x/y plane: chamfered arms ending in three small lobes (High) or plain blocks (Low)."""
    w = thick * 1.1
    cy = y + height - span / 2
    objects.append(sharp(box(f"{name}-shaft", (x - w / 2, y, z - thick / 2), (x + w / 2, y + height, z + thick / 2), paint)))
    objects.append(sharp(box(f"{name}-arms", (x - span / 2, cy - w / 2, z - thick / 2), (x + span / 2, cy + w / 2, z + thick / 2),
                             paint)))
    if not high:
        return
    lobe = w * 0.62
    ends = [(-span / 2 + lobe * 0.8, 0, 0, 1), (span / 2 - lobe * 0.8, 0, 0, 1), (0, span / 2 - lobe * 0.8, 1, 0)]
    for i, (dx, dy, ux, uy) in enumerate(ends):
        for s in (-1, 1):
            c = (x + dx + ux * s * lobe, cy + dy + uy * s * lobe)
            pts = [(c[0] + lobe * 0.62 * math.cos(math.pi * q / 4), c[1] + lobe * 0.62 * math.sin(math.pi * q / 4)) for q in range(8)]
            from kit import prism
            objects.append(sharp(prism(f"{name}-lobe{i}{s}", pts, z - thick * 0.42, z + thick * 0.42, paint)))
