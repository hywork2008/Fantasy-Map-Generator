/**
 * Where wool trade between markets stops (docs/plan/wardrobe-fibre-mix.md §8): per month, the trade
 * matching's stage counts and units for Wool, Wool Cloth and Wool Blankets (tradeStageObserver.ts),
 * and each market's wool stock.
 *   npx tsx docs/analytics/wool-dealers-20261119/stages.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const tracked = new Map(
  getGoods()
    .filter(good => ["Wool", "Wool Cloth", "Wool Blankets"].includes(good.name))
    .map(good => [good.i, good.name])
);
let stages: Record<string, { n: number; units: number; exporters: number[]; reasons: Record<string, number> }> = {};
// Wool pairs by reason, with the journey's days and km, once per exporter-importer pair.
const woolLegs = new Map<
  string,
  { stage: string; reason?: string; days?: number; km?: number; unitCosts?: Record<string, number> }
>();
// Legs are kept from this month on, to see the trade once prices have settled (default: month 1).
const legsFrom = Number(process.argv[5] ?? 1);
let currentMonth = 0;
setTradeStageObserver(event => {
  const name = tracked.get(event.goodId);
  if (!name) return;
  const row = (stages[`${name}|${event.stage}`] ??= { n: 0, units: 0, exporters: [], reasons: {} });
  row.n++;
  row.units += event.units ?? 0;
  if (!row.exporters.includes(event.exporterId)) row.exporters.push(event.exporterId);
  if (event.reason) row.reasons[event.reason] = (row.reasons[event.reason] ?? 0) + 1;
  if (name === "Wool" && event.stage !== "pair" && currentMonth >= legsFrom)
    woolLegs.set(`${event.exporterId}>${event.importerId}`, {
      stage: event.stage,
      reason: event.reason,
      days: event.durationDays,
      km: event.distanceKm,
      unitCosts: event.unitCosts
    });
});
const wool = getGoods().find(good => good.name === "Wool");
const rows: unknown[] = [];
for (let month = 1; month <= Number(monthsArg ?? 14); month++) {
  stages = {};
  currentMonth = month;
  await advanceWorld(host, { months: 1 });
  const stocks = Object.fromEntries(
    getMarkets().map(market => [market.i, Math.round((wool ? (market.goods[wool.i]?.stock ?? 0) : 0) * 10) / 10])
  );
  rows.push({ month, stages, stocks });
  console.log(`month ${month}`);
}
setTradeStageObserver(null);
const centers = Object.fromEntries(
  getMarkets().map(market => [market.i, getWorldContext().pack.burgs[market.centerBurgId]?.population ?? null])
);
writeFileSync(
  output,
  JSON.stringify({ input, rows, woolLegs: Object.fromEntries(woolLegs), centers, woolValue: wool?.value })
);
