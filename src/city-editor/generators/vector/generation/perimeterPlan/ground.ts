import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { GroundGrid } from "./types";

const GROUND_STEP_METERS = 10;
/** The finished ground (natural relief and rivers' valleys) sampled over the town's blocks. */
export function groundGrid(doc: VectorCityDocument, blocks: VectorBlock[]): GroundGrid | undefined {
  const xs = blocks.flatMap(b => b.outer.map(p => p[0])),
    ys = blocks.flatMap(b => b.outer.map(p => p[1]));
  if (!xs.length) return undefined;
  const height = vectorTerrain(doc).heightAt,
    origin: Point = [Math.min(...xs) - 2 * GROUND_STEP_METERS, Math.min(...ys) - 2 * GROUND_STEP_METERS],
    columns = Math.ceil((Math.max(...xs) - origin[0]) / GROUND_STEP_METERS) + 3,
    rows = Math.ceil((Math.max(...ys) - origin[1]) / GROUND_STEP_METERS) + 3,
    heights: number[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++)
      heights.push(
        Math.round(height([origin[0] + x * GROUND_STEP_METERS, origin[1] + y * GROUND_STEP_METERS]) * 100) / 100
      );
  return { origin, step: GROUND_STEP_METERS, columns, rows, heights };
}
const falls = new WeakMap<GroundGrid, (p: Point) => Point>();
/** The ground's fall over one grid step either side, so the small roll does not turn the streets (§6.6). */
export function groundFall(grid: GroundGrid): (p: Point) => Point {
  let fall = falls.get(grid);
  if (!fall) {
    const at = (p: Point) => {
      const fx = Math.max(0, Math.min(grid.columns - 1.001, (p[0] - grid.origin[0]) / grid.step)),
        fy = Math.max(0, Math.min(grid.rows - 1.001, (p[1] - grid.origin[1]) / grid.step)),
        x = Math.floor(fx),
        y = Math.floor(fy),
        tx = fx - x,
        ty = fy - y,
        h = (i: number, j: number) => grid.heights[j * grid.columns + i];
      return (h(x, y) * (1 - tx) + h(x + 1, y) * tx) * (1 - ty) + (h(x, y + 1) * (1 - tx) + h(x + 1, y + 1) * tx) * ty;
    };
    const reach = grid.step;
    fall = p => [
      (at([p[0] - reach, p[1]]) - at([p[0] + reach, p[1]])) / (2 * reach),
      (at([p[0], p[1] - reach]) - at([p[0], p[1] + reach])) / (2 * reach)
    ];
    falls.set(grid, fall);
  }
  return fall;
}
