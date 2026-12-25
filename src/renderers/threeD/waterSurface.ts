import type { WorldContext } from "@/context/worldContext";

/** Heights below this are water. */
export const SEA_LEVEL = 20;

/**
 * Resolves a water vertex to its visual surface height. The grid feature is
 * authoritative here: reGraph intentionally omits most ocean cells from the
 * packed graph, so using the packed-cell lookup to classify an ocean makes
 * the same sea switch between height 0 and height 20 near islands.
 */
export function getWaterSurfaceHeight(
  world: Readonly<Pick<WorldContext, "grid" | "pack">>,
  gridCellId: number,
  gridToPackCellMap: ReadonlyMap<number, number>
): number {
  const gridFeature = world.grid.features[world.grid.cells.f[gridCellId]];
  if (gridFeature?.type !== "lake") return SEA_LEVEL;

  const packCellId = gridToPackCellMap.get(gridCellId);
  if (packCellId === undefined) return SEA_LEVEL;

  const featureId = world.pack.cells.f?.[packCellId];
  const feature = featureId === undefined ? undefined : world.pack.features?.[featureId];
  return feature?.type === "lake" && feature.height > SEA_LEVEL ? feature.height : SEA_LEVEL;
}
