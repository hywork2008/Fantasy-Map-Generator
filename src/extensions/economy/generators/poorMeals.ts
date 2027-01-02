/**
 * How the poor of town and countryside eat less in a dearth (docs/plan/great-famine-mortality.md §4.2,
 * docs/plan/famine-mortality-japan.md §4): they buy part of their staple out of a wage that does not rise with its
 * price, and are the first to go without.
 */
import { getMarketSettings } from "@/simulation/marketSettings";

/**
 * Share of their whole need the poor go without at `dearness` times the usual price, when they buy `boughtShare` of it:
 * past `landPoorBearablePrice` their wage buys less in proportion.
 */
export function getPoorUnbought(dearness: number, boughtShare: number): number {
  const { landPoorBearablePrice } = getMarketSettings();
  return dearness > landPoorBearablePrice ? boughtShare * (1 - landPoorBearablePrice / dearness) : 0;
}

/** What the better-off and the poor (`poorShare` of the people) ate: the better-off come first, alms go to the poor. */
export function splitMeals(
  need: number,
  eaten: number,
  alms: number,
  poorShare: number
): { betterOff: number; poor: number } {
  const poorNeed = need * poorShare;
  const first = Math.min(need - poorNeed, eaten);
  const poor = Math.min(poorNeed, eaten - first + alms);
  return { betterOff: Math.min(need - poorNeed, eaten + alms - poor), poor };
}
