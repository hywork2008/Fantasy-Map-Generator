"""Plain stone grave marker (MV family `medieval.plain-stone-grave-marker`), built for CE's churchyards.

Designed from the record of English churchyard memorials, not from any other MV model: before the 17th century most
graves were unmarked earth mounds; the first common stone markers were small, thick, uninscribed or barely lettered
headstones with a round or shouldered head, often paired with a low footstone at the other end of the grave. The
stone stands at the head (-Z in the MV frame) and faces along the grave (+Z).
"""

import math

import bmesh
import bpy
from mathutils import Vector, noise

from common import apply_modifiers, bake_ambient_occlusion, srgb_to_linear

MODEL_ID = "plain-stone-grave-marker"
SEED = 19

# Metres. Footprint about 0.72 x 1.36 m, scaled by CE to the grave plot (0.8 x 1.3 m).
HEAD = {"width": 0.6, "shoulder": 0.62, "height": 0.9, "thickness": 0.11, "y": 0.56, "lean_deg": 2.5}
FOOT = {"width": 0.26, "shoulder": 0.15, "height": 0.25, "thickness": 0.07, "y": -0.7, "lean_deg": -3.0}
MOUND = {"half_width": 0.34, "half_length": 0.6, "height": 0.13, "y": -0.06}

STONE = tuple(srgb_to_linear(c) for c in (0.64, 0.62, 0.56))
STAIN = tuple(srgb_to_linear(c) for c in (0.36, 0.35, 0.31))
LICHEN = tuple(srgb_to_linear(c) for c in (0.62, 0.64, 0.42))
LICHEN_ORANGE = tuple(srgb_to_linear(c) for c in (0.76, 0.6, 0.34))
GRASS = tuple(srgb_to_linear(c) for c in (0.4, 0.48, 0.26))
GRASS_DRY = tuple(srgb_to_linear(c) for c in (0.5, 0.5, 0.3))
SOIL = tuple(srgb_to_linear(c) for c in (0.4, 0.32, 0.23))


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def scale(c, k):
    return tuple(x * k for x in c)


def n3(p, freq, offset):
    return noise.noise(Vector((p.x * freq + offset, p.y * freq + offset * 0.7, p.z * freq - offset * 1.3)))


def stone_profile(width, shoulder, height, arc_segments, step=0.12):
    """A shouldered round head: straight sides to the shoulders, a small ledge, then a half-round top. Long straight
    runs are split every `step` metres so the face triangulates into even triangles for the vertex colours."""
    half = width / 2
    radius = min(height - shoulder, half * 0.86)
    centre = height - radius

    def run(a, b):
        count = max(1, round(math.dist(a, b) / step))
        return [(a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count) for i in range(count)]

    points = run((-half, 0.0), (half, 0.0)) + run((half, 0.0), (half, shoulder))
    points += [(half, shoulder), (radius, shoulder)]
    if centre > shoulder + 1e-6:
        points.append((radius, centre))
    for i in range(1, arc_segments):
        angle = math.pi * i / arc_segments
        points.append((radius * math.cos(angle), centre + radius * math.sin(angle)))
    points.append((-radius, centre))
    if centre > shoulder + 1e-6:
        points.append((-radius, shoulder))
    points += [(-half, shoulder)] + run((-half, shoulder), (-half, 0.0))[1:]
    return points


