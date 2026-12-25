import { getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { deliverConversionTimber } from "@/generators/landUse";
import { getFellableWood, harvestWood, woodUnitsForCoverage } from "../forestStock";
import type { Good } from "../goods-generator";
import { getMonthlyHouseholdFuelDemands, getWoodSupplyMonthKey } from "../heating";
import type { Market } from "../marketTypes";
import type { MarketLookup } from "./marketNetwork";
import type { RuralIntake } from "./ruralIntake";
import type { RuralProductionIndex } from "./ruralProductionTypes";
import { addMineSupply } from "./stockMovements";

/**
 * Rural woodcutters sell what the market draws down, not what the forest could give: they keep
 * this many months of the market's smoothed Wood draw in stock (docs/plan/farm-labour-calibration.md §19).
 */
export const WOOD_STOCK_COVER_MONTHS = 6;

/** EWMA weight of one month's measured Wood draw. */
export const WOOD_DRAW_SMOOTHING = 1 / 6;

/**
 * Most of a market territory's standing forest its rural people can fell in one month (1%, up to
 * 12% a year): the forest near the villages goes first, and demand beyond it is short or imported
 * (docs/plan/farm-labour-calibration.md §22).
 */
export const RURAL_MONTHLY_FELLING_SHARE = 0.01;

/**
 * Wood a year per 1,000 rural residents of all-timber houses to repair and rebuild their houses
 * and barns (0.25 m³ a head: a farmstead of 40–60 m³ rebuilt every 20–50 years for five people)
 * and their fences, poles and hurdles (0.15 m³), cut by themselves: 0.4 m³ = 0.04 units a head
 * (docs/plan/farm-labour-calibration.md §21.2, §22).
 */
export const RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL = 40;

export type RuralWoodPlan = {
  market: Market;
  potential: number;
  ruralFuelDemand: number;
  ruralBuildingDemand: number;
  fuelLeft: number;
  saleLeft: number;
  ruralFuelWood: number;
  marketWood: number;
  clearanceBurned: number;
  smoothedDraw: number;
};

/**
 * Rural Wood (docs/plan/farm-labour-calibration.md §19). Rural households cut their own heating
 * and cooking fuel first; clearance timber serves that fuel before standing forest is cut. Wood
 * for sale is cut only up to the stock the market draws down; unneeded clearance timber is
 * burned where it fell and unneeded standing forest is left standing.
 */
export function supplyRuralWood(
  network: MarketLookup,
  intake: RuralIntake,
  wood: Good,
  index: RuralProductionIndex
): void {
  const fuelDemands = getMonthlyHouseholdFuelDemands();
  // What each inhabited forest cell could give this month, split among the collection towns
  // that gather from it in proportion to their share of its wood.
  const cellPotentials: { cellId: number; marketId: number; collectionBurgId: number; units: number }[] = [];
  const potentialByMarket = new Map<number, number>();
  for (const [cellId, contributions] of index.woodByCell) {
    const woodContributions = contributions.filter(contribution => contribution.goodId === wood.i);
    const weight = woodContributions.reduce((sum, contribution) => sum + contribution.amount, 0);
    if (!(weight > 0)) continue;
    const fellable = getFellableWood(cellId) * RURAL_MONTHLY_FELLING_SHARE;
    if (!(fellable > 0)) continue;
    for (const contribution of woodContributions) {
      const units = (fellable * contribution.amount) / weight;
      cellPotentials.push({ cellId, ...contribution, units });
      potentialByMarket.set(contribution.marketId, (potentialByMarket.get(contribution.marketId) ?? 0) + units);
    }
  }

  const plans = new Map<number, RuralWoodPlan>();
  for (const market of getMarkets()) {
    const potential = potentialByMarket.get(market.i) ?? 0;
    const demand = fuelDemands.get(market.i);
    const ruralFuelDemand = demand?.ruralDemand ?? 0;
    const ruralBuildingDemand = (index.buildingTimberByMarket.get(market.i) ?? 0) / 12;
    const urbanDemand = demand?.urbanDemand ?? 0;
    const stock = market.goods[wood.i]?.stock ?? 0;
    const previous = market.woodSupply;
    // Town households always buy; rural ones buy what their own forest cannot give.
    const knownDraw = urbanDemand + Math.max(0, ruralFuelDemand - potential);
    const smoothedDraw = previous
      ? previous.smoothedDraw +
        (Math.max(0, previous.stockAfterSupply - stock) - previous.smoothedDraw) * WOOD_DRAW_SMOOTHING
      : knownDraw;
    const targetStock = WOOD_STOCK_COVER_MONTHS * Math.max(smoothedDraw, knownDraw);
    plans.set(market.i, {
      market,
      potential,
      ruralFuelDemand,
      ruralBuildingDemand,
      // Fuel and building timber are cut together; heating takes its share first.
      fuelLeft: ruralFuelDemand + ruralBuildingDemand,
      saleLeft: Math.max(0, targetStock - stock),
      ruralFuelWood: 0,
      marketWood: 0,
      clearanceBurned: 0,
      smoothedDraw
    });
  }

  // Clearance timber is already felled: it serves rural fuel, then sale, and the rest is burned
  // on the spot, so every pending receipt is settled this month.
  deliverConversionTimber(getWorldContext(), (cellId, coverage) => {
    const plan = plans.get(getMarketCellColumn()[cellId]);
    if (!plan) return 0;
    const units = woodUnitsForCoverage(cellId, coverage);
    const fuel = Math.min(units, plan.fuelLeft);
    plan.fuelLeft -= fuel;
    plan.ruralFuelWood += fuel;
    const sale = Math.min(units - fuel, plan.saleLeft);
    const sold = sale > 0 ? addMineSupply(network, plan.market.i, wood.i, sale, "clearanceSupply") : 0;
    plan.saleLeft -= sold;
    plan.marketWood += sold;
    plan.clearanceBurned += units - fuel - sold;
    return coverage;
  });

  const cutShares = new Map<number, number>();
  for (const plan of plans.values()) {
    if (plan.potential > 0) cutShares.set(plan.market.i, Math.min(1, (plan.fuelLeft + plan.saleLeft) / plan.potential));
  }
  const harvestByMarket = new Map<number, Map<number, number>>();
  for (const contribution of cellPotentials) {
    const share = cutShares.get(contribution.marketId) ?? 0;
    if (share <= 0) continue;
    const harvested = harvestWood(contribution.cellId, contribution.units * share);
    if (harvested <= 0) continue;
    const byBurg = harvestByMarket.get(contribution.marketId) ?? new Map<number, number>();
    byBurg.set(contribution.collectionBurgId, (byBurg.get(contribution.collectionBurgId) ?? 0) + harvested);
    harvestByMarket.set(contribution.marketId, byBurg);
  }

  const monthKey = getWoodSupplyMonthKey();
  for (const plan of plans.values()) {
    const byBurg = harvestByMarket.get(plan.market.i);
    const harvested = byBurg ? [...byBurg.values()].reduce((sum, units) => sum + units, 0) : 0;
    const fuel = Math.min(harvested, plan.fuelLeft);
    plan.ruralFuelWood += fuel;
    const saleShare = harvested > 0 ? (harvested - fuel) / harvested : 0;
    if (byBurg && saleShare > 0) {
      for (const [collectionBurgId, units] of byBurg) {
        intake.addRuralOutput(plan.market.i, collectionBurgId, wood.i, units * saleShare);
      }
      plan.marketWood += harvested - fuel;
    }
    plan.market.woodSupply = {
      monthKey,
      ruralFuelDemand: rn(plan.ruralFuelDemand, 4),
      ruralBuildingDemand: rn(plan.ruralBuildingDemand, 4),
      ruralFuelWood: rn(plan.ruralFuelWood, 4),
      marketWood: rn(plan.marketWood, 4),
      clearanceBurned: rn(plan.clearanceBurned, 4),
      stockAfterSupply: rn(plan.market.goods[wood.i]?.stock ?? 0, 4),
      smoothedDraw: rn(plan.smoothedDraw, 4)
    };
  }
}
