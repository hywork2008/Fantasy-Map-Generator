/**
 * The town and the state buy the iron goods their works wear out, each from its own budget (docs/plan/iron-uses-1300.md §7.5):
 *  - Nails: the market's town buys its building nails from the town treasury, paced by its people.
 *  - Tools: the market's town buys its craftsmen's tools and building ironwork (setting `townToolsKgPerPerson`) the
 *    same way (docs/plan/iron-supply.md §18.3 option K). The farms' tools are bought apart, once a year
 *    (farmToolsDemand.ts); the town floor was set net of them (docs/plan/tools-iron-1300.md §3).
 *  - Horseshoes and Harnesses: the state buys shoes and harness for the grown horses from its farm budget, split across
 *    its markets by their horses, the shoes first (harness: docs/plan/arms-stockpile.md §4.3). The farm budget is the
 *    one the state's agricultural investment spends (`STATE_BUDGET_SHARE_OF_TREASURY` of its treasury a year): the
 *    horses' iron takes a twelfth of it each month, and the yearly investment keeps the year's shoes and harness back before it spends the rest (agTechInvestment.ts, getStateHorseIronwareYearCost).
 * The goods leave the market stock as a sink, and each cost is taken from the budget that buys them, so no money is
 * made or lost.
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { postBurgCash, postStateCash } from "./accounts";
import {
  getAnnualLotsPerTownPerson,
  getGoodDemandCalibration,
  getHarnessAnnualLotsPerHorse
} from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { STATE_BUDGET_SHARE_OF_TREASURY } from "./farmToolsDemand";
import { isGoodEnabled } from "./goods-generator";
import { getGrownHorsesByMarket, HORSESHOE_LOTS_PER_HORSE } from "./horseshoeDemand";
import { getTownPopulationByMarket } from "./ironwareHouseholds";
import { Markets } from "./markets-generator";

/** Iron goods each market's town buys every month from its treasury, in this order (the nails first). */
const TOWN_IRONWARE = ["Nails", "Tools"] as const;

type MarketList = NonNullable<ReturnType<typeof getMarkets>[number]>[];

/** The market's centre town, read by its id, or undefined when it is gone. */
function centreTown(market: MarketList[number]) {
  const town = (getWorldContext().pack.burgs ?? [])[market.centerBurgId];
  return town?.i && !town.removed && town.i === market.centerBurgId ? town : undefined;
}

/** A market's monthly order of a horse good: the lots its grown horses wear out this month, and the price the state pays. */
interface HorseOrder {
  goodId: number;
  requested: number;
  price: number;
}

/** A market's horses and its month's orders of the horse goods, the shoes first. */
interface HorseMarket {
  marketId: number;
  horses: number;
  orders: HorseOrder[];
}

/** The horse goods the state buys for the grown horses, with the lots a horse wears out a year, the shoes first. */
function enabledHorseGoods(): { goodId: number; annualLotsPerHorse: number }[] {
  const goods: { goodId: number; annualLotsPerHorse: number }[] = [];
  const horseshoes = enabledGood("Horseshoes");
  if (horseshoes) goods.push({ goodId: horseshoes.i, annualLotsPerHorse: HORSESHOE_LOTS_PER_HORSE });
  // The grown horses' harness, a set over its lifetime (docs/plan/arms-stockpile.md §4.3).
  const harnesses = enabledGood("Harnesses");
  if (harnesses) goods.push({ goodId: harnesses.i, annualLotsPerHorse: getHarnessAnnualLotsPerHorse() });
  return goods;
}

/**
 * Each state's markets with their grown horses and monthly horse-good orders, by the state of each market's town
 * (docs/plan/iron-uses-1300.md §7.1).
 */
function horseMarketsByState(markets: MarketList): Map<number, HorseMarket[]> {
  const result = new Map<number, HorseMarket[]>();
  const goods = enabledHorseGoods();
  if (!goods.length) return result;
  const heads = getGrownHorsesByMarket();
  for (const market of markets) {
    const horses = heads.get(market.i) ?? 0;
    const state = centreTown(market)?.state;
    if (!state || !(horses > 0)) continue;
    const orders: HorseOrder[] = [];
    for (const { goodId, annualLotsPerHorse } of goods) {
      const requested = (horses * annualLotsPerHorse) / 12;
      // The buyer pays the market's customer price (its margin and tolls), not the mid price.
      const price = Markets.customerBuyPrice(market.goods[goodId]?.price ?? 0, market.centerBurgId, goodId);
      if (requested > 0 && price > 0) orders.push({ goodId, requested, price });
    }
    if (!orders.length) continue;
    const entry = { marketId: market.i, horses, orders };
    const list = result.get(state);
    if (list) list.push(entry);
    else result.set(state, [entry]);
  }
  return result;
}

function enabledGood(name: string) {
  const good = getGoods().find(candidate => candidate.name === name);
  return good && isGoodEnabled(good) ? good : undefined;
}

/**
 * Each state's horseshoes and harness for the coming year at this month's horses and prices. The yearly agricultural
 * investment keeps this back from the state's farm budget, so the horses' iron is bought before the tools and works.
 */
export function getStateHorseIronwareYearCost(): Map<number, number> {
  const cost = new Map<number, number>();
  const markets = getMarkets().filter(Boolean) as MarketList;
  for (const [state, entries] of horseMarketsByState(markets)) {
    const month = entries.reduce(
      (sum, entry) => sum + entry.orders.reduce((total, order) => total + order.requested * order.price, 0),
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
      const requested = (laborPeople(population, rate) * annual) / 12;
      const price = Markets.customerBuyPrice(market.goods[good.i]?.price ?? 0, market.centerBurgId, good.i);
      if (!(requested > 0) || !(price > 0)) continue;
      const budget = Math.min(Math.max(0, town.treasury ?? 0), requested * price);
      if (!(budget > 0)) continue;
      const { cost } = Markets.consumeForMarketInvestment(market.i, good.i, requested, budget);
      if (cost > 0) postBurgCash(town, -cost, "ironware.townPurchase");
    }
  }

  // Horseshoes, then harness: a twelfth of each state's yearly farm budget, split across its markets by their grown
  // horses.
  const states = world.pack.states ?? [];
  for (const [stateId, entries] of horseMarketsByState(markets)) {
    const state = states[stateId];
    if (!state?.i || state.removed) continue;
    const stateHorses = entries.reduce((sum, entry) => sum + entry.horses, 0);
    const monthBudget = (Math.max(0, state.treasury ?? 0) * STATE_BUDGET_SHARE_OF_TREASURY) / 12;
    for (const entry of entries) {
      let budget = monthBudget * (entry.horses / stateHorses);
      for (const order of entry.orders) {
        const spend = Math.min(budget, order.requested * order.price);
        if (!(spend > 0)) break;
        const { cost } = Markets.consumeForMarketInvestment(entry.marketId, order.goodId, order.requested, spend);
        if (!(cost > 0)) continue;
        postStateCash(state, -cost, "ironware.statePurchase");
        budget -= cost;
      }
    }
  }
}
