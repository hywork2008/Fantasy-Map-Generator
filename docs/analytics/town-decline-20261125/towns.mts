/**
 * Why the town people fall every month under the England c.1300 grain ration
 * (docs/analytics/town-decline-20261125.md): each month, every burg's people by age band,
 * foodSecurity, discontent and capacity, so the fall can be split by town and by cause.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/town-decline-20261125/towns.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

type Burgs = Record<string, number[]>;
const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 24);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ months: Burgs[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
await host.prepare();
setMarketSettings(settings);

const r3 = (n: number | undefined) => Math.round((Number.isFinite(n) ? (n as number) : 0) * 1000) / 1000;

/** id → [population, children, maleAdults, femaleAdults, elders, foodSecurity, discontent, capacity, effectiveCapacity, market, waterSecurity] in points. */
function snapshot(): Burgs {
  const { pack } = getWorldContext();
  const out: Burgs = {};
  for (const b of pack.burgs ?? []) {
    if (!b?.i || b.removed) continue;
    const d = b.demographics;
    out[b.i] = [
      r3(b.population),
      r3(d?.children),
      r3(d?.maleAdults),
      r3(d?.femaleAdults),
      r3(d?.elders),
      r3(typeof b.foodSecurity === "number" ? b.foodSecurity : -1),
      r3(b.discontent as number | undefined),
      r3(d?.capacity),
      r3(d?.effectiveCapacity),
      b.market ?? -1,
      r3(typeof b.waterSecurity === "number" ? b.waterSecurity : -1)
    ];
  }
  return out;
}

const state = run.state ?? { months: [snapshot()] };
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  state.months.push(snapshot());
  const total = Object.values(state.months[state.months.length - 1]).reduce((s, v) => s + v[0], 0);
  console.log(`month ${month} town points ${r3(total)}`);
  await run.save(host, month, state);
}
const { populationRate = 1000, urbanization = 1 } = getWorldContext();
writeFileSync(output, JSON.stringify({ input, populationRate, urbanization, months: state.months }));
