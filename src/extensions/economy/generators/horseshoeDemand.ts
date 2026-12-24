/**
 * The horseshoes a market's grown working horses wear out (docs/plan/iron-uses-1300.md §7.1). Their owners buy what
 * their purses pay for, and the smiths' per-head floor makes that (horseIronwareBudget.ts, docs/plan/arms-stockpile.md
 * §9.10).
 */

import { getMarketCellColumn, getOrCreateFaunaStockTable } from "@/extensions/economy/context/cellTables";
import { getWorldContext } from "@/extensions/economy/economyContext";
import { byRegionalNeeds } from "@/simulation/regionalNeeds";
import { getWorkingHorseTargetsAtCell } from "./husbandry";

/** A horseshoe lot is 100 kg; a grown horse wears 0.8 kg of shoes a year (docs/plan/iron-uses-1300.md §7.1). */
export const getHorseshoeLotsPerHorse = byRegionalNeeds(needs => needs.horseshoes.amount / 100);

/** A market's grown working horses: the farms' teams, whose owners are its farm families, and its town's mill horses. */
export interface WorkingHorses {
  farm: number;
  mill: number;
}

/**
 * Grown horses (breeding and old cohorts) at work, by market (docs/plan/arms-stockpile.md §9.10, decision H1). Each
 * cell's grown horses are split as its horse target is (getWorkingHorseTargetsAtCell): the farms' teams, the town's
 * mill teams and the pastoral herd, which is neither shod nor harnessed. The herd table keeps no purpose, so a cell
 * short of its target is short of all three alike.
 */
export function getWorkingHorsesByMarket(): Map<number, WorkingHorses> {
  const heads = new Map<number, WorkingHorses>();
  const table = getOrCreateFaunaStockTable();
  if (!table) return heads;
  const world = getWorldContext();
  const column = getMarketCellColumn();
  for (const [key, cohorts] of Object.entries(table)) {
    const split = key.indexOf(":");
    if (key.slice(split + 1) !== "Horses" || !cohorts) continue;
    const cellId = Number(key.slice(0, split));
    const marketId = column[cellId];
    const grown = Math.max(0, cohorts.breeding ?? 0) + Math.max(0, cohorts.old ?? 0);
    if (!marketId || !(grown > 0)) continue;
    const teams = getWorkingHorseTargetsAtCell(world, cellId);
    if (!(teams.total > 0)) continue;
    const mill = grown * Math.min(1, Math.max(0, teams.mill) / teams.total);
    const farm = grown * Math.min(1 - mill / grown, Math.max(0, teams.farm) / teams.total);
    if (!(mill + farm > 0)) continue;
    const entry = heads.get(marketId) ?? { farm: 0, mill: 0 };
    entry.farm += farm;
    entry.mill += mill;
    heads.set(marketId, entry);
  }
  return heads;
}
