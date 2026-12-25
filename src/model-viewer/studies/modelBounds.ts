import * as THREE from "three";

export interface ModelBounds {
  bounds: THREE.Box3;
  center: THREE.Vector3;
  size: THREE.Vector3;
}

/** Bounds of a built model; `precise` follows rotated parts by their vertices instead of their boxes. */
export function modelBounds(group: THREE.Object3D, precise = false): ModelBounds {
  group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(group, precise);
  return { bounds, center: bounds.getCenter(new THREE.Vector3()), size: bounds.getSize(new THREE.Vector3()) };
}

export function triangleTotal(meshes: readonly THREE.Mesh[]): number {
  return meshes.reduce(
    (sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position").count) / 3,
    0
  );
}

/** Width × depth × height in metres. */
export function sizeText(size: THREE.Vector3, digits = 2): string {
  return `${size.x.toFixed(digits)} × ${size.z.toFixed(digits)} × ${size.y.toFixed(digits)} m`;
}

/** Height of the lowest point, with rounding noise shown as zero. */
export function baseText(lowest: number): string {
  return `Base Y = ${(Math.abs(lowest) < 0.0005 ? 0 : lowest).toFixed(3)} m`;
}
