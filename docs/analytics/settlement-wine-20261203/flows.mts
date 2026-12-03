/**
 * Every good's monthly flows by category (settlement-baseline-20261202/probe.mts adds them up, so a cargo moving
 * between two markets counts as a source). Run from the root of the code to measure; paths may be absolute.
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off [FMG_NUDGE=30] \
 *     npx tsx docs/analytics/settlement-wine-20261203/flows.mts <map.fmg> <out.json> [months=25]
 *
 * FMG_MARKET_GOODS=Wine,Barrels also writes these goods' stock, price and flows (category, and the good they were used
 * for) in each market.
 *
 * FMG_NUDGE adds that many coins to one town's households at the start, as a control for how far runs drift apart.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getBurgMarketLedgers, getMarkets } from "../../../src/extensions/economy/context/trade";
import {
  beginGoodsBalanceInterval,
  closeGoodsBalanceInterval
} from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "25"] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: flows.mts <map.fmg> <out.json> [months]");
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
const sim = host.simulation as unknown as {
  worldSettings?: Record<string, string>;
  currentYear: number;
  currentMonth: number;
  currentDay: number;
  tickCount?: number;
};
if (process.env.FMG_CARAVAN_RAIDS === "off") sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const nudge = Number(process.env.FMG_NUDGE ?? 0);
if (nudge) {
  const ledger = getBurgMarketLedgers().find(l => (l.householdWealth ?? 0) > 100);
  if (!ledger) throw new Error("No town household to nudge");
  ledger.householdWealth = (ledger.householdWealth ?? 0) + nudge;
}

const point = () => ({
  year: sim.currentYear,
  month: sim.currentMonth,
  day: sim.currentDay,
  tickCount: sim.tickCount ?? 0
});
const SKIP = new Set(["elapsedDays", "goodId", "stockChange", "postedChange", "accountingGap", "unrecordedFlow"]);
const marketGoods = (process.env.FMG_MARKET_GOODS ?? "").split(",").filter(Boolean);
type Closed = ReturnType<typeof closeGoodsBalanceInterval>;
function marketRows(intervals: Closed["intervals"], attributions: Closed["attributions"]) {
  const names = new Map(intervals.map(i => [i.goodId, i.goodName]));
  const rows: Record<string, Record<string, Record<string, number>>> = {};
  for (const name of marketGoods) {
    const id = intervals.find(i => i.goodName === name)?.goodId;
    if (id === undefined) continue;
    rows[name] = {};
    for (const m of getMarkets()) rows[name][m.i] = { stock: m.goods[id]?.stock ?? 0, price: m.goods[id]?.price ?? 0 };
    for (const a of attributions) {
      if (a.goodId !== id || a.direction === "transfer" || a.marketId === undefined) continue;
      const row = rows[name][a.marketId];
      if (!row) continue;
      const use = a.relatedGoodId === undefined ? "" : `:${names.get(a.relatedGoodId) ?? a.relatedGoodId}`;
      const key = `${a.direction}.${a.category}${use}`;
      row[key] = (row[key] ?? 0) + a.units;
    }
  }
  return rows;
}

const result = { input, settings: process.env.FMG_SETTINGS ?? "{}", nudge, months: [] as unknown[] };
beginGoodsBalanceInterval(point());
for (let m = 1; m <= Number(monthsArg); m++) {
  await advanceWorld(host, { months: 1 });
  const goods: Record<string, Record<string, number>> = {};
  const { intervals, attributions } = closeGoodsBalanceInterval(point());
  for (const interval of intervals) {
    const row: Record<string, number> = {};
    for (const [key, value] of Object.entries(interval))
      if (typeof value === "number" && value && !SKIP.has(key)) row[key] = Math.round(value * 1000) / 1000;
    if (Object.keys(row).length) goods[interval.goodName] = row;
  }
  result.months.push({ point: point(), goods, markets: marketRows(intervals, attributions) });
  writeFileSync(output, `${JSON.stringify(result)}\n`);
  console.error(`[flows] month ${m}/${monthsArg} ${point().year}-${point().month}`);
}
process.exit(0);
