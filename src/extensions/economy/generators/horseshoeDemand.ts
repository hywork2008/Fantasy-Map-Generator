/**
 * The horseshoes a market's grown horses wear out (docs/plan/iron-uses-1300.md §7.1). The state buys what its farm
 * budget pays for, and the smiths' per-head floor makes that (horseIronwareBudget.ts, docs/plan/arms-stockpile.md §9.1).
 */
import { PER_PERSON_NEEDS } from "@/data/perPersonNeeds";
import { getMarketCellColumn, getOrCreateFaunaStockTable } from "@/extensions/economy/context/cellTables";

/** A horseshoe lot is 100 kg; a grown horse wears 0.8 kg of shoes a year (docs/plan/iron-uses-1300.md §7.1). */
export const HORSESHOE_LOTS_PER_HORSE = PER_PERSON_NEEDS.horseshoes.amount / 100;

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
