/**
 * The iron goods each market's towns, farm families and state buy in a month, as trade demand (docs/plan/iron-supply.md
 * §25.4 option N5). The buyers (ironwareBuyers.ts, ironwareHouseholds.ts) took them from the market stock, but no
 * market asked the trade for them: a market whose smiths made none, and that had no yard, stayed empty while the
 * nails, cauldrons and horseshoes piled up where the iron was.
 */

import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import {
  getAnnualLotsPerTownPerson,
  getGoodDemandCalibration,
  getTownToolsSetsPerPerson,
  TOWN_AND_COUNTRY_HOUSEHOLD_GOODS
} from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getMarketBuyerFactor } from "./footwearDemand";
import { isGoodEnabled } from "./goods-generator";
import { getHorseMarketsByState } from "./horseIronwareBudget";
import { getRuralPopulationByMarket } from "./householdWealth";
import { getIronToolsDemandShareForMarket } from "./ironToolsDemand";
import {
  getHouseholdIronwareMonthlyLots,
  getParishLeadMonthlyTons,
  getTownPopulationByMarket,
  HOUSEHOLD_IRONWARE_GOODS,
  PARISH_LEAD_GOOD
} from "./ironwareHouseholds";
import type { Market } from "./marketTypes";

/** Iron goods each market's town buys every month from its treasury, in this order (the nails first). */
export const TOWN_IRONWARE = ["Nails", "Tools"] as const;

type MonthlyLots = { town: number; farm: number };

/**
 * A month's lots of a town iron good (TOWN_IRONWARE) for the market's town people at work (`laborTownPeople`): the
 * town's, and for a good every household wears out (TOWN_AND_COUNTRY_HOUSEHOLD_GOODS) the farm families' besides,
 * the floor's head count over the town's (getMarketBuyerFactor) at the same rate per person.
 */
export function getTownIronwareMonthlyLots(
  name: (typeof TOWN_IRONWARE)[number],
  market: Market,
  laborTownPeople: number
): MonthlyLots {
  const row = getGoodDemandCalibration(name);
  if (!row) return { town: 0, farm: 0 };
  const country = TOWN_AND_COUNTRY_HOUSEHOLD_GOODS.has(name);
  // The Tools floor also holds the farms' tools, which the farms buy apart (ironwareBuyers.ts): the town buys its own.
  // A people without iron tools asks a share by its state's stage (ironToolsDemand.ts, iron-distribution.md §5 J-1 D1).
  const annual = country
    ? Math.max(0, row.annualLotsPerPerson ?? 0) * getIronToolsDemandShareForMarket(market.i)
    : name === "Tools"
      ? getTownToolsSetsPerPerson() * getIronToolsDemandShareForMarket(market.i)
      : Math.max(0, getAnnualLotsPerTownPerson(row, market) ?? 0);
  const town = (laborTownPeople * annual) / 12;
  const farm = country ? (laborTownPeople * Math.max(0, getMarketBuyerFactor(market) - 1) * annual) / 12 : 0;
  return { town, farm };
}

/**
 * Each market's month of the village churches' lead (Lead Ingot tonnes) that its parish buys
 * (`settleIronwareHouseholds`, docs/plan/mineral-earth-composition.md §13): trade demand, and the raw-goods pricing
 * demand of the markets (markets-generator.ts), as a Lead Ingot is priced with the ores and ingots.
 */
export function getParishLeadDemandByMarket(): Map<number, Map<number, number>> {
  const demand = new Map<number, Map<number, number>>();
  const lead = getGoods().find(good => good.name === PARISH_LEAD_GOOD);
  if (!lead || !isGoodEnabled(lead)) return demand;
  const rate = Math.max(1, getWorldContext().populationRate ?? 1000);
  const ruralPoints = getRuralPopulationByMarket(getMarketCellColumn());
  for (const market of getMarkets()) {
    if (!market) continue;
    const tons = getParishLeadMonthlyTons((ruralPoints.get(market.i) ?? 0) * rate);
    if (tons > 0) demand.set(market.i, new Map([[lead.i, tons]]));
  }
  return demand;
}

/**
 * Each market's month of iron goods bought by its towns and farm families, by market and good id: the towns' nails
 * and tools, the farm families' nails, the households' cauldrons and arms, and what the owners of the working horses
 * buy of horseshoes and harness. Units the trade keeps as the importer's reserve (markets-generator.ts).
 */
export function getIronwareTradeDemandByMarket({
  horseGoods = true
}: {
  /**
   * With the working horses' horseshoes and harness. Off for the price demand: their owners buy them with a set purse,
   * so a price their demand raised would buy fewer and lower the smiths' floor with them (iron-supply.md §25.13).
   */
  horseGoods?: boolean;
} = {}): Map<number, Map<number, number>> {
  const demand = new Map<number, Map<number, number>>();
  const add = (marketId: number, goodId: number, units: number) => {
    if (!(units > 0)) return;
    const byGood = demand.get(marketId) ?? new Map<number, number>();
    byGood.set(goodId, (byGood.get(goodId) ?? 0) + units);
    demand.set(marketId, byGood);
  };
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const burgs = world.pack.burgs ?? [];
  const enabled = (name: string) => {
    const good = getGoods().find(candidate => candidate.name === name);
    return good && isGoodEnabled(good) ? good : undefined;
  };
  const town = TOWN_IRONWARE.map(name => [name, enabled(name)] as const);
  const household = HOUSEHOLD_IRONWARE_GOODS.map(name => [name, enabled(name)] as const);
  const townPopulation = getTownPopulationByMarket();
  for (const market of getMarkets()) {
    if (!market) continue;
    const people = laborPeople(townPopulation.get(market.i) ?? 0, rate);
    if (!(people > 0)) continue;
    // The town buys from its treasury: a market with no centre town buys no town ironware (ironwareBuyers.ts).
    const centre = burgs[market.centerBurgId];
    const hasCentre = !!centre?.i && !centre.removed && centre.i === market.centerBurgId;
    for (const [name, good] of town) {
      if (!good || !hasCentre) continue;
      const lots = getTownIronwareMonthlyLots(name, market, people);
      add(market.i, good.i, lots.town + lots.farm);
    }
    for (const [name, good] of household) {
      if (good) add(market.i, good.i, getHouseholdIronwareMonthlyLots(name, market, people));
    }
  }
  // The village churches' lead, bought by the parish (mineral-earth-composition.md §13).
  for (const [marketId, byGood] of getParishLeadDemandByMarket()) {
    for (const [goodId, units] of byGood) add(marketId, goodId, units);
  }
  if (!horseGoods) return demand;
  for (const entries of getHorseMarketsByState().values()) {
    for (const entry of entries) {
      for (const order of entry.orders) add(entry.marketId, order.goodId, order.affordable);
    }
  }
  return demand;
}
