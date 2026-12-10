import * as THREE from "three";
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
}

export function blenderModelGeometry(data: BlenderModelData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(data.colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** One vertex-coloured mesh, owned by the caller. */
export function blenderModelMeshes(data: BlenderModelData): CityStructureMeshes {
  const geometry = blenderModelGeometry(data);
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
