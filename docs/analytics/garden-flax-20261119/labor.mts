/**
 * Where the farm families' home textile work runs out (docs/plan/garden-flax-hemp.md): per month,
 * summed over markets, the workers the home textiles need (required), the reserved textile workers, the adults left after farm work, the capacity
 * (the smaller, as ruralTextileProduction.ts) and the work the month's home production used.
 *   npx tsx docs/analytics/garden-flax-20261119/labor.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getFarmLaborRequired, getHouseholdTextileWorkers } from "../../../src/extensions/economy/context/agriculture";
import { getMarketCellColumn } from "../../../src/extensions/economy/context/cellTables";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { isGoodEnabled } from "../../../src/extensions/economy/generators/goods-generator";
import { getRuralTextileRequiredWorkers } from "../../../src/extensions/economy/generators/textileHouseholdPolicy";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const rows: Record<string, number>[] = [];
for (let month = 1; month <= Number(monthsArg ?? 12); month++) {
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const cells = world.pack.cells;
  const workers = getHouseholdTextileWorkers();
  const farm = getFarmLaborRequired();
  const column = getMarketCellColumn();
  const rate = Math.max(1, world.populationRate || 1);
  let reserved = 0, free = 0, capacity = 0, adults = 0, farmWork = 0, required = 0;
  const goods = getGoods().filter(isGoodEnabled);
  for (const cell of cells.i) {
    if (cells.h[cell] < 20 || !column[cell]) continue;
    const r = Math.max(0, workers[cell] ?? 0);
    const a = (Math.max(0, cells.maleAdults?.[cell] ?? 0) + Math.max(0, cells.femaleAdults?.[cell] ?? 0)) * rate;
    const other = Math.max(0, (farm[cell] ?? 0) * rate - r);
    required += getRuralTextileRequiredWorkers(world, cell, goods);
    reserved += r; adults += a; farmWork += (farm[cell] ?? 0) * rate;
    free += Math.max(0, a - other);
    capacity += Math.min(r, Math.max(0, a - other));
  }
  let used = 0, reportedCapacity = 0;
  for (const m of getMarkets()) {
    used += m.ruralTextileProduction?.laborUsed ?? 0;
    reportedCapacity += m.ruralTextileProduction?.laborCapacity ?? 0;
  }
  rows.push({ month, adults, farmWork, required, reserved, free, capacity, reportedCapacity, used });
  console.log(JSON.stringify(rows.at(-1)));
}
writeFileSync(output, JSON.stringify({ input, rows }));
