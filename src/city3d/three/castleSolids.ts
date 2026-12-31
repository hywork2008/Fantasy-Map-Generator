import * as THREE from "three";
import type { KitBridge, KitPoint } from "@/buildings/fortresses/castleKit";
import { STAIR_RISER_METERS } from "@/city-editor/generators/roadGrading";

/** Plain solids of a castle in the shared Blender maps: footings, doors, bridges, ramps and stairs of any size. */

/** Metres of one repeat of every shared map. */
export const TILE_METERS = 2;
export const ASHLAR = "masonry";
export const RUBBLE = "high-medieval-rubble";
export const TIMBER = "timber";
export const EARTH = "lime-plaster";
export const PALISADE = "palisade-log";
export const DRY_STONE = "ishigaki";
export const WHITEWASH = "shikkui";
export const PANTILES = "kawara";
/** Trodden earth, from the plaster map. */
export const EARTH_TINT = [0.5, 0.42, 0.29] as const;

/** Geometries by the shared material they are drawn in, all with the attributes of `curtainGeometry`. */
export class CastleSolids {
  readonly byMaterial = new Map<string, THREE.BufferGeometry[]>();

  add(material: string, geometry: THREE.BufferGeometry): void {
    const list = this.byMaterial.get(material);
    if (list) list.push(geometry);
    else this.byMaterial.set(material, [geometry]);
  }

