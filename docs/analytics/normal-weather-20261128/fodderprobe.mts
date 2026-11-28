/**
 * Fodder price around the lords' household buying (docs/analytics/normal-weather-20261128.md §6).
 * Every month, for every market: the Fodder price and stock as each tick step starts and ends
 * (lordHouseholds, livestockFeed), the clearing price of the stock after the lords bought, and the
 * Fodder units each flow category moved.
 *
 *   FMG_SETTINGS='{"harvestVariability":0}' npx tsx fodderprobe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getFodderClearingPrice } from "../../../src/extensions/economy/generators/livestockFeed";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 8);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const fodder = getGoods().find(good => good.name === "Fodder")!;
const STEPS = new Set(["production:lordHouseholds", "production:livestockFeed"]);
type Row = { price: number; stock: number };
const read = () =>
  Object.fromEntries(
    getMarkets()
      .filter(Boolean)
      .map(m => [m.i, { price: m.goods[fodder.i]?.price ?? 0, stock: m.goods[fodder.i]?.stock ?? 0 }])
  ) as Record<number, Row>;
let month: Record<string, unknown> = {};
let flows: Record<string, Record<number, number>> = {};
setTickStepObserver({
  enter(label) {
    if (STEPS.has(label)) month[`${label}:before`] = read();
  },
  exit(label) {
    if (!STEPS.has(label)) return;
    month[`${label}:after`] = read();
    if (label === "production:lordHouseholds")
      month.clearingAfterLords = Object.fromEntries(
        getMarkets()
          .filter(Boolean)
          .map(m => [m.i, getFodderClearingPrice(m, m.goods[fodder.i]?.stock ?? 0)])
      );
  }
});
setGoodFlowObserver(flow => {
  if (flow.goodId !== fodder.i) return;
  const key = `${flow.direction}:${flow.category}`;
  flows[key] ??= {};
  flows[key][flow.marketId ?? -1] = (flows[key][flow.marketId ?? -1] ?? 0) + flow.units;
});
const snaps: unknown[] = [];
for (let m = 1; m <= months; m++) {
  month = {};
  flows = {};
  await advanceWorld(host, { months: 1 });
  snaps.push({ month: m, value: fodder.value, ...month, end: read(), flows });
  console.log("month", m);
  writeFileSync(output, JSON.stringify({ snaps }));
}
process.exit(0);
