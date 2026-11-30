/**
 * Where the markets' grain goes (docs/analytics/grain-surplus-20261125.md): runs <months> and records,
 * each month and summed over markets, what the market bought from farmers, what its granary holds by
 * age and over the cap, what spoiled, the demand the purchase cap is built from, and the farm larders.
 * Ends with the goods annual balance.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/grain-surplus-20261125/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { getRuralHouseholdFoodStock } from "../../../src/extensions/economy/context/agriculture";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

type Row = Record<string, number>;
const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 24);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ rows: Row[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const value of values) total += Number.isFinite(value) ? value : 0;
  return Math.round(total * 100) / 100;
};

function snapshot(month: number): Row {
  const ledgers = getMarkets()
    .map(m => m?.foodLedger)
    .filter(l => l !== undefined);
  const inventories = ledgers.flatMap(l => Object.values(l.stapleCropInventories ?? {}));
  const year = (values: number[] | undefined) => sum((values ?? []).map(v => Math.max(0, v)));
  return {
    month,
    bought: sum(ledgers.map(l => l.foodProduced)),
    unsold: sum(ledgers.map(l => l.unsoldHarvest ?? 0)),
    spoiled: sum(ledgers.map(l => l.storageSpoiled ?? 0)),
    age0: sum(inventories.map(i => i.age0)),
    age1: sum(inventories.map(i => i.age1)),
    age2: sum(inventories.map(i => i.age2)),
    age3: sum(inventories.map(i => i.age3 ?? 0)),
    overflow: sum(inventories.map(i => i.overflow)),
    exportable: sum(ledgers.map(l => l.exportable)),
    exportReserve: sum(ledgers.map(l => l.exportReserve ?? 0)),
    urbanNeed: sum(ledgers.map(l => l.urbanNeed)),
    brewingYear: sum(ledgers.map(l => l.brewingGrainDemand ?? 0)),
    outflowYear: sum(ledgers.map(l => year(l.outflowByMonth))),
    offeredYear: sum(ledgers.map(l => year(l.offeredIntakeByMonth))),
    larders: sum(getRuralHouseholdFoodStock())
  };
}

const rows: Row[] = run.state?.rows ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  rows.push(snapshot(month));
  const r = rows[rows.length - 1];
  console.log(`month ${month} bought ${r.bought} spoiled ${r.spoiled} overflow ${r.overflow} stock ${r.age0 + r.age1 + r.age2 + r.age3}`);
  await run.save(host, month, { rows });
}
writeFileSync(output, JSON.stringify({ input, rows, world: getGoodsAnnualBalance() }));
