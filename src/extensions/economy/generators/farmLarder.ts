/**
 * The grain farm families keep before they sell any: what they eat until their fields feed them again, and
 * `farmGrainCarryoverMonths` more (docs/plan/great-famine-mortality.md §4.1). They used to keep a full year's food at all
 * times, so nine months of it were still in the larder at the eve of a normal harvest and hid most of a famine.
 */
import { minmax } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";

/**
 * Grain a cell's families want at the start of calendar month `month` (1-12), that month's meals still to come, for a
 * yearly need of `annualNeed`. Their harvests are taken to give the year's food by `harvestWeights`
 * (getCellHarvestWeights); those still to come this calendar year by `weather`, for a bad crop shows in the field. Where
 * nothing is grown (null) they want a year's food.
 */
export function getFarmLarderTarget(
  harvestWeights: readonly number[] | null,
  annualNeed: number,
  month: number,
  weather = 1
): number {
  if (!(annualNeed > 0)) return 0;
  if (!harvestWeights) return annualNeed;
  const start = (((Math.floor(month) - 1) % 12) + 12) % 12;
  let balance = 0;
  let worst = 0;
  // Two years: a bad crop this summer is felt until the next one.
  for (let ahead = 0; ahead < 24; ahead++) {
    balance -= 1 / 12;
    worst = Math.min(worst, balance);
    const thisYear = start + ahead < 12;
    balance += harvestWeights[(start + ahead) % 12] * (thisYear ? minmax(weather, 0, 1) : 1);
  }
  return annualNeed * (Math.min(1, -worst) + getMarketSettings().farmGrainCarryoverMonths / 12);
}
