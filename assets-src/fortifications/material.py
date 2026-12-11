"""The shared glTF metallic-roughness masonry material."""

import bpy


def _gltf_output_group():
    """The glTF exporter reads ambient occlusion from a node group named 'glTF Material Output'."""
    group = bpy.data.node_groups.get("glTF Material Output")
    if group is None:
        group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return group


def masonry_material(textures, name="masonry"):
    material = bpy.data.materials.new(name)
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Metallic"].default_value = 0.0

    def texture(path, data):
        node = nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(path, check_existing=True)
        node.image.colorspace_settings.name = "Non-Color" if data else "sRGB"
        return node

    color = texture(textures["color"], False)
    tint = nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Col"
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    links.new(color.outputs["Color"], mix.inputs["A"])
    links.new(tint.outputs["Color"], mix.inputs["B"])
    links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    normal = texture(textures["normal"], True)
    normal_map = nodes.new("ShaderNodeNormalMap")
    links.new(normal.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    orm = texture(textures["orm"], True)
    split = nodes.new("ShaderNodeSeparateColor")
    links.new(orm.outputs["Color"], split.inputs["Color"])
    links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
    output = nodes.new("ShaderNodeGroup")
    output.node_tree = _gltf_output_group()
    links.new(split.outputs["Red"], output.inputs["Occlusion"])
    return material
