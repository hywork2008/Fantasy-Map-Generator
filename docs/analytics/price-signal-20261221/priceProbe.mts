// What the market pricing counts for Charcoal and Iron Ingots, and why their price stays low where they run short
// (docs/plan/arms-stockpile.md §9.12 decisions H11 and H12, docs/analytics/price-signal-20261221.md).
// Wraps Markets.initializeMarketPrices() and records, at each pricing pass from the month given on, per market:
// - Charcoal: stock and last price before the pass, the demand terms the pass adds (the per-head household demand,
//   the yards' draw, the ironware buyers), the cost basis, the price after the move toward the target and after the
//   local trade bias;
// - Iron Ingots: stock and last price before, the demand terms (per head, the state forge orders, the towns'
//   calibrated metal input, the exports counted), the demand the pass used (`rawGoodDemand`), the price after the
//   move and after the local bias;
// - Wood: stock and price before (the Charcoal recipe's input).
// And per month and market: the smiths' calibrated floors' Charcoal and Ingots (start lots × the first recipe that
// takes them), the Charcoal the towns made, the smiths' goods made, the Ingot deals, and Charcoal and Ingot stock and price after the month.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <first recorded month>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { isGoodEnabled } from "../../../src/extensions/economy/generators/goods-generator";
import { getIronwareTradeDemandByMarket } from "../../../src/extensions/economy/generators/ironwareTradeDemand";
import { hasSettledPrice } from "../../../src/extensions/economy/generators/marketPricing";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { getOreAndIngotWorksByMarket } from "../../../src/extensions/economy/generators/mineralResources";
import {
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { ShipyardPriceDemand } from "../../../src/extensions/economy/generators/shipyardPriceDemand";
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
const byName = (name: string) => getGoods().find(g => g.name === name)!;
const CHARCOAL = byName("Charcoal");
const INGOT = byName("Iron Ingot");
const WOOD = byName("Wood");
const SMITH = ["Tools", "Horseshoes", "Nails", "Cauldrons", "Arms", "Bronze", "Harnesses"].map(byName).filter(Boolean);
const perLot = (good: (typeof SMITH)[number], inputId: number) => {
  const recipe = (good.recipes ?? []).find(rc => (rc as Record<number, number>)[inputId] > 0) as
    | Record<number, number>
    | undefined;
  return recipe ? recipe[inputId] : 0;
};
const charcoalPerLot = new Map(SMITH.map(g => [g.i, perLot(g, CHARCOAL.i)]));
const ingotPerLot = new Map(SMITH.map(g => [g.i, perLot(g, INGOT.i)]));
const smithName = new Map(SMITH.map(g => [g.i, g.name]));

let recording = false;
let passes: unknown[] = [];
type Row = {
  floorCharcoal: Record<string, number>;
  floorIngot: Record<string, number>;
  charcoalMade: number;
  smithMade: Record<string, number>;
  charcoalPlanning: Record<string, number>;
  ingotDeals: [number, number];
};
let rows: Record<number, Row> = {};
const row = (m: number) =>
  (rows[m] ??= {
    floorCharcoal: {},
    floorIngot: {},
    charcoalMade: 0,
    smithMade: {},
    charcoalPlanning: {},
    ingotDeals: [0, 0]
  });

const M = Markets as any;
const originalPricing = M.initializeMarketPrices.bind(M);
const originalBias = M.applyLocalTradePriceBias.bind(M);
let relaxed: Record<number, [number, number]> | null = null;
M.applyLocalTradePriceBias = (...args: unknown[]) => {
  if (recording) {
    relaxed = {};
    for (const market of getMarkets())
      if (market)
        relaxed[market.i] = [market.goods[CHARCOAL.i]?.price ?? 0, market.goods[INGOT.i]?.price ?? 0];
  }
  return originalBias(...args);
};
M.initializeMarketPrices = (...args: unknown[]) => {
  if (!recording) return originalPricing(...args);
  // The goods the pass prices, as initializeMarketPrices() filters them.
  const goods = getGoods()
    .filter(isGoodEnabled)
    .filter(good => !good.tags.includes("stapleFood") && !hasSettledPrice(good));
  const consumer: number[] = M.collectConsumerDemand(goods);
  const industrial: number[] = M.collectIndustrialDemand(goods, consumer);
  const avgBaseCost: number[] = M.calculateAverageBaseCostByGood(goods);
  const population: number[] = M.calculatePopulationByMarket();
  const textilePopulation: number[] = M.calculateTextilePopulationByMarket();
  const stateOrders: Map<number, Map<number, number>> = M.collectOutstandingStateMetallurgDemand(goods);
  const calibrated = new Map<number, Map<number, number>>();
  M.addCalibratedMetalInputDemand(goods, calibrated);
  const ironware = getIronwareTradeDemandByMarket({ horseGoods: false });
  const works = getOreAndIngotWorksByMarket();
  const before: Record<number, any> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const pop = population[market.i] || 0;
    const tpop = textilePopulation[market.i] || pop;
    const c = market.goods[CHARCOAL.i];
    const g = market.goods[INGOT.i];
    const w = market.goods[WOOD.i];
    const household = (good: typeof CHARCOAL, price: number | undefined) =>
      M.calculateGoodDemand(good, pop, tpop, consumer[good.i] || 0, industrial[good.i] || 0, price, market.i);
    before[market.i] = {
      pop: r(pop, 0),
      c: {
        stock: r(c?.stock ?? 0),
        prev: c?.price ?? 0,
        household: r(household(CHARCOAL, c?.price)),
        yard: r(ShipyardPriceDemand.getMonthlyDrawByGood(market.i).get(CHARCOAL.i) ?? 0),
        ironware: r(ironware.get(market.i)?.get(CHARCOAL.i) ?? 0)
      },
      i: {
        stock: r(g?.stock ?? 0),
        prev: g?.price ?? 0,
        household: r(household(INGOT, g?.price)),
        state: r(stateOrders.get(market.i)?.get(INGOT.i) ?? 0),
        calibrated: r(calibrated.get(market.i)?.get(INGOT.i) ?? 0),
        exports: r(market.mineralExports?.[INGOT.i] ?? 0),
        works: works.get(market.i)?.has(INGOT.name.toLowerCase()) ?? false
      },
      w: { stock: r(w?.stock ?? 0), price: w?.price ?? 0 }
    };
  }
  relaxed = null;
  const result = originalPricing(...args);
  const markets: Record<number, any> = {};
  for (const market of getMarkets()) {
    if (!market || !before[market.i]) continue;
    const b = before[market.i];
    const c = market.goods[CHARCOAL.i];
    const g = market.goods[INGOT.i];
    const terms = market.ruralPriceTerms?.[INGOT.i];
    b.c.costBasis = c?.costBasis ?? 0;
    b.c.relaxed = relaxed?.[market.i]?.[0] ?? null;
    b.c.price = c?.price ?? 0;
    b.i.demand = market.rawGoodDemand?.[INGOT.i] ?? null;
    b.i.baseValue = terms?.[1] ?? null;
    b.i.relaxed = relaxed?.[market.i]?.[1] ?? null;
    b.i.price = g?.price ?? 0;
    markets[market.i] = b;
  }
  passes.push({
    charcoalPerHead: [consumer[CHARCOAL.i] || 0, industrial[CHARCOAL.i] || 0],
    charcoalAvgBaseCost: avgBaseCost[CHARCOAL.i] ?? 0,
    markets
  });
  return result;
};

