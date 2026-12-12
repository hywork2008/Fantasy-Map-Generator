import { createHash } from "node:crypto";
import * as THREE from "three";

// Ignore mesh order and batching, retaining triangle winding, normals and material settings.
// The digest equals sha256 of the sorted `${surface}:${values}` lines joined by "\n". Lines are
// grouped by surface and streamed into the hash: joining them all into one string exceeds V8's
// maximum string length for High landmarks. A surface is a complete JSON object, so it is never a
// proper prefix of another, and sorting surfaces then values gives the same order as sorting lines.
export function landmarkFingerprint(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const bySurface = new Map<string, string[]>();
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    const position = g.getAttribute("position"), normal = g.getAttribute("normal");
    const { uuid, ...material } = (mesh.material as THREE.Material).toJSON();
    const surface = JSON.stringify(material);
    let lines = bySurface.get(surface);
    if (!lines) bySurface.set(surface, (lines = []));
    for (let start = 0; start < position.count; start += 3) {
      const values: number[] = [];
      for (let i = start; i < start + 3; i++) {
        for (const attribute of [position, normal]) {
          values.push(...[attribute.getX(i), attribute.getY(i), attribute.getZ(i)].map(v => Math.round(v * 1e5)));
        }
      }
      lines.push(values.join(","));
    }
    g.dispose();
  });
  const hash = createHash("sha256");
  let first = true;
  for (const surface of [...bySurface.keys()].sort()) {
    for (const values of bySurface.get(surface)!.sort()) {
      hash.update(first ? `${surface}:${values}` : `\n${surface}:${values}`);
      first = false;
    }
  }
  return hash.digest("hex");
}
