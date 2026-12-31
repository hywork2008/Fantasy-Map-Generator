/**
 * Heads and hides a head after the farm larders change (docs/plan/great-famine-mortality.md §8): the farms feed their
 * stock on grain above what the families keep, and that line moved. Normal weather. Runs on the code before and after.
 *   npm run measure:maps -- --probe docs/analytics/great-famine-20261231/herds.mts --out <dir> --months 36 <maps>
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/economyContext";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const simulation = host.simulation as unknown as { worldSettings?: Record<string, string> };
simulation.worldSettings = { ...simulation.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0 });
writeFileSync(output, "");
const numbers = (value: unknown): number =>
  typeof value === "number" ? value : Array.isArray(value) ? value.reduce((sum: number, each) => sum + numbers(each), 0) : 0;
for (let month = 1; month <= Number(months); month++) {
  await advanceWorld(host, { months: 1 });
  const heads: Record<string, number> = {};
  for (const [key, stock] of Object.entries(getOrCreateFaunaStockTable() ?? {})) {
    const kind = key.split(":")[1];
    const cohorts = stock as unknown as Record<string, unknown>;
    heads[kind] = (heads[kind] ?? 0) + ["young", "breeding", "old", "juvenile", "adult", "elder"].reduce((sum, part) => sum + numbers(cohorts[part]), 0);
  }
  let ownGrain = 0;
  for (const row of Object.values(getOrCreateLivestockFeedTable() ?? {})) ownGrain += (row as { ownGrainFeedKg?: number }).ownGrainFeedKg ?? 0;
  const world = getWorldContext();
  const goods = Object.fromEntries(
    getGoods()
      .filter(good => ["Hides", "Leather", "Wool", "Meat", "Fodder"].includes(good.name))
      .map(good => [good.name, getMarkets().reduce((sum, market) => sum + (market?.goods[good.i]?.stock ?? 0), 0)])
  );
  const people = Array.from(world.pack.cells.pop).reduce((sum, points) => sum + points, 0) * world.populationRate;
  appendFileSync(output, `${JSON.stringify({ month, people, heads, ownGrain, goods, sample: month === 1 ? Object.values(getOrCreateFaunaStockTable() ?? {})[0] : undefined })}\n`);
  console.log(`month ${month}`);
}
process.exit(0);
