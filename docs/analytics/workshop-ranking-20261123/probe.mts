/**
 * Town workshop profit ranking and idle labour (merchant-production-orders-20261123.md §3): runs the
 * map for <months> and, in the last <recorded> months, records every ranking step of every town
 * (each feasible goal's gain, ranking key and workers, and the chosen goal), and by town the craft
 * workforce, the work charged and left unused, the steps against the step cap and why the loop ended,
 * and the market's merchant orders.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/workshop-ranking-20261123/probe.mts <map.fmg> <out.json> <months> [recorded]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
import {
  type RankedGoal,
  setProductionRankingObserver
} from "../../../src/extensions/economy/generators/production-generator";

const [input, output, monthsArg, recordedArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 13);
const recorded = Number(recordedArg ?? 1);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ snaps: unknown[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const nameById = new Map(getGoods().map(g => [g.i, g.name]));
const snaps: unknown[] = run.state?.snaps ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  const record = month > months - recorded;
  const steps: Record<number, { phase: string; phaseStartStep: number; workersLeft: number; chosen: string | null; goals: (RankedGoal & { good: string })[] }[]> =
    {};
  setProductionRankingObserver(
    record
      ? step => {
          (steps[step.burgId] ??= []).push({
            phase: step.phase,
            phaseStartStep: step.phaseStartStep,
            workersLeft: step.workersLeft,
            chosen: step.chosen === null ? null : (nameById.get(step.chosen) ?? String(step.chosen)),
            goals: step.goals.map(goal => ({ ...goal, good: nameById.get(goal.goodId) ?? String(goal.goodId) }))
          });
        }
      : null
  );
  await advanceWorld(host, { months: 1 });
  setProductionRankingObserver(null);
  console.log(`month ${month}`);
  if (!record) {
    await run.save(host, month, { snaps });
    continue;
  }
  const world = getWorldContext();
  const rate = world.populationRate ?? 1000;
  const urbanization = world.urbanization ?? 1;
  const burgById = new Map((world.pack.burgs as any[]).filter(b => b?.i && !b.removed).map(b => [b.i, b]));
  const towns = (getUrbanCraftCapacityRecords() as any[]).map(rec => {
    const b = burgById.get(rec.burgId);
    const loop = (rec.productionDiagnostics?.rows ?? []).filter((row: any) => row.stage === "loop");
    return {
      i: rec.burgId,
      market: rec.marketId,
      populationPoints: b?.population ?? 0,
      population: (b?.population ?? 0) * rate * urbanization,
      workforce: rec.workforcePoints,
      charged: rec.chargedPoints,
      unused: rec.unusedPoints,
      steps: rec.productionDiagnostics?.steps ?? 0,
      maxSteps: rec.productionDiagnostics?.maxSteps ?? 0,
      loopEnd: loop.map((row: any) => row.primary ?? "decisionNone"),
      ranking: steps[rec.burgId] ?? []
    };
  });
  const orders = Object.fromEntries(
    getMarkets()
      .filter(Boolean)
      .map(m => [
        m.i,
        Object.fromEntries(
          Object.entries(m.merchantOrderLots ?? {}).map(([id, lots]) => [nameById.get(Number(id)) ?? id, lots])
        )
      ])
  );
  snaps.push({ month, towns, orders });
  await run.save(host, month, { snaps });
}
writeFileSync(output, JSON.stringify({ input, months, snaps }));
