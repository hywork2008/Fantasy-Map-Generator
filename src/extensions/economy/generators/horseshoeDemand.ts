/**
 * The horseshoes a market's grown horses wear out (docs/plan/iron-uses-1300.md §7.1). The state buys them
 * (ironwareBuyers.ts), and the smiths' per-head floor makes them (craftDemandCalibration.ts): both count the
 * same horses, so what is made follows what is worn out.
 */
import { getMarketCellColumn, getOrCreateFaunaStockTable } from "@/extensions/economy/context/cellTables";
import {
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { laborPeople } from "./craftScale";

/** A horseshoe lot is 100 kg; a grown horse wears 0.8 kg of shoes a year (docs/plan/iron-uses-1300.md §7.1). */
export const HORSESHOE_LOTS_PER_HORSE = 0.8 / 100;

/** Grown horses (breeding and old cohorts) by market, from the herd table. */
export function getGrownHorsesByMarket(): Map<number, number> {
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

/** This month's grown horses per town person by market, kept for the month (the herds change by the season). */
let cache: { table: object | null; key: string; perTownPerson: Map<number, number> } | undefined;

/**
 * The market's grown horses over its town people (laborPeople), so a per-head floor of the towns (people × horses a
 * person × lots a horse) makes what the market's horses wear out. 0 for a market with no town people or no horses.
 */
export function getGrownHorsesPerTownPerson(marketId: number): number {
  const table = getOrCreateFaunaStockTable();
  const key = `${getSimulationYear()}:${getSimulationMonth()}:${getMarkets().length}`;
  if (!cache || cache.table !== table || cache.key !== key) {
    const world = getWorldContext();
    const rate = Math.max(1, world.populationRate ?? 1000);
    const townPoints = new Map<number, number>();
    for (const burg of world.pack.burgs ?? []) {
      if (!burg?.i || burg.removed || !burg.market) continue;
      townPoints.set(burg.market, (townPoints.get(burg.market) ?? 0) + Math.max(0, burg.population ?? 0));
    }
    const perTownPerson = new Map<number, number>();
    for (const [id, horses] of getGrownHorsesByMarket()) {
      const people = laborPeople(townPoints.get(id) ?? 0, rate);
      if (people > 0) perTownPerson.set(id, horses / people);
    }
    cache = { table, key, perTownPerson };
  }
  return cache.perTownPerson.get(marketId) ?? 0;
}

/**
 * The horseshoe lots a year that a town person of the market stands for: the market's grown horses' shoes
 * over its town people, so the towns' per-head floor (people × this) makes the shoes the market's horses
 * wear out. 0 for a market with no town people or no horses.
 */
export function getHorseshoeAnnualLotsPerTownPerson(marketId: number): number {
  return getGrownHorsesPerTownPerson(marketId) * HORSESHOE_LOTS_PER_HORSE;
}
