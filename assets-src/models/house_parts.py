"""Parts for the kit houses (docs/plan/house-kit.md §5.4, docs/plan/jetty-house-reference.md).

Cut from the reference jettied town house (assets-src/models/reference/jetty_town_house.py) and simplified for CE:
the door with its ogee head, mullioned windows of two and four lights, the shop front with its pentice and counter,
and the curved jetty bracket. Each part is written in its own frame (MV axes: x along the wall, y up, z out of the
wall face; the wall face is z = 0) with, per vertex, a shade (occlusion and grain, about 1 in the open) and, per
triangle, a role. The kit colours a role from the lot's palette, so one part serves every house.

blender --background --factory-startup --python assets-src/models/house_parts.py
"""

import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector, noise  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import common  # noqa: E402
from kit import _link, box, cylinder, mv, prism, prism_z  # noqa: E402

OUT = os.path.normpath(os.path.join(HERE, "..", "..", "src", "buildings", "houses", "kitParts.json"))
ROLES = ["timber", "leaf", "board", "dark", "iron", "plaster", "pot", "cloth", "linen"]
SEED = 1316


def part(obj, role, grain=0.0):
    obj["role"] = role
    obj["grain"] = grain
    return obj


def member(name, lo, hi, role="timber"):
    return part(box(name, lo, hi, {}), role, 0.12 if role == "timber" else 0.08)


