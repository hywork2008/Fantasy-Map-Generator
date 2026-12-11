// Why the Nails pairs do not pay or have too little to send (docs/plan/iron-supply.md §25.9): reachProbe.mts
// (metal-reach-i15-20261211) plus, summed over the month for each pair and gate, the unit prices and costs the house
// reckoned with on an `unprofitable` pair (`unitCosts`) and the exporter's and importer's units on a
// `belowFlowBudget` pair (`flowBudgetUnits`), so their means can be taken.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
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
const watched = ["Iron Ingot", "Nails"].map(name => getGoods().find(good => good.name === name)!);
const nameOf = new Map(watched.map(good => [good.i, good.name]));
let trade: Record<
  string,
  { n: number; units: number; km: number; days: number; costs?: Record<string, number>; budget?: Record<string, number> }
> = {};
let emptyDays: Record<string, number> = {};

setTradeStageObserver(event => {
  const name = nameOf.get(event.goodId);
  if (!name) return;
  const key = `${name}|${event.exporterId}>${event.importerId}|${event.stage}${event.reason ? `:${event.reason}` : ""}`;
  const row = (trade[key] ??= { n: 0, units: 0, km: 0, days: 0 });
  row.n++;
  row.units += event.units ?? 0;
  row.km = event.distanceKm ?? row.km;
  row.days = event.durationDays ?? row.days;
  const sum = (into: Record<string, number>, from: Record<string, number | undefined>) => {
    for (const [key, value] of Object.entries(from)) into[key] = (into[key] ?? 0) + (value ?? 0);
  };
  if (event.unitCosts) sum((row.costs ??= {}), event.unitCosts);
  if (event.flowBudgetUnits) sum((row.budget ??= {}), event.flowBudgetUnits);
});

const ironDeposits = new Set(
  getMineralDeposits()
    .filter(deposit => deposit.commodities.includes("iron"))
    .map(deposit => deposit.i)
);
const pack = (getWorldContext() as any).pack;
const scale = (getWorldContext() as any).distanceScale ?? 1;
const header = () => {
  const works = new Set(
    [...getMineOperations(), ...getSmelterOperations()]
      .filter(work => work.active && ironDeposits.has(work.depositId))
      .map(work => work.marketId)
  );
  const list = getMarkets().filter(Boolean).map(market => {
    const burg = pack.burgs[market!.centerBurgId];
    return { i: market!.i, burg: burg?.name, x: burg?.x ?? 0, y: burg?.y ?? 0, iron: works.has(market!.i) };
  });
  const straightKm: Record<string, number> = {};
  for (const a of list)
    for (const b of list)
      if (a.i < b.i) straightKm[`${a.i}>${b.i}`] = Math.round(Math.hypot(a.x - b.x, a.y - b.y) * scale);
  return { header: true, file: input, markets: list, straightKm };
};

const sim = host.simulation as any;
let wroteHeader = false;
writeFileSync(output, "");
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
    for (const market of getMarkets()) {
      if (!market) continue;
      for (const good of watched)
        if (!((market.goods[good.i]?.stock ?? 0) > 0.05)) {
          const key = `${good.name}|${market.i}`;
          emptyDays[key] = (emptyDays[key] ?? 0) + 1;
        }
    }
  } while (sim.currentMonth === startMonth && days < 40);
  if (!wroteHeader) {
    appendFileSync(output, `${JSON.stringify(header())}\n`);
    wroteHeader = true;
  }
  const markets: Record<string, Record<number, [number, number]>> = {};
  for (const good of watched) {
    const rows: Record<number, [number, number]> = {};
    for (const market of getMarkets()) {
      if (!market) continue;
      const row = market.goods[good.i];
      rows[market.i] = [round(row?.stock ?? 0), round((row?.price ?? 0) / (good.value || 1), 3)];
    }
    markets[good.name] = rows;
  }
  const tradeOut = Object.fromEntries(
    Object.entries(trade).map(([k, v]) => {
      const mean = (sums?: Record<string, number>) =>
        sums ? Object.fromEntries(Object.entries(sums).map(([key, value]) => [key, round(value / v.n, 3)])) : undefined;
      return [
        k,
        { ...v, units: round(v.units), km: Math.round(v.km), days: round(v.days, 1), costs: mean(v.costs), budget: mean(v.budget) }
      ];
    })
  );
  appendFileSync(output, `${JSON.stringify({ month, days, markets, emptyDays, trade: tradeOut })}\n`);
  console.error(`[margin] month ${month}`);
  trade = {};
  emptyDays = {};
}
setTradeStageObserver(null);
