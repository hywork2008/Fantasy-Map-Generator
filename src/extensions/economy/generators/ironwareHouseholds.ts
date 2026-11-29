/**
 * Households buy the iron goods they wear out each month from the market, paid from the rural household wallet
 * (docs/plan/iron-uses-1300.md §7.5). Cauldrons are the first: a household replaces its cauldron and hearth iron
 * over its years. The goods leave the market stock as a sink; the money moves from the wallet to the market
 * treasury, so no money is made or lost.
 */
import { getGoods, getMarkets, getWorldContext } from "../economyContext";
import { getAnnualLotsPerTownPerson, getGoodDemandCalibration } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { isGoodEnabled } from "./goods-generator";
import { debitRuralHouseholdWealth } from "./householdWealth";
import { Markets } from "./markets-generator";

/** Iron goods the households buy from the market each month (the others are bought by the markets or by sinks). */
export const HOUSEHOLD_IRONWARE_GOODS = ["Cauldrons"] as const;

/** The towns' population of each market, by market id, from one walk over the towns. */
export function getTownPopulationByMarket(): Map<number, number> {
  const population = new Map<number, number>();
  for (const burg of getWorldContext().pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    population.set(burg.market, (population.get(burg.market) ?? 0) + (burg.population ?? 0));
  }
  return population;
}

/** Each market's households buy the month's replacement of each household iron good, paid from the rural wallet. */
export function settleIronwareHouseholds(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  let townPopulation: Map<number, number> | undefined;
  for (const name of HOUSEHOLD_IRONWARE_GOODS) {
    const good = getGoods().find(candidate => candidate.name === name);
    const row = getGoodDemandCalibration(name);
    if (!good || !row || !isGoodEnabled(good)) continue;
    townPopulation ??= getTownPopulationByMarket();
    for (const market of getMarkets()) {
      if (!market) continue;
      const population = townPopulation.get(market.i) ?? 0;
      const annual = getAnnualLotsPerTownPerson(row, market) ?? 0;
      const requested = (laborPeople(population, rate) * annual) / 12;
      // The households pay the market's customer price (its margin and tolls), not the mid price.
      const price = Markets.customerBuyPrice(market.goods[good.i]?.price ?? 0, market.centerBurgId, good.i);
      if (!(requested > 0) || !(price > 0)) continue;
      // The purchase is capped by what the rural wallet holds, so it never runs the wallet below zero.
      const budget = Math.min(market.foodLedger?.ruralHouseholdWealth ?? 0, requested * price);
      if (!(budget > 0)) continue;
      const { cost } = Markets.consumeForMarketInvestment(market.i, good.i, requested, budget);
      if (cost > 0) debitRuralHouseholdWealth(market, cost);
    }
  }
}
