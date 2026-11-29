/**
 * The town and the state buy the iron goods their works wear out, each from its own budget (docs/plan/iron-uses-1300.md §7.5):
 *  - Nails: the market's town buys its building nails from the town treasury, paced by its people.
 *  - Horseshoes: the state buys shoes for the grown horses from its farm budget (a share of its treasury, as the
 *    agricultural tools investment does), split across its markets by their horses.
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

export function settleIronwareBuyers(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const burgs = world.pack.burgs ?? [];
  const goods = getGoods();
  const nails = goods.find(good => good.name === "Nails");
  const horseshoes = goods.find(good => good.name === "Horseshoes");
  const nailRow = getGoodDemandCalibration("Nails");
  const markets = getMarkets().filter(Boolean);
  const townOf = (market: (typeof markets)[number]) => {
    const town = burgs[market.centerBurgId];
    return town?.i && !town.removed && town.i === market.centerBurgId ? town : undefined;
  };

  // Nails: each market's town buys its nails from the town treasury, paced by the town's people.
  if (nails && nailRow && isGoodEnabled(nails)) {
    const townPopulation = getTownPopulationByMarket();
    for (const market of markets) {
      const town = townOf(market);
      if (!town) continue;
      const population = townPopulation.get(market.i) ?? 0;
      const annual = getAnnualLotsPerTownPerson(nailRow, market) ?? 0;
      const requested = (laborPeople(population, rate) * annual) / 12;
      const price = market.goods[nails.i]?.price ?? 0;
      if (!(requested > 0) || !(price > 0)) continue;
      const budget = Math.min(Math.max(0, town.treasury ?? 0), requested * price);
      if (!(budget > 0)) continue;
      const { cost } = Markets.consumeForMarketInvestment(market.i, nails.i, requested, budget);
      if (cost > 0) town.treasury = rn((town.treasury ?? 0) - cost, 2);
    }
  }

  // Horseshoes: each state's farm budget, split across its markets by their grown horses.
  if (horseshoes && isGoodEnabled(horseshoes)) {
    const heads = horsesByMarket();
    // The markets with grown horses, by the state of their town, from one walk over the markets.
    const marketsByState = new Map<number, typeof markets>();
    for (const market of markets) {
      const state = townOf(market)?.state;
      if (!state || !((heads.get(market.i) ?? 0) > 0)) continue;
      const list = marketsByState.get(state);
      if (list) list.push(market);
      else marketsByState.set(state, [market]);
    }
    const states = world.pack.states ?? [];
    for (const state of states) {
      if (!state?.i || state.removed) continue;
      const stateMarkets = marketsByState.get(state.i);
      if (!stateMarkets) continue;
      const stateHorses = stateMarkets.reduce((sum, market) => sum + (heads.get(market.i) ?? 0), 0);
      if (!(stateHorses > 0)) continue;
      const farmBudget = Math.max(0, state.treasury ?? 0) * STATE_BUDGET_SHARE_OF_TREASURY;
      for (const market of stateMarkets) {
        const requested = ((heads.get(market.i) ?? 0) * HORSESHOE_LOTS_PER_HORSE) / 12;
        const price = market.goods[horseshoes.i]?.price ?? 0;
        if (!(requested > 0) || !(price > 0)) continue;
        const marketBudget = Math.min(farmBudget * ((heads.get(market.i) ?? 0) / stateHorses), requested * price);
        if (!(marketBudget > 0)) continue;
        const { cost } = Markets.consumeForMarketInvestment(market.i, horseshoes.i, requested, marketBudget);
        if (cost > 0) state.treasury = rn((state.treasury ?? 0) - cost, 2);
      }
    }
  }
}
