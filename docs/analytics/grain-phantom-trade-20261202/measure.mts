/**
 * What changes when the general trade stops carrying the staple food (Grain), whose market row only copies the part
 * of the granary that may leave it (docs/analytics/settlement-baseline-20261202.md §24.1). Each month: the people,
 * what the granaries hold by crop, the staple's price across the markets, the towns' and the farms' grain need and
 * supply, the food stress counters, every money account kind, and the month's stock moves on the staples' rows and
 * granaries by step and channel.
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/grain-phantom-trade-20261202/measure.mts <map.fmg> <out.json> [months=25]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getPopulationBreakdown } from "../../../src/extensions/economy/generators/economyTotals";
import { granaryStock } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { readMoneyBalances } from "../../../src/extensions/economy/generators/moneyBalances";
import { startStockMoveTotals } from "../../../src/extensions/economy/generators/stockMoves";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "25"] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: measure.mts <map.fmg> <out.json> [months]");
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
if (process.env.FMG_CARAVAN_RAIDS === "off") {
  const sim = host.simulation as { worldSettings?: Record<string, string> };
  sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
}
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const r2 = (value: number) => Math.round(value * 100) / 100;
const staples = new Map(
  getGoods()
    .filter(good => good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop"))
    .map(good => [good.i, good.name])
);
const stapleFood = getGoods().find(good => good.tags?.includes("stapleFood"));

function snapshot() {
  const granary: Record<string, number> = {};
  const prices: number[] = [];
  const food = { ruralNeed: 0, ruralSupplied: 0, urbanNeed: 0, urbanSupplied: 0, urbanBudgetGap: 0, urbanStockGap: 0 };
  const stress = { rural: 0, urban: 0, ruralSevere: 0, urbanSevere: 0 };
  let markets = 0;
  for (const market of getMarkets()) {
    const ledger = market?.foodLedger;
    if (!ledger) continue;
    markets++;
    for (const [goodId, units] of Object.entries(granaryStock(ledger))) {
      const name = staples.get(Number(goodId)) ?? goodId;
      granary[name] = (granary[name] ?? 0) + units;
    }
    const price = stapleFood ? market.goods[stapleFood.i]?.price : undefined;
    if (price && price > 0) prices.push(price);
    const month = ledger.monthlyConsumption;
    if (month)
      for (const key of Object.keys(food) as (keyof typeof food)[]) food[key] += Number(month[key] ?? 0);
    stress.rural += ledger.ruralFoodStressQuarters ?? 0;
    stress.urban += ledger.urbanFoodStressQuarters ?? 0;
    stress.ruralSevere += ledger.ruralSevereDeficitQuarters ?? 0;
    stress.urbanSevere += ledger.urbanSevereDeficitQuarters ?? 0;
  }
  prices.sort((a, b) => a - b);
  const mean = prices.reduce((sum, p) => sum + p, 0) / Math.max(1, prices.length);
  const sd = Math.sqrt(prices.reduce((sum, p) => sum + (p - mean) ** 2, 0) / Math.max(1, prices.length));
  return {
    population: getPopulationBreakdown(),
    markets,
    granary: Object.fromEntries(Object.entries(granary).map(([name, units]) => [name, r2(units)])),
    granaryTotal: r2(Object.values(granary).reduce((sum, units) => sum + units, 0)),
    staplePrice: {
      mean: r2(mean),
      cv: prices.length ? Math.round((sd / mean) * 1e4) / 1e4 : 0,
      min: r2(prices[0] ?? 0),
      median: r2(prices[Math.floor(prices.length / 2)] ?? 0),
      max: r2(prices.at(-1) ?? 0)
    },
    food: Object.fromEntries(Object.entries(food).map(([key, value]) => [key, r2(value)])),
    stress,
    money: Object.fromEntries(Object.entries(readMoneyBalances()).map(([kind, value]) => [kind, r2(Number(value))]))
  };
}

function stapleMoves(byStep: Map<string, Map<string, Map<number, number>>>) {
  const rows: { step: string; channel: string; good: string; net: number }[] = [];
  for (const [step, channels] of byStep)
    for (const [channel, goods] of channels)
      for (const [goodId, net] of goods) {
        const good = staples.get(goodId);
        if (good && channel !== "food.granarySync" && Math.abs(net) > 1e-6) rows.push({ step, channel, good, net: r2(net) });
      }
  return rows.sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
}

const months = Number(monthsArg);
const result = { input, months, start: snapshot(), monthly: [] as unknown[] };
for (let m = 1; m <= months; m++) {
  const moves = startStockMoveTotals();
  await advanceWorld(host, { months: 1 });
  moves.stop();
  result.monthly.push({
    month: m,
    ...snapshot(),
    rowMoves: stapleMoves(moves.totals.byStep),
    granaryMoves: stapleMoves(moves.totals.granaryByStep)
  });
  console.error(`[grain-phantom] month ${m}/${months}`);
}
writeFileSync(output, `${JSON.stringify(result, null, 1)}\n`);
