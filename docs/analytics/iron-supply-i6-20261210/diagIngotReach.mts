// Why Iron Ingot does not reach markets without iron: every trade gate an Iron Ingot / Iron Ore pair
// reaches, with the merchant-reach reason, route days/km, way (land/river/sea) and states.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> [months=6] [skipMonths=3]
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMerchantOrganizations, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "6", skip = "3"] = process.argv.slice(2);
const months = Number(length);
const skipMonths = Number(skip);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const world = () => getWorldContext() as any;
const GOODS = new Set(["Iron Ingot", "Iron Ore"]);
const STAGE_ORDER = [
  "pair", "noRoute", "shipmentRule", "orgReach", "noHouse", "unprofitable", "candidate", "speculative",
  "merchantOrder", "routeNotViable", "belowFlowBudget", "quoteUnprofitable", "noCapital", "noBuyerCash",
  "noTransport", "deal"
];
type PairRow = {
  good: string; exporter: number; importer: number; months: number; furthest: string; reason?: string;
  stages: Record<string, number>; reasons: Record<string, number>; durationDays?: number; distanceKm?: number; units: number;
  flow?: { available: number; needed: number; exportBudget?: number }[];
};
const pairs = new Map<string, PairRow>();
let monthPairs = new Map<string, { furthest: number; reason?: string; durationDays?: number; distanceKm?: number }>();
let goodNames = new Map<number, string>();
let recording = false;
setTradeStageObserver(event => {
  if (!recording) return;
  const name = goodNames.get(event.goodId);
  if (!name || !GOODS.has(name)) return;
  const key = `${name}|${event.exporterId}|${event.importerId}`;
  const row = pairs.get(key) ?? {
    good: name, exporter: event.exporterId, importer: event.importerId, months: 0, furthest: "pair",
    stages: {}, reasons: {}, units: 0
  };
  row.stages[event.stage] = (row.stages[event.stage] ?? 0) + 1;
  if (event.reason) row.reasons[event.reason] = (row.reasons[event.reason] ?? 0) + 1;
  if (event.durationDays !== undefined) row.durationDays = event.durationDays;
  if (event.distanceKm !== undefined) row.distanceKm = event.distanceKm;
  if (event.stage === "deal") row.units += event.units ?? 0;
  if (event.stage === "belowFlowBudget" && event.flowBudgetUnits) (row.flow ??= []).push(event.flowBudgetUnits);
  const rank = STAGE_ORDER.indexOf(event.stage);
  if (rank > STAGE_ORDER.indexOf(row.furthest)) row.furthest = event.stage;
  pairs.set(key, row);
});

const sim = host.simulation as any;
const ironMarkets = () => new Set(getSmelterOperations().filter(s => s.active).map(s => s.marketId));
const snapshots: any[] = [];
for (let month = 1; month <= months; month++) {
  recording = month > skipMonths;
  goodNames = new Map(getGoods().map(good => [good.i, good.name]));
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  console.error(`[ingot-reach] month ${month}`);
  if (recording) {
    const ingotGood = getGoods().find(good => good.name === "Iron Ingot")!;
    snapshots.push({
      month,
      stocks: Object.fromEntries(getMarkets().map(m => [m.i, Math.round((m.goods[ingotGood.i]?.stock ?? 0) * 10) / 10])),
      demand: Object.fromEntries(getMarkets().map(m => [m.i, (m as any).rawGoodDemand?.[ingotGood.i] ?? null]))
    });
  }
}
setTradeStageObserver(null);

// Static: markets, states, routes between every pair that appeared.
const { burgs, states } = world().pack;
const routes = (Markets as any).getCachedMarketTradeRoutes();
const ingot = getGoods().find(good => good.name === "Iron Ingot")!;
const iron = ironMarkets();
const markets = getMarkets().map(market => {
  const center = burgs[market.centerBurgId];
  return {
    i: market.i,
    state: center?.state ?? 0,
    population: center?.population ?? 0,
    port: Boolean(center?.port),
    iron: iron.has(market.i),
    ingotStock: market.goods[ingot.i]?.stock ?? 0,
    ingotPriceOverValue: (market.goods[ingot.i]?.price ?? 0) / ingot.value
  };
});
const byId = new Map(markets.map(m => [m.i, m]));
const rows = [...pairs.values()].map(row => {
  const route = routes[row.exporter]?.[row.importer];
  const ways: Record<string, number> = {};
  for (const segment of route?.segments ?? []) ways[segment.type] = (ways[segment.type] ?? 0) + segment.points.length;
  return {
    ...row,
    exporterIron: byId.get(row.exporter)?.iron,
    importerIron: byId.get(row.importer)?.iron,
    sameState: byId.get(row.exporter)?.state === byId.get(row.importer)?.state,
    exporterState: byId.get(row.exporter)?.state,
    importerState: byId.get(row.importer)?.state,
    routeDays: route?.durationDays,
    routeKm: route?.distanceKm,
    ways
  };
});
// Shortest route (days) from any iron market to each market without iron.
const nearestIron = markets
  .filter(m => !m.iron)
  .map(m => {
    let best: { from: number; days: number; ways: Record<string, number> } | null = null;
    for (const from of iron) {
      const route = routes[from]?.[m.i];
      if (!route) continue;
      if (!best || route.durationDays < best.days) {
        const ways: Record<string, number> = {};
        for (const segment of route.segments ?? []) ways[segment.type] = (ways[segment.type] ?? 0) + segment.points.length;
        best = { from, days: route.durationDays, ways };
      }
    }
    return { market: m.i, state: m.state, port: m.port, ingotStock: m.ingotStock, ingotPriceOverValue: m.ingotPriceOverValue, nearest: best };
  });
writeFileSync(
  output,
  JSON.stringify(
    {
      file: input,
      majorHouseMaxTradeDays: getMarketSettings().majorHouseMaxTradeDays,
      houses: getMerchantOrganizations().map(o => ({ i: o.i, home: o.homeMarketId, state: o.homeStateId, scale: o.scale })),
      smelters: getSmelterOperations().map(s => ({ i: s.i, market: s.marketId, burg: s.burgId, cell: s.cell, active: s.active })),
      markets,
      nearestIron,
      pairs: rows,
      snapshots
    },
    null,
    1
  )
);
