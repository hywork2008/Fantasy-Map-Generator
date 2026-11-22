/**
 * Wool Cloth and Wool trade legs between markets: for each exporter-importer pair the last stage reached,
 * the reach refusal, and the journey's days and km (tradeStageObserver.ts), plus the merchant houses.
 *   npx tsx docs/analytics/wool-cloth-margin-20261122/legs.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets, getMerchantOrganizations } from "../../../src/extensions/economy/context/trade";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const tracked = new Map(
  getGoods()
    .filter(good => ["Wool", "Wool Cloth"].includes(good.name))
    .map(good => [good.i, good.name])
);
const ORDER = ["pair", "noRoute", "shipmentRule", "orgReach"];
const legs: Record<string, { stage: string; reason?: string; days?: number; km?: number }> = {};
let month = 0;
setTradeStageObserver(event => {
  const name = tracked.get(event.goodId);
  if (!name) return;
  const key = `${name}|${event.exporterId}>${event.importerId}`;
  const prev = legs[key];
  // Keep the furthest stage of the last month for each pair.
  if (prev && ORDER.indexOf(event.stage) >= 0 && ORDER.indexOf(event.stage) < ORDER.indexOf(prev.stage)) return;
  legs[key] = {
    stage: event.stage,
    reason: event.reason,
    days: event.durationDays ?? prev?.days,
    km: event.distanceKm ?? prev?.km
  };
});
const months = Number(monthsArg ?? 1);
for (month = 1; month <= months; month++) {
  if (month === months) for (const key of Object.keys(legs)) delete legs[key];
  await advanceWorld(host, { months: 1 });
  console.log(`month ${month}`);
}
setTradeStageObserver(null);
const burgs = getWorldContext().pack.burgs;
const markets = getMarkets().map(market => ({
  i: market.i,
  centerPopulation: burgs[market.centerBurgId]?.population ?? null,
  state: burgs[market.centerBurgId]?.state ?? null
}));
const houses = getMerchantOrganizations().map(o => ({
  scale: o.scale,
  homeMarketId: o.homeMarketId,
  homeStateId: o.homeStateId,
  tradeRangeKm: o.tradeRangeKm
}));
writeFileSync(output, JSON.stringify({ input, legs, markets, houses }));
