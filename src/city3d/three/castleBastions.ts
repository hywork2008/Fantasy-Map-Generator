import * as THREE from "three";
import type { KitBastion, KitPoint } from "@/buildings/fortresses/castleKit";
import type { CastlePartPlacement } from "./castlePlacement";
import { ASHLAR, type CastleSolids, EARTH, EARTH_TINT, TILE_METERS } from "./castleSolids";
import { type CurtainProfile, curtainGeometry } from "./townWallCurtain";

/** The rampart of a gunpowder-age castle: a battered scarp, a cordon, a thick breast cut by gun embrasures. */
export const RAMPART: CurtainProfile = {
  material: ASHLAR,
  talus: 0.7,
  talusHeight: 4,
  overhang: 0.16,
  corbelDrop: 0.28,
  breast: 0.85,
  parapetThickness: 1.3,
  merlon: 0.6,
  merlonLength: 4.2,
  merlonPitch: 5.6,
  corbelWidth: 0,
  corbelPitch: 1
};
const SCARP_HALF_METERS = 1.4;

/** A bastion's scarp, its earth terreplein, and its guns: one behind each embrasure, and a sentry box at its tip. */
export function addBastion(solids: CastleSolids, parts: CastlePartPlacement[], bastion: KitBastion): void {
  const o = bastion.outline,
    n = o.length,
    base = bastion.baseMeters ?? 0,
    top = base + bastion.heightMeters,
    foot = base - (bastion.skirtMeters ?? 0),
    centre: KitPoint = [o.reduce((s, p) => s + p[0], 0) / n, o.reduce((s, p) => s + p[1], 0) / n],
    // From flank to flank round the tip: the gorge (the third side of five) stays open to the court.
    line = n === 5 ? [o[2], o[1], o[0], o[4], o[3]] : [...o, o[0]],
    cum = [0];
  for (let i = 1; i < line.length; i++)
    cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const normals = line.slice(1).map((p, i): KitPoint => {
      const dx = (p[0] - line[i][0]) / (cum[i + 1] - cum[i]),
        dz = (p[1] - line[i][1]) / (cum[i + 1] - cum[i]),
        out = -dz * (line[i][0] - centre[0]) + dx * (line[i][1] - centre[1]) < 0 ? -1 : 1;
      return [-dz * out, dx * out];
    }),
    offsets = line.map((_, i): KitPoint => {
      const a = normals[Math.max(0, i - 1)],
        b = normals[Math.min(normals.length - 1, i)],
        x = a[0] + b[0],
        z = a[1] + b[1],
        square = x * x + z * z;
      // Longer than one at a corner, so the scarp keeps its thickness.
      const mitre = Math.min(2.2, 2 / Math.sqrt(square)) / Math.sqrt(square);
      return [x * mitre, z * mitre];
    }),
    // The sweep's centre line runs half the scarp's thickness inside the outline.
    at = (s: number) => {
      let i = 0;
      while (i < line.length - 2 && cum[i + 1] < s) i++;
      const t = (s - cum[i]) / (cum[i + 1] - cum[i]),
        mix = (k: 0 | 1, of: readonly KitPoint[]) => of[i][k] + (of[i + 1][k] - of[i][k]) * t,
        nx = mix(0, offsets),
        nz = mix(1, offsets);
      return {
        x: mix(0, line) - nx * SCARP_HALF_METERS,
        z: mix(1, line) - nz * SCARP_HALF_METERS,
        nx,
        nz,
        base: foot,
        top
      };
    };
  solids.add(
    ASHLAR,
    curtainGeometry({ total: cum[cum.length - 1], breaks: cum, at }, SCARP_HALF_METERS, RAMPART, TILE_METERS)
  );
  // The gorge's retaining wall and the fill it holds, up to the wall walk.
  const inner = o.map((p): KitPoint => [p[0] + (centre[0] - p[0]) * 0.03, p[1] + (centre[1] - p[1]) * 0.03]);
  solids.add(EARTH, flat(inner, top + 0.03, EARTH_TINT));
  if (n !== 5) return;
  solids.prism(
    ASHLAR,
    [
      o[2],
      o[3],
      [o[3][0] + (centre[0] - o[3][0]) * 0.1, o[3][1] + (centre[1] - o[3][1]) * 0.1],
      [o[2][0] + (centre[0] - o[2][0]) * 0.1, o[2][1] + (centre[1] - o[2][1]) * 0.1]
    ],
    foot,
    top + 0.02
  );
  const gun = (s: number) => {
    const p = at(s),
      i = cum.findIndex((c, k) => k < cum.length - 1 && s <= cum[k + 1] && s >= c),
      [nx, nz] = normals[Math.max(0, i)],
      back = RAMPART.parapetThickness - SCARP_HALF_METERS + 1.5;
    parts.push({
      part: "castle.cannon",
      matrix: new THREE.Matrix4()
        .makeRotationY(Math.atan2(nx, nz))
        .setPosition(p.x - nx * back, top + 0.03, p.z - nz * back)
    });
  };
  // Behind the embrasures, which the sweep sets out from the run's middle.
  const total = cum[cum.length - 1];
  for (let k = 0; ; k++) {
    const s = total / 2 + (k + 0.5) * RAMPART.merlonPitch;
    if (s > total - 1.5) break;
    // Clear of the shoulders, where two guns would foul each other.
    for (const q of [s, total - s]) if (cum.slice(1, -1).every(c => Math.abs(c - q) > 3.2)) gun(q);
  }
  const tip = o[0],
    out: KitPoint = offsets[2],
    length = Math.hypot(out[0], out[1]);
  parts.push({
    part: "castle.sentry-box",
    matrix: new THREE.Matrix4()
      .makeRotationY(Math.atan2(out[0], out[1]))
      .setPosition(tip[0] - (out[0] / length) * 0.5, top, tip[1] - (out[1] / length) * 0.5)
  });
}

/** A level surface over a simple plan. */
function flat(plan: readonly KitPoint[], y: number, tint: readonly [number, number, number]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry(),
    triangles = THREE.ShapeUtils.triangulateShape(
      plan.map(([x, z]) => new THREE.Vector2(x, z)),
      []
    );
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      plan.flatMap(([x, z]) => [x, y, z]),
      3
    )
  );
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(
      plan.flatMap(() => [0, 1, 0]),
      3
    )
  );
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      plan.flatMap(([x, z]) => [x / TILE_METERS, z / TILE_METERS]),
      2
    )
  );
  geometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(
      plan.flatMap(() => [...tint]),
      3
    )
  );
  geometry.setIndex(
    triangles.flatMap(([a, b, c]) => {
      const [p, q, r] = [plan[a], plan[b], plan[c]],
        up = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0;
      return up ? [a, b, c] : [a, c, b];
    })
  );
  return geometry;
}
