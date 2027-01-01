import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";
import { cropHash } from "./cropNoise";
import { type PaddyBundle, SHALLOWS_METERS } from "./paddyPlan";

/**
 * The water of the paddies for `paddyWaterMaterial`, one mesh to a tile. `bank` tells every point how it lies to the bank
 * beside it: the way out to it (local x and z), the distance, and a number of the paddy's own.
 */
export function paddyWaterSurface(
  bundles: readonly PaddyBundle[],
  [cx, cy]: readonly number[],
  /** The height of the local origin. */
  datum: number,
  tileMeters: number
): THREE.BufferGeometry[] {
  const tiles = new Map<string, { position: number[]; bank: number[] }>();
  for (const { plots } of bundles)
    for (const { inner, open, level } of plots) {
      const key = `${Math.floor(inner[0][0] / tileMeters)},${Math.floor(inner[0][1] / tileMeters)}`,
        tile = tiles.get(key) ?? { position: [], bank: [] },
        own = cropHash(Math.round(inner[0][0] * 10), Math.round(inner[0][1] * 10), 63);
      tiles.set(key, tile);
      const add = ([x, y]: Point, [ox, oy]: Point, distance: number) => {
        tile.position.push(x - cx, level - datum, cy - y);
        tile.bank.push(ox, -oy, distance, own);
      };
      const middle = open ?? inner;
      // The ring runs counter-clockwise, and so do its triangles.
      for (const corners of THREE.ShapeUtils.triangulateShape(
        middle.map(p => new THREE.Vector2(...p)),
        []
      ))
        for (const i of corners) add(middle[i], [0, 0], SHALLOWS_METERS);
      if (!open) continue;
      inner.forEach((a, i) => {
        const k = (i + 1) % inner.length,
          b = inner[k],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]),
          out: Point = [(b[1] - a[1]) / length, (a[0] - b[0]) / length];
        for (const [p, distance] of [
          [a, 0],
          [b, 0],
          [open[k], SHALLOWS_METERS],
          [a, 0],
          [open[k], SHALLOWS_METERS],
          [open[i], SHALLOWS_METERS]
        ] as const)
          add(p, out, distance);
      });
    }
  return [...tiles.values()].map(({ position, bank }) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute("bank", new THREE.Float32BufferAttribute(bank, 4));
    geometry.computeVertexNormals();
    return geometry;
  });
}
