/**
 * Values at materials plus labour at the 1300 wage, the cost at 0.85 of the value (docs/plan/labor-per-good.md
 * §10.19), for the goods whose value was set that way (wool-chain-prices-1300.md §3, wage-multiple-1300.md §4).
 * In order, so a cloth's new value prices the clothes cut from it. The cheapest recipe's materials at value;
 * labour at the multiple-5 wage (wage-chain-20261117/cost.mts). No simulation.
 *   npx tsx docs/analytics/cost-values-20261218/costValues.mts
 */
import { laborPointsForLots } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { GOODS_DATA } from "../../../src/extensions/economy/generators/goods-generator";

const COST_SHARE = 0.85;
const WAGE_PER_POINT_MONTH = (5 * 0.43 * 1000 * 0.8) / 12;
const ORDER = [
  "Wool Cloth",
  "Undyed Wool Cloth",
  "Fine Wool Cloth",
  "Scarlet Cloth",
  "Wool Garments",
  "Undyed Wool Garments",
  "Garments",
  "Linen Garments",
  "Wool Blankets",
  "Fine Wool Garments"
];
const goods = new Map((GOODS_DATA as { name: string; value: number; recipes?: Record<string, number>[] }[]).map(g => [g.name, { ...g }]));
const rows: string[] = ["good\told value\tmaterials\tlabour\tcost/old\tnew value"];
for (const name of ORDER) {
  const g = goods.get(name)!;
  const materials = Math.min(
    ...(g.recipes ?? []).map(r => Object.entries(r).reduce((s, [k, q]) => s + q * (goods.get(k)?.value ?? Number.NaN), 0)).filter(Number.isFinite)
  );
  const labour = laborPointsForLots(name, 1, 1000) * WAGE_PER_POINT_MONTH;
  const value = Math.round(((materials + labour) / COST_SHARE) * (g.value < 30 ? 10 : 1)) / (g.value < 30 ? 10 : 1);
  rows.push([name, g.value, materials.toFixed(1), labour.toFixed(1), ((materials + labour) / g.value).toFixed(2), value].join("\t"));
  g.value = value;
}
console.log(rows.join("\n"));