def diamond(name, x, y0, y1, z, half=0.035):
    """A mullion set diamond-wise, as in the reference windows."""
    bm = bmesh.new()
    ring = [(x - half, z), (x, z + half), (x + half, z), (x, z - half)]
    low = [bm.verts.new(mv(px, y0, pz)) for px, pz in ring]
    high = [bm.verts.new(mv(px, y1, pz)) for px, pz in ring]
    bm.faces.new(low)
    bm.faces.new(list(reversed(high)))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new([low[i], low[j], high[j], high[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return part(_link(name, bm, {}), "timber", 0.12)


def board(name, x0, x1, hinge_y, hinge_z, length, angle, thick, role="board"):
    """A board hinged on a horizontal line at (hinge_y, hinge_z), turned `angle` degrees up and out of the wall."""
    a = math.radians(angle)
    dy, dz = math.sin(a), math.cos(a)
    ny, nz = dz, -dy  # the board's upper face normal
    pts = [(hinge_y, hinge_z), (hinge_y + dy * length, hinge_z + dz * length),
           (hinge_y + dy * length - ny * thick, hinge_z + dz * length - nz * thick), (hinge_y - ny * thick, hinge_z - nz * thick)]
    return part(prism_z(name, [(z, y) for y, z in pts], x0, x1, {}), role, 0.08)


# ---- Parts ------------------------------------------------------------------------------------------------------
def door():
    """Plank door under a flat ogee head (Abbey Lawn Cottages), closed. Opening 0.9 x 1.9 m from the threshold."""
    w, h = 0.9, 1.9
    objs = [
        member("jamb-l", (-w / 2 - 0.12, 0, 0), (-w / 2, h + 0.02, 0.09)),
        member("jamb-r", (w / 2, 0, 0), (w / 2 + 0.12, h + 0.02, 0.09)),
        member("head", (-w / 2 - 0.16, h, 0), (w / 2 + 0.16, h + 0.16, 0.1)),
    ]
    for side in (-1, 1):
        pts = []
        for i in range(9):
            t = i / 8
            pts.append((side * (w / 2 - t * w * 0.42), h - 0.22 + 0.22 * (3 * t * t - 2 * t * t * t)))
        pts += [(side * (w / 2 - w * 0.42), h), (side * w / 2, h)]
        if side < 0:
            pts.reverse()
        objs.append(part(prism(f"spandrel{side}", pts, 0.0, 0.07, {}), "timber", 0.1))
    planks = 5
    for i in range(planks):
        x0 = -w / 2 + i * w / planks
        objs.append(member(f"plank{i}", (x0 + 0.004, 0.01, 0.01), (x0 + w / planks - 0.004, h - 0.01, 0.045), "leaf"))
    objs.append(member("backing", (-w / 2, 0, 0.002), (w / 2, h, 0.01), "dark"))
    for y in (0.35, h - 0.55):
        objs.append(member(f"nails{y}", (-w / 2 + 0.06, y, 0.045), (w / 2 - 0.06, y + 0.03, 0.052), "iron"))
    objs.append(member("ring", (w / 2 - 0.16, 0.98, 0.045), (w / 2 - 0.12, 1.06, 0.07), "iron"))
    return objs, {"width": w + 0.32, "height": h + 0.16}


def window(lights, h):
    """Unglazed mullioned window (88 Church Street; Lady Row): sill and head, diamond mullions, dark room, an inner
    sliding shutter half across. The opening's foot is y = 0."""
    lw, mw = 0.3, 0.07
    w = lights * lw + (lights - 1) * mw
    objs = [
        member("backing", (-w / 2, 0, 0.002), (w / 2, h, 0.006), "dark"),
        member("shutter", (w * 0.05, 0.02, 0.006), (w / 2, h - 0.02, 0.014), "board"),
        member("sill", (-w / 2 - 0.12, -0.1, 0), (w / 2 + 0.12, 0, 0.12)),
        member("head", (-w / 2 - 0.08, h, 0), (w / 2 + 0.08, h + 0.1, 0.09)),
        member("jamb-l", (-w / 2 - 0.08, 0, 0), (-w / 2, h, 0.09)),
        member("jamb-r", (w / 2, 0, 0), (w / 2 + 0.08, h, 0.09)),
    ]
    for i in range(1, lights):
        x = -w / 2 + i * (lw + mw) - mw / 2
        objs.append(diamond(f"mullion{i}", x, 0, h, 0.045))
    return objs, {"width": w + 0.24, "height": h + 0.2}


PENTICE = 0.65  # the upper shutter: with the 0.52 m counter it closes the 1.2 m opening


def shop():
    """Shop front (Abbey Lawn Cottages): the lower shutter let down as a counter on struts, the upper hooked up as
    a pentice. Opening 2.0 x 1.2 m, its foot 0.95 m above the ground (y = 0 is the ground). The upper shutter is
    "hooked up to provide shelter" (buildinghistory.org, shops): hinged at the head and held 15 degrees below level, so
    rain off the jetty runs to the street and not back into the shop."""
    w, y0, y1 = 2.0, 0.95, 2.15
    # No backing board: the kit cuts the wall behind an open shop and builds the shop room there (shop_back).
    objs = [
        member("sill", (-w / 2 - 0.1, y0 - 0.14, 0), (w / 2 + 0.1, y0, 0.1)),
        member("head", (-w / 2 - 0.1, y1, 0), (w / 2 + 0.1, y1 + 0.12, 0.1)),
    ]
    boards = 6
    for i in range(boards):
        x0 = -w / 2 + i * w / boards
        objs.append(member(f"counter{i}", (x0 + 0.004, y0 - 0.045, 0.1), (x0 + w / boards - 0.004, y0, 0.62), "board"))
        objs.append(board(f"pentice{i}", x0 + 0.004, x0 + w / boards - 0.004, y1 + 0.03, 0.06, PENTICE, -15, 0.035))
    objs.append(member("bearer", (-w / 2 + 0.05, y0 - 0.105, 0.42), (w / 2 - 0.05, y0 - 0.045, 0.52)))
    a = math.radians(-15)
    tip_y, tip_z = y1 + 0.03 + math.sin(a) * PENTICE, 0.06 + math.cos(a) * PENTICE
    for side in (-1, 1):
        x = side * (w / 2 - 0.15)
        # The counter is carried by a bearer on two raking struts tenoned into the wall below the sill (supports
        # "fixed to the lower window sill by mortise and tenon"), so nothing stands loose in the street.
        objs.append(part(prop(f"strut{side}", x, (y0 - 0.6, 0.02), (y0 - 0.1, 0.47), 0.03), "timber", 0.1))
        # Hooked up: an iron hanger from a staple in the wall above the head to the pentice's outer edge (a prop
        # standing on the counter would be knocked away).
        objs.append(part(prop(f"hanger{side}", x, (y1 + 0.3, 0.015), (tip_y + 0.005, tip_z - 0.03), 0.009), "iron", 0.1))
        objs.append(member(f"staple{side}", (x - 0.03, y1 + 0.27, 0), (x + 0.03, y1 + 0.33, 0.025), "iron"))
    return objs, {"width": w + 0.2, "height": y1 + 0.12}


def shop_back():
    """The back of the shop room seen through an open shop (docs/plan/mv-blender-variable-kits.md V5): the limewashed
    back wall, two shelves with jars and pots below and folded cloth above. The goods of a medieval shop stood on shelves and in chests behind the counter (Keene, "Sites of
    desire: shops, selds and wardrobes in London and other English cities, 1100-1550", 2006; the shop interiors of
    the Tacuinum sanitatis, c. 1390). z = 0 is the back wall's face; y = 0 the inner counter at the shop's sill
    (0.95 m above the street), so the part stands 1.3 m tall. The kit stretches it across the shop's width."""
    w = 2.0
    # The back wall is a single face: nothing is seen of it but its front.
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(mv(x, y, 0.0)) for x, y in ((-w / 2, 0), (w / 2, 0), (w / 2, 1.3), (-w / 2, 1.3))])
    objs = [part(_link("back", bm, {}), "plaster", 0.04)]
    shelves = (0.42, 0.86)
    for i, y in enumerate(shelves):
        objs.append(member(f"shelf{i}", (-w / 2 + 0.05, y - 0.03, 0), (w / 2 - 0.05, y, 0.3), "board"))
    # Jars and pots on the lower shelf: prisms of five sides, alternately tall and squat.
    for k in range(3):
        x = -w / 2 + 0.35 + k * (w - 0.7) / 2
        tall = k % 2 == 0
        r, h = (0.09, 0.26) if tall else (0.12, 0.16)
        pot = cylinder(f"pot{k}", (x, shelves[0], 0.15), r, h, {}, segments=5)
        # Its foot stands on the shelf, unseen.
        bm = bmesh.new()
        bm.from_mesh(pot.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.9], context="FACES_ONLY")
        bm.to_mesh(pot.data)
        bm.free()
        objs.append(part(pot, "pot", 0.06))
    # Folded cloth on the upper shelf, in two colours.
    for k in range(3):
        x0 = -w / 2 + 0.15 + k * (w - 0.3) / 3
        role = "cloth" if k % 2 == 0 else "linen"
        objs.append(member(f"bolt{k}", (x0 + 0.04, shelves[1], 0.04), (x0 + (w - 0.3) / 3 - 0.04, shelves[1] + 0.2, 0.27), role))
    return objs, {"width": w, "height": 1.3}


