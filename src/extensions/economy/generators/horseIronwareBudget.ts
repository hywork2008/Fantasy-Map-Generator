/**
 * What the owners of each market's working horses buy of their shoes and harness this month (docs/plan/arms-stockpile.md
 * §9.10, decisions H1 and H2): the farm families for the farms' teams, out of their wealth as a cost of the farm, and the
 * town for its mill horses, out of its treasury;
 * each buys the shoes first, then the harness, at the market's customer price. Pastoral herds are neither shod nor
 * harnessed. The smiths' floor of both goods (craftDemandCalibration.ts), the purchase (ironwareBuyers.ts) and their
 * ingot in the price demand all follow these lots, so what is made is what is bought. Until 2026-12-20 the state bought
 * every grown horse's shoes and harness from its farm budget, which paid for a third to a half of the shoes
 * (§9.1 option Q, §9.10). The farms do not pay out of their month's town budget, as they buy their cauldrons: the
 * countryside goods spend that budget to its end before the ironware is bought (solveRuralBudgetScale), and the farms
 * bought a tenth of the shoes their floor had the smiths make (docs/analytics/horse-owners-20261220.md).
 */
import {
  getGoods,
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getHarnessAnnualLotsPerHorse } from "./armsStockpile";
import { setHorseGoodFloorProvider } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { isGoodEnabled } from "./goods-generator";
import { getHorseshoeLotsPerHorse, getWorkingHorsesByMarket } from "./horseshoeDemand";
import { getIronToolsDemandShareForState } from "./ironToolsShare";
import { customerBuyPrice } from "./marketPricing";
import { getRuralHouseholdWealth } from "./ruralHouseholdWealth";

/** A market's month of one horse good: what its working horses wear out, what their owners buy, and the price paid. */
export interface HorseGoodOrder {
  goodId: number;
  /** Lots the market's working horses wear out this month: the farms' teams and the town's mill horses. */
  needed: number;
  farmNeeded: number;
  millNeeded: number;
  /** Lots the owners buy: the farm families' and the town's, the shoes first. */
  affordable: number;
  farmAffordable: number;
  millAffordable: number;
  price: number;
}

/** A market of a state with its grown working horses and its month's horse-good orders, the shoes first. */
export interface HorseMarket {
  marketId: number;
  stateId: number;
  /** Grown working horses: the farms' teams and the town's mill horses. */
  horses: number;
  orders: HorseGoodOrder[];
}

/** The horse goods the owners buy for the working horses, with the lots a horse wears out a year, the shoes first. */
function enabledHorseGoods(): { name: "Horseshoes" | "Harnesses"; goodId: number; annualLotsPerHorse: number }[] {
  const goods: { name: "Horseshoes" | "Harnesses"; goodId: number; annualLotsPerHorse: number }[] = [];
  const find = (name: string) => {
    const good = getGoods().find(candidate => candidate.name === name);
    return good && isGoodEnabled(good) ? good : undefined;
  };
  const horseshoes = find("Horseshoes");
  if (horseshoes)
    goods.push({ name: "Horseshoes", goodId: horseshoes.i, annualLotsPerHorse: getHorseshoeLotsPerHorse() });
  const harnesses = find("Harnesses");
  if (harnesses)
    goods.push({ name: "Harnesses", goodId: harnesses.i, annualLotsPerHorse: getHarnessAnnualLotsPerHorse() });
  return goods;
}

