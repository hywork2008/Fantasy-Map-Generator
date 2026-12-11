// Why a smelter's market lacks charcoal (docs/plan/iron-supply.md §20): for the watched markets, each month,
// the Wood, Charcoal and Iron Ore flows there by direction and category, their stock at the month's end, and the
// trade gates their pairs reached with the watched market as importer (`in`) or exporter (`out`).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <marketId,...>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, marketList] = process.argv.slice(2);
const months = Number(length);
const watched = marketList.split(",").map(Number);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const names = getGoods()
  .filter(good => /^(wood|charcoal|iron ore)$/i.test(good.name))
  .map(good => [good.name, good.i] as const);
const nameOf = new Map(names.map(([name, id]) => [id, name]));
let flows: Record<string, Record<string, number>> = {};
setGoodFlowObserver(flow => {
  const name = nameOf.get(flow.goodId);
  if (!name || !watched.includes(flow.marketId ?? -1)) return;
  const related = flow.relatedGoodId !== undefined ? `>${getGoods().find(g => g.i === flow.relatedGoodId)?.name}` : "";
  const record = (flows[`${flow.marketId}:${name}`] ??= {});
  const key = `${flow.direction}|${flow.category}${related}`;
  record[key] = (record[key] ?? 0) + flow.units;
});

let trade: Record<string, number> = {};
setTradeStageObserver(event => {
  const name = nameOf.get(event.goodId);
  if (!name) return;
  for (const [side, marketId] of [
    ["in", event.importerId],
    ["out", event.exporterId]
  ] as const) {
    if (!watched.includes(marketId)) continue;
    const reason = event.reason ? `:${event.reason}` : "";
    const key = `${marketId}:${name}:${side}:${event.stage}${reason}`;
    trade[key] = (trade[key] ?? 0) + (event.stage === "deal" ? (event.units ?? 0) : 1);
  }
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input, goods: names })}\n`);
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const end: Record<string, { stock: number; priceOverValue: number }> = {};
  for (const marketId of watched) {
    const market = getMarkets().find(m => m?.i === marketId);
    for (const [name, id] of names) {
      const row = market?.goods[id];
      const value = getGoods().find(g => g.i === id)!.value;
      end[`${marketId}:${name}`] = { stock: round(row?.stock ?? 0), priceOverValue: round((row?.price ?? 0) / value) };
    }
  }
  const rounded = Object.fromEntries(
    Object.entries(flows).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([c, u]) => [c, round(u)]))])
  );
  appendFileSync(output, `${JSON.stringify({ month, days, end, flows: rounded, trade })}\n`);
  console.error(`[charcoal] month ${month}`);
  flows = {};
  trade = {};
}
setGoodFlowObserver(null);
setTradeStageObserver(null);
