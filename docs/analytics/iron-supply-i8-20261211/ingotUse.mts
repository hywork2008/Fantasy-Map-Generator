// Where Iron Ingot goes: every recorded flow of Iron Ingot by direction and category, the recipe
// draws by the good made, the flows of the goods made from it, and their price over value and stock,
// averaged over the recorded months.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> [months=9] [skipMonths=6]
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "9", skip = "6"] = process.argv.slice(2);
const months = Number(length);
const skipMonths = Number(skip);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const WATCH = ["Iron Ingot", "Tools", "Horseshoes", "Nails", "Arms", "Harnesses", "Arrows", "Cauldrons"];
const goodName = (id: number | undefined) => (id === undefined ? "-" : (getGoods().find(g => g.i === id)?.name ?? `#${id}`));
const ingotId = () => getGoods().find(g => g.name === "Iron Ingot")!.i;
const flows: Record<string, number> = {};
const productFlows: Record<string, Record<string, number>> = {};
const recipeByOutput: Record<string, number> = {};
let recording = false;
setGoodFlowObserver(flow => {
  if (!recording) return;
  const name = goodName(flow.goodId);
  if (name !== "Iron Ingot" && WATCH.includes(name)) {
    const key = `${flow.direction}|${flow.category}`;
    const row = (productFlows[name] ??= {});
    row[key] = (row[key] ?? 0) + flow.units;
    return;
  }
  if (flow.goodId !== ingotId()) return;
  const key = `${flow.direction}|${flow.category}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
  if (flow.category === "recipeInput") {
    const out = goodName((flow as any).relatedGoodId);
    recipeByOutput[out] = (recipeByOutput[out] ?? 0) + flow.units;
  }
});

const prices: Record<string, number[]> = {};
const stocks: Record<string, number[]> = {};
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  recording = month > skipMonths;
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  console.error(`[ingot-use] month ${month}`);
  if (!recording) continue;
  for (const name of WATCH) {
    const good = getGoods().find(g => g.name === name);
    if (!good) continue;
    const ratios = getMarkets().map(m => (m.goods[good.i]?.price ?? 0) / good.value);
    (prices[name] ??= []).push(ratios.reduce((a, b) => a + b, 0) / ratios.length);
    (stocks[name] ??= []).push(getMarkets().reduce((sum, m) => sum + (m.goods[good.i]?.stock ?? 0), 0));
  }
}
setGoodFlowObserver(null);
const recorded = months - skipMonths;
const perMonth = (o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round((v / recorded) * 10) / 10]).sort((a, b) => (b[1] as number) - (a[1] as number)));
writeFileSync(
  output,
  JSON.stringify(
    {
      file: input,
      recordedMonths: recorded,
      ingotFlowsPerMonth: perMonth(flows),
      recipeInputByOutputPerMonth: perMonth(recipeByOutput),
      productFlowsPerMonth: Object.fromEntries(Object.entries(productFlows).map(([k, v]) => [k, perMonth(v)])),
      meanMarketStock: Object.fromEntries(
        Object.entries(stocks).map(([k, v]) => [k, Math.round(v.reduce((a, b) => a + b, 0) / v.length)])
      ),
      meanPriceOverValue: Object.fromEntries(
        Object.entries(prices).map(([k, v]) => [k, Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100])
      )
    },
    null,
    1
  )
);
