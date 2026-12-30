"""Shared helpers for the MV model scripts (run inside Blender, see docs/plan/mv-blender-models.md)."""

import json
import math
import os

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# The Blender release the models are built with. Another release may change the bake or the exported vertices.
EXPECTED_BLENDER = "5.3.1"


def check_version():
    if bpy.app.version_string != EXPECTED_BLENDER:
        raise RuntimeError(f"Blender {EXPECTED_BLENDER} expected, found {bpy.app.version_string}")


def reset_scene():
    """Empty the current file, so the same inputs always produce the same result."""
    for collection in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for item in list(collection):
            collection.remove(item)
    scene = bpy.context.scene
    for child in list(scene.collection.children):
        bpy.data.collections.remove(child)
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    return scene


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for modifier in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=modifier.name)


def triangulate(obj):
    """Fixed triangles before baking and export: Blender's own split of quads and n-gons may differ between runs."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(obj.data)
    bm.free()


def _hemisphere(count):
    """Fixed cosine-weighted directions about +Z (a Fibonacci spiral), the same on every run."""
    golden = math.pi * (3 - math.sqrt(5))
    directions = []
    for i in range(count):
        r = math.sqrt((i + 0.5) / count)
        a = i * golden
        directions.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - r * r)))))
    return directions


def bake_ambient_occlusion(objects, rays=96, distance=0.5):
    """Ambient occlusion per corner into each object's `ao` colour attribute, from the objects themselves and the
    ground (z = 0). Cast in Python with fixed directions rather than baked in Cycles, so every run gives the same
    values whatever the order of a face's corners. An object with `casts` = False takes shade but casts none: thin
    pieces laid on a surface would otherwise blacken the few vertices of that surface they happen to cover."""
    for obj in objects:
        triangulate(obj)
    vertices, polygons = [], []
    for obj in objects:
        if not obj.get("casts", True):
            continue
        offset = len(vertices)
        vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        polygons.extend([offset + i for i in p.vertices] for p in obj.data.polygons)
    tree = BVHTree.FromPolygons(vertices, polygons)
    hemisphere = _hemisphere(rays)
    for obj in objects:
        mesh = obj.data
        attribute = mesh.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
        rotation = obj.matrix_world.to_3x3().inverted().transposed()
        normals = mesh.corner_normals
        for index, loop in enumerate(mesh.loops):
            origin = obj.matrix_world @ mesh.vertices[loop.vertex_index].co
            normal = (rotation @ normals[index].vector).normalized()
            frame = normal.to_track_quat("Z", "Y").to_matrix()
            start = origin + normal * 0.002
            open_rays = 0
            for local in hemisphere:
                direction = frame @ local
                if direction.z < -1e-6 and -start.z / direction.z < distance:
                    continue
                if tree.ray_cast(start, direction, distance)[0] is None:
                    open_rays += 1
            value = open_rays / len(hemisphere)
            attribute.data[index].color = (value, value, value, 1.0)


def to_three(v):
    """Blender (Z up, -Y front) to the MV frame (Y up, +Z front)."""
    return (v[0], v[2], -v[1])


def export_vertices(objects, colour_of, path, meta):
    """Write the triangles of `objects` as flat, non-indexed position / normal / colour arrays (MV frame).
    `colour_of(obj, loop_index, position)` returns the linear RGB of a corner."""
    positions, normals, colours = [], [], []
    # Triangles of objects whose paint is marked "tint" (a dyed cloth that MV/CE recolour per palette): runs of
    # [first triangle, count] and the paint's own sRGB colour, which the runtime divides out.
    tint_runs, tint_rgb = [], None
    for obj in objects:
        # A ghost casts shade in the bake (the wall a part stands against) but is not part of the model.
        if obj.get("ghost", False):
            continue
        paint = obj.get("paint")
        tinted = paint is not None and bool(paint.get("tint", False))
        start = len(positions) // 9
        mesh = obj.data
        mesh.calc_loop_triangles()
        corner_normals = mesh.corner_normals
        matrix = obj.matrix_world
        rotation = matrix.to_3x3().inverted().transposed()
        triangles = []
        for triangle in mesh.loop_triangles:
            corners = []
            for loop in triangle.loops:
                vertex = mesh.loops[loop].vertex_index
                p = matrix @ mesh.vertices[vertex].co
                n = (rotation @ corner_normals[loop].vector).normalized()
                corners.append(
                    (
                        tuple(round(c, 4) + 0.0 for c in to_three(p)),
                        tuple(round(c, 3) + 0.0 for c in to_three(n)),
                        tuple(round(c, 3) + 0.0 for c in colour_of(obj, loop, p)),
                    )
                )
            # Start each triangle at its smallest corner (winding kept) and sort the triangles, so the file does not
            # depend on how Blender happened to order faces and corners.
            first = min(range(3), key=lambda i: corners[i][0])
            triangles.append(corners[first:] + corners[:first])
        for triangle in sorted(triangles):
            for position, normal, colour in triangle:
                positions.extend(position)
                normals.extend(normal)
                colours.extend(colour)
        if tinted and triangles:
            if tint_rgb is None:
                tint_rgb = [round(c, 4) for c in paint["rgb"]]
            if tint_runs and tint_runs[-1][0] + tint_runs[-1][1] == start:
                tint_runs[-1][1] += len(triangles)
            else:
                tint_runs.append([start, len(triangles)])
    xs, ys, zs = positions[0::3], positions[1::3], positions[2::3]
    data = dict(meta)
    data.update(
        {
            "blender": bpy.app.version_string,
            "triangles": len(positions) // 9,
            "bounds": {"min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]},
            "positions": positions,
            "normals": normals,
            "colors": colours,
        }
    )
    if tint_runs:
        data["tint"] = {"rgb": tint_rgb, "runs": tint_runs}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, separators=(",", ":"))
        handle.write("\n")
    return data["triangles"]


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else math.pow((c + 0.055) / 1.055, 2.4)


def paint_of(seed, soot):
    """The per-corner colour function of a painted model (kit.paint_colour) after `bake_ambient_occlusion`."""
    from kit import paint_colour

    def colour_of(obj, loop, p):
        ao = obj.data.color_attributes["ao"].data[loop].color[0]
        return paint_colour(obj, ao, p, seed, soot)

    return colour_of