/** Every state's markets with their working horses and month's horse-good orders, by the state of each market's town. */
export function getHorseMarketsByState(): Map<number, HorseMarket[]> {
  const result = new Map<number, HorseMarket[]>();
  const goods = enabledHorseGoods();
  if (!goods.length) return result;
  const world = getWorldContext();
  const burgs = world.pack.burgs ?? [];
  const heads = getWorkingHorsesByMarket();
  for (const market of getMarkets()) {
    if (!market) continue;
    const working = heads.get(market.i);
    const town = burgs[market.centerBurgId];
    const stateId = town?.i && !town.removed ? (town.state ?? 0) : 0;
    if (!stateId || !working || !(working.farm + working.mill > 0)) continue;
    // A state without iron tools shoes and harnesses its horses by its stage (ironToolsDemand.ts, §5 J-1 option D1).
    const ironShare = getIronToolsDemandShareForState(stateId);
    let farmBudget = Math.max(0, getRuralHouseholdWealth(market));
    let millBudget = Math.max(0, town?.treasury ?? 0);
    const orders: HorseGoodOrder[] = [];
    for (const { goodId, annualLotsPerHorse } of goods) {
      const farmNeeded = (working.farm * annualLotsPerHorse * ironShare) / 12;
      const millNeeded = (working.mill * annualLotsPerHorse * ironShare) / 12;
      // The buyer pays the market's customer price (its margin and tolls), not the mid price.
      const price = customerBuyPrice(market.goods[goodId]?.price ?? 0, market.centerBurgId, goodId);
      if (!(farmNeeded + millNeeded > 0) || !(price > 0)) continue;
      const farmAffordable = Math.min(farmNeeded, farmBudget / price);
      farmBudget -= farmAffordable * price;
      const millAffordable = Math.min(millNeeded, millBudget / price);
      millBudget -= millAffordable * price;
      orders.push({
        goodId,
        needed: farmNeeded + millNeeded,
        farmNeeded,
        millNeeded,
        affordable: farmAffordable + millAffordable,
        farmAffordable,
        millAffordable,
        price
      });
    }
    if (!orders.length) continue;
    const entry = { marketId: market.i, stateId, horses: working.farm + working.mill, orders };
    const list = result.get(stateId);
    if (list) list.push(entry);
    else result.set(stateId, [entry]);
  }
  return result;
}

/** This month's affordable lots by market and good, and the markets' town people, kept for the month. */
let cache: { key: string; lots: Map<number, Map<number, number>>; townPeople: Map<number, number> } | undefined;

/** Drops the month's figures: keyed only by the date and the market count, which another world can share. */
export function clearHorseIronwareBudget(): void {
  cache = undefined;
}

function monthFigures(): NonNullable<typeof cache> {
  const key = `${getSimulationYear()}:${getSimulationMonth()}:${getMarkets().length}:${getGoods().length}`;
  if (cache?.key === key) return cache;
  const lots = new Map<number, Map<number, number>>();
  for (const entries of getHorseMarketsByState().values()) {
    for (const entry of entries) {
      lots.set(entry.marketId, new Map(entry.orders.map(order => [order.goodId, order.affordable])));
    }
  }
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const townPeople = new Map<number, number>();
  for (const burg of world.pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    townPeople.set(
      burg.market,
      (townPeople.get(burg.market) ?? 0) + laborPeople(Math.max(0, burg.population ?? 0), rate)
    );
  }
  cache = { key, lots, townPeople };
  return cache;
}

/** Lots of a horse good the owners of the market's working horses buy this month (0 when they buy none). */
export function getAffordableHorseGoodLots(marketId: number, goodId: number): number {
  return monthFigures().lots.get(marketId)?.get(goodId) ?? 0;
}

/**
 * The lots a year of a horse good that a town person of the market stands for: what the budget buys this month, a
 * year of it, over the market's town people. The towns' per-head floor (people × this) then makes what is bought.
 */
export function getAffordableHorseGoodAnnualLotsPerTownPerson(
  marketId: number,
  goodName: "Horseshoes" | "Harnesses"
): number {
  const good = getGoods().find(candidate => candidate.name === goodName);
  if (!good) return 0;
  const figures = monthFigures();
  const people = figures.townPeople.get(marketId) ?? 0;
  return people > 0 ? ((figures.lots.get(marketId)?.get(good.i) ?? 0) * 12) / people : 0;
}

setHorseGoodFloorProvider(getAffordableHorseGoodAnnualLotsPerTownPerson);
