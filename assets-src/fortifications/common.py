"""Shared helpers for the fortification asset scripts (run inside Blender)."""

import hashlib
import json
import os

import bpy

# The Blender release the assets are built with. Another release may change the bake or the glTF output.
EXPECTED_BLENDER = "5.3.1"
# Real size, in metres, of one repeat of the shared masonry texture. Every part maps its UVs at this scale,
# so the stone courses of towers, gates and curtains line up.
TILE_METERS = 2.0


def check_version():
    if bpy.app.version_string != EXPECTED_BLENDER:
        raise RuntimeError(f"Blender {EXPECTED_BLENDER} expected, found {bpy.app.version_string}")


def reset_scene():
    """Empty the current file, so the same inputs always produce the same result."""
    for collection in (
        bpy.data.objects,
        bpy.data.meshes,
        bpy.data.materials,
        bpy.data.textures,
        bpy.data.node_groups,
        bpy.data.lights,
        bpy.data.cameras,
    ):
        for item in list(collection):
            collection.remove(item)
    for image in list(bpy.data.images):
        if image.type != "RENDER_RESULT":
            bpy.data.images.remove(image)
    scene = bpy.context.scene
    for child in list(scene.collection.children):
        bpy.data.collections.remove(child)
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    return scene


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2)
        handle.write("\n")
