/**
 * Where the goods balance ledger's accountingGap comes from (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 4): for every measureTickStep, the change in the markets' goods stock that no recorded source or sink
 * explains, by Good, attributed to the innermost step running (same method as the settlement baseline's money
 * attribution). A step whose stock writes all go through recordGoodFlow shows nothing. `unposted` is the same against
 * the stock ledger (stockMoves.ts): the change no postStock / setStock explains, which Phase 4 brings to 0.
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/goods-gap-20261202/gapprobe.mts <map.fmg> <out.json> [months=2]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { isGoodEnabled } from "../../../src/extensions/economy/generators/goods-generator";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setStockLedger } from "../../../src/extensions/economy/generators/stockMoves";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "2"] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: gapprobe.mts <map.fmg> <out.json> [months]");
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
if (process.env.FMG_CARAVAN_RAIDS === "off") {
  const sim = host.simulation as { worldSettings?: Record<string, string> };
  sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
}
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const names = new Map<number, string>();
function stocks(): Map<number, number> {
  const out = new Map<number, number>();
  const goods = getGoods().filter(isGoodEnabled);
  for (const good of goods) names.set(good.i, good.name);
  for (const market of getMarkets())
    for (const good of goods) {
      const stock = market.goods[good.i]?.stock;
      if (stock) out.set(good.i, (out.get(good.i) ?? 0) + stock);
    }
  return out;
}

// Recorded net (sources - sinks) since the last attribution, by Good.
let recorded = new Map<number, number>();
setGoodFlowObserver(flow => {
  if (flow.direction === "transfer" || !Number.isFinite(flow.units) || flow.units <= 0) return;
  recorded.set(flow.goodId, (recorded.get(flow.goodId) ?? 0) + (flow.direction === "source" ? flow.units : -flow.units));
});

let posted = new Map<number, number>();
setStockLedger({
  post(goodId, _channel, delta, store) {
    if (store !== "market") return;
    posted.set(goodId, (posted.get(goodId) ?? 0) + delta);
  }
});

// step -> good -> [unrecorded units, |unrecorded| summed per attribution]
const gaps = new Map<string, Map<number, [number, number]>>();
const unposted = new Map<string, Map<number, [number, number]>>();
function add(into: Map<string, Map<number, [number, number]>>, label: string, id: number, gap: number): void {
  if (Math.abs(gap) < 1e-6) return;
  let row = into.get(label);
  if (!row) into.set(label, (row = new Map()));
  const cell = row.get(id) ?? [0, 0];
  row.set(id, [cell[0] + gap, cell[1] + Math.abs(gap)]);
}
let last = stocks();
const stack: string[] = [];
function attribute(label: string): void {
  const now = stocks();
  const ids = new Set([...now.keys(), ...last.keys(), ...recorded.keys(), ...posted.keys()]);
  for (const id of ids) {
    const change = (now.get(id) ?? 0) - (last.get(id) ?? 0);
    add(gaps, label, id, change - (recorded.get(id) ?? 0));
    add(unposted, label, id, change - (posted.get(id) ?? 0));
  }
  last = now;
  recorded = new Map();
  posted = new Map();
}
setTickStepObserver({
  enter(label) {
    attribute(stack.at(-1) ?? "(other)");
    stack.push(label);
  },
  exit(label) {
    attribute(label);
    stack.pop();
  }
});

const months = Number(monthsArg);
for (let m = 1; m <= months; m++) {
  await advanceWorld(host, { months: 1 });
  attribute(stack.at(-1) ?? "(other)");
  console.error(`[gap] month ${m}/${months}`);
}
const table = (from: Map<string, Map<number, [number, number]>>) => [...from].map(([step, byGood]) => {
  const goods = [...byGood]
    .map(([id, [net, abs]]) => ({ good: names.get(id) ?? String(id), net: Math.round(net * 1000) / 1000, abs: Math.round(abs * 1000) / 1000 }))
    .sort((a, b) => b.abs - a.abs);
  return { step, abs: Math.round(goods.reduce((s, g) => s + g.abs, 0) * 1000) / 1000, goods };
});
const rows = table(gaps).sort((a, b) => b.abs - a.abs);
const unpostedRows = table(unposted).sort((a, b) => b.abs - a.abs);
writeFileSync(output, `${JSON.stringify({ input, months, rows, unposted: unpostedRows }, null, 1)}\n`);
process.exit(0);
