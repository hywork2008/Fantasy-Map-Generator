import * as THREE from "three";
import { positionGeometry, vec4 } from "three/tsl";

/**
 * Sets the frame's alpha back to 1 after everything else is drawn. Leaf and twig cards smooth their cut-out edges with
 * alpha-to-coverage, which leaves the edges' alpha in the frame, and WebGPURenderer darkens such pixels when it converts
 * the frame to sRGB. Blending in the cards' own material would keep the alpha too, but costs a tile-based GPU the
 * removal of hidden leaves.
 */
export function createOpaqueCanvas(): { mesh: THREE.Mesh; dispose(): void } {
  // One triangle over the whole view, in clip space.
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.ZeroFactor
  });
  // WebGPURenderer carries this over to the node material it draws the plain one with.
  Object.assign(material, { vertexNode: vec4(positionGeometry.xy, 0.5, 1) });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "opaque-canvas";
  mesh.frustumCulled = false;
  mesh.renderOrder = Number.MAX_SAFE_INTEGER;
  mesh.raycast = () => {};
  // The shadow pass does not know vertexNode: it would draw the bare triangle at the middle of the town.
  mesh.userData.castsNoShadow = true;
  return {
    mesh,
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    }
  };
}
