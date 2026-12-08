/**
 * Each town's hinterland, and the foreign States its people hear of
 * (docs/plan/famine-relief-and-discontent.md §4.4, §4.5). Both are rebuilt once a simulation year
 * and never saved. Kept apart from the relief modules so the migration queue (urbanLaborIntake.ts)
 * can read them without importing the fiscal code.
 */

import { getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";

const LAND_HEIGHT = 20;
/** A foreign State's land within this many cells of the town is seen across the border (§4.5). */
const NEAR_BORDER_STEPS = 3;
/** Weights by way of hearing (§4.5). Provisional. */
export const FOREIGN_VIEW_WEIGHT = { border: 1, nearBorder: 0.6, market: 0.6 } as const;

let hinterlandCache: { year: number; owner: Int32Array } | undefined;
let viewCache: { year: number; views: Map<number, Map<number, number>> } | undefined;

/** Drops the cached hinterlands and foreign views (a new map, or a test). */
export function clearBurgHinterlands(): void {
  hinterlandCache = undefined;
  viewCache = undefined;
}

/**
 * Each cell's town (burg id, 0 for none): the State's land cells go to the nearest of its own
 * towns by steps over neighbouring land cells of the same State (§4.4, decision 8).
 */
export function getBurgHinterlands(): Int32Array {
  const year = getSimulationYear();
  if (hinterlandCache?.year === year) return hinterlandCache.owner;
  const { cells, burgs } = getWorldContext().pack;
  // A partial test graph without states or neighbours has no hinterlands.
  const cellCount = cells?.state && cells.c && cells.h ? (cells.i?.length ?? 0) : 0;
  const owner = new Int32Array(cellCount);
  const queue = new Int32Array(cellCount);
  let tail = 0;
  for (const burg of (burgs ?? []) as Burg[]) {
    if (!burg?.i || burg.removed || typeof burg.cell !== "number" || burg.cell >= cellCount) continue;
    if (owner[burg.cell]) continue;
    owner[burg.cell] = burg.i;
    queue[tail++] = burg.cell;
  }
  for (let head = 0; head < tail; head++) {
    const cellId = queue[head];
    const state = cells.state[cellId];
    for (const next of cells.c[cellId] ?? []) {
      if (owner[next] || cells.h[next] < LAND_HEIGHT || cells.state[next] !== state) continue;
      owner[next] = owner[cellId];
      queue[tail++] = next;
    }
  }
  hinterlandCache = { year, owner };
  return owner;
}

/** The town whose hinterland holds `cellId` (0 for none). */
export function getHinterlandBurg(cellId: number): number {
  return getBurgHinterlands()[cellId] ?? 0;
}

/**
 * For each town (burg id), the foreign States its people hear of and how well (0..1, §4.5):
 * - border: its hinterland touches the State's land (1), or the State's land lies within
 *   3 cells of the town (0.6);
 * - market: a town of the State trades in the same market (0.6).
 * The larger weight counts when both apply.
 */
export function getForeignViews(): ReadonlyMap<number, ReadonlyMap<number, number>> {
  const year = getSimulationYear();
  if (viewCache?.year === year) return viewCache.views;
  const { cells, burgs, states } = getWorldContext().pack;
  const liveState = (stateId: number) => stateId > 0 && !(states?.[stateId] as State | undefined)?.removed;
  const owner = getBurgHinterlands();
  const views = new Map<number, Map<number, number>>();
  const see = (burgId: number, stateId: number, weight: number) => {
    let seen = views.get(burgId);
    if (!seen) {
      seen = new Map();
      views.set(burgId, seen);
    }
    if ((seen.get(stateId) ?? 0) < weight) seen.set(stateId, weight);
  };

  for (let cellId = 0; cellId < owner.length; cellId++) {
    const burgId = owner[cellId];
    if (!burgId) continue;
    const own = cells.state[cellId];
    for (const next of cells.c[cellId] ?? []) {
      const other = cells.state[next];
      if (other !== own && cells.h[next] >= LAND_HEIGHT && liveState(other))
        see(burgId, other, FOREIGN_VIEW_WEIGHT.border);
    }
  }

  const liveBurgs = ((burgs ?? []) as Burg[]).filter(burg => burg?.i && !burg.removed);
  for (const burg of liveBurgs) {
    if (typeof burg.cell !== "number") continue;
    const own = burg.state ?? 0;
    const depth = new Map<number, number>([[burg.cell, 0]]);
    const queue = [burg.cell];
    for (let head = 0; head < queue.length; head++) {
      const cellId = queue[head];
      const steps = depth.get(cellId) ?? 0;
      if (steps >= NEAR_BORDER_STEPS) continue;
      for (const next of cells.c[cellId] ?? []) {
        if (depth.has(next)) continue;
        depth.set(next, steps + 1);
        queue.push(next);
        const other = cells.state[next];
        if (other !== own && cells.h[next] >= LAND_HEIGHT && liveState(other))
          see(burg.i as number, other, FOREIGN_VIEW_WEIGHT.nearBorder);
      }
    }
  }

  const statesByMarket = new Map<number, Set<number>>();
  for (const burg of liveBurgs) {
    if (!burg.market || !liveState(burg.state ?? 0)) continue;
    let marketStates = statesByMarket.get(burg.market);
    if (!marketStates) {
      marketStates = new Set();
      statesByMarket.set(burg.market, marketStates);
    }
    marketStates.add(burg.state as number);
  }
  for (const burg of liveBurgs) {
    for (const other of statesByMarket.get(burg.market ?? 0) ?? []) {
      if (other !== burg.state) see(burg.i as number, other, FOREIGN_VIEW_WEIGHT.market);
    }
  }

  viewCache = { year, views };
  return views;
}
