// Iron Ingot flow at markets: stock, demand records, flows by category, and the exporter flow budget.
// Usage: tsx diagIronFlow.mts <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const R = "/Users/h-yamaguchi/Projects/fmg-2/";
const { getGoods, getMarkets } = await import(R + "src/extensions/economy/context/trade");
const { setTradeStageObserver } = await import(R + "src/extensions/economy/generators/tradeStageObserver");
const { setGoodFlowObserver } = await import(R + "src/extensions/economy/generators/goodsBalanceLedger");
const { advanceWorld, createNodeSimulationHost, loadWorld } = await import(R + "src/simulation/adapters/node");
const { setMarketSettings } = await import(R + "src/simulation/marketSettings");
const { applyConflictAutonomyFromEnv } = await import(R + "scripts/lib/conflictAutonomyFromEnv.mts");

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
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
const r = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const good = getGoods().find((g: any) => g.name === "Iron Ingot") as any;
const ingot = good.i;
writeFileSync(output, `${JSON.stringify({ header: true, ingot, value: good.value, tags: good.tags, trade: good.trade })}\n`);

let flows: Record<string, Record<string, number>> = {};
setGoodFlowObserver((f: any) => {
  if (f.goodId !== ingot) return;
  const key = String(f.marketId ?? "none");
  flows[key] ??= {};
  const k = `${f.direction === "source" ? "+" : "-"}${f.category}`;
  flows[key][k] = r((flows[key][k] ?? 0) + f.units);
});
let budget: Record<string, any> = {};
let deals: Record<string, number> = {};
let stages: Record<string, number> = {};
setTradeStageObserver((e: any) => {
  if (e.goodId !== ingot) return;
  stages[e.stage] = (stages[e.stage] ?? 0) + 1;
  if (e.stage === "deal") {
    deals[`${e.exporterId}>${e.importerId}`] = r((deals[`${e.exporterId}>${e.importerId}`] ?? 0) + (e.units ?? 0));
  }
  if (e.stage === "belowFlowBudget" && e.flowBudgetUnits) {
    const b = e.flowBudgetUnits;
    const row = (budget[e.exporterId] ??= { n: 0 });
    row.n++;
    if (row.n === 1)
      Object.assign(row, {
        stock: r(b.exporterStock ?? 0),
        flowDemand: r(b.exporterCycleDemand ?? 0),
        available: r(b.available),
        exportBudget: r(b.exportBudget ?? -1)
      });
  }
});
const snapshot = () => {
  const out: any = {};
  for (const m of getMarkets().filter(Boolean) as any[]) {
    const g = m.goods[ingot];
    out[m.i] = {
      stock: r(g?.stock ?? 0),
      pv: r((g?.price ?? 0) / good.value),
      rawDemand: r(m.rawGoodDemand?.[ingot] ?? 0),
      terms: m.ruralPriceTerms?.[ingot]?.[2] !== undefined ? r(m.ruralPriceTerms[ingot][2]) : undefined
    };
  }
  return out;
};
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  appendFileSync(output, `${JSON.stringify({ month, markets: snapshot(), flows, budget, deals, stages })}\n`);
  console.error(`[diag] month ${month}`);
  flows = {};
  budget = {};
  deals = {};
  stages = {};
}
setTradeStageObserver(null);
setGoodFlowObserver(null);
process.exit(0);
