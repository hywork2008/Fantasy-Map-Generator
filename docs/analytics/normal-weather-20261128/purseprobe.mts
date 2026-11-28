/**
 * Coin left out of basket.mts `totals` (docs/analytics/normal-weather-20261128.md §8): every month, the
 * holders of observeViews.mts plus the lords' and parishes' purses (`lordPurses`, lords-share.md §2.3).
 *
 *   FMG_SETTINGS='{"harvestVariability":0}' npx tsx purseprobe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 6);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const recorder = createMoneyFlowRecorder(getWorldContext);
setTickStepObserver(recorder.observer);
const purses = () => {
  const out = { lord: 0, parish: 0, province: 0, other: 0 };
  for (const [key, v] of Object.entries(getLordPurses())) {
    const kind = key.split(":")[0];
    if (kind === "holding") out.lord += v;
    else if (kind === "parish" || kind === "province") out[kind] += v;
    else out.other += v;
  }
  return out;
};
const snaps: unknown[] = [{ month: 0, totals: recorder.totals(), purses: purses() }];
for (let m = 1; m <= months; m++) {
  await advanceWorld(host, { months: 1 });
  snaps.push({ month: m, totals: recorder.totals(), purses: purses() });
  console.log("month", m);
  writeFileSync(output, JSON.stringify({ snaps }));
}
process.exit(0);
