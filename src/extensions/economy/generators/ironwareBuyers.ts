/**
 * The town and the state buy the iron goods their works wear out, each from its own budget (docs/plan/iron-uses-1300.md §7.5):
 *  - Nails: the market's town buys its building nails from the town treasury, paced by its people. With
 *    `fmg-shipyard-nails-first` on it buys only what is left once the market's yards' next draws are kept, so the yards
 *    are served first (docs/plan/shipyard-nails-supply.md §12).
 *  - Tools: the market's town buys its craftsmen's tools and building ironwork (setting `townToolsKgPerPerson`) the
 *    same way (docs/plan/iron-supply.md §18.3 option K). The farms' tools are bought apart, once a year
 *    (farmToolsDemand.ts); the town floor was set net of them (docs/plan/tools-iron-1300.md §3).
 *  - Horseshoes and Harnesses: the state buys shoes and harness for the grown horses with a twelfth of its yearly farm
 *    budget, split across its markets by their horses, the shoes first (horseIronwareBudget.ts; harness:
 *    docs/plan/arms-stockpile.md §4.3). The farm budget is the one the state's agricultural investment spends
 *    (`STATE_BUDGET_SHARE_OF_TREASURY` of its treasury a year), and the yearly investment keeps the year's shoes and
 *    harness back before it spends the rest (agTechInvestment.ts, getStateHorseIronwareYearCost).
 * The goods leave the market stock as a sink, and each cost is taken from the budget that buys them, so no money is
 * made or lost.
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { isShipyardNailsFirstEnabled } from "@/simulation/shipyardBuildSettings";
import { postBurgCash, postStateCash } from "./accounts";
import { getAnnualLotsPerTownPerson, getGoodDemandCalibration } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { isGoodEnabled } from "./goods-generator";
import { getHorseMarketsByState } from "./horseIronwareBudget";
import { getTownPopulationByMarket } from "./ironwareHouseholds";
import { Markets } from "./markets-generator";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";

/** Iron goods each market's town buys every month from its treasury, in this order (the nails first). */
const TOWN_IRONWARE = ["Nails", "Tools"] as const;

type MarketList = NonNullable<ReturnType<typeof getMarkets>[number]>[];

/** The market's centre town, read by its id, or undefined when it is gone. */
function centreTown(market: MarketList[number]) {
  const town = (getWorldContext().pack.burgs ?? [])[market.centerBurgId];
  return town?.i && !town.removed && town.i === market.centerBurgId ? town : undefined;
}

/**
 * Each state's horseshoes and harness for the coming year at this month's horses and prices. The yearly agricultural
 * investment keeps this back from the state's farm budget, so the horses' iron is bought before the tools and works.
 */
export function getStateHorseIronwareYearCost(): Map<number, number> {
  const cost = new Map<number, number>();
  for (const [state, entries] of getHorseMarketsByState()) {
    const month = entries.reduce(
      (sum, entry) => sum + entry.orders.reduce((total, order) => total + order.needed * order.price, 0),
      0
    );
    cost.set(state, rn(month * 12, 4));
  }
  return cost;
}

export function settleIronwareBuyers(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const markets = getMarkets().filter(Boolean) as MarketList;

  // Nails and Tools: each market's town buys them from the town treasury, paced by the town's people.
  let townPopulation: Map<number, number> | undefined;
  const nailsFirst = isShipyardNailsFirstEnabled();
  for (const name of TOWN_IRONWARE) {
    const good = getGoods().find(candidate => candidate.name === name);
    const row = getGoodDemandCalibration(name);
    if (!good || !row || !isGoodEnabled(good)) continue;
    townPopulation ??= getTownPopulationByMarket();
    for (const market of markets) {
      const town = centreTown(market);
      if (!town) continue;
      const population = townPopulation.get(market.i) ?? 0;
      const annual = getAnnualLotsPerTownPerson(row, market) ?? 0;
      let requested = (laborPeople(population, rate) * annual) / 12;
      // The yards' next draws stay in the market for them (shipyard-nails-supply.md §12).
      if (name === "Nails" && nailsFirst) {
        const kept = ShipyardPriceDemand.getNextDrawByGood(market.i).get(good.i) ?? 0;
        requested = Math.min(requested, Math.max(0, (market.goods[good.i]?.stock ?? 0) - kept));
      }
      const price = Markets.customerBuyPrice(market.goods[good.i]?.price ?? 0, market.centerBurgId, good.i);
      if (!(requested > 0) || !(price > 0)) continue;
      const budget = Math.min(Math.max(0, town.treasury ?? 0), requested * price);
      if (!(budget > 0)) continue;
      const { cost } = Markets.consumeForMarketInvestment(market.i, good.i, requested, budget);
      if (cost > 0) postBurgCash(town, -cost, "ironware.townPurchase");
    }
  }

  // Horseshoes, then harness: what each market's share of the state's monthly farm budget buys (horseIronwareBudget.ts).
  const states = world.pack.states ?? [];
  for (const [stateId, entries] of getHorseMarketsByState()) {
    const state = states[stateId];
    if (!state?.i || state.removed) continue;
    for (const entry of entries) {
      for (const order of entry.orders) {
        if (!(order.affordable > 0)) continue;
        const { cost } = Markets.consumeForMarketInvestment(
          entry.marketId,
          order.goodId,
          order.affordable,
          order.affordable * order.price
        );
        if (cost > 0) postStateCash(state, -cost, "ironware.statePurchase");
      }
    }
  }
}
