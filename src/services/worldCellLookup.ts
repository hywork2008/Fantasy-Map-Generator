import { worldContext } from "@/context/worldContext";
import { findAllCellsInRadius, getPackQuadtree } from "@/utils/graphUtils";

/**
 * Returns the index of the packed cell containing the given x and y coordinates
 * @param {number} x - The x coordinate
 * @param {number} y - The y coordinate
 * @param {number} radius - The search radius (default is Infinity)
 * @returns {number|undefined} - The index of the found cell or undefined if not found
 */
export const findClosestCell = (
  x: number,
  y: number,
  radius = Infinity,
  _pack: { cells: { p: [number, number][] } }
): number | undefined => {
  if (!worldContext.pack.cells?.p) throw new Error("Pack cells not found");
  const found = getPackQuadtree(worldContext.pack.cells.p).find(x, y, radius);
  return found ? found[2] : undefined;
};

export function findCell(x: number, y: number, radius?: number): number {
  const { pack } = worldContext;
  if (!pack?.cells?.p) return 0;
  return findClosestCell(x, y, radius, pack) ?? 0;
}

export function findAll(x: number, y: number, radius: number): number[] {
  return findAllCellsInRadius(x, y, radius, worldContext.pack);
}
