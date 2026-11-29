/**
 * The town and the state buy the iron goods their works wear out, each from its own budget (docs/plan/iron-uses-1300.md §7.5):
 *  - Nails: the market's town buys its building nails from the town treasury, paced by its people.
 *  - Horseshoes: the state buys shoes for the grown horses from its farm budget, split across its markets by their
 *    horses. The farm budget is the one the state's agricultural investment spends (`STATE_BUDGET_SHARE_OF_TREASURY`
 *    of its treasury a year): the shoes take a twelfth of it each month, and the yearly investment keeps the year's
 *    shoes back before it spends the rest (agTechInvestment.ts, getStateHorseshoeYearCost).
 * The goods leave the market stock as a sink, and each cost is taken from the budget that buys them, so no money is
 * made or lost.
 */
import { rn } from "../../hostUtils";
import { getMarketCellColumn, getOrCreateFaunaStockTable } from "../context/cellTables";
import { getGoods, getMarkets, getWorldContext } from "../economyContext";
import { getAnnualLotsPerTownPerson, getGoodDemandCalibration } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { STATE_BUDGET_SHARE_OF_TREASURY } from "./farmToolsDemand";
import { isGoodEnabled } from "./goods-generator";
import { getTownPopulationByMarket } from "./ironwareHouseholds";
import { Markets } from "./markets-generator";

/** A horseshoe lot is 100 kg; a grown horse wears 0.8 kg of shoes a year (docs/plan/iron-uses-1300.md §7.1). */
const HORSESHOE_LOTS_PER_HORSE = 0.8 / 100;

/** Grown horses (breeding and old cohorts) by market, from the herd table. */
function horsesByMarket(): Map<number, number> {
  const heads = new Map<number, number>();
  const table = getOrCreateFaunaStockTable();
  if (!table) return heads;
  const column = getMarketCellColumn();
  for (const [key, cohorts] of Object.entries(table)) {
    const split = key.indexOf(":");
    if (key.slice(split + 1) !== "Horses" || !cohorts) continue;
    const marketId = column[Number(key.slice(0, split))];
    const grown = (cohorts.breeding ?? 0) + (cohorts.old ?? 0);
    if (!marketId || !(grown > 0)) continue;
    heads.set(marketId, (heads.get(marketId) ?? 0) + grown);
  }
  return heads;
}

type MarketList = NonNullable<ReturnType<typeof getMarkets>[number]>[];

/** The market's centre town, read by its id, or undefined when it is gone. */
function centreTown(market: MarketList[number]) {
  const town = (getWorldContext().pack.burgs ?? [])[market.centerBurgId];
  return town?.i && !town.removed && town.i === market.centerBurgId ? town : undefined;
}

/** A market's monthly horseshoe order: the lots its grown horses wear out this month, and the price the state pays. */
interface HorseshoeOrder {
  marketId: number;
  horses: number;
  requested: number;
  price: number;
}

/** Each state's monthly horseshoe orders, by the state of each market's town (docs/plan/iron-uses-1300.md §7.1). */
function horseshoeOrdersByState(horseshoesId: number, markets: MarketList): Map<number, HorseshoeOrder[]> {
  const heads = horsesByMarket();
  const orders = new Map<number, HorseshoeOrder[]>();
  for (const market of markets) {
    const horses = heads.get(market.i) ?? 0;
    const state = centreTown(market)?.state;
    if (!state || !(horses > 0)) continue;
    const requested = (horses * HORSESHOE_LOTS_PER_HORSE) / 12;
    // The buyer pays the market's customer price (its margin and tolls), not the mid price.
    const price = Markets.customerBuyPrice(market.goods[horseshoesId]?.price ?? 0, market.centerBurgId, horseshoesId);
    if (!(requested > 0) || !(price > 0)) continue;
    const order = { marketId: market.i, horses, requested, price };
    const list = orders.get(state);
    if (list) list.push(order);
    else orders.set(state, [order]);
  }
  return orders;
}

function enabledHorseshoes() {
  const horseshoes = getGoods().find(good => good.name === "Horseshoes");
  return horseshoes && isGoodEnabled(horseshoes) ? horseshoes : undefined;
}

/**
 * Each state's horseshoes for the coming year at this month's horses and prices. The yearly agricultural
 * investment keeps this back from the state's farm budget, so the shoes are bought before the tools and works.
 */
export function getStateHorseshoeYearCost(): Map<number, number> {
  const cost = new Map<number, number>();
  const horseshoes = enabledHorseshoes();
  if (!horseshoes) return cost;
  const markets = getMarkets().filter(Boolean) as MarketList;
  for (const [state, orders] of horseshoeOrdersByState(horseshoes.i, markets)) {
    cost.set(state, rn(orders.reduce((sum, order) => sum + order.requested * order.price, 0) * 12, 4));
  }
  return cost;
}

export function settleIronwareBuyers(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const nails = getGoods().find(good => good.name === "Nails");
  const nailRow = getGoodDemandCalibration("Nails");
  const markets = getMarkets().filter(Boolean) as MarketList;

  // Nails: each market's town buys its nails from the town treasury, paced by the town's people.
  if (nails && nailRow && isGoodEnabled(nails)) {
    const townPopulation = getTownPopulationByMarket();
    for (const market of markets) {
      const town = centreTown(market);
      if (!town) continue;
      const population = townPopulation.get(market.i) ?? 0;
      const annual = getAnnualLotsPerTownPerson(nailRow, market) ?? 0;
      const requested = (laborPeople(population, rate) * annual) / 12;
      const price = Markets.customerBuyPrice(market.goods[nails.i]?.price ?? 0, market.centerBurgId, nails.i);
      if (!(requested > 0) || !(price > 0)) continue;
      const budget = Math.min(Math.max(0, town.treasury ?? 0), requested * price);
      if (!(budget > 0)) continue;
      const { cost } = Markets.consumeForMarketInvestment(market.i, nails.i, requested, budget);
      if (cost > 0) town.treasury = rn((town.treasury ?? 0) - cost, 2);
    }
  }

  // Horseshoes: a twelfth of each state's yearly farm budget, split across its markets by their grown horses.
  const horseshoes = enabledHorseshoes();
  if (!horseshoes) return;
  const states = world.pack.states ?? [];
  for (const [stateId, orders] of horseshoeOrdersByState(horseshoes.i, markets)) {
    const state = states[stateId];
    if (!state?.i || state.removed) continue;
    const stateHorses = orders.reduce((sum, order) => sum + order.horses, 0);
    const monthBudget = (Math.max(0, state.treasury ?? 0) * STATE_BUDGET_SHARE_OF_TREASURY) / 12;
    for (const order of orders) {
      const budget = Math.min(monthBudget * (order.horses / stateHorses), order.requested * order.price);
      if (!(budget > 0)) continue;
      const { cost } = Markets.consumeForMarketInvestment(order.marketId, horseshoes.i, order.requested, budget);
      if (cost > 0) state.treasury = rn((state.treasury ?? 0) - cost, 2);
    }
  }
}
