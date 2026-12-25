import * as THREE from "three";

export type NightscapeGlowBatch = THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;

export interface NightscapeGlowInstance {
  position: THREE.Vector3;
  intensity: number;
  level: number;
}

/** One batch of halos per glow level; all share one texture. */
export function createBurgGlow(instances: readonly NightscapeGlowInstance[]): NightscapeGlowBatch[] {
  if (!instances.length) return [];
  const byLevel = new Map<number, NightscapeGlowInstance[]>();
  for (const instance of instances) {
    const group = byLevel.get(instance.level) ?? [];
    group.push(instance);
    byLevel.set(instance.level, group);
  }

  const texture = createGlowTexture();
  return [...byLevel].map(([level, group]) => {
    const positions = new Float32Array(group.length * 3);
    const colors = new Float32Array(group.length * 3);
    for (let index = 0; index < group.length; index++) {
      const instance = group[index];
      positions.set(instance.position.toArray(), index * 3);
      const color = new THREE.Color("#ffe4a8").multiplyScalar(0.35 + instance.intensity * 0.9);
      colors.set([color.r, color.g, color.b], index * 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      map: texture,
      size: 2.5 + level * 2.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.35 + level * 0.12,
      vertexColors: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 1;
    return points;
  });
}

function createGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create Nightscape glow texture");

  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255, 250, 224, 1)");
  gradient.addColorStop(0.16, "rgba(255, 235, 172, 0.95)");
  gradient.addColorStop(0.48, "rgba(255, 204, 114, 0.32)");
  gradient.addColorStop(1, "rgba(255, 180, 80, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
