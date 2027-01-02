/**
 * The ore and ingots a market ships out in a month, for its price: the mean of up to a year. A house books months of a
 * neighbour's need in one cargo, and counted whole in the month after it, 120 lots on a use of 3 more than doubled the
 * price of a market whose furnaces never stopped (docs/analytics/price-jumps-20270102.md §3).
 */
import { rn } from "@/extensions/hostUtils";
import type { Market } from "./marketTypes";

/** Months the mean looks back over: as many as it has seen until then. */
export const MINERAL_EXPORT_MEAN_MONTHS = 12;

/** Closes the month's exports into the means and returns them, by good id. */
export function closeMineralExports(
  market: Pick<Market, "mineralExports" | "mineralExportMeans">
): Record<number, number> {
  const month = market.mineralExports ?? {};
  const means = market.mineralExportMeans ?? {};
  market.mineralExports = {};
  const result: Record<number, number> = {};
  for (const id of new Set([...Object.keys(month), ...Object.keys(means)].map(Number))) {
    const [mean, seen] = means[id] ?? [0, 0];
    const months = Math.min(MINERAL_EXPORT_MEAN_MONTHS, seen + 1);
    means[id] = [rn(mean + ((month[id] ?? 0) - mean) / months, 4), months];
    result[id] = means[id][0];
  }
  market.mineralExportMeans = means;
  return result;
}