  /** A closed convex solid between two rings of points in matching order. */
  hull(
    material: string,
    bottom: readonly THREE.Vector3[],
    top: readonly THREE.Vector3[],
    tint: readonly [number, number, number] = [0.92, 0.92, 0.92]
  ): void {
    const centre = [...bottom, ...top].reduce((sum, p) => sum.add(p), new THREE.Vector3());
    centre.divideScalar(bottom.length + top.length);
    const positions: number[] = [],
      normals: number[] = [],
      uvs: number[] = [],
      colors: number[] = [],
      indices: number[] = [];
    const face = (corners: readonly THREE.Vector3[]) => {
      const normal = new THREE.Vector3()
        .subVectors(corners[1], corners[0])
        .cross(new THREE.Vector3().subVectors(corners[2], corners[0]))
        .normalize();
      if (normal.lengthSq() < 0.5) return;
      const middle = corners.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(corners.length),
        turned = normal.dot(middle.sub(centre)) < 0;
      if (turned) normal.negate();
      const along = new THREE.Vector3(normal.z, 0, -normal.x);
      if (along.lengthSq() < 1e-4) along.set(1, 0, 0);
      along.normalize();
      let u = along,
        v = new THREE.Vector3().crossVectors(normal, along);
      // The grain of timber runs along a face's longer side.
      const spread = (d: THREE.Vector3) => {
        const at = corners.map(p => p.dot(d));
        return Math.max(...at) - Math.min(...at);
      };
      if (material === TIMBER && spread(v) > spread(u)) [u, v] = [v, u];
      const start = positions.length / 3;
      for (const p of corners) {
        positions.push(p.x, p.y, p.z);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(p.dot(u) / TILE_METERS, p.dot(v) / TILE_METERS);
        colors.push(...tint);
      }
      for (let i = 1; i < corners.length - 1; i++)
        indices.push(start, ...(turned ? [start + i + 1, start + i] : [start + i, start + i + 1]));
    };
    face(bottom);
    face(top);
    bottom.forEach((p, i) => {
      const j = (i + 1) % bottom.length;
      face([p, bottom[j], top[j], top[i]]);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    this.add(material, geometry);
  }

  /** An upright prism over a convex plan. */
  prism(
    material: string,
    plan: readonly KitPoint[],
    low: number,
    high: number,
    tint?: readonly [number, number, number]
  ): void {
    this.hull(
      material,
      plan.map(([x, z]) => new THREE.Vector3(x, low, z)),
      plan.map(([x, z]) => new THREE.Vector3(x, high, z)),
      tint
    );
  }

  /** Lets go of the geometries no mesh has taken over. */
  dispose(): void {
    for (const list of this.byMaterial.values()) for (const geometry of list) geometry.dispose();
  }
}

const OAK = [0.8, 0.72, 0.64] as const;
const DARK_OAK = [0.58, 0.52, 0.46] as const;
const DRESSED = [1, 0.98, 0.95] as const;

/** A bridge, ramp, stair or viaduct of the castle kit. */
export function addCastleBridge(solids: CastleSolids, b: KitBridge): void {
  const dx = b.to[0] - b.from[0],
    dz = b.to[1] - b.from[1],
    run = Math.hypot(dx, dz);
  if (run < 0.5) return;
  const rise = b.toMeters - b.fromMeters,
    half = b.widthMeters / 2,
    level = (s: number) => b.fromMeters + (rise * s) / run,
    // `s` along the bridge from its foot, `w` across it.
    at = (s: number, w: number, y: number) =>
      new THREE.Vector3(b.from[0] + (dx * s - dz * w) / run, y, b.from[1] + (dz * s + dx * w) / run),
    /** A block s0..s1 by w0..w1 whose underside and top follow the given heights. */
    block = (
      material: string,
      [s0, s1]: readonly [number, number],
      [w0, w1]: readonly [number, number],
      low: (s: number) => number,
      high: (s: number) => number,
      tint?: readonly [number, number, number]
    ) => {
      const ring = (y: (s: number) => number) => [
        at(s0, w0, y(s0)),
        at(s1, w0, y(s1)),
        at(s1, w1, y(s1)),
        at(s0, w1, y(s0))
      ];
      solids.hull(material, ring(low), ring(high), tint);
    },
    foot = Math.min(b.fromMeters, b.toMeters) - 0.5,
    parapets = (thickness: number, height: number) => {
      for (const side of [-1, 1]) {
        const across = [side * (half - thickness), side * half].sort((p, q) => p - q) as [number, number],
          coping = [across[0] - 0.05, across[1] + 0.05] as const;
        block(
          ASHLAR,
          [0, run],
          across,
          s => level(s) - 0.1,
          s => level(s) + height
        );
        block(
          ASHLAR,
          [0, run],
          coping,
          s => level(s) + height,
          s => level(s) + height + 0.12,
          DRESSED
        );
      }
    };
  if (b.kind === "viaduct" || b.kind === "stone-arch") {
    const floor = b.pierFloorMeters ?? foot - 5.5,
      spans = Math.max(b.kind === "viaduct" ? 2 : 1, Math.round(run / (b.kind === "viaduct" ? 6.5 : 7.5))),
      step = run / spans,
      pier = 1.5,
      radius = (step - pier) / 2,
      strips = 8;
    for (let i = 0; i <= spans; i++) {
      const s = i * step,
        a = Math.max(-0.5, s - pier / 2),
        c = Math.min(run + 0.5, s + pier / 2),
        low = floor + (level(s) - floor) * 0.35;
      block(
        ASHLAR,
        [a, c],
        [-half, half],
        () => floor,
        q => level(Math.max(0, Math.min(run, q))) - 0.45
      );
      // A battered foot with cutwaters' breadth.
      solids.hull(
        ASHLAR,
        [
          at(a - 0.4, -half - 0.5, floor),
          at(c + 0.4, -half - 0.5, floor),
          at(c + 0.4, half + 0.5, floor),
          at(a - 0.4, half + 0.5, floor)
        ],
        [at(a, -half - 0.02, low), at(c, -half - 0.02, low), at(c, half + 0.02, low), at(a, half + 0.02, low)]
      );
      if (i === spans) continue;
      for (let k = 0; k < strips; k++) {
        const x0 = -radius + (2 * radius * k) / strips,
          x1 = -radius + (2 * radius * (k + 1)) / strips,
          middle = s + step / 2,
          crown = level(middle) - 0.95,
          soffit = (x: number) => Math.max(floor + 0.3, crown - radius + Math.sqrt(Math.max(0, radius ** 2 - x ** 2)));
        block(
          ASHLAR,
          [middle + x0, middle + x1],
          [-half, half],
          q => Math.min(soffit(q - middle), level(q) - 0.5),
          q => level(q) - 0.45
        );
      }
    }
    block(RUBBLE, [0, run], [-half, half], s => level(s) - 0.45, level);
    parapets(0.42, 1);
    return;
  }
  if (b.kind === "stair") {
    const material = b.material === "timber" ? TIMBER : ASHLAR,
      steps = Math.max(2, Math.min(80, Math.round(Math.abs(rise) / STAIR_RISER_METERS)));
    for (let i = 0; i < steps; i++) {
      const top = b.fromMeters + (rise * (i + 1)) / steps;
      block(
        material,
        [(run * i) / steps, (run * (i + 1)) / steps + 0.02],
        [-half, half],
        () => foot,
        () => top
      );
    }
    if (material === ASHLAR) parapets(0.42, 0.95);
    return;
  }
  if (b.material === "stone") {
    block(
      ASHLAR,
      [0, run],
      [-half, half],
      () => foot,
      s => level(s) + 0.05
    );
    parapets(0.42, 0.95);
    return;
  }
  // Timber: planks across bearers, a rail each side, trestles down to the ground at the foot's level.
  const planks = Math.max(2, Math.round(run / 0.3));
  for (let i = 0; i < planks; i++) {
    const tone = 0.9 + 0.12 * Math.sin(i * 2.4);
    block(
      TIMBER,
      [(run * i) / planks + 0.012, (run * (i + 1)) / planks - 0.012],
      [-half, half],
      s => level(s) - 0.08,
      level,
      [OAK[0] * tone, OAK[1] * tone, OAK[2] * tone]
    );
  }
  for (const w of [-half + 0.25, half - 0.25])
    block(
      TIMBER,
      [0, run],
      [w - 0.12, w + 0.12],
      s => level(s) - 0.38,
      s => level(s) - 0.08,
      DARK_OAK
    );
  const bays = Math.max(1, Math.round(run / 2.6));
  for (const side of [-1, 1]) {
    const w = side * (half - 0.08);
    for (const height of [0.55, 1])
      block(
        TIMBER,
        [0, run],
        [w - 0.05, w + 0.05],
        s => level(s) + height - 0.06,
        s => level(s) + height + 0.04,
        OAK
      );
    for (let i = 0; i <= bays; i++) {
      const s = Math.max(0.08, Math.min(run - 0.08, (run * i) / bays));
      block(
        TIMBER,
        [s - 0.08, s + 0.08],
        [w - 0.08, w + 0.08],
        () => foot - 0.5,
        q => level(q) + 1.1,
        DARK_OAK
      );
    }
  }
  for (let i = 1; i < bays; i++) {
    const s = (run * i) / bays;
    block(
      TIMBER,
      [s - 0.09, s + 0.09],
      [-half, half],
      q => level(q) - 0.6,
      q => level(q) - 0.38,
      DARK_OAK
    );
  }
}
