import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";

/** The river shores a scene paints (docs/plan/ce-meshless-river-shores.md). Plan metres throughout. */

/** What a town holds its banks with. */
export type BankStyle = "wattle" | "pitching" | "masonry" | "concrete";

export interface ShoreStation {
  /** On the water's edge. */
  point: Point;
  /** Unit vector from the water to the land. */
  out: Point;
  /** How far the shore reaches inland. */
  width: number;
  /** Size of its stones: 0 sand and pebbles, 1 boulders. */
  grain: number;
  /** 0 a natural shore, 1 a bank held by the town. */
  armour: number;
  /** How far the bank runs out under the water to its foot. */
  run: number;
  /** The water's level. */
  level: number;
}

export interface RiverShores {
  /** Unbroken stretches of bank, a few metres from station to station. */
  runs: ShoreStation[][];
  style: BankStyle;
}

/** The distance from the edge is kept from `SHORE_REACH.water` metres out in the water to `SHORE_REACH.land` inland. */
export const SHORE_REACH = { water: 8, land: 24 } as const;
/** Widths up to this are kept. */
export const SHORE_WIDTH_MAX = 16;
/** What lies beyond the widest shore is not worth marking. */
const MARGIN_METERS = 4;
const TEXEL_METERS = 1.25;

export interface ShoreMap {
  map: THREE.DataTexture;
  /** Metres along a side of the square the map covers, about `center`. */
  extent: number;
  style: BankStyle;
}

/** Distance from the water's edge, shore width, stone size and armour of every place, for the ground's material to read. */
export function createShoreMap(shores: RiverShores, center: readonly [number, number], extent: number): ShoreMap {
  const size = Math.min(2048, Math.max(128, 2 ** Math.ceil(Math.log2(extent / TEXEL_METERS)))),
    cell = extent / size,
    corner = [center[0] - extent / 2, center[1] - extent / 2],
    data = new Uint8Array(size * size * 4),
    near = new Float32Array(size * size).fill(Infinity),
    span = SHORE_REACH.water + SHORE_REACH.land,
    byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255),
    column = (x: number) => (x - corner[0]) / cell - 0.5,
    row = (y: number) => (y - corner[1]) / cell - 0.5;
  for (let i = 0; i < data.length; i += 4) data[i] = 255;
  for (const run of shores.runs)
    for (let k = 0; k + 1 < run.length; k++) {
      const a = run[k],
        b = run[k + 1],
        dx = b.point[0] - a.point[0],
        dy = b.point[1] - a.point[1],
        square = dx * dx + dy * dy;
      if (square < 1e-9) continue;
      const reach = Math.max(SHORE_REACH.water, Math.max(a.width, b.width) + MARGIN_METERS),
        x0 = Math.max(0, Math.floor(column(Math.min(a.point[0], b.point[0]) - reach))),
        x1 = Math.min(size - 1, Math.ceil(column(Math.max(a.point[0], b.point[0]) + reach))),
        y0 = Math.max(0, Math.floor(row(Math.min(a.point[1], b.point[1]) - reach))),
        y1 = Math.min(size - 1, Math.ceil(row(Math.max(a.point[1], b.point[1]) + reach)));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const px = corner[0] + (x + 0.5) * cell - a.point[0],
            py = corner[1] + (y + 0.5) * cell - a.point[1],
            along = (px * dx + py * dy) / square;
          // A stretch ends square; between its stations the corners of a bend are rounded.
          if ((k === 0 && along < 0) || (k + 2 === run.length && along > 1)) continue;
          const t = Math.max(0, Math.min(1, along)),
            ex = px - dx * t,
            ey = py - dy * t,
            distance = Math.hypot(ex, ey),
            i = y * size + x;
          if (distance > reach || distance >= near[i]) continue;
          near[i] = distance;
          const mix = (p: number, q: number) => p + (q - p) * t,
            inland = ex * mix(a.out[0], b.out[0]) + ey * mix(a.out[1], b.out[1]) >= 0;
          data[i * 4] = byte(((inland ? distance : -distance) + SHORE_REACH.water) / span);
          data[i * 4 + 1] = byte(mix(a.width, b.width) / SHORE_WIDTH_MAX);
          data[i * 4 + 2] = byte(mix(a.grain, b.grain));
          data[i * 4 + 3] = byte(mix(a.armour, b.armour));
        }
    }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.name = "ce-river-shores";
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { map, extent, style: shores.style };
}
