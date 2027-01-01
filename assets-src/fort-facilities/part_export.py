"""Writing a part built from model.py's pieces: its LODs as one `.glb` and its figures as `.json` (run inside Blender)."""

import math
import os
import time

import bpy

import common


def bounds(objects):
    low, high = [math.inf] * 3, [-math.inf] * 3
    for obj in objects:
        for vertex in obj.data.vertices:
            p = (vertex.co.x, vertex.co.z, -vertex.co.y)
            low = [min(a, b) for a, b in zip(low, p)]
            high = [max(a, b) for a, b in zip(high, p)]
    return {"min": [round(v, 3) for v in low], "max": [round(v, 3) for v in high]}


def write_part(part_id, make, edges, ground, out, materials, seed, size=None, extra=None):
    """Build `make(lod)` for each LOD and write `<part_id>.glb` and `<part_id>.json`; `extra` goes into the JSON. The
    objects stay in the scene."""
    started = time.time()
    exported, lods, extent, plan = [], [], None, None
    for lod in range(3):
        part = make(lod)
        plan = plan or getattr(part, "plan", None)
        objects = part.finish(f"{part_id}.lod{lod}", materials, edges[lod], ground)
        extent = extent or bounds(objects)
        meshes = {}
        for obj in objects:
            obj.data.calc_loop_triangles()
            meshes[obj.name.split(f".lod{lod}.")[1]] = {"node": obj.name, "triangles": len(obj.data.loop_triangles)}
        lods.append({"name": f"lod{lod}", "triangles": sum(m["triangles"] for m in meshes.values()), "meshes": meshes})
        exported += objects
    bpy.ops.object.select_all(action="DESELECT")
    for obj in exported:
        obj.select_set(True)
    os.makedirs(out, exist_ok=True)
    glb = os.path.join(out, f"{part_id}.glb")
    bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                              export_normals=True, export_tangents=False, export_texcoords=True,
                              export_materials="PLACEHOLDER", export_vertex_color="ACTIVE", export_animations=False)
    common.write_json(os.path.join(out, f"{part_id}.json"), {
        "id": part_id, "file": f"{part_id}.glb", **(extra or {}), **({"size": list(size)} if size else {}), "lods": lods, "bounds": extent,
        **({"plan": plan} if plan else {}),
        "blender": bpy.app.version_string, "seed": seed})
    print(f"{part_id}: {[lod['triangles'] for lod in lods]} {extent} {time.time() - started:.1f} s", flush=True)
    return exported
