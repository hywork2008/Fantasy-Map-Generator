// Why the Iron Ingot pairs into markets that run out do not pay (docs/plan/arms-stockpile.md §9.12 decision H7,
// docs/analytics/ingot-trade-20261220.md). From the month given on, every Iron Ingot trade gate of a pair, with:
// - on `unprofitable`, the prices the house knew (merchant letters), the markets' prices at that moment, the transport,
//   port storage and tax and duty a unit;
// - on `belowFlowBudget`, the exporter's stock over its reserve, the importer's need and the flow budget;
// - the route's km and days.
// Each month after its settlement, every market's Iron Ingot stock and price over value. The header lists the markets
// with iron works.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <first recorded month>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, firstArg] = process.argv.slice(2);
const months = Number(length);
const firstRecorded = Number(firstArg ?? 1);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const r = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const INGOT = getGoods().find(g => g.name === "Iron Ingot")!;
const marketById = () => new Map(getMarkets().filter(Boolean).map(m => [m!.i, m!]));

let recording = false;
let byId = marketById();
let events: unknown[] = [];
setTradeStageObserver(event => {
  if (!recording || event.goodId !== INGOT.i) return;
  if (event.stage === "pair") return;
  const row: Record<string, unknown> = {
    s: event.stage,
    e: event.exporterId,
    i: event.importerId,
    km: Math.round(event.distanceKm ?? 0),
    d: r(event.durationDays ?? 0, 1)
  };
  if (event.reason) row.why = event.reason;
  if (event.transportLimit) row.why = event.transportLimit;
  if (event.units) row.u = r(event.units);
  const c = event.unitCosts;
  if (c) {
    row.known = [r(c.exporterPrice), r(c.importerPrice)];
    row.now = [r(byId.get(event.exporterId)?.goods[INGOT.i]?.price ?? 0), r(byId.get(event.importerId)?.goods[INGOT.i]?.price ?? 0)];
    row.cost = [r(c.transport), r(c.portStorage), r(c.taxAndDuty)];
    row.stock = [r(byId.get(event.exporterId)?.goods[INGOT.i]?.stock ?? 0), r(byId.get(event.importerId)?.goods[INGOT.i]?.stock ?? 0)];
  }
  const f = event.flowBudgetUnits;
  if (f) row.flow = [r(f.available), r(f.needed), r(f.exportBudget ?? -1)];
  events.push(row);
});

const ironDeposits = new Set(
  getMineralDeposits()
    .filter(d => d.commodities.includes("iron"))
    .map(d => d.i)
);
const iron = [
  ...new Set(
    [...getMineOperations(), ...getSmelterOperations()]
      .filter(w => w.active && ironDeposits.has(w.depositId))
      .map(w => w.marketId)
  )
];
writeFileSync(output, `${JSON.stringify({ header: true, file: input, ingotValue: INGOT.value, iron })}\n`);
for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  byId = marketById();
  events = [];
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  if (!recording) continue;
  const markets: Record<number, [number, number]> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const g = market.goods[INGOT.i];
    markets[market.i] = [r(g?.stock ?? 0), r((g?.price ?? 0) / INGOT.value)];
  }
  appendFileSync(output, `${JSON.stringify({ month, markets, events })}\n`);
  console.error(`[ingot-trade] month ${month}`);
}
process.exit(0);
