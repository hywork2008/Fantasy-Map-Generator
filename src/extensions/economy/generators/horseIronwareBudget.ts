/**
 * What each state's farm budget buys of its grown horses' shoes and harness this month (docs/plan/arms-stockpile.md
 * §9.1 option Q). The budget (`STATE_BUDGET_SHARE_OF_TREASURY` of the treasury a year, a twelfth a month) is split
 * across the state's markets by their grown horses, and each market's share buys the shoes first, then the harness,
 * at the market's customer price. The smiths' floor of both goods (craftDemandCalibration.ts), the state's purchase
 * (ironwareBuyers.ts) and their ingot in the price demand all follow these lots, so what is made is what is bought:
 * the floor of every horse's need made harness the budget could not pay for, and its ingot no shoes.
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
import { STATE_BUDGET_SHARE_OF_TREASURY } from "./farmToolsDemand";
import { isGoodEnabled } from "./goods-generator";
import { getGrownHorsesByMarket, HORSESHOE_LOTS_PER_HORSE } from "./horseshoeDemand";
import { getIronToolsDemandShareForState } from "./ironToolsDemand";
import { customerBuyPrice } from "./marketPricing";

/** A market's month of one horse good: what its horses wear out, what the budget buys, and the price paid. */
export interface HorseGoodOrder {
  goodId: number;
  /** Lots the market's grown horses wear out this month. */
  needed: number;
  /** Lots the market's share of the state's farm budget buys, the shoes first. */
  affordable: number;
  price: number;
}

/** A market of a state with its grown horses and its month's horse-good orders, the shoes first. */
export interface HorseMarket {
  marketId: number;
  stateId: number;
  horses: number;
  orders: HorseGoodOrder[];
}

/** The horse goods the state buys for the grown horses, with the lots a horse wears out a year, the shoes first. */
function enabledHorseGoods(): { name: "Horseshoes" | "Harnesses"; goodId: number; annualLotsPerHorse: number }[] {
  const goods: { name: "Horseshoes" | "Harnesses"; goodId: number; annualLotsPerHorse: number }[] = [];
  const find = (name: string) => {
    const good = getGoods().find(candidate => candidate.name === name);
    return good && isGoodEnabled(good) ? good : undefined;
  };
  const horseshoes = find("Horseshoes");
  if (horseshoes)
    goods.push({ name: "Horseshoes", goodId: horseshoes.i, annualLotsPerHorse: HORSESHOE_LOTS_PER_HORSE });
  const harnesses = find("Harnesses");
  if (harnesses)
    goods.push({ name: "Harnesses", goodId: harnesses.i, annualLotsPerHorse: getHarnessAnnualLotsPerHorse() });
  return goods;
}

/** Every state's markets with their grown horses and month's horse-good orders, by the state of each market's town. */
export function getHorseMarketsByState(): Map<number, HorseMarket[]> {
  const result = new Map<number, HorseMarket[]>();
  const goods = enabledHorseGoods();
  if (!goods.length) return result;
  const world = getWorldContext();
  const burgs = world.pack.burgs ?? [];
  const states = world.pack.states ?? [];
  const heads = getGrownHorsesByMarket();
  for (const market of getMarkets()) {
    if (!market) continue;
    const horses = heads.get(market.i) ?? 0;
    const town = burgs[market.centerBurgId];
    const stateId = town?.i && !town.removed ? (town.state ?? 0) : 0;
    if (!stateId || !(horses > 0)) continue;
    const orders: HorseGoodOrder[] = [];
    // A state without iron tools shoes and harnesses its horses by its stage (ironToolsDemand.ts, §5 J-1 option D1).
    const ironShare = getIronToolsDemandShareForState(stateId);
    for (const { goodId, annualLotsPerHorse } of goods) {
      const needed = (horses * annualLotsPerHorse * ironShare) / 12;
      // The buyer pays the market's customer price (its margin and tolls), not the mid price.
      const price = customerBuyPrice(market.goods[goodId]?.price ?? 0, market.centerBurgId, goodId);
      if (needed > 0 && price > 0) orders.push({ goodId, needed, affordable: 0, price });
    }
    if (!orders.length) continue;
    const entry = { marketId: market.i, stateId, horses, orders };
    const list = result.get(stateId);
    if (list) list.push(entry);
    else result.set(stateId, [entry]);
  }
  for (const [stateId, entries] of result) {
    const state = states[stateId];
    const monthBudget =
      state?.i && !state.removed ? (Math.max(0, state.treasury ?? 0) * STATE_BUDGET_SHARE_OF_TREASURY) / 12 : 0;
    const stateHorses = entries.reduce((sum, entry) => sum + entry.horses, 0);
    for (const entry of entries) {
      let budget = monthBudget * (entry.horses / stateHorses);
      for (const order of entry.orders) {
        order.affordable = Math.min(order.needed, Math.max(0, budget) / order.price);
        budget -= order.affordable * order.price;
      }
    }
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

/** Lots of a horse good the state's farm budget buys this month in the market (0 when it buys none). */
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
