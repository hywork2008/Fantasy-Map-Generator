// Charcoal by market in the last month: what was made and brought in, what each recipe and the smelters drew, the
// towns' Charcoal floor (town people × getAnnualLotsPerTownPerson ÷ 12) and the month-end stock
// (docs/plan/arms-stockpile.md §9.4).
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> [months=3]
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getAnnualLotsPerTownPerson, getGoodDemandCalibration } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { laborPeople } from "../../../src/extensions/economy/generators/craftScale";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "3"] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off", "fmg-shipyard-viability-check": "on" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const charcoal = getGoods().find(g => g.name === "Charcoal")!;
const nameOf = (id?: number) => (id == null ? "" : (getGoods().find(g => g.i === id)?.name ?? `#${id}`));
let recording = false;
const flows = new Map<number, Record<string, number>>();
setGoodFlowObserver(flow => {
  if (!recording || flow.goodId !== charcoal.i) return;
  const key = `${flow.direction}|${flow.category}${flow.relatedGoodId != null ? `|${nameOf(flow.relatedGoodId)}` : ""}`;
  const row = flows.get(flow.marketId ?? -1) ?? {};
  row[key] = (row[key] ?? 0) + flow.units;
  flows.set(flow.marketId ?? -1, row);
});
for (let month = 1; month <= months; month++) {
  recording = month === months;
  const start = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === start && days < 40);
  console.error(`[charcoal-flow] month ${month}`);
}
setGoodFlowObserver(null);
const world = getWorldContext();
const rate = Math.max(1, world.populationRate ?? 1000);
const row = getGoodDemandCalibration("Charcoal")!;
const out: Record<number, unknown> = {};
const total: Record<string, number> = {};
for (const market of getMarkets()) {
  const people = (world.pack.burgs ?? [])
    .filter((b: any) => b?.i && !b.removed && b.market === market.i)
    .reduce((sum: number, b: any) => sum + laborPeople(b.population ?? 0, rate), 0);
  const f = flows.get(market.i) ?? {};
  for (const [k, v] of Object.entries(f)) total[k] = (total[k] ?? 0) + v;
  out[market.i] = {
    floor: Math.round(((people * (getAnnualLotsPerTownPerson(row, market) ?? 0)) / 12) * 10) / 10,
    stock: Math.round((market.goods[charcoal.i]?.stock ?? 0) * 10) / 10,
    flows: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Math.round(v * 10) / 10]))
  };
}
writeFileSync(
  output,
  JSON.stringify(
    { file: input, month: months, total: Object.fromEntries(Object.entries(total).map(([k, v]) => [k, Math.round(v * 10) / 10])), markets: out },
    null,
    1
  )
);
