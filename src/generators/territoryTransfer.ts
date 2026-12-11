import type { WorldContext } from "@/context/worldContext";
import type { Province } from "@/types/models";
import type { WorldState } from "@/types/WorldState";
import { Provinces } from "./provinces-generator";
import { States } from "./states-generator";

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

export interface CellTransferResult {
  /** Cells that changed state, in the order given. */
  readonly cellIds: number[];
  /** Burgs that moved with their cells. */
  readonly burgIds: number[];
}

/**
 * Moves land cells from one living state to an adjacent one as a single ownership transaction:
 * cell state, province (joined to the receiving state's adjacent province), the burgs standing on
 * those cells, and every political aggregate (state/province statistics and neighbours) the map
 * draws borders from. Cells holding a state capital or a province seat never move, nor do cells
 * that cannot reach the receiving state through other moved cells.
 */
export function transferCellsBetweenStates(
  world: WorldContext,
  cellIds: readonly number[],
  fromStateId: number,
  toStateId: number
): CellTransferResult {
  const { cells, burgs, states, provinces } = world.pack;
  const target = states[toStateId];
  if (!target?.i || target.removed || fromStateId === toStateId) return { cellIds: [], burgIds: [] };

  const seatBurgIds = new Set<number>();
  for (const state of states) if (state?.i && !state.removed && state.capital) seatBurgIds.add(state.capital);
  for (const province of provinces ?? []) {
    if (province?.i && !province.removed && province.burg) seatBurgIds.add(province.burg);
  }

  const pending = new Set(
    cellIds.filter(cellId => cells.state[cellId] === fromStateId && !seatBurgIds.has(cells.burg?.[cellId] ?? 0))
  );
  // Grow outward from the receiving border so every moved cell joins an adjacent province of the
  // receiving state; cells cut off from it stay where they are.
  const provinceOf = new Map<number, number>();
  let frontier = true;
  while (frontier) {
    frontier = false;
    for (const cellId of pending) {
      if (provinceOf.has(cellId)) continue;
      for (const neighbor of cells.c[cellId] ?? []) {
        const joined = provinceOf.get(neighbor);
        if (joined !== undefined) {
          provinceOf.set(cellId, joined);
          frontier = true;
          break;
        }
        if (cells.state[neighbor] === toStateId) {
          provinceOf.set(cellId, cells.province?.[neighbor] ?? 0);
          frontier = true;
          break;
        }
      }
    }
  }

  const moved: number[] = [];
  const movedBurgs: number[] = [];
  for (const cellId of cellIds) {
    const provinceId = provinceOf.get(cellId);
    if (provinceId === undefined) continue;
    cells.state[cellId] = toStateId;
    if (cells.province) cells.province[cellId] = provinceId;
    moved.push(cellId);
    const burgId = cells.burg?.[cellId] ?? 0;
    const burg = burgId ? burgs[burgId] : undefined;
    if (burg?.i && !burg.removed && burg.state === fromStateId) {
      burg.state = toStateId;
      burg.stateHistory = [...(burg.stateHistory ?? [fromStateId]), toStateId];
      movedBurgs.push(burg.i);
    }
  }

  if (moved.length) {
    // WorldContext structurally contains the generators' pure WorldState input.
    const state = world as WorldState;
    States.collectStatistics(state);
    States.findNeighbors(world);
    Provinces.collectStatistics(state);
  }
  return { cellIds: moved, burgIds: movedBurgs };
}
