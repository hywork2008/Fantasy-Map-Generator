import type { WorldContext } from "@/context/worldContext";
import type { WorldState } from "@/types/WorldState";
import { Provinces } from "./provinces-generator";
import { States } from "./states-generator";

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
export function transferCellsToState(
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
