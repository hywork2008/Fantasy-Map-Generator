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
let bondCache: { year: number; bonds: Map<number, Map<number, number>> } | undefined;

/** Drops the cached hinterlands, foreign views and bonds (a new map, a change of borders, or a test). */
export function clearBurgHinterlands(): void {
  hinterlandCache = undefined;
  viewCache = undefined;
  bondCache = undefined;
}

/**
 * Ties between towns of one State (docs/plan/burg-defection.md §4.1): the way they meet, weighted
 * by what they share. Provisional values.
 */
export const BURG_BOND_WEIGHT = {
  /** Their hinterlands touch. */
  neighbours: 1,
  /** They trade in the same market. */
  market: 0.6,
  /** Share of the bond that needs nothing shared; culture and religion add the rest. */
  base: 0.5,
  culture: 0.25,
  religion: 0.25
} as const;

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

/**
 * For each town (burg id), the towns of its own State it is tied to and how strongly (0..1):
 * the way they meet (hinterlands touching 1, the same market 0.6, the larger counting) times
 * 0.5, plus 0.25 for the same culture and 0.25 for the same religion
 * (docs/plan/burg-defection.md §4.1). Unrest spreads and towns leave a State together along these
 * ties. Rebuilt once a simulation year (and after borders change); never saved.
 */
export function getBurgBonds(): ReadonlyMap<number, ReadonlyMap<number, number>> {
  const year = getSimulationYear();
  if (bondCache?.year === year) return bondCache.bonds;
  const { cells, burgs } = getWorldContext().pack;
  const owner = getBurgHinterlands();
  const live = ((burgs ?? []) as Burg[]).filter(burg => burg?.i && !burg.removed && burg.state);
  const byId = new Map(live.map(burg => [burg.i as number, burg]));
  const meet = new Map<number, Map<number, number>>();
  const touch = (a: number, b: number, weight: number) => {
    for (const [from, to] of [
      [a, b],
      [b, a]
    ]) {
      let row = meet.get(from);
      if (!row) {
        row = new Map();
        meet.set(from, row);
      }
      if ((row.get(to) ?? 0) < weight) row.set(to, weight);
    }
  };
  for (let cellId = 0; cellId < owner.length; cellId++) {
    const a = owner[cellId];
    if (!a) continue;
    for (const next of cells.c[cellId] ?? []) {
      const b = owner[next];
      if (b && b !== a && byId.get(a)?.state === byId.get(b)?.state) touch(a, b, BURG_BOND_WEIGHT.neighbours);
    }
  }
  const byMarket = new Map<string, number[]>();
  for (const burg of live) {
    if (!burg.market) continue;
    const key = `${burg.state}:${burg.market}`;
    byMarket.set(key, [...(byMarket.get(key) ?? []), burg.i as number]);
  }
  for (const towns of byMarket.values()) {
    for (let x = 0; x < towns.length; x++)
      for (let y = x + 1; y < towns.length; y++) touch(towns[x], towns[y], BURG_BOND_WEIGHT.market);
  }
  const religionOf = (burg: Burg) => (typeof burg.cell === "number" ? cells.religion?.[burg.cell] : undefined);
  const bonds = new Map<number, Map<number, number>>();
  for (const [a, row] of meet) {
    const townA = byId.get(a);
    if (!townA) continue;
    const tied = new Map<number, number>();
    for (const [b, way] of row) {
      const townB = byId.get(b);
      if (!townB) continue;
      const shared =
        BURG_BOND_WEIGHT.base +
        (townA.culture !== undefined && townA.culture === townB.culture ? BURG_BOND_WEIGHT.culture : 0) +
        (religionOf(townA) !== undefined && religionOf(townA) === religionOf(townB) ? BURG_BOND_WEIGHT.religion : 0);
      tied.set(b, Math.round(way * shared * 1000) / 1000);
    }
    bonds.set(a, tied);
  }
  bondCache = { year, bonds };
  return bonds;
}
