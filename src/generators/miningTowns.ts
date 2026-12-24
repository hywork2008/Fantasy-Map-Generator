/**
 * Mining towns (docs/plan/mineral-earth-composition.md §4.5, Decisions 5A-7A): a large mine draws its
 * miners and their families to live beside it, as in the Bergstädte of medieval Europe. Core owns the
 * town's creation; the economy decides which mine founds one and enriches the town afterwards.
 */

import { worldContext } from "@/context/worldContext";
import type { Route } from "@/types/models";
import { getDemographicShares, MINING_TOWN_GROUP } from "./burgDemographics";
import { Burgs } from "./burgs-generator";
import {
  addDemographicBuckets,
  type DemographicBuckets,
  getCellDemographics,
  setCellDemographics
} from "./demographicTransfer";
import { allowsTowns } from "./earthRegionPeople";
import { Routes } from "./routes-generator";

/** People a mining town holds for each hand of its mine's and furnace's crews: the worker and their family. */
export const MINING_TOWN_PEOPLE_PER_MINER = 2;
/** Hops around the mine its settlers come from. */
const SETTLER_SOURCE_HOPS = 4;
/** Share of each age/sex group of a rural cell that may leave for the mine: the farms keep the rest. */
const MAX_SETTLER_SHARE_OF_CELL = 0.5;

const BUCKETS = ["children", "maleAdults", "femaleAdults", "elders"] as const;

export interface MiningTownFounding {
  burgId: number;
  newRoute?: Route;
}

/**
 * Founds a mining town on `cellId` for `people` settlers (real people), moved from the rural cells of
 * State `stateId` (0: unclaimed land) nearest the mine, each age/sex group in the mining town's shares and
 * at most `MAX_SETTLER_SHARE_OF_CELL` of a cell's group. People are moved, never made: when the land
 * around cannot spare them, or the map's Earth region has no towns there (`allowsTowns`), the town is not
 * founded and null is returned. A town off the roads joins them (`Burgs.add`, State network, else any); one on
 * its mine's supply trail keeps that trail. A town on a river also charts its lane downstream.
 */
export function foundMiningTown(cellId: number, stateId: number, people: number): MiningTownFounding | null {
  const { pack, populationRate } = worldContext;
  const { cells } = pack;
  if (!(people > 0) || cells.burg[cellId] || cells.h[cellId] < 20 || !allowsTowns(worldContext, cellId)) return null;
  if (!Burgs.ensureDefaultGroup(MINING_TOWN_GROUP)) return null;

  const points = people / Math.max(1, populationRate || 1);
  const shares = getDemographicShares(MINING_TOWN_GROUP);
  const sources = getSettlerSources(cellId, stateId);
  const draws = new Map<number, DemographicBuckets>();
  for (const bucket of BUCKETS) {
    let needed = points * shares[bucket];
    for (const source of sources) {
      if (needed <= 1e-9) break;
      const take = Math.min(needed, (cells[bucket][source] ?? 0) * MAX_SETTLER_SHARE_OF_CELL);
      if (!(take > 0)) continue;
      const draw = draws.get(source) ?? { children: 0, maleAdults: 0, femaleAdults: 0, elders: 0 };
      draw[bucket] += take;
      draws.set(source, draw);
      needed -= take;
    }
    if (needed > 1e-9) return null;
  }

  const founding = Burgs.add(cells.p[cellId] as [number, number], {
    routeStateId: stateId || undefined,
    developPort: true,
    // The mine's supply trail already reaches the deposit: no second leg beside it.
    connectRoute: !Routes.isConnected(cellId)
  });
  const burg = pack.burgs[founding.burgId];
  if (!burg) return null;

  let moved: DemographicBuckets = { children: 0, maleAdults: 0, femaleAdults: 0, elders: 0 };
  for (const [source, draw] of draws) {
    const before = getCellDemographics(cells, source);
    setCellDemographics(cells, source, {
      children: before.children - draw.children,
      maleAdults: before.maleAdults - draw.maleAdults,
      femaleAdults: before.femaleAdults - draw.femaleAdults,
      elders: before.elders - draw.elders
    });
    moved = addDemographicBuckets(moved, draw);
  }
  burg.group = MINING_TOWN_GROUP;
  burg.population = points;
  const capacity = points * 1.5;
  burg.demographics = { capacity, seedCapacity: capacity, ...moved };
  return founding;
}

/** Rural land cells of the State within `SETTLER_SOURCE_HOPS` of the mine, nearest first. */
function getSettlerSources(origin: number, stateId: number): number[] {
  const { cells } = worldContext.pack;
  const sources: number[] = [];
  const visited = new Set<number>([origin]);
  let frontier = [origin];
  for (let hops = 0; hops <= SETTLER_SOURCE_HOPS && frontier.length; hops++) {
    const next: number[] = [];
    for (const cellId of frontier) {
      if ((cells.state[cellId] ?? 0) === stateId && (cells.pop[cellId] ?? 0) > 0) sources.push(cellId);
      for (const neighbor of cells.c[cellId] ?? []) {
        if (visited.has(neighbor) || cells.h[neighbor] < 20) continue;
        visited.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return sources;
}
