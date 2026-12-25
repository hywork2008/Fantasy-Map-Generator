import { polygonCentroid } from "@/city-editor/generators/geom";
import { scarpBrows, type VectorScarp } from "@/city-editor/generators/vector/terrain/scarp";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

const MAX_NATURAL_CLIFF_HACHURES = 1200;

/** Spacing of the hachures along a brow, and the least fall below it that draws one. */
const HACHURE_SPACING_METERS = 4;

const HACHURE_MIN_DROP_METERS = 4;

/** A scarp's face draws hachures where it falls at least this (an earth face on a hill is 5 m, §7.2). */
const SCARP_HACHURE_MIN_DROP_METERS = 2.5;

/**
 * Hachures down each rock's cliffs (§11.2): every `HACHURE_SPACING_METERS` along its summit's and terraces' brows, a
 * stroke outward where the ground falls at least `HACHURE_MIN_DROP_METERS` within 8 m, longer for a higher fall.
 */
export function strongholdCliffHachures(doc: VectorCityDocument, height: (p: Point) => number): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const part of doc.environment?.relief?.parts ?? []) {
    if (part.kind !== "rock-mass") continue;
    for (const brow of [part.brow, ...(part.terraces ?? []).map(t => t.brow)]) {
      const centre = polygonCentroid(brow);
      for (let i = 0; i < brow.length; i++) {
        const a = brow[i],
          b = brow[(i + 1) % brow.length],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 1e-6) continue;
        let n: Point = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
        const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (n[0] * (mid[0] - centre[0]) + n[1] * (mid[1] - centre[1]) < 0) n = [-n[0], -n[1]];
        for (let t = HACHURE_SPACING_METERS / 2; t < length; t += HACHURE_SPACING_METERS) {
          const p: Point = [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length],
            top = height([p[0] - n[0] * 3, p[1] - n[1] * 3]),
            drop = top - height([p[0] + n[0] * 8, p[1] + n[1] * 8]);
          if (drop < HACHURE_MIN_DROP_METERS) continue;
          const reach = Math.min(12, 2.5 + drop * 0.12);
          out.push([p, [p[0] + n[0] * reach, p[1] + n[1] * reach]]);
        }
      }
    }
  }
  return out;
}

/**
 * Hachures down a castle scarp's face (castle scarp §8.2, K4): from its brow at the berm's outer edge, every ring point
 * (about `HACHURE_SPACING_METERS`) where the face falls at least `SCARP_HACHURE_MIN_DROP_METERS`, longer for a
 * higher face. Its gentle side (§18) and openings draw none.
 */
export function scarpHachures(scarps: VectorScarp[], height: (p: Point) => number): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const e of scarps)
    for (const { point: p, outward: n, drop } of scarpBrows(e, height, SCARP_HACHURE_MIN_DROP_METERS)) {
      const reach = Math.min(10, 2 + drop * 0.35);
      out.push([p, [p[0] + n[0] * reach, p[1] + n[1] * reach]]);
    }
  return out;
}

/**
 * Brow-filtered cliff hachures for steep natural heightmap slopes without an explicit rock-mass brow.
 */
export function naturalCliffHachures(
  cliffs: Uint8Array,
  count: number,
  originX: number,
  originY: number,
  step: number,
  naturalY: Float32Array,
  grid: number,
  height: (p: Point) => number,
  waterAt: (p: Point) => number | null
): [Point, Point][] {
  const out: [Point, Point][] = [];
  const seenBins = new Set<string>();
  const span = 2 * step || 1;
  for (let y = 1; y < count - 1; y++) {
    for (let x = 1; x < count - 1; x++) {
      if (cliffs[y * count + x] !== 1) continue;
      const p: Point = [originX + (x + 0.5) * step, originY + (y + 0.5) * step];
      if (waterAt(p) !== null) continue;

      const i00 = y * grid + x;
      const n00 = naturalY[i00];
      const n10 = naturalY[i00 + 1];
      const n01 = naturalY[i00 + grid];
      const n11 = naturalY[i00 + grid + 1];
      const gx = (n10 + n11 - (n00 + n01)) / span;
      const gy = (n01 + n11 - (n00 + n10)) / span;
      const mag = Math.hypot(gx, gy);
      if (mag < 1.0) continue;

      const d: Point = [-gx / mag, -gy / mag];
      const ux = Math.round(x - d[0]);
      const uy = Math.round(y - d[1]);
      if (ux >= 0 && ux < count && uy >= 0 && uy < count && cliffs[uy * count + ux] === 1) continue;

      const binKey = `${Math.floor(p[0] / HACHURE_SPACING_METERS)},${Math.floor(p[1] / HACHURE_SPACING_METERS)}`;
      if (seenBins.has(binKey)) continue;

      const drop = height([p[0] - d[0] * 2, p[1] - d[1] * 2]) - height([p[0] + d[0] * 8, p[1] + d[1] * 8]);
      if (drop < 7.5) continue;

      seenBins.add(binKey);
      const reach = Math.min(12, 2.5 + drop * 0.12);
      out.push([p, [p[0] + d[0] * reach, p[1] + d[1] * reach]]);
    }
  }
  if (out.length <= MAX_NATURAL_CLIFF_HACHURES) return out;
  const sampled: [Point, Point][] = [];
  for (let i = 0; i < MAX_NATURAL_CLIFF_HACHURES; i++) {
    const idx = Math.floor((i * out.length) / MAX_NATURAL_CLIFF_HACHURES);
    sampled.push(out[idx]);
  }
  return sampled;
}
