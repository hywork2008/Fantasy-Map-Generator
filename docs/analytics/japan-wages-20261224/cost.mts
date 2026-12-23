/**
 * Wage cost against value on `japanSengoku` maps (docs/plan/wages-rice-price-japan.md): for each good with a
 * calibrated labour content, the cheapest recipe's materials at catalogue value plus labour at the town wage
 * (multiple x 0.43 wain a year, staple at 1), as a share of the good's value. No simulation.
 *
 *   npx tsx docs/analytics/japan-wages-20261224/cost.mts > cost.tsv
 */
import { getGoodDemandCalibrations, laborPointsForLots, UNCALIBRATED_LABOR_POINTS_PER_LOT } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { getCatalogueRows } from "../../../src/extensions/economy/generators/goods-generator";

const MULTIPLES = [5, 7];
const goods = new Map(getCatalogueRows("japanSengoku").map(good => [good.name, good]));
const names = new Set<string>([...getGoodDemandCalibrations("japanSengoku").map(row => row.goodName), ...Object.keys(UNCALIBRATED_LABOR_POINTS_PER_LOT)]);
const rows: (string | number)[][] = [];
for (const name of names) {
  const good = goods.get(name);
  if (!good || !(good.value > 0)) continue;
  const recipes = (good.recipes ?? []) as Record<string, number>[];
  const materials = recipes.length ? Math.min(...recipes.map(recipe => Object.entries(recipe).reduce((sum, [key, units]) => sum + units * (goods.get(key)?.value ?? 0), 0))) : 0;
  const labour = laborPointsForLots(name, 1, 1000);
  const share = (multiple: number) => (materials + (labour * multiple * 0.43 * 1000) / 12) / good.value;
  rows.push([name, good.value, (materials / good.value).toFixed(3), ...MULTIPLES.map(multiple => share(multiple).toFixed(3))]);
}
rows.sort((a, b) => Number(b[4]) - Number(a[4]));
console.log(["good", "value", "materials/value", ...MULTIPLES.map(multiple => `cost/value@${multiple}`)].join("\t"));
for (const row of rows) console.log(row.join("\t"));
