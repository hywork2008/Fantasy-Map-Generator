// docs/plan/labor-per-good.md §11 L6: each month, the towns' employment ledger (getBurgEmploymentComposition) summed
// over the map with the spread of the towns' share without work, and the totals of the State employment overview,
// counted here as refreshStateEmploymentOverview counts them: its module opens a dialog and does not load in Node. L6 changes no simulation state.
// Rows: { month, towns: { <sums in population points> }, shares: [10%, 50%, 90%], negative, states: { <people> } }.
// Peace, no caravan raids, normal weather.
//   FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/labor-l6-20261231/employmentProbe.mts \
//     --out <dir> --months 12 <maps>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMigratableAdults } from "../../../src/extensions/economy/economyContext";
import { getBurgEmploymentComposition } from "../../../src/extensions/economy/generators/burgEmploymentComposition";
import { getBasicWorkersBreakdownByBurg } from "../../../src/extensions/economy/generators/craftWorkforce";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getEconomyRegionProfile } from "../../../src/simulation/economyRegion";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const simulation = host.simulation as unknown as { worldSettings?: Record<string, string> };
simulation.worldSettings = { ...simulation.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0 });

const FIELDS = [
  "adults",
  "householdCare",
  "marketLaborForce",
  "administration",
  "mining",
  "smelting",
  "quarrying",
  "construction",
  "craft",
  "servants",
  "clergy",
  "craftServices",
  "residual"
] as const;

writeFileSync(output, `${JSON.stringify({ header: true, file: input, region: getEconomyRegionProfile() })}\n`);
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  const { pack, populationRate } = getWorldContext();
  const { burgs, cells } = pack;
  const basic = getBasicWorkersBreakdownByBurg(burgs);
  const towns: Record<string, number> = { count: 0, population: 0, townServices: 0, withoutWork: 0 };
  const shares: number[] = [];
  let negative = 0;
  for (const burg of burgs) {
    if (!burg?.i || burg.removed) continue;
    const c = getBurgEmploymentComposition(burg.i, basic);
    if (!c) continue;
    towns.count += 1;
    towns.population += burg.population ?? 0;
    towns.townServices += c.townServices.total;
    towns.withoutWork += Math.max(0, c.residual);
    for (const field of FIELDS) towns[field] = (towns[field] ?? 0) + c[field];
    shares.push(c.marketUnemployment);
    if (c.residual < -0.5) negative += 1;
  }
  shares.sort((a, b) => a - b);
  const states = { ruralPopulation: 0, ruralSurplus: 0, urbanPopulation: 0, urbanSurplus: 0 };
  const migratable = getMigratableAdults();
  for (const cell of cells.i) {
    if (!cells.state[cell]) continue;
    states.ruralPopulation += ((cells.maleAdults?.[cell] ?? 0) + (cells.femaleAdults?.[cell] ?? 0)) * populationRate;
    states.ruralSurplus += (migratable[cell] ?? 0) * populationRate;
  }
  for (const burg of burgs) {
    const c = burg?.i && !burg.removed && burg.state ? getBurgEmploymentComposition(burg.i, basic) : null;
    if (!c) continue;
    states.urbanPopulation += c.marketLaborForce * populationRate;
    states.urbanSurplus += Math.max(0, c.residual) * populationRate;
  }
  const spread = [0.1, 0.5, 0.9].map(at => shares[Math.floor(at * (shares.length - 1))]);
  appendFileSync(output, `${JSON.stringify({ month, towns, shares: spread, negative, states })}\n`);
}
process.exit(0);
