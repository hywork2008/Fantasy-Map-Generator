import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/**
 * Slopes of the countryside on natural relief (docs/plan/ce-meshless-natural-relief.md P8h): an ox plough works up to
 * about 1 in 5; steeper ground is grazed, and past about 1 in 3 it is left to wood and scrub. Hypotheses after the
 * usual limits of ox ploughing and of strip lynchets (about 10–11°), not surveyed values.
 */
export const ARABLE_MAX_SLOPE = 0.2;
export const PASTURE_MAX_SLOPE = 0.35;
/** Bundles of strips on ground steeper than this run along the contour (§6.5, pre-acceptance U5c). */
export const CONTOUR_STRIPS_MIN_SLOPE = 0.03;
/** Cells of the slope grid. */
const CELL_METERS = 20;
/** Half the span over which a slope is measured: a field's slope, not a bank's. */
const SPAN_METERS = 15;

export type GroundSlope = (p: Point) => { x: number; y: number };

/** The ground's slope (its rise per metre east and south) on natural relief; undefined on flat ground. */
export function vectorGroundSlope(doc: VectorCityDocument): GroundSlope | undefined {
  const terrain = vectorTerrain(doc);
  if (!terrain.hasRelief) return undefined;
  const h = terrain.heightAt;
  return ([x, y]) => ({
    x: (h([x + SPAN_METERS, y]) - h([x - SPAN_METERS, y])) / (2 * SPAN_METERS),
    y: (h([x, y + SPAN_METERS]) - h([x, y - SPAN_METERS])) / (2 * SPAN_METERS)
  });
}

/** Corner cutting: rounds the cells' staircase into a hedge-like line. Long sides are first cut at each cell, so
 * only the corners within a cell of a turn are rounded. */
function chaikin(ring: Point[], rounds = 2): Point[] {
  let out = ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL_METERS));
    return Array.from({ length: n }, (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  for (let k = 0; k < rounds; k++)
    out = out.flatMap((a, i) => {
      const b = out[(i + 1) % out.length];
      return [
        [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
        [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]
      ] as Point[];
    });
  return out;
}

/**
 * Ground within `over` steeper than each of `limits`, as regions on a CELL_METERS grid with rounded edges.
 * One grid serves every limit.
 */
export function steepGround(slope: GroundSlope, over: VectorPolygon[], limits: readonly number[]): VectorPolygon[][] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const r of over)
    for (const [x, y] of r.outer) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  if (!Number.isFinite(x0)) return limits.map(() => []);
  const columns = Math.ceil((x1 - x0) / CELL_METERS),
    rows = Math.ceil((y1 - y0) / CELL_METERS),
    grades = new Float64Array(columns * rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const g = slope([x0 + (column + 0.5) * CELL_METERS, y0 + (row + 0.5) * CELL_METERS]);
      grades[row * columns + column] = Math.hypot(g.x, g.y);
    }
  return limits.map(limit => {
    // Each row's runs of steep cells as one rectangle; the union joins them.
    const boxes: VectorPolygon[] = [];
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; ) {
        if (grades[row * columns + column] <= limit) {
          column++;
          continue;
        }
        let end = column;
        while (end + 1 < columns && grades[row * columns + end + 1] > limit) end++;
        const ax = x0 + column * CELL_METERS,
          bx = x0 + (end + 1) * CELL_METERS,
          ay = y0 + row * CELL_METERS,
          by = ay + CELL_METERS;
        boxes.push({
          outer: [
            [ax, ay],
            [bx, ay],
            [bx, by],
            [ax, by]
          ],
          holes: []
        });
        column = end + 1;
      }
    if (!boxes.length) return [];
    return regionBoolean(boxes, [], "union").map(r => ({
      outer: chaikin(r.outer),
      holes: r.holes.map(h => chaikin(h))
    }));
  });
}

/** A bundle's strips run along the contour where its ground slopes; undefined where it is about level. */
export function contourAngle(slope: GroundSlope | undefined, at: Point): number | undefined {
  if (!slope) return undefined;
  const g = slope(at);
  return Math.hypot(g.x, g.y) < CONTOUR_STRIPS_MIN_SLOPE ? undefined : Math.atan2(g.y, g.x) + Math.PI / 2;
}
