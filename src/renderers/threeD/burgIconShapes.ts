import * as THREE from "three";
import type { LowPolyBurgShape } from "../webgl/adapters/deckDataAdapters";

export function createBurgIconGeometry(shape: LowPolyBurgShape): THREE.BufferGeometry {
  if (shape === "sphere") return new THREE.IcosahedronGeometry(1, 1);
  if (shape === "cube") return new THREE.BoxGeometry(1.6, 1.6, 1.6);

  const anchor = new THREE.Shape();
  anchor.moveTo(-0.12, 1.1);
  anchor.lineTo(0.12, 1.1);
  anchor.lineTo(0.12, 0.62);
  anchor.lineTo(0.38, 0.62);
  anchor.lineTo(0.38, 0.44);
  anchor.lineTo(0.16, 0.44);
  anchor.lineTo(0.16, -0.35);
  anchor.lineTo(0.55, -0.08);
  anchor.lineTo(0.72, -0.32);
  anchor.lineTo(0, -0.8);
  anchor.lineTo(-0.72, -0.32);
  anchor.lineTo(-0.55, -0.08);
  anchor.lineTo(-0.16, -0.35);
  anchor.lineTo(-0.16, 0.44);
  anchor.lineTo(-0.38, 0.44);
  anchor.lineTo(-0.38, 0.62);
  anchor.lineTo(-0.12, 0.62);
  anchor.closePath();
  const geometry = new THREE.ExtrudeGeometry(anchor, { depth: 0.35, bevelEnabled: false, curveSegments: 1 });
  geometry.center();
  return geometry;
}