def prop(name, x, a, b, r=0.022):
    bm = bmesh.new()
    (ya, za), (yb, zb) = a, b
    ring = [(-r, -r), (r, -r), (r, r), (-r, r)]
    dy, dz = yb - ya, zb - za
    L = math.hypot(dy, dz)
    ny, nz = -dz / L, dy / L
    low = [bm.verts.new(mv(x + px, ya + ny * pz, za + nz * pz)) for px, pz in ring]
    high = [bm.verts.new(mv(x + px, yb + ny * pz, zb + nz * pz)) for px, pz in ring]
    bm.faces.new(low)
    bm.faces.new(list(reversed(high)))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new([low[i], low[j], high[j], high[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _link(name, bm, {})


def bracket():
    """Curved jetty bracket under a corner or door post: from the post 0.85 m below the jetty plate out to the sill
    0.5 m in front of the wall. y = 0 is the plate's underside; the kit stretches z to the house's jetty."""
    pts = [(0.0, 0.0)]
    for i in range(12):
        t = i / 11 * math.pi / 2
        pts.append((0.5 * (1 - math.cos(t)), -0.85 + 0.85 * math.sin(t)))
    return [part(prism_z("bracket", pts, -0.07, 0.07, {}), "timber", 0.12)], {"width": 0.14, "height": 0.85}


PARTS = {
    "door": door,
    "window2": lambda: window(2, 0.72),
    "window4": lambda: window(4, 0.8),
    "shop": shop,
    "shop-back": shop_back,
    "bracket": bracket,
}


# ---- Export -----------------------------------------------------------------------------------------------------
def occlusion(objects, wall=True, rays=64, distance=0.6):
    """Per-corner sky visibility from fixed rays, with the wall face (z = 0) and the ground as blockers."""
    for obj in objects:
        common.triangulate(obj)
    vertices, polygons = [], []
    for obj in objects:
        offset = len(vertices)
        vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        polygons.extend([offset + i for i in p.vertices] for p in obj.data.polygons)
    if wall:
        # The wall face, in Blender frame y = 0 (MV z = 0), wide and tall.
        offset = len(vertices)
        vertices += [Vector((-9, 0.0, -9)), Vector((9, 0.0, -9)), Vector((9, 0.0, 9)), Vector((-9, 0.0, 9))]
        polygons.append([offset, offset + 1, offset + 2, offset + 3])
    tree = BVHTree.FromPolygons(vertices, polygons)
    hemi = common._hemisphere(rays)
    return tree, hemi


def export(name, objects, meta):
    tree, hemi = occlusion(objects)
    positions, normals, shades, roles = [], [], [], []
    tris = []
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        m = obj.matrix_world
        rot = m.to_3x3().inverted().transposed()
        grain = obj.get("grain", 0.0)
        role = ROLES.index(obj["role"])
        for tri in mesh.loop_triangles:
            n = (rot @ tri.normal).normalized()
            corners = []
            for loop in tri.loops:
                p = m @ mesh.vertices[mesh.loops[loop].vertex_index].co
                start = p + n * 0.002
                frame = n.to_track_quat("Z", "Y").to_matrix()
                open_rays = sum(1 for d in hemi if tree.ray_cast(start, frame @ d, 0.6)[0] is None)
                ao = open_rays / len(hemi)
                tone = 1 + grain * noise.noise(Vector((p.x * 7 + SEED, p.y * 7, p.z * 40)))
                shade = round((0.45 + 0.55 * ao) * tone * (0.85 + 0.15 * max(0.0, n.z)), 3) + 0.0
                corners.append((tuple(round(c, 4) + 0.0 for c in common.to_three(p)), shade))
            nn = tuple(round(c, 3) + 0.0 for c in common.to_three(n))
            first = min(range(3), key=lambda i: corners[i][0])
            corners = corners[first:] + corners[:first]
            tris.append((corners, nn, role))
    for corners, nn, role in sorted(tris):
        for pos, shade in corners:
            positions.extend(pos)
            normals.extend(nn)
            shades.append(shade)
        roles.append(role)
    data = dict(meta)
    data.update({"triangles": len(roles), "positions": positions, "normals": normals, "shades": shades, "roles": roles})
    return data


def main():
    common.check_version()
    out = {"source": "assets-src/models/house_parts.py", "blender": bpy.app.version_string, "roles": ROLES, "parts": {}}
    for name, make in PARTS.items():
        common.reset_scene()
        objects, meta = make()
        out["parts"][name] = export(name, objects, meta)
        print(f"[parts] {name}: {out['parts'][name]['triangles']} triangles", flush=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(out, handle, separators=(",", ":"))
        handle.write("\n")
    print("[parts] wrote", OUT, flush=True)


main()