def make_stone(name, spec, arc_segments, cuts, seed):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts = [bm.verts.new((x, 0.0, z)) for x, z in stone_profile(spec["width"], spec["shoulder"], spec["height"], arc_segments)]
    face = bm.faces.new(verts)
    # Fill the face with even triangles so the vertex colours have somewhere to vary.
    bmesh.ops.triangulate(bm, faces=[face], quad_method="BEAUTY", ngon_method="BEAUTY")
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if not e.is_boundary], cuts=cuts, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
    front = bm.faces[:]
    extruded = bmesh.ops.extrude_face_region(bm, geom=front)
    moved = [g for g in extruded["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=moved, vec=(0.0, spec["thickness"], 0.0))
    bmesh.ops.reverse_faces(bm, faces=front)
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=(0.0, -spec["thickness"] / 2, 0.0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Weathering: faces bulge and sink a few millimetres, the head loses a little more (front and back alike).
    for v in bm.verts:
        if v.co.z < 0.01:
            continue
        side = 1 if v.co.y > 0 else -1
        v.co.y += side * 0.003 * n3(v.co, 9.0, seed)
        if v.co.z > spec["height"] - 0.04:
            v.co.z -= 0.006 * abs(n3(v.co.xz.to_3d(), 11.0, seed + 5))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bevel = obj.modifiers.new("arris", "BEVEL")
    bevel.width = min(0.014, spec["thickness"] * 0.16)
    bevel.segments = 2 if cuts else 1
    bevel.limit_method = "ANGLE"
    bevel.angle_limit = math.radians(40)
    bevel.harden_normals = False
    apply_modifiers(obj)
    # The foot stands in the ground: drop its underside, which is never seen (after the bevel, so the bevel sees a
    # closed solid).
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.z < 1e-6 for v in f.verts)], context="FACES_ONLY")
    bm.to_mesh(obj.data)
    bm.free()
    # Set slightly off the vertical, about the stone's foot, and stand it on the ground.
    obj.rotation_euler = (math.radians(spec["lean_deg"]), 0.0, math.radians(1.2 * (seed % 3 - 1)))
    obj.location = (0.0, spec["y"], 0.0)
    bpy.context.view_layer.update()
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.select_set(False)
    low = min(v.co.z for v in obj.data.vertices)
    for v in obj.data.vertices:
        v.co.z -= low
    # Smooth across the gently weathered faces, sharp at the arrises.
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    obj.data.set_sharp_from_angle(angle=math.radians(15))
    return obj


def make_mound(seed):
    mesh = bpy.data.meshes.new("grave-mound")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-6], context="VERTS")
    for v in bm.verts:
        base = v.co.copy()
        v.co.x = base.x * MOUND["half_width"]
        v.co.y = base.y * MOUND["half_length"] + MOUND["y"]
        # A settled mound: flatter crown, softly lumpy turf, edges at ground level.
        crown = max(0.0, base.z) ** 0.75
        v.co.z = MOUND["height"] * crown * (1 + 0.12 * n3(v.co, 6.0, seed + 11))
        if abs(base.z) < 1e-6:
            v.co.z = 0.0
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("grave-mound", mesh)
    bpy.context.scene.collection.objects.link(obj)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def stone_colour(p, seed):
    tone = 1 + 0.07 * n3(p, 7.0, seed) + 0.04 * n3(p, 23.0, seed + 1)
    colour = scale(STONE, tone)
    # Rain runs from the head down the faces: vertical streaks, darker near the top edge.
    streak = noise.noise(Vector((p.x * 18.0 + seed, p.y * 18.0, p.z * 2.0)))
    colour = mix(colour, STAIN, 0.35 * max(0.0, streak) + 0.12 * max(0.0, p.z - 0.6))
    # Lichen colonies, mostly on the upper part and the head.
    patch = n3(p, 9.0, seed + 7) + 0.25 * n3(p, 31.0, seed + 8)
    lichen = LICHEN_ORANGE if n3(p, 3.0, seed + 9) > 0.15 else LICHEN
    colour = mix(colour, lichen, (patch - 0.28) * 3.0 * (0.5 + 0.5 * min(1.0, p.z / 0.5)))
    # Soil splash and damp at the foot.
    colour = mix(colour, SOIL, max(0.0, 0.14 - p.z) * 4.0)
    return colour


def turf_colour(p, seed):
    colour = mix(GRASS, GRASS_DRY, 0.5 + 0.6 * n3(p, 5.0, seed + 21))
    colour = scale(colour, 1 + 0.08 * n3(p, 19.0, seed + 22))
    # Thin turf where the mound meets the stones.
    colour = mix(colour, SOIL, max(0.0, n3(p, 8.0, seed + 23) - 0.35) * 2.0)
    return colour


def build():
    noise.seed_set(SEED)
    head = make_stone("headstone", HEAD, arc_segments=10, cuts=1, seed=SEED)
    foot = make_stone("footstone", FOOT, arc_segments=6, cuts=0, seed=SEED + 1)
    mound = make_mound(SEED)
    objects = [head, foot, mound]
    bake_ambient_occlusion(objects, rays=96, distance=0.5)

    def colour_of(obj, loop, p):
        ao = obj.data.color_attributes["ao"].data[loop].color[0]
        base = turf_colour(p, SEED) if obj is mound else stone_colour(p, SEED)
        return scale(base, 0.4 + 0.6 * max(0.0, min(1.0, ao)) ** 0.9)

    meta = {
        "id": MODEL_ID,
        "family": f"medieval.{MODEL_ID}",
        "seed": SEED,
        "source": "assets-src/models/grave_marker.py",
    }
    return objects, colour_of, meta
