/**
 * What the farm families set aside of their month's town budget for the iron they wear out, before footwear, drinks and
 * the rest take it (docs/analytics/farm-ironware-20270101.md): the tools of their land, their nails, and their share of
 * the cauldrons, militia arms and castings. It is one or two hundredths of the budget. Bought after the footwear, which
 * took the whole goods part every month in Europe, the farms had no iron at all and their fields cost more labour
 * each year for want of tools.
 */

import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { laborPeople } from "./craftScale";
import { getCultivatedHectaresByMarket } from "./farmToolsDemand";
import { getFarmToolsMonthlyOrder } from "./farmToolsOrder";
import { isGoodEnabled } from "./goods-generator";
import { getRuralPopulationByMarket, holdRuralTownBudget } from "./householdWealth";
import {
  getHouseholdIronwareMonthlyLots,
  getTownPopulationByMarket,
  HOUSEHOLD_IRONWARE_GOODS
} from "./ironwareHouseholds";
import { getTownIronwareMonthlyLots } from "./ironwareTradeDemand";

/** Opens each market's town budget for the month with its farm families' iron held back. A step of PRODUCTION_CYCLE_STEPS. */
export function holdFarmIronwareBudgets(): void {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const townPopulation = getTownPopulationByMarket();
  const ruralPopulation = getRuralPopulationByMarket(getMarketCellColumn());
  const hectares = getCultivatedHectaresByMarket();
  const goodsByName = new Map(getGoods().map(good => [good.name, good]));
  for (const market of getMarkets()) {
    if (!market?.foodLedger) continue;
    const towns = townPopulation.get(market.i) ?? 0;
    const farms = ruralPopulation.get(market.i) ?? 0;
    const townLabor = laborPeople(towns, rate);
    // No more than is on the shelf: what cannot be bought would be held from the footwear for nothing.
    const bill = (name: string, lots: number): number => {
      const good = goodsByName.get(name);
      const row = good && isGoodEnabled(good) ? market.goods[good.i] : undefined;
      return row ? Math.min(Math.max(0, lots), Math.max(0, row.stock)) * Math.max(0, row.price) : 0;
    };
    let held = bill("Tools", getFarmToolsMonthlyOrder(market, hectares.get(market.i) ?? 0).requested);
    held += bill("Nails", getTownIronwareMonthlyLots("Nails", market, townLabor).farm);
    const farmShare = farms > 0 ? farms / (farms + towns) : 0;
    for (const name of HOUSEHOLD_IRONWARE_GOODS)
      held += bill(name, getHouseholdIronwareMonthlyLots(name, market, townLabor) * farmShare);
    holdRuralTownBudget(market, held);
  }
}
