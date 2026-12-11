/**
 * The town and the state buy the iron goods their works wear out, each from its own budget (docs/plan/iron-uses-1300.md §7.5):
 *  - Nails: the market's town buys its building nails from the town treasury, paced by its people, and the farm
 *    families theirs from their month's town budget, paced by theirs (docs/plan/iron-supply.md §23). With
 *    `fmg-shipyard-nails-first` on both buy only what is left once the market's yards' next draws are kept, so the yards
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
import {
  getAnnualLotsPerTownPerson,
  getGoodDemandCalibration,
  TOWN_AND_COUNTRY_HOUSEHOLD_GOODS
} from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getHouseholdGoodsPurses, payForHouseholdGoods } from "./foodProcessingLedger";
import { getMarketBuyerFactor } from "./footwearDemand";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getHorseMarketsByState } from "./horseIronwareBudget";
import { getTownPopulationByMarket } from "./ironwareHouseholds";
import { Markets } from "./markets-generator";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";
import { setStock } from "./stockMoves";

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

/**
 * The market's farm families buy `requested` units of a household good from what the market can spare, at the market's
 * price, out of their month's town budget, as they buy their cauldrons (ironwareHouseholds.ts).
 */
function buyFarmShare(
  market: MarketList[number],
  goodId: number,
  farmPeople: number,
  requested: number,
  spare: number
): void {
  const marketGood = market.goods[goodId];
  const units = Math.min(requested, spare);
  if (!marketGood || !(units > 0) || !(marketGood.price > 0)) return;
  const purses = getHouseholdGoodsPurses(market, { towns: [], ruralPeople: farmPeople });
  const bought = payForHouseholdGoods(market, purses, units, marketGood.price, false);
  if (!(bought > 0)) return;
  setStock(marketGood, goodId, Math.max(0, marketGood.stock - bought), "ironware.householdPurchase");
  recordGoodFlow({ direction: "sink", category: "householdFood", goodId, units: bought, marketId: market.i });
}

export function settleIronwareBuyers(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const markets = getMarkets().filter(Boolean) as MarketList;

  // Nails and Tools: each market's town buys them from the town treasury, paced by the town's people; the farm
  // families buy their nails after it (docs/plan/iron-supply.md §23).
  let townPopulation: Map<number, number> | undefined;
  const nailsFirst = isShipyardNailsFirstEnabled();
  for (const name of TOWN_IRONWARE) {
    const good = getGoods().find(candidate => candidate.name === name);
    const row = getGoodDemandCalibration(name);
    if (!good || !row || !isGoodEnabled(good)) continue;
    townPopulation ??= getTownPopulationByMarket();
    // A good every household wears out counts the countryside in its floor; the town buys only its own people's share.
    const country = TOWN_AND_COUNTRY_HOUSEHOLD_GOODS.has(name);
    for (const market of markets) {
      const town = centreTown(market);
      if (!town) continue;
      const population = townPopulation.get(market.i) ?? 0;
      const annual = country
        ? Math.max(0, row.annualLotsPerPerson ?? 0)
        : (getAnnualLotsPerTownPerson(row, market) ?? 0);
      // The yards' next draws stay in the market for them (shipyard-nails-supply.md §12).
      const kept =
        name === "Nails" && nailsFirst ? (ShipyardPriceDemand.getNextDrawByGood(market.i).get(good.i) ?? 0) : 0;
      const spare = () => Math.max(0, (market.goods[good.i]?.stock ?? 0) - kept);
      let requested = (laborPeople(population, rate) * annual) / 12;
      if (kept > 0) requested = Math.min(requested, spare());
      const price = Markets.customerBuyPrice(market.goods[good.i]?.price ?? 0, market.centerBurgId, good.i);
      if (requested > 0 && price > 0) {
        const budget = Math.min(Math.max(0, town.treasury ?? 0), requested * price);
        if (budget > 0) {
          const { cost } = Markets.consumeForMarketInvestment(market.i, good.i, requested, budget);
          if (cost > 0) postBurgCash(town, -cost, "ironware.townPurchase");
        }
      }
      // The farm families' share: the floor's head count over the town's (getMarketBuyerFactor), as the smiths make it.
      const farmPeople = laborPeople(population, rate) * Math.max(0, getMarketBuyerFactor(market) - 1);
      if (country) buyFarmShare(market, good.i, farmPeople, (farmPeople * annual) / 12, spare());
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
