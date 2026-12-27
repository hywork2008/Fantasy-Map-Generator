import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";

/** A tile of a large surface is no longer than this on a side. */
const TILE_METERS = 16;
/** An outline of fewer vertices than this triangulates well enough as it is. */
const MIN_VERTICES = 64;

/**
 * Cuts a large surface into tiles before it is triangulated. A meadow along a winding river has thousands of vertices on
 * its edge, and triangulated whole it becomes as many slivers reaching right across it; laid on the ground, those take
 * more triangles than the render budget holds, and the surface falls back to chords that the ground pokes through.
 */
export function surfaceTiles(polygon: VectorPolygon, tileMeters = TILE_METERS): VectorPolygon[] {
  if (polygon.holes.reduce((n, h) => n + h.length, polygon.outer.length) < MIN_VERTICES) return [polygon];
  const xs = polygon.outer.map(p => p[0]),
    ys = polygon.outer.map(p => p[1]),
    low = [Math.min(...xs), Math.min(...ys)],
    high = [Math.max(...xs), Math.max(...ys)],
    axis = high[0] - low[0] >= high[1] - low[1] ? 0 : 1,
    span = high[axis] - low[axis];
  if (span <= tileMeters) return [polygon];
  const cut = low[axis] + span / 2,
    half = (from: number, to: number): VectorPolygon => {
      const a = [low[0] - 1, low[1] - 1],
        b = [high[0] + 1, high[1] + 1];
      a[axis] = from;
      b[axis] = to;
      const outer: Point[] = [
        [a[0], a[1]],
        [b[0], a[1]],
        [b[0], b[1]],
        [a[0], b[1]]
      ];
      return { outer, holes: [] };
    };
  let parts: VectorPolygon[];
  try {
    parts = [half(low[axis] - 1, cut), half(cut, high[axis] + 1)].flatMap(side =>
      regionBoolean([polygon], [side], "intersection")
    );
  } catch {
    // An outline past the clipping kernel's budget is drawn whole.
    return [polygon];
  }
  return parts.flatMap(part => surfaceTiles(part, tileMeters));
}
