/**
 * Goods annual balance on a real map (docs/plan/goods-annual-balance.md §5): runs <months>, times each
 * month, and writes the ledger's JSON size and the world and per-state views of the last twelve
 * complete months.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/goods-annual-balance-20261123/check.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getEconomySlice, getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 13);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ times: number[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);

const times: number[] = run.state?.times ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  const t0 = performance.now();
  await advanceWorld(host, { months: 1 });
  times.push(Math.round(performance.now() - t0));
  console.log(`month ${month} ${times[times.length - 1]} ms`);
  await run.save(host, month, { times });
}
const ledgerBytes = JSON.stringify(getEconomySlice()?.goodsAnnualBalance ?? null).length;
const sliceBytes = JSON.stringify(getEconomySlice() ?? null).length;
const states = ((getWorldContext().pack?.states ?? []) as { i: number; removed?: boolean }[])
  .filter(state => state?.i && !state.removed)
  .map(state => state.i);
writeFileSync(
  output,
  JSON.stringify({
    input,
    settings,
    times,
    ledgerBytes,
    sliceBytes,
    world: getGoodsAnnualBalance(),
    states: Object.fromEntries(states.map(id => [id, getGoodsAnnualBalance({ scope: id })]))
  })
);
run.finish();
