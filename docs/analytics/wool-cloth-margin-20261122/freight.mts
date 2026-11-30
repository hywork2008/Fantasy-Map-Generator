/**
 * What carrying Wool Cloth between two markets costs, for every pair with a route: freight
 * (getTransportCost), port storage, and the export tax and import duty rates, with the journey's
 * days and km and the reach refusal. Costs per lot; prices are those of the last month run.
 *   npx tsx docs/analytics/wool-cloth-margin-20261122/freight.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import {
  explainMarketTradeRefusal,
  VILLAGE_LIMIT_FREE_WOOL_GOODS
} from "../../../src/extensions/economy/generators/merchantOrganizations";
import { expectedPortStorageUnitCost } from "../../../src/extensions/economy/generators/portWarehouses";
import { getGoodCargoSlotsPerUnit } from "../../../src/extensions/economy/generators/tradeCargo";
import { getTransportCost } from "../../../src/extensions/economy/generators/tradeOpportunityEstimator";
import { isHighValueTradeGood } from "../../../src/extensions/economy/generators/luxuryTiers";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
await advanceWorld(host, { months: Number(monthsArg ?? 2) });

const ctx = getWorldContext();
const m = Markets as unknown as Record<string, (...args: unknown[]) => unknown>;
const routes = m.getCachedMarketTradeRoutes.call(Markets) as Record<
  number,
  Record<number, { durationDays: number; distanceKm: number; distance: number; segments: { type: string }[] }>
>;
const mapDiagonal = Math.hypot(ctx.graphWidth, ctx.graphHeight) || 1;
const rows: unknown[] = [];
for (const name of ["Wool Cloth", "Wool"]) {
  const good = getGoods().find(g => g.name === name)!;
  const cargo = { wool: VILLAGE_LIMIT_FREE_WOOL_GOODS.has(name), highValue: isHighValueTradeGood(good) };
  for (const ex of getMarkets()) {
    for (const im of getMarkets()) {
      if (ex.i === im.i) continue;
      const route = routes[ex.i]?.[im.i];
      if (!route) continue;
      const exC = ctx.pack.burgs[ex.centerBurgId];
      const imC = ctx.pack.burgs[im.centerBurgId];
      const waitDays = m.getExpectedLoadingWaitDays.call(Markets, route) as number;
      rows.push({
        good: name,
        ex: ex.i,
        im: im.i,
        days: route.durationDays,
        km: route.distanceKm,
        modes: [...new Set(route.segments.map(s => s.type))].join("+"),
        transport: getTransportCost(route.distance, mapDiagonal, good, route.segments as never),
        portStorage: expectedPortStorageUnitCost(route.segments as never, getGoodCargoSlotsPerUnit(good), waitDays),
        exportTaxRate: m.getTradeExportTax.call(Markets, exC, imC),
        importDutyRate: m.getImportDuty.call(Markets, exC, imC),
        exPrice: ex.goods[good.i]?.price ?? null,
        imPrice: im.goods[good.i]?.price ?? null,
        value: good.value,
        refusal: explainMarketTradeRefusal(ex, im, route.durationDays, cargo)
      });
    }
  }
}
writeFileSync(output, JSON.stringify({ input, rows }));
console.log("rows", rows.length);
