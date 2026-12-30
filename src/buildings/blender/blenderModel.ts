import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";

/**
 * A model built by a Blender script in assets-src/models (docs/plan/mv-blender-models.md): flat, non-indexed
 * triangles in the MV frame (Y up, +Z front, metres) with linear vertex colours that carry the baked occlusion and
 * weathering. Small, often repeated models use this form instead of glTF so MV and CE can build them synchronously.
 */
export interface BlenderModelData {
  id: string;
  family: string;
  seed: number;
  source: string;
  blender: string;
  triangles: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  positions: number[];
  normals: number[];
  colors: number[];
  /**
   * Triangles of a dyed cloth that can take another colour (a market palette): runs of [first triangle, count] and
   * the cloth's own sRGB colour in the script, which a recolour divides out so the baked shading stays.
   */
  tint?: { rgb: [number, number, number]; runs: [number, number][] };
}

export interface BlenderModelOptions {
  /** sRGB colour (0xRRGGBB) for the model's dyed cloth (`tint`); left out, the colours stay as baked. */
  tint?: number;
}

export function blenderModelGeometry(data: BlenderModelData, options: BlenderModelOptions = {}): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
  const colors = new THREE.Float32BufferAttribute(data.colors, 3);
  if (options.tint !== undefined && data.tint) {
    const from = new THREE.Color().setRGB(...data.tint.rgb, THREE.SRGBColorSpace);
    const to = new THREE.Color(options.tint);
    const scale = [to.r / from.r, to.g / from.g, to.b / from.b];
    for (const [first, count] of data.tint.runs)
      for (let v = first * 3; v < (first + count) * 3; v++)
        for (let c = 0; c < 3; c++) colors.array[v * 3 + c] = Math.min(1, colors.array[v * 3 + c] * scale[c]);
  }
  geometry.setAttribute("color", colors);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** One vertex-coloured mesh, owned by the caller. */
export function blenderModelMeshes(data: BlenderModelData, options: BlenderModelOptions = {}): CityStructureMeshes {
  const geometry = blenderModelGeometry(data, options);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = data.id;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.name = data.id;
  group.add(mesh);
  return {
    group,
    pickables: [mesh],
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}

/**
 * Several Blender models drawn as one vertex-coloured mesh, owned by the caller: a building and the small model of
 * what stands in it (the goods of a trade), built and baked apart so one building serves every trade.
 */
export function blenderModelsMerged(
  parts: readonly BlenderModelData[],
  options: BlenderModelOptions = {}
): CityStructureMeshes {
  const pieces = parts.map(data => blenderModelGeometry(data, options));
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = parts[0].id;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.name = parts[0].id;
  group.add(mesh);
  return {
    group,
    pickables: [mesh],
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}
