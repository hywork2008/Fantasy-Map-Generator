// Whether the markets went short after H13-H15 (docs/plan/arms-stockpile.md §9.13 H16 and H18,
// docs/analytics/price-signal-20261221.md §9). From the month given on, each month:
// - at the pricing pass, every market's demand for every good (the priced demand the pass records,
//   goodsAnnualBalance `demand`) and the stock it was priced on;
// - the iron shortfall's loss (observeIronShortfall): the total and each market's priced loss;
// - Iron Ingots: the trade stages by importer (pair, candidate, deal, unprofitable, flow budget, reach...), and, on code
//   that has Markets.collectLandedCostFloors, each importer's landed cost from each ingot works market;
// at months 24 and 36, the world's goods balance of the year (getGoodsAnnualBalance: demand, uses, supply by good).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <first recorded month>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { peekEconomySlice } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { isGoodEnabled } from "../../../src/extensions/economy/generators/goods-generator";
import { observeIronShortfall } from "../../../src/extensions/economy/generators/ironShortfallObservation";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { getOreAndIngotWorksByMarket } from "../../../src/extensions/economy/generators/mineralResources";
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
const goods = getGoods().filter(isGoodEnabled);

let recording = false;
let pricing: Record<number, Record<number, [number, number]>> = {};
let stages: Record<number, Record<string, number>> = {};

const M = Markets as any;
const originalPricing = M.initializeMarketPrices.bind(M);
M.initializeMarketPrices = (...args: unknown[]) => {
  if (!recording) return originalPricing(...args);
  const stock: Record<number, Record<number, number>> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row: Record<number, number> = {};
    for (const good of goods) row[good.i] = market.goods[good.i]?.stock ?? 0;
    stock[market.i] = row;
  }
  const result = originalPricing(...args);
  const book = (peekEconomySlice() as any)?.goodsAnnualBalance;
  const bucket = book?.months?.[book.months.length - 1];
  for (const [marketId, byGood] of Object.entries((bucket?.demand ?? {}) as Record<string, Record<string, number>>)) {
    const out = (pricing[Number(marketId)] ??= {});
    for (const [goodId, demand] of Object.entries(byGood)) {
      if (!(demand > 0)) continue;
      out[Number(goodId)] = [r(demand), r(stock[Number(marketId)]?.[Number(goodId)] ?? 0)];
    }
  }
  return result;
};
setTradeStageObserver(event => {
  if (!recording || event.goodId !== INGOT.i) return;
  const row = (stages[event.importerId] ??= {});
  const key = event.stage === "orgReach" && event.reason ? `orgReach:${event.reason}` : event.stage;
  row[key] = (row[key] ?? 0) + (event.stage === "deal" ? (event.units ?? 0) : 1);
});

const ingotWorks = [...getOreAndIngotWorksByMarket()].filter(([, s]) => s.has("iron ingot")).map(([m]) => m);
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    goods: goods.map(g => [g.i, g.name, g.value]),
    ingotWorks,
    hasLandedFloor: typeof M.collectLandedCostFloors === "function"
  })}\n`
);

for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  pricing = {};
  stages = {};
  await advanceWorld(host, { months: 1 });
  if (!recording) continue;
  const iron = observeIronShortfall();
  let landed: Record<number, Record<number, number>> | null = null;
  if (typeof M.collectLandedCostFloors === "function") {
    landed = {};
    for (const works of ingotWorks) {
      const floors: Map<number, Map<number, number>> = M.collectLandedCostFloors(
        goods,
        new Map([[works, new Set(["iron ingot"])]])
      );
      for (const [importer, byGood] of floors) {
        const cost = byGood.get(INGOT.i);
        if (cost !== undefined) (landed[importer] ??= {})[works] = r(cost);
      }
    }
  }
  const record: Record<string, unknown> = {
    month,
    pricing,
    iron: {
      total: Object.fromEntries(
        Object.entries(iron.total).map(([k, v]) => [
          k,
          typeof v === "number" ? r(v, 1) : Object.fromEntries(Object.entries(v).map(([a, b]) => [a, r(b as number, 1)]))
        ])
      ),
      markets: Object.fromEntries(iron.markets.map(m => [m.marketId, r(m.lossValue, 1)]))
    },
    ingotStages: stages,
    landed
  };
  if (month === 24 || month === 36) {
    const balance = getGoodsAnnualBalance({ scope: "world", months: 12 }) as any;
    record.balance = Object.fromEntries(
      (balance.rows ?? []).map((row: any) => [
        row.goodId,
        {
          demand: row.demand === null ? null : r(row.demand, 1),
          uses: [r(row.uses[0], 1), r(row.uses[1], 1)],
          supply: [r(row.supply[0], 1), r(row.supply[1], 1)],
          tradeIn: row.groups?.tradeIn ? r(row.groups.tradeIn[0], 1) : 0,
          usedAsIs: row.groups?.usedAsIs ? r(row.groups.usedAsIs[0], 1) : 0,
          processed: row.groups?.processed ? r(row.groups.processed[0], 1) : 0,
          unused: [r(row.unused[0], 1), r(row.unused[1], 1)]
        }
      ])
    );
  }
  appendFileSync(output, `${JSON.stringify(record)}\n`);
  console.error(`[need] month ${month}`);
}
process.exit(0);
