/**
 * The share of a market's local carriers free to hire in a month (docs/plan/
 * port-freight-queue-and-warehouses.md §3.3, §10.27). Peasants carted for hire between field work:
 * Shinano's chūma were a by-employment of the farm's slack months (農間), and at harvest their
 * beasts and hands went to the fields. The month the market's countryside reaps most leaves half
 * the teams free, other months in proportion to their harvest. Threshing in the barn is left out:
 * it kept the household indoors in winter, the carting season.
 */

import { getEconomySlice, registerContextFallbackReset } from "@/extensions/economy/context/economyApi";
import { getMarketCellColumn, getSimulationYear, getWorldContext } from "@/extensions/economy/economyContext";
import { isLongDistanceTradeEnabled } from "./merchantTradeCapital";
import { getCellHarvestWeights } from "./production-utils";

/** Share of the local carriers free in the month of the main harvest. */
export const HARVEST_HIRE_FACTOR = 0.5;

/** Market id → harvest month weights, or null where nobody farms. */
interface HarvestCarrierProfiles {
  year: number;
  byMarket: Record<number, number[] | null>;
}

let fallbackProfiles: HarvestCarrierProfiles | undefined;
registerContextFallbackReset(() => {
  fallbackProfiles = undefined;
});

/**
 * The year's profiles, worked out for each market at the people of its first use in the year. Saved on the Economy
 * slice, so a world reloaded within the year keeps them (docs/analytics/reload-reproducibility-20261223.md).
 */
function getYearProfiles(year: number): HarvestCarrierProfiles["byMarket"] {
  const slice = getEconomySlice();
  const saved = slice ? (slice.harvestCarrierProfiles as HarvestCarrierProfiles | undefined) : fallbackProfiles;
  if (saved?.year === year) return saved.byMarket;
  const created: HarvestCarrierProfiles = { year, byMarket: {} };
  if (slice) slice.harvestCarrierProfiles = created;
  else fallbackProfiles = created;
  return created.byMarket;
}

/** Harvest month weights of the market's countryside, weighted by its rural people. */
function marketHarvest(marketId: number): number[] | null {
  const world = getWorldContext();
  const profiles = getYearProfiles(getSimulationYear());
  const known = profiles[marketId];
  if (known !== undefined) return known;
  const cells = world.pack.cells;
  const column = getMarketCellColumn();
  const weights = new Array<number>(12).fill(0);
  let people = 0;
  for (const cellId of cells?.i ?? []) {
    if (column[cellId] !== marketId || cells.h[cellId] < 20 || !(cells.pop[cellId] > 0)) continue;
    const cell = getCellHarvestWeights(cellId);
    if (!cell) continue;
    for (let month = 0; month < 12; month++) weights[month] += cells.pop[cellId] * cell[month];
    people += cells.pop[cellId];
  }
  const profile = people > 0 ? weights.map(weight => weight / people) : null;
  profiles[marketId] = profile;
  return profile;
}

/** Share of the market's hireable carts and teams free from the harvest in `month` (1–12). */
export function getLocalCarrierSeasonFactor(marketId: number, month: number): number {
  if (!isLongDistanceTradeEnabled()) return 1;
  const harvest = marketHarvest(marketId);
  const peak = harvest ? Math.max(...harvest) : 0;
  if (!harvest || !(peak > 0)) return 1;
  return 1 - (1 - HARVEST_HIRE_FACTOR) * ((harvest[month - 1] ?? 0) / peak);
}
