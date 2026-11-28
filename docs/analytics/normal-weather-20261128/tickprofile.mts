/**
 * Where a measurement month's time goes (docs/analytics/normal-weather-20261128.md §9). Times every
 * measured tick step through the step observer: inclusive and exclusive (less its measured sub-steps)
 * wall-clock, and each month's total. With FMG_PROFILE_PROBE=1 it also runs basket.mts's two
 * observers (the money-flow recorder at every step's start and end, a flow tap on every good flow)
 * and times them apart, so the probe's own cost shows next to the simulation's.
 *
 *   FMG_SETTINGS='{"harvestVariability":0}' FMG_PROFILE_PROBE=1 npx tsx tickprofile.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 2);
const withProbe = process.env.FMG_PROFILE_PROBE === "1";
const host = createNodeSimulationHost();
const t0 = performance.now();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const loadMs = performance.now() - t0;

type Entry = { calls: number; inclusive: number; exclusive: number };
const steps = new Map<string, Entry>();
const stack: { label: string; start: number; child: number }[] = [];
let probeMs = 0;
let flowMs = 0;
let flowCount = 0;
const recorder = withProbe ? createMoneyFlowRecorder(getWorldContext) : null;
setTickStepObserver({
  enter(label) {
    if (recorder) {
      const s = performance.now();
      recorder.observer.enter(label);
      const cost = performance.now() - s;
      probeMs += cost;
      if (stack.length) stack[stack.length - 1].child += cost;
    }
    stack.push({ label, start: performance.now(), child: 0 });
  },
  exit(label) {
    const now = performance.now();
    const top = stack.pop();
    if (top && top.label === label) {
      const inclusive = now - top.start;
      const entry = steps.get(label) ?? { calls: 0, inclusive: 0, exclusive: 0 };
      entry.calls += 1;
      entry.inclusive += inclusive;
      entry.exclusive += inclusive - top.child;
      steps.set(label, entry);
      if (stack.length) stack[stack.length - 1].child += inclusive;
    }
    if (recorder) {
      const s = performance.now();
      recorder.observer.exit(label);
      const cost = performance.now() - s;
      probeMs += cost;
      // The recorder's work at a step's end runs inside its parent; keep it out of the parent's own time.
      if (stack.length) stack[stack.length - 1].child += cost;
    }
  }
});
if (withProbe) {
  // As basket.mts: a lookup and a sum per flow.
  const marketById = new Map(getMarkets().filter(Boolean).map(m => [m.i, m]));
  const tally: Record<string, number> = {};
  setGoodFlowObserver(flow => {
    const s = performance.now();
    flowCount++;
    const price = marketById.get(flow.marketId ?? -1)?.goods?.[flow.goodId]?.price ?? 0;
    const key = `${flow.category}:${flow.goodId}`;
    tally[key] = (tally[key] ?? 0) + flow.units * price;
    flowMs += performance.now() - s;
  });
}
const monthsOut: unknown[] = [];
for (let m = 1; m <= months; m++) {
  const start = performance.now();
  const probeBefore = probeMs;
  const flowBefore = flowMs;
  await advanceWorld(host, { months: 1 });
  if (recorder) {
    const s = performance.now();
    recorder.flush();
    probeMs += performance.now() - s;
  }
  monthsOut.push({ month: m, ms: performance.now() - start, probeMs: probeMs - probeBefore, flowMs: flowMs - flowBefore });
  console.log("month", m, Math.round((performance.now() - start) / 1000), "s");
  const top = [...steps.entries()]
    .map(([label, e]) => ({ label, ...e }))
    .sort((a, b) => b.exclusive - a.exclusive);
  writeFileSync(output, JSON.stringify({ withProbe, loadMs, months: monthsOut, probeMs, flowMs, flowCount, steps: top }));
}
process.exit(0);
