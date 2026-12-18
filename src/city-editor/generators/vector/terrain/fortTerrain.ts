import {
  applyHeightmapErosion,
  applyHeightmapOp,
  applyHeightmapOps,
  buildTwoTierHeightmapLattices,
  createHeightmapGrid,
  FORT_COARSE_GRID_SIZE,
  FORT_FINE_EDGE_MASK_CELLS,
  FORT_FINE_GRID_SIZE,
  gridToLatticePart,
  type HeightmapErosionOptions,
  type HeightmapGrid,
  type HeightmapOp,
  sampleLatticeHeight,
  type TwoTierLatticeInput,
  type TwoTierLatticeResult
} from "./heightmapEngine";

export {
  FORT_COARSE_GRID_SIZE,
  FORT_FINE_EDGE_MASK_CELLS,
  FORT_FINE_GRID_SIZE,
  gridToLatticePart,
  sampleLatticeHeight
};

export type FortHeightGrid = HeightmapGrid;
export type FortTerrainOp = HeightmapOp;
export type FortTerrainErosionOptions = HeightmapErosionOptions;
export type TwoTierFortTerrainInput = TwoTierLatticeInput;
export type TwoTierFortTerrainResult = TwoTierLatticeResult;

export const createFortHeightGrid = createHeightmapGrid;
export const applyFortTerrainOp = applyHeightmapOp;
export const applyFortTerrainErosion = applyHeightmapErosion;

/** Run an ordered `FortTerrainOp` program deterministically on `grid`. */
export function applyFortTerrainOps(grid: FortHeightGrid, ops: readonly FortTerrainOp[], seed: string): void {
  applyHeightmapOps(grid, ops, seed, "fort-terrain:ops");
}

/**
 * Generate the two-tier `VectorReliefLatticePart` set for CE meshless strongholds.
 * Reuses the shared heightmap engine while preserving the fort-specific op seed tag.
 */
export function buildTwoTierFortLattices(input: TwoTierFortTerrainInput): TwoTierFortTerrainResult {
  return buildTwoTierHeightmapLattices({
    ...input,
    seedTag: input.seedTag ?? "fort-terrain:ops"
  });
}