setManufactureCapObserver(event => {
  if (!recording) return;
  if (event.goodId === CHARCOAL.i) row(event.marketId).charcoalMade += event.made;
  const name = smithName.get(event.goodId);
  if (name && event.made > 0) {
    const x = row(event.marketId);
    x.smithMade[name] = (x.smithMade[name] ?? 0) + event.made;
  }
});
setBurgProductionEndObserver(event => {
  if (!recording) return;
  const x = row(event.marketId);
  for (const [goodId, target] of event.calibratedTargets) {
    const name = smithName.get(goodId);
    if (!name) continue;
    const c = target[0] * (charcoalPerLot.get(goodId) ?? 0);
    const g = target[0] * (ingotPerLot.get(goodId) ?? 0);
    if (c > 0) x.floorCharcoal[name] = (x.floorCharcoal[name] ?? 0) + c;
    if (g > 0) x.floorIngot[name] = (x.floorIngot[name] ?? 0) + g;
  }
  for (const diag of event.diagnostics?.rows ?? []) {
    if (diag.stage !== "planning" || diag.goodId !== CHARCOAL.i) continue;
    const key = diag.constraints.join(",") || "none";
    x.charcoalPlanning[key] = (x.charcoalPlanning[key] ?? 0) + diag.count;
  }
});
setTradeStageObserver(event => {
  if (!recording || event.stage !== "deal" || event.goodId !== INGOT.i) return;
  const units = event.units ?? 0;
  row(event.importerId).ingotDeals[0] += units;
  row(event.exporterId).ingotDeals[1] += units;
});

const ironDeposits = new Set(
  getMineralDeposits()
    .filter(d => d.commodities.includes("iron"))
    .map(d => d.i)
);
const iron = new Set(
  [...getMineOperations(), ...getSmelterOperations()]
    .filter(w => w.active && ironDeposits.has(w.depositId))
    .map(w => w.marketId)
);
const smelters = new Set(getSmelterOperations().filter(w => w.active).map(w => w.marketId));
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    iron: [...iron],
    smelters: [...smelters],
    values: { charcoal: CHARCOAL.value, ingot: INGOT.value, wood: WOOD.value },
    charcoalRecipes: CHARCOAL.recipes,
    charcoalPerLot: Object.fromEntries([...charcoalPerLot].map(([k, v]) => [smithName.get(k), v])),
    ingotPerLot: Object.fromEntries([...ingotPerLot].map(([k, v]) => [smithName.get(k), v]))
  })}\n`
);
for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  rows = {};
  passes = [];
  await advanceWorld(host, { months: 1 });
  if (!recording) continue;
  const after: Record<number, number[]> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const c = market.goods[CHARCOAL.i];
    const g = market.goods[INGOT.i];
    after[market.i] = [r(c?.stock ?? 0), c?.price ?? 0, r(g?.stock ?? 0), g?.price ?? 0];
  }
  const out = Object.fromEntries(
    Object.entries(rows).map(([k, v]) => [
      k,
      {
        floorCharcoal: Object.fromEntries(Object.entries(v.floorCharcoal).map(([a, b]) => [a, r(b)])),
        floorIngot: Object.fromEntries(Object.entries(v.floorIngot).map(([a, b]) => [a, r(b)])),
        charcoalMade: r(v.charcoalMade),
        smithMade: Object.fromEntries(Object.entries(v.smithMade).map(([a, b]) => [a, r(b)])),
        charcoalPlanning: v.charcoalPlanning,
        ingotDeals: v.ingotDeals.map(x => r(x))
      }
    ])
  );
  appendFileSync(output, `${JSON.stringify({ month, passes, after, rows: out })}\n`);
  console.error(`[price] month ${month} passes ${passes.length}`);
}
process.exit(0);
