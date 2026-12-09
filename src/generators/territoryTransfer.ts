import type { WorldContext } from "@/context/worldContext";
import type { Province } from "@/types/models";

const LAND_HEIGHT = 20;

/** The province of `stateId` nearest to `cellIds` over land (0 when the State has none). */
export function nearestStateProvince(pack: WorldContext["pack"], stateId: number, cellIds: readonly number[]): number {
  if (!stateId || !pack.cells.province) return 0;
  const { cells } = pack;
  const provinces = (pack.provinces ?? []) as Province[];
  const owns = (provinceId: number) =>
    provinceId > 0 &&
    !!provinces[provinceId] &&
    !provinces[provinceId].removed &&
    provinces[provinceId].state === stateId;
  const seen = new Set(cellIds);
  const queue = [...cellIds];
  for (let head = 0; head < queue.length; head++) {
    const cellId = queue[head];
    if (cells.state[cellId] === stateId && owns(cells.province[cellId])) return cells.province[cellId];
    for (const next of cells.c[cellId] ?? []) {
      if (seen.has(next) || cells.h[next] < LAND_HEIGHT) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return 0;
}

/**
 * Hands `cellIds` to `toStateId` and puts them in its nearest province (none for 0). Used when
 * a town leaves a State or is taken back with its hinterland (docs/plan/burg-defection.md §4.4,
 * D2). The State and province totals are left to the caller.
 */
export function transferCellsToState(pack: WorldContext["pack"], cellIds: readonly number[], toStateId: number): void {
  if (!cellIds.length) return;
  const province = nearestStateProvince(pack, toStateId, cellIds);
  for (const cellId of cellIds) {
    pack.cells.state[cellId] = toStateId;
    if (pack.cells.province) pack.cells.province[cellId] = province;
  }
}
