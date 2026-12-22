import FlatQueue from "flatqueue";
import { estimateFortPhysicalBill } from "@/buildings/materials/fortEstimate";
import type {
  BuildingGoodKey,
  BuildingMaterialPrices,
  MaterialValuationResult,
  ValuationOptions
} from "@/buildings/materials/types";
import { evaluatePhysicalBill, getSiteSourcedShare } from "@/buildings/materials/valuation";
import { getGoods, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { MIN_NAVIGABLE_FLUX } from "@/generators/river-generator";
import { getFellableWood } from "./forestStock";
import { STONE_QUARRY_MIN_HEIGHT } from "./quarryOperations";
import { getFreightModeFactor, getTransportCost } from "./tradeOpportunityEstimator";

/**
 * What a fort would cost to build again (docs/plan/castle-valuation-from-materials.md §7.2, stage V3): the bill of its
 * people and period, valued at the goods' base values. The ground round it decides what it wins on site and how far the
 * rest is carted (§9.2, Decision 11A). Its `fortificationQuality` does not count (Decision 2A).
 */

/** The economy's good behind each material of the bill. */
const GOOD_NAME_BY_KEY: Readonly<Partial<Record<BuildingGoodKey, string>>> = {
  stone: "Stone",
  lime: "Lime",
  wood: "Wood",
  timber: "Timber",
  nails: "Nails",
  ironIngot: "Iron Ingot",
  brick: "Brick"
};

/** Base values of the building goods this world has. */
export function getBuildingGoodPrices(): Partial<BuildingMaterialPrices> {
  const goods = getGoods();
  const prices: Partial<BuildingMaterialPrices> = {};
  for (const [key, name] of Object.entries(GOOD_NAME_BY_KEY) as [BuildingGoodKey, string][]) {
    const good = goods.find(candidate => candidate.name === name);
    if (good) prices[key] = good.value;
  }
  return prices;
}

export interface FortSourcing {
  /** Share of the ground round the fort (its cell and the neighbours) that yields building stone. */
  stoneShare: number;
  /** Share of it with wood standing to fell. */
  forestShare: number;
  /**
   * The cheapest way to the nearest stone and wood beyond it, as the kilometres of road that would cost as much;
   * undefined when none can be reached.
   */
  stoneRoadKm: number | undefined;
  forestRoadKm: number | undefined;
}

/**
 * The odds that a cell yields stone, as the Stone good's `distribution` places it: sure on high ground, and on the
 * rest by its height.
 */
function stoneOdds(height: number): number {
  if (height < 20) return 0;
  return height >= STONE_QUARRY_MIN_HEIGHT ? 1 : height / 100;
}

/** The cells whose goods a boat brings down the river to each cell, as the river trade runs (riverNavigationGraph.ts). */
function getUpstreamCells(): Map<number, number[]> {
  const { rivers, cells } = getWorldContext().pack;
  const upstream = new Map<number, number[]>();
  const carriesBoats = (id: number) => (cells.fl?.[id] ?? 0) >= MIN_NAVIGABLE_FLUX;
  for (const river of rivers ?? []) {
    const line = river?.cells ?? [];
    for (let index = 1; index < line.length; index++) {
      const [from, to] = [line[index - 1], line[index]];
      if (from < 0 || to < 0 || !carriesBoats(from) || (cells.h[to] >= 20 && !carriesBoats(to))) continue;
      upstream.set(to, [...(upstream.get(to) ?? []), from]);
    }
  }
  return upstream;
}

/**
 * Where a fort's stone and wood come from on the map. The search spreads from the fort by the cheapest way of each
 * step: over land, down a navigable river, or over sea and lake, at the trade's freight rates. A step between land and
 * water carts half its length to the shore, but not at a fort that stands on the water itself.
 */
export function getFortSourcing(cell: number, onWater = false): FortSourcing {
  const { pack, distanceScale } = getWorldContext();
  const { cells } = pack;
  const scale = Math.max(0, distanceScale || 1);
  const isLand = (id: number) => cells.h[id] >= 20;
  const hasWood = (id: number) => getFellableWood(id) > 0;
  const near = [cell, ...(cells.c?.[cell] ?? [])].filter(isLand);
  const mean = (of: (id: number) => number) => near.reduce((sum, id) => sum + of(id), 0) / Math.max(1, near.length);

  const sea = getFreightModeFactor("sea");
  const river = getFreightModeFactor("river");
  const upstream = getUpstreamCells();
  const stepFactor = (from: number, to: number): number => {
    if (upstream.get(from)?.includes(to)) return river;
    if (isLand(from) && isLand(to)) return 1;
    return isLand(from) === isLand(to) || (onWater && from === cell) ? sea : (1 + sea) / 2;
  };

  const costs = new Map<number, number>([[cell, 0]]);
  const queue = new FlatQueue<number>();
  queue.push(cell, 0);
  let stoneFound = 0;
  let stoneRoadKm: number | undefined;
  let forestRoadKm: number | undefined;
  while (queue.length && (stoneFound < 1 || forestRoadKm === undefined)) {
    const cost = queue.peekValue()!;
    const id = queue.pop()!;
    if (cost > (costs.get(id) ?? Number.POSITIVE_INFINITY)) continue;
    if (isLand(id)) {
      // A pit is met where the odds of the cells passed add up to one.
      if (stoneFound < 1) {
        stoneFound += stoneOdds(cells.h[id]);
        stoneRoadKm = cost * scale;
      }
      if (forestRoadKm === undefined && hasWood(id)) forestRoadKm = cost * scale;
    }
    for (const next of cells.c?.[id] ?? []) {
      const length = Math.hypot(cells.p[next][0] - cells.p[id][0], cells.p[next][1] - cells.p[id][1]);
      const total = cost + length * stepFactor(id, next);
      if (total >= (costs.get(next) ?? Number.POSITIVE_INFINITY)) continue;
      costs.set(next, total);
      queue.push(next, total);
    }
  }
  const stoneShare = mean(id => stoneOdds(cells.h[id]));
  // Between cells the search is coarse: pits scattered at the odds round the fort, one to a cell that has stone, lie
  // half the root of the ground each has to itself away on average.
  const cellKm2 = mean(id => cells.area?.[id] ?? 0) * scale * scale;
  if (stoneShare > 0 && cellKm2 > 0)
    stoneRoadKm = Math.min(stoneRoadKm ?? Number.POSITIVE_INFINITY, Math.sqrt(cellKm2 / stoneShare) / 2);
  return { stoneShare, forestShare: mean(id => (hasWood(id) ? 1 : 0)), stoneRoadKm, forestRoadKm };
}

/** The people of a burg as the map shows them. */
export function getBurgPeople(burg: Pick<Burg, "population">): number {
  const { populationRate, urbanization } = getWorldContext();
  return Math.max(0, burg.population ?? 0) * Math.max(0, populationRate ?? 0) * (urbanization || 1);
}

/** Goods' base values, freight and site-won shares for works of walls at a burg; null without an economy. */
export function getSiteValuationOptions(burg: Pick<Burg, "cell" | "waterAccess">): ValuationOptions | null {
  const goods = getGoods();
  if (!goods.length) return null;
  const sourcing = getFortSourcing(burg.cell, Boolean(burg.waterAccess?.sea || burg.waterAccess?.lake));
  const kmByKey: Partial<Record<BuildingGoodKey, number>> = {
    stone: sourcing.stoneRoadKm,
    lime: sourcing.stoneRoadKm,
    wood: sourcing.forestRoadKm,
    timber: sourcing.forestRoadKm
  };
  const freightSpPerUnit: Partial<Record<BuildingGoodKey, number>> = {};
  for (const [key, name] of Object.entries(GOOD_NAME_BY_KEY) as [BuildingGoodKey, string][]) {
    const good = goods.find(candidate => candidate.name === name);
    if (!good) continue;
    freightSpPerUnit[key] = getTransportCost(kmByKey[key] ?? 0, good);
  }
  return {
    profile: "castle-site-sourced",
    prices: getBuildingGoodPrices(),
    freightSpPerUnit,
    siteSourcedShare: getSiteSourcedShare({ stone: sourcing.stoneShare, forest: sourcing.forestShare })
  };
}

/** The fort's replacement value, or null without an economy. */
export function evaluateFort(burg: Pick<Burg, "cell" | "population" | "waterAccess">): MaterialValuationResult | null {
  const options = getSiteValuationOptions(burg);
  if (!options) return null;
  const period = getWorldContext().options?.historicalPeriod;
  return evaluatePhysicalBill(estimateFortPhysicalBill(getBurgPeople(burg), period), options);
}
