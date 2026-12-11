// The ways between the iron markets with ingots to spare and the short markets beyond them (docs/plan/iron-supply.md
// §24): after a month, for each given exporter → importer, the trade route's days, km, freight km, its legs by way
// (road, river, sea) in km, the Iron Ingot's shipment-rule day limit on that route, and the merchant house gate
// (`explainMarketTradeRefusal`). Reads the trade pass's travel routes by wrapping its per-good collection.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json> <exporter,...> <importer,...>
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import {
  getGoodMaxTradeDurationDays,
  getRouteFreightModeFactor
} from "../../../src/extensions/economy/generators/tradeOpportunityEstimator";
import { getSegmentDistanceMapUnits } from "../../../src/extensions/economy/generators/tradeRouteDuration";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, exporterList, importerList] = process.argv.slice(2);
const exporters = exporterList.split(",").map(Number);
const importers = importerList.split(",").map(Number);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const ingot = getGoods().find(good => good.name === "Iron Ingot")!;
const markets = Markets as any;
let travelRoutes: any;
const collect = markets.collectGlobalTradeOpportunitiesForGood.bind(markets);
markets.collectGlobalTradeOpportunitiesForGood = (good: unknown, ctx: any, ...rest: unknown[]) => {
  travelRoutes ??= ctx.travelRoutes;
  return collect(good, ctx, ...rest);
};
await advanceWorld(host, { days: 31 });

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
const scale = (getWorldContext() as any).distanceScale ?? 1;
const byId = new Map(getMarkets().filter(Boolean).map(market => [market!.i, market!]));
const rows = [];
for (const exporterId of exporters) {
  for (const importerId of importers) {
    const route = travelRoutes?.[exporterId]?.[importerId];
    if (!route) {
      rows.push({ exporterId, importerId, route: null });
      continue;
    }
    const legs: Record<string, number> = {};
    for (const segment of route.segments ?? []) {
      const km = segment.points?.length ? getSegmentDistanceMapUnits({ points: segment.points }) * scale : 0;
      legs[segment.type] = round((legs[segment.type] ?? 0) + km);
    }
    const exporter = byId.get(exporterId);
    const importer = byId.get(importerId);
    rows.push({
      exporterId,
      importerId,
      days: round(route.durationDays),
      km: round(route.distanceKm),
      freightKm: round(route.freightKm),
      legs,
      freightModeFactor: round(getRouteFreightModeFactor(route.segments ?? []), 3),
      ingotMaxDays: round(getGoodMaxTradeDurationDays(ingot, route.segments)),
      houseRefusal:
        exporter && importer ? (markets.explainMarketTradeRefusal?.(exporter, importer, route.durationDays, { metal: true }) ?? null) : null
    });
  }
}
writeFileSync(output, JSON.stringify(rows, null, 1));
