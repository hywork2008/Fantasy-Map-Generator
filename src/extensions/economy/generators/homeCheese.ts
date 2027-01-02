/**
 * The cheese the farm families lay by for the months without milk (docs/analytics/farm-cheese-20270102.md): an even part
 * of it from each month in milk, before they offer any to the market, and what the market leaves. They sold all but the
 * month's own, as they once did their wool (keepHomeWool), and from November bought every meal of it back on account,
 * more than they ever repaid.
 */

import { getEconomicMonth, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { LACTATION_MONTHS } from "./dairyProductionPolicy";
import { KILOGRAMS_PER_CHEESE_LOT } from "./foodLots";
import {
  getMarketDairyDemandPerHead,
  getMarketStoreClimateFactor,
  recordCellFoodHouseholdConsumption
} from "./foodProcessingLedger";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getMarketRuralPopulation } from "./marketPopulation";
import type { Market } from "./marketTypes";

const MILK_MONTHS = LACTATION_MONTHS.last - LACTATION_MONTHS.first + 1;
const DRY_MONTHS = 12 - MILK_MONTHS;
/** Months of the winter's cheese laid by in each month in milk, before the market is offered any. */
export const WINTER_CHEESE_MONTHS_KEPT = DRY_MONTHS / MILK_MONTHS;

const isDryMonth = (month: number): boolean => month < LACTATION_MONTHS.first || month > LACTATION_MONTHS.last;

/** Lots of cheese the market's farm families eat in a month. */
export function getMonthlyFarmCheeseNeed(market: Market): number {
  const people = getMarketRuralPopulation(getWorldContext(), market.i);
  return people > 0
    ? (people * getMarketDairyDemandPerHead(market).cheeseKilograms) / 12 / KILOGRAMS_PER_CHEESE_LOT
    : 0;
}

/** Lays by the farms' cheese of `units` as far as the dry months need it; returns the rest. */
export function keepHomeCheese(market: Market, goodId: number, units: number, monthlyNeed: number): number {
  const kept = Math.min(units, Math.max(0, monthlyNeed * DRY_MONTHS - (market.homeCheeseStock ?? 0)));
  if (!(kept > 0)) return units;
  market.homeCheeseStock = rn((market.homeCheeseStock ?? 0) + kept, 6);
  recordGoodFlow({
    direction: "source",
    category: "ruralHarvest",
    goodId,
    units: kept,
    marketId: market.i,
    offMarket: true
  });
  return units - kept;
}

/** The month's loss of the farms' kept cheese, as of the market's, and in a month without milk what they eat of it. */
export function settleHomeCheese(market: Market, goodId: number): void {
  const held = market.homeCheeseStock ?? 0;
  if (!(held > 0)) return;
  const flow = { direction: "sink", goodId, marketId: market.i, offMarket: true } as const;
  const lost = held * Math.min(1, getMarketSettings().cheeseStorageLossPerMonth * getMarketStoreClimateFactor(market));
  if (lost > 0) recordGoodFlow({ ...flow, category: "spoilage", units: lost });
  const eaten = isDryMonth(getEconomicMonth()) ? Math.min(held - lost, getMonthlyFarmCheeseNeed(market)) : 0;
  if (eaten > 0) {
    recordGoodFlow({ ...flow, category: "householdFood", units: eaten });
    recordCellFoodHouseholdConsumption(market, "Cheese", eaten);
  }
  market.homeCheeseStock = rn(Math.max(0, held - lost - eaten), 6);
}
