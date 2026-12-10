// Month-end flows of the forged goods, their Iron Ingot and Charcoal, summed over the world in the last month:
// what the towns made (burgCraft) and what each recipe drew, by flow category (docs/plan/arms-stockpile.md §9.6).
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> [months=3]
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const WATCH = ["Charcoal", "Iron Ingot", "Tools", "Horseshoes", "Nails", "Cauldrons", "Arms", "Bronze", "Harnesses", "Wood"];
const [input, output, length = "3"] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off", "fmg-shipyard-viability-check": "on" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const nameOf = (id?: number) => (id == null ? "" : (getGoods().find(g => g.i === id)?.name ?? `#${id}`));
const watched = new Set(WATCH.map(name => getGoods().find(g => g.name === name)?.i));
let recording = false;
const flows: Record<string, Record<string, number>> = {};
setGoodFlowObserver(flow => {
  if (!recording || !watched.has(flow.goodId)) return;
  const good = nameOf(flow.goodId);
  const key = `${flow.direction}|${flow.category}${flow.relatedGoodId != null ? `|${nameOf(flow.relatedGoodId)}` : ""}`;
  flows[good] ??= {};
  flows[good][key] = (flows[good][key] ?? 0) + flow.units;
});
for (let month = 1; month <= months; month++) {
  recording = month === months;
  const start = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === start && days < 40);
  console.error(`[forge-flow] month ${month}`);
}
setGoodFlowObserver(null);
const stock: Record<string, number> = {};
for (const name of WATCH) {
  const id = getGoods().find(g => g.name === name)?.i;
  if (id == null) continue;
  stock[name] = Math.round(getMarkets().reduce((sum, m) => sum + (m.goods[id]?.stock ?? 0), 0) * 10) / 10;
}
const round = (row: Record<string, number>) =>
  Object.fromEntries(Object.entries(row).sort().map(([k, v]) => [k, Math.round(v * 10) / 10]));
writeFileSync(
  output,
  JSON.stringify({ file: input, month: months, stock, flows: Object.fromEntries(Object.entries(flows).map(([g, r]) => [g, round(r)])) }, null, 1)
);
