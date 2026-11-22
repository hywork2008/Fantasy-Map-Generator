/**
 * The goods that take farm families' town budget (economy-calibration-standard.md §4 item 4): in month N, every
 * consumption-side goods flow of the household-goods and town-demand categories by market, category and good, at
 * the market's price, with each market's town budget and the part the goods took.
 *
 *   npx tsx docs/analytics/town-money-20261122/budgetGoods.mts <map.fmg> <out.json> <month>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthArg] = process.argv.slice(2);
const month = Number(monthArg ?? 2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
if (month > 1) await advanceWorld(host, { months: month - 1 });
const names = new Map(getGoods().map(g => [g.i, g.name]));
const price = (goodId: number, marketId: number) => getMarkets().find(m => m?.i === marketId)?.goods[goodId]?.price ?? 0;
const flows: Record<string, number> = {};
let step = "";
setGoodFlowObserver(flow => {
  if (flow.direction === "source") return;
  const key = `${flow.marketId}|${step}|${flow.category}|${names.get(flow.goodId) ?? flow.goodId}`;
  flows[key] = (flows[key] ?? 0) + flow.units * price(flow.goodId, flow.marketId ?? 0);
});
const budget: Record<number, [number, number]> = {};
const stack: string[] = [];
setTickStepObserver({
  enter(label: string) {
    stack.push(label);
    step = label;
    if (label === "production:ruralSpending")
      for (const m of getMarkets())
        if (m?.foodLedger) budget[m.i] = [m.foodLedger.ruralTownBudget ?? NaN, m.foodLedger.ruralTownGoodsPaid ?? 0];
  },
  exit() {
    stack.pop();
    step = stack.at(-1) ?? "";
  }
});
await advanceWorld(host, { months: 1 });
writeFileSync(output, JSON.stringify({ input, month, budget, flows }));
console.log("done");
