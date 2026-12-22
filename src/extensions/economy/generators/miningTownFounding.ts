/**
 * Which newly opened mines found a mining town (docs/plan/mineral-earth-composition.md §4.5, Decisions 5A-7A).
 * Core founds the town (`foundMiningTown`); the caller enriches each new town as a promoted settlement.
 */

import {
  getMarketCellColumn,
  getMineOperations,
  getMineralDeposits,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { foundMiningTown, MINING_TOWN_PEOPLE_PER_MINER } from "@/generators/miningTowns";
import { Routes } from "@/generators/routes-generator";
import { getHaulFreightKm, getMineEmploymentPeople, getMiningTownHaulOptions } from "./mineOperations";
import type { MineOperation, MineralDistrictType } from "./mineralResourcesTypes";
import { SmelterOperations } from "./smelterOperations";
import { TradeRoutePlanner } from "./tradeRoutePlanner";

/** The smallest crew at full staffing (real people) whose mine founds a town of its own. */
export const MINING_TOWN_MIN_CREW = 300;
/** A town within this many hops of the mine houses its miners instead. */
const MINING_TOWN_NEARBY_HOPS = 2;
/** Bog iron and river iron sand were worked by the farms around them, not by a mining town. */
const RURAL_DEPOSIT_TYPES: ReadonlySet<MineralDistrictType> = new Set(["bogIron", "ironSand"]);

export interface FoundedMiningTown {
  burgId: number;
  cellId: number;
  stateId: number;
  routeAdded: boolean;
}

/**
 * For each of `operations` (the mines just opened) whose crew at full staffing is at least
 * `MINING_TOWN_MIN_CREW`: a town of the same market within `MINING_TOWN_NEARBY_HOPS` takes the mine;
 * else a mining town is founded on the deposit for (crew + the crew of the furnace its deposit will have) ×
 * `MINING_TOWN_PEOPLE_PER_MINER` people, and the mine belongs to it: the furnace beside the mine belongs to the same town
 * (docs/plan/mineral-earth-composition.md §11, Decision 13A). Returns the towns founded, for the caller to enrich.
 */
export function foundMiningTownsForOperations(operations: readonly MineOperation[]): FoundedMiningTown[] {
  const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  const founded: FoundedMiningTown[] = [];
  for (const operation of operations) {
    if (!operation.active || operation.debugPin?.anchor) continue;
    const deposit = depositsById.get(operation.depositId);
    if (!deposit || deposit.exhausted || RURAL_DEPOSIT_TYPES.has(deposit.type)) continue;
    const crew = getMineEmploymentPeople(deposit, operation);
    if (crew < MINING_TOWN_MIN_CREW) continue;

    const nearby = findNearbyBurg(deposit.cell, operation.marketId);
    if (nearby !== null) {
      operation.burgId = nearby;
      continue;
    }
    const { cells } = getWorldContext().pack;
    const stateId = cells.state?.[deposit.cell] ?? 0;
    const furnaceCrew = SmelterOperations.estimateCrewPeople(deposit, operation.burgId);
    const town = foundMiningTown(deposit.cell, stateId, (crew + furnaceCrew) * MINING_TOWN_PEOPLE_PER_MINER);
    if (!town) continue;
    // The town trades on its cell's market from the start: a later town's re-anchoring would otherwise move this
    // mine to another town of the market before this one is enriched.
    const burg = getWorldContext().pack.burgs[town.burgId];
    if (burg) burg.market = getMarketCellColumn()[deposit.cell] || operation.marketId;
    operation.burgId = town.burgId;
    const trailLaid = burg ? layPackTrainTrail(burg, operation.marketId) : false;
    founded.push({
      burgId: town.burgId,
      cellId: deposit.cell,
      stateId,
      routeAdded: Boolean(town.newRoute) || trailLaid
    });
  }
  return founded;
}

/**
 * Where the pack trains' straight way to a buyer of the ore is cheaper than every way along the network (a lone
 * supply trail sent round the hills), lays a trail to that town so the ore goes the short way along a real road
 * (docs/plan/mineral-earth-composition.md §4.5, Decision 11A). Returns true when a trail was laid.
 */
function layPackTrainTrail(town: Burg, marketId: number): boolean {
  const options = getMiningTownHaulOptions(town, marketId);
  let bestRoute = Number.POSITIVE_INFINITY;
  let packTrain: (typeof options)[number] | undefined;
  for (const option of options) {
    if (option.route) bestRoute = Math.min(bestRoute, getHaulFreightKm(option.route));
    if (!packTrain || option.packTrain.km < packTrain.packTrain.km) packTrain = option;
  }
  if (!packTrain || !(getHaulFreightKm(packTrain.packTrain) < bestRoute)) return false;
  if (!Routes.connectTrail(town.cell, packTrain.town.cell)) return false;
  TradeRoutePlanner.clearCache();
  return true;
}

/** The mines opened since `previousCount` operations: openings append to the list. */
export function getOperationsSince(previousCount: number): MineOperation[] {
  return getMineOperations().slice(previousCount);
}

/** The nearest live town of `marketId` within `MINING_TOWN_NEARBY_HOPS` of `origin`, else null. */
function findNearbyBurg(origin: number, marketId: number): number | null {
  const { pack } = getWorldContext();
  const { cells, burgs } = pack;
  const visited = new Set<number>([origin]);
  let frontier = [origin];
  for (let hops = 0; hops <= MINING_TOWN_NEARBY_HOPS && frontier.length; hops++) {
    const next: number[] = [];
    for (const cellId of frontier) {
      const burg = burgs[cells.burg[cellId] ?? 0];
      if (burg?.i && !burg.removed && (!marketId || !burg.market || burg.market === marketId)) return burg.i;
      for (const neighbor of cells.c?.[cellId] ?? []) {
        if (visited.has(neighbor) || cells.h[neighbor] < 20) continue;
        visited.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return null;
}
