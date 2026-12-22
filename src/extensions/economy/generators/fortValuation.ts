import { estimateFortPhysicalBill } from "@/buildings/materials/fortEstimate";
import type { BuildingGoodKey, MaterialValuationResult } from "@/buildings/materials/types";
import { evaluatePhysicalBill, getSiteSourcedShare } from "@/buildings/materials/valuation";
import { getGoods, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { getFellableWood } from "./forestStock";
import { STONE_QUARRY_MIN_HEIGHT } from "./quarryOperations";
import { getTransportCost } from "./tradeOpportunityEstimator";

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
  ironIngot: "Iron Ingot"
};

export interface FortSourcing {
  /** Share of the ground round the fort (its cell and the neighbours) that yields building stone. */
  stoneShare: number;
  /** Share of it with wood standing to fell. */
  forestShare: number;
  /** Kilometres to the nearest stone and wood beyond it; undefined when the map has none. */
  stoneKm: number | undefined;
  forestKm: number | undefined;
}

/**
 * The odds that a cell yields stone, as the Stone good's `distribution` places it: sure on high ground, and on the
 * rest by its height.
 */
function stoneOdds(height: number): number {
  if (height < 20) return 0;
  return height >= STONE_QUARRY_MIN_HEIGHT ? 1 : height / 100;
}

/** Where a fort's stone and wood come from on the map. */
export function getFortSourcing(cell: number): FortSourcing {
  const { pack, distanceScale } = getWorldContext();
  const { cells } = pack;
  const scale = Math.max(0, distanceScale || 1);
  const hasWood = (id: number) => getFellableWood(id) > 0;
  const near = [cell, ...(cells.c?.[cell] ?? [])].filter(id => cells.h[id] >= 20);
  const mean = (of: (id: number) => number) => near.reduce((sum, id) => sum + of(id), 0) / Math.max(1, near.length);
  const kmTo = (test: (id: number) => boolean): number | undefined => {
    const from = cells.p?.[cell];
    if (!from) return undefined;
    let least = Number.POSITIVE_INFINITY;
    for (const id of cells.i) {
      if (cells.h[id] < 20) continue;
      const distance = Math.hypot(cells.p[id][0] - from[0], cells.p[id][1] - from[1]);
      if (distance < least && test(id)) least = distance;
    }
    return Number.isFinite(least) ? least * scale : undefined;
  };
  const stoneShare = mean(id => stoneOdds(cells.h[id]));
  // Pits scattered at this density, one to a cell that has stone, lie half the root of the ground each has to itself
  // away on average; surer high ground may be nearer.
  const cellKm2 = mean(id => cells.area?.[id] ?? 0) * scale * scale;
  const scatteredKm = stoneShare > 0 && cellKm2 > 0 ? Math.sqrt(cellKm2 / stoneShare) / 2 : undefined;
  const highGroundKm = kmTo(id => cells.h[id] >= STONE_QUARRY_MIN_HEIGHT);
  const stoneKm =
    scatteredKm === undefined ? highGroundKm : Math.min(scatteredKm, highGroundKm ?? Number.POSITIVE_INFINITY);
  return { stoneShare, forestShare: mean(id => (hasWood(id) ? 1 : 0)), stoneKm, forestKm: kmTo(hasWood) };
}

/** The fort's replacement value, or null without an economy. */
export function evaluateFort(burg: Pick<Burg, "cell" | "population">): MaterialValuationResult | null {
  const goods = getGoods();
  if (!goods.length) return null;
  const world = getWorldContext();
  const sourcing = getFortSourcing(burg.cell);
  const kmByKey: Partial<Record<BuildingGoodKey, number>> = {
    stone: sourcing.stoneKm,
    lime: sourcing.stoneKm,
    wood: sourcing.forestKm,
    timber: sourcing.forestKm
  };
  const prices: Partial<Record<BuildingGoodKey, number>> = {};
  const freightSpPerUnit: Partial<Record<BuildingGoodKey, number>> = {};
  for (const [key, name] of Object.entries(GOOD_NAME_BY_KEY) as [BuildingGoodKey, string][]) {
    const good = goods.find(candidate => candidate.name === name);
    if (!good) continue;
    prices[key] = good.value;
    freightSpPerUnit[key] = getTransportCost(kmByKey[key] ?? 0, good);
  }
  const people = Math.max(0, burg.population ?? 0) * Math.max(0, world.populationRate ?? 0) * (world.urbanization || 1);
  return evaluatePhysicalBill(estimateFortPhysicalBill(people, world.options?.historicalPeriod), {
    profile: "castle-site-sourced",
    prices,
    freightSpPerUnit,
    siteSourcedShare: getSiteSourcedShare({ stone: sourcing.stoneShare, forest: sourcing.forestShare })
  });
}
