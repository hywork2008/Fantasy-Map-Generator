"""Building blocks for the MV model scripts, in the MV frame: x right, y up, z towards the front (metres).

Blender is Z up with -Y in front, so `mv(x, y, z)` maps a point of the MV frame to Blender (x, -z, y). Every object
carries a paint description (`obj["paint"]`) that `paint_colour` turns into a vertex colour after the AO bake.
"""

import math

import bmesh
import bpy
from mathutils import Vector, noise

from common import srgb_to_linear


def mv(x, y, z):
    return Vector((x, -z, y))


def _link(name, bm, paint, smooth=False):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj["paint"] = paint
    for polygon in mesh.polygons:
        polygon.use_smooth = smooth
    return obj


def box(name, lo, hi, paint):
    """An axis-aligned box from corner `lo` to corner `hi` (MV frame)."""
    bm = bmesh.new()
    xs, ys, zs = (lo[0], hi[0]), (lo[1], hi[1]), (lo[2], hi[2])
    v = {}
    for i, x in enumerate(xs):
        for j, y in enumerate(ys):
            for k, z in enumerate(zs):
                v[i, j, k] = bm.verts.new(mv(x, y, z))
    faces = [
        ((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)),
        ((1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)),
        ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)),
        ((0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)),
        ((0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)),
        ((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)),
    ]
    for f in faces:
        bm.faces.new([v[c] for c in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, paint)


def prism(name, points_xy, z0, z1, paint):
    """A prism from a polygon in the x/y (width/height) plane, extruded from z0 to z1 (gable walls, roof ends)."""
    bm = bmesh.new()
    front = [bm.verts.new(mv(x, y, z1)) for x, y in points_xy]
    back = [bm.verts.new(mv(x, y, z0)) for x, y in points_xy]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(points_xy)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front[i], back[i], back[j], front[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, paint)


def prism_z(name, points_zy, x0, x1, paint):
    """A prism from a polygon in the z/y (depth/height) plane, extruded along x (eaves-on gables, pent roofs)."""
    bm = bmesh.new()
    left = [bm.verts.new(mv(x0, y, z)) for z, y in points_zy]
    right = [bm.verts.new(mv(x1, y, z)) for z, y in points_zy]
    bm.faces.new(left)
    bm.faces.new(list(reversed(right)))
    n = len(points_zy)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([left[i], left[j], right[j], right[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, paint)


def slab(name, corners, thickness, paint, up=False):
    """A thin slab under four corners (MV frame, any slope): roof planes, boards. With `up` the corners give its
    underside instead (a roof laid on its walls)."""
    bm = bmesh.new()
    top = [bm.verts.new(mv(*c)) for c in corners]
    face = bm.faces.new(top)
    face.normal_update()
    normal = face.normal.copy()
    if normal.z < 0:
        normal = -normal
    if up:
        normal = -normal
    bottom = [bm.verts.new(v.co - normal * thickness) for v in top]
    bm.faces.new(list(reversed(bottom)))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new([top[i], bottom[i], bottom[j], top[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, paint)


def cylinder(name, centre, radius, height, paint, segments=10):
    """An upright cylinder; `centre` is the middle of its base (MV frame)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=height)
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=(0, 0, height / 2))
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=mv(*centre))
    return _link(name, bm, paint, smooth=True)


def log(name, a, b, radius, paint, segments=8):
    """A cylinder lying from point `a` to point `b` (MV frame): bundles, poles, beams."""
    bm = bmesh.new()
    pa, pb = mv(*a), mv(*b)
    axis = pb - pa
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=axis.length)
    rotation = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=rotation, verts=bm.verts[:])
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=(pa + pb) / 2)
    return _link(name, bm, paint, smooth=True)


def dome(name, centre, radius_x, radius_z, height, paint, segments=14, rings=6):
    """Half an ellipsoid standing on y = centre.y: a bread oven's dome, a mound."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings * 2, radius=1.0)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-6], context="VERTS")
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        v.co = mv(centre[0] + x * radius_x, centre[1] + max(0.0, z) * height, centre[2] - y * radius_z)
    return _link(name, bm, paint, smooth=True)


def cut(obj, lo, hi):
    """Cut an axis-aligned box (MV frame, corners `lo` and `hi`) out of `obj`: flues, openings."""
    cutter = box(f"{obj.name}-cutter", lo, hi, {})
    modifier = obj.modifiers.new("cut", "BOOLEAN")
    modifier.operation = "DIFFERENCE"
    modifier.solver = "EXACT"
    modifier.object = cutter
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(cutter)
    return obj


def subdivide(obj, max_edge):
    """Cut the object by a regular grid of axis planes so the vertex colours have room to vary. Planar cuts keep
    every face convex, so the triangulation has no long slivers (the colours stay where they are painted)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for axis in range(3):
        lo = min(v.co[axis] for v in bm.verts)
        hi = max(v.co[axis] for v in bm.verts)
        cuts = int((hi - lo) / max_edge)
        if cuts < 1:
            continue
        normal = Vector((0, 0, 0))
        normal[axis] = 1.0
        for i in range(1, cuts + 1):
            co = Vector((0, 0, 0))
            co[axis] = lo + (hi - lo) * i / (cuts + 1)
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=normal)
    bm.to_mesh(obj.data)
    bm.free()


def bevel(obj, width, segments=1):
    modifier = obj.modifiers.new("arris", "BEVEL")
    modifier.width = width
    modifier.segments = segments
    modifier.limit_method = "ANGLE"
    modifier.angle_limit = math.radians(50)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def finish(objects, max_edge=0.7, bevel_width=0.0):
    for obj in objects:
        if bevel_width and obj.get("bevel", True):
            bevel(obj, min(bevel_width, obj.get("bevel_max", bevel_width)))
        subdivide(obj, obj.get("max_edge", max_edge))
        obj.data.set_sharp_from_angle(angle=math.radians(obj.get("sharp_angle", 30)))
        for polygon in obj.data.polygons:
            polygon.use_smooth = True


def lin(rgb):
    return tuple(srgb_to_linear(c) for c in rgb)


def n3(p, freq, offset):
    return noise.noise(Vector((p.x * freq + offset, p.y * freq + offset * 0.7, p.z * freq - offset * 1.3)))


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def paint_colour(obj, ao, p, seed, soot_at=()):
    """Vertex colour of a point `p` (Blender frame) of `obj` from its paint: base colour, mottling, grime near the
    ground, soot near the given sources, then the occlusion."""
    paint = obj["paint"]
    base = lin(tuple(paint["rgb"]))
    variation = paint.get("vary", 0.08)
    tone = 1 + variation * n3(p, paint.get("freq", 3.0), seed) + variation * 0.5 * n3(p, 17.0, seed + 1)
    colour = tuple(c * tone for c in base)
    streak = paint.get("streak", 0.0)
    if streak:
        s = noise.noise(Vector((p.x * 9.0 + seed, p.y * 9.0, p.z * 1.2)))
        colour = mix(colour, lin((0.3, 0.28, 0.25)), streak * max(0.0, s))
    grime = paint.get("grime", 0.35)
    height = p.z
    if grime:
        colour = mix(colour, lin((0.36, 0.31, 0.25)), grime * max(0.0, 0.5 - height) / 0.5)
    for source, radius, strength in soot_at:
        d = (p - source).length
        if d < radius:
            colour = mix(colour, lin((0.12, 0.11, 0.1)), strength * (1 - d / radius) * (0.75 + 0.25 * n3(p, 6.0, seed + 3)))
    shade = paint.get("ao", 1.0)
    occlusion = 1 - shade * (1 - max(0.0, min(1.0, ao)))
    return tuple(max(0.0, min(1.0, c * (0.35 + 0.65 * occlusion))) for c in colour)
