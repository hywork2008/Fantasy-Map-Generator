import * as THREE from "three";
import type { ModelKit, Surface } from "@/buildings/medieval/modelKit";

/**
 * Masonry helpers shared by Claude Opus 5.5's town-wall towers.
 * Metres. +Z is the field, −Z the town.
 */

/** Walk height of the curtain, as CE's stone curtain. */
export const WALK = 8;
/** Curtain faces: the field face at +1 m, the town face at −1 m. */
export const CURTAIN_FIELD = 1;
export const CURTAIN_TOWN = -1;

export type Range = readonly [number, number];

/** Axis-aligned stone, timber or plaster block given by its extents. */
export function block(kit: ModelKit, name: string, x: Range, y: Range, z: Range, surface: Surface = "stone") {
  if (x[1] - x[0] < 0.005 || y[1] - y[0] < 0.005 || z[1] - z[0] < 0.005) return;
  kit.box(
    name,
    [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2],
    [x[1] - x[0], y[1] - y[0], z[1] - z[0]],
    surface
  );
}

/**
 * A battered plinth: a profile in the vertical plane, run along X (profile u = z)
 * or along Z (profile u = x) between `from` and `to`.
 */
export function plinth(kit: ModelKit, axis: "x" | "z", profile: readonly [number, number][], from: number, to: number) {
  const shape = new THREE.Shape(profile.map(([u, y]) => new THREE.Vector2(u, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false });
  if (axis === "x") {
    // Local X becomes world +Z and the extrusion runs toward world −X.
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(to, 0, 0);
  } else geometry.translate(0, 0, from);
  kit.add("battered-plinth", geometry, "stone");
}

/** Evenly spaced merlons that start and end flush with the run. */
export function merlonSpans(from: number, to: number, width: number, crenel: number): Range[] {
  const length = to - from;
  const count = Math.max(2, Math.round((length + crenel) / (width + crenel)));
  const gap = (length - count * width) / (count - 1);
  return Array.from({ length: count }, (_, i) => [from + i * (width + gap), from + i * (width + gap) + width] as const);
}

/** Dark cross-shaped crossbow loop on a face; `normal` points out of the wall. */
export function loop(kit: ModelKit, name: string, at: readonly [number, number, number], normal: "x+" | "x-" | "z+") {
  const [x, y, z] = at;
  const depth = 0.06;
  const out = 0.02;
  if (normal === "z+") {
    block(kit, name, [x - 0.07, x + 0.07], [y - 0.8, y + 0.8], [z - depth + out, z + out], "dark");
    block(kit, name, [x - 0.32, x + 0.32], [y - 0.07, y + 0.07], [z - depth + out, z + out], "dark");
  } else {
    const sign = normal === "x+" ? 1 : -1;
    const face: Range = sign > 0 ? [x - depth + out, x + out] : [x - out, x + depth - out];
    block(kit, name, face, [y - 0.8, y + 0.8], [z - 0.07, z + 0.07], "dark");
    block(kit, name, face, [y - 0.07, y + 0.07], [z - 0.32, z + 0.32], "dark");
  }
}

/** One curtain wing between x0 and x1, cut where it leaves the picture. */
export function addCurtainWing(kit: ModelKit, x0: number, x1: number) {
  block(kit, "curtain", [x0, x1], [0, WALK], [CURTAIN_TOWN, CURTAIN_FIELD]);
  plinth(
    kit,
    "x",
    [
      [CURTAIN_FIELD, 0],
      [CURTAIN_FIELD + 0.5, 0],
      [CURTAIN_FIELD, 1.4]
    ],
    x0,
    x1
  );
  block(kit, "string-course", [x0, x1], [WALK - 0.3, WALK - 0.15], [CURTAIN_FIELD, CURTAIN_FIELD + 0.12]);
  block(kit, "field-parapet", [x0, x1], [WALK, WALK + 1], [CURTAIN_FIELD - 0.45, CURTAIN_FIELD]);
  block(kit, "town-parapet", [x0, x1], [WALK, WALK + 0.9], [CURTAIN_TOWN, CURTAIN_TOWN + 0.25]);
  // Merlons start flush against the tower so the walk is covered where it meets the door.
  // Solid merlons: the walk is fought from the crenels.
  for (const [a, b] of merlonSpans(x0, x1, 1.3, 0.7))
    block(kit, "curtain-merlon", [a, b], [WALK + 1, WALK + 2.2], [CURTAIN_FIELD - 0.45, CURTAIN_FIELD]);
}

/** Leaning timber ladder along Z, standing on `bottom` and rising past `top`. */
export function ladder(kit: ModelKit, x: number, bottom: number, top: number, footZ: number, headZ: number) {
  // Lifted by the rail's half-width so the tilted rail foot does not sink below the floor.
  const foot: [number, number] = [bottom + 0.04, footZ];
  const head: [number, number] = [top, headZ];
  for (const side of [-0.24, 0.24])
    kit.beam("ladder-rail", [x + side, foot[0], foot[1]], [x + side, head[0], head[1]], 0.07, "oak");
  const rungs = Math.floor((top - bottom - 0.2) / 0.3);
  for (let i = 1; i <= rungs; i++) {
    const t = (i * 0.3) / (top - bottom);
    const y = bottom + (top - bottom) * t;
    const z = foot[1] + (head[1] - foot[1]) * t;
    kit.beam("ladder-rung", [x - 0.24, y, z], [x + 0.24, y, z], 0.045, "oak", true);
  }
}

/** Upright prism from a plan outline (x, z) with optional plan holes, between y0 and y1. */
export function planPrism(
  kit: ModelKit,
  name: string,
  outline: readonly (readonly [number, number])[],
  holes: readonly (readonly (readonly [number, number])[])[],
  y0: number,
  y1: number,
  surface: Surface = "stone"
) {
  // Shape v = −z so that turning local +Y onto world −Z leaves the plan unmirrored.
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y0, 0);
  return kit.add(name, geometry, surface);
}
