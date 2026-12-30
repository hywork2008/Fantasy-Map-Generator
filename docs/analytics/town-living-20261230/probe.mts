/**
 * How each town lives (docs/plan/living-shortfall-penalties.md §2): every month, each town's purse against its food and
 * fuel, what it got of its food, clothes and blankets, and the food and cold signals that demography reads. One JSON
 * object: { towns: { id: name... }, months: [{ month, rows: [[...]] }] }, the columns in COLUMNS.
 *
 *   npm run measure:maps -- --probe docs/analytics/town-living-20261230/probe.mts --out <dir> --ext json <maps>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getBurgAverageMonthlyFuelCost } from "../../../src/extensions/economy/generators/heating";
import { getBurgMonthlyFoodBill } from "../../../src/extensions/economy/generators/burgFoodNeed";
import * as losses from "../../../src/generators/populationLossTracker";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0 });
const COLUMNS = ["id", "people", "purse", "foodBill", "fuelBill", "treasury", "foodSecurity", "coldExposure", "waterSecurity", "clothesNeed", "clothesGot", "blanketNeed", "blanketGot", "textileBudgetLeft"];
const round = (value: number) => Number((value ?? 0).toPrecision(5));
const months: unknown[] = [];
for (let month = 1; month <= Number(monthsArg); month++) {
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const got = new Map<number, number[]>();
  const rural = [0, 0, 0, 0, 0];
  for (const market of getMarkets().filter(Boolean)) {
    for (const [at, ledger] of [[0, market.textileLedger], [2, market.blanketLedger]] as const)
      for (const buyer of ledger?.settlementDiagnostics?.buyers ?? []) {
        const row = buyer.burgId === null ? rural : (got.get(buyer.burgId) ?? [0, 0, 0, 0, 0]);
        row[at] += buyer.need;
        row[at + 1] += buyer.supplied;
        if (at === 2) row[4] += buyer.remainingBudget;
        if (buyer.burgId !== null) got.set(buyer.burgId, row);
      }
  }
  const rows = world.pack.burgs
    .filter(burg => burg?.i && !burg.removed && burg.market)
    .map(burg => {
      const market = getMarkets().find(candidate => candidate?.i === burg.market);
      return [
        burg.i,
        (burg.population ?? 0) * world.populationRate * world.urbanization,
        getHouseholdWealth(burg.i),
        market ? getBurgMonthlyFoodBill(burg, market) : 0,
        market ? getBurgAverageMonthlyFuelCost(burg, market) : 0,
        burg.treasury ?? 0,
        burg.foodSecurity ?? 1,
        burg.coldExposure ?? 0,
        burg.waterSecurity ?? 0,
        ...(got.get(burg.i!) ?? [0, 0, 0, 0, 0])
      ].map(value => round(Number(value)));
    });
  const temperature = world.pack.burgs.filter(burg => burg?.i).length;
  months.push({ month, rows, rural: rural.map(round), towns: temperature, heat: getMarkets().filter(Boolean).map(m => [m.i, m.heatingLedger?.effectiveTemperature, m.heatingLedger?.unmetHeating, m.heatingLedger?.heatingDemand]) });
  console.log(`month ${month}`);
}
const report = Object.fromEntries(Object.entries(losses).filter(([, value]) => typeof value !== "function"));
writeFileSync(output, JSON.stringify({ columns: COLUMNS, months, losses: report, populationLoss: (host as unknown as { simulation: { populationLoss?: unknown } }).simulation.populationLoss }));
process.exit(0);
