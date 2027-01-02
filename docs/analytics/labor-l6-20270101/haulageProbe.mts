// The rest of L6 (docs/plan/labor-per-good.md §11): each month, summed over the towns, the employment ledger with the
// freight and the wine sellers, and the markets' record they come from (townHaulageLedger.ts). Record-only code: the
// simulation is unchanged. Rows: { month, towns: {population points}, spread, haulage: {kg, liters a month} }.
// Peace, no caravan raids, normal weather.
//   FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/labor-l6-20270101/haulageProbe.mts \
//     --out <dir> --months 12 <maps>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/economyContext";
import { getBurgEmploymentComposition } from "../../../src/extensions/economy/generators/burgEmploymentComposition";
import { getBasicWorkersBreakdownByBurg } from "../../../src/extensions/economy/generators/craftWorkforce";
import { getMeanTownHaulage } from "../../../src/extensions/economy/generators/townHaulageLedger";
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

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(months); month++) {
  await advanceWorld(host, { months: 1 });
  const { burgs } = getWorldContext().pack;
  const basic = getBasicWorkersBreakdownByBurg(burgs);
  const towns: Record<string, number> = { population: 0 };
  const add = (key: string, value: number) => {
    towns[key] = (towns[key] ?? 0) + value;
  };
  const shares: number[] = [];
  const freightPer1000: number[] = [];
  for (const burg of burgs) {
    if (!burg?.i || burg.removed) continue;
    const c = getBurgEmploymentComposition(burg.i, basic);
    if (!c) continue;
    add("population", burg.population ?? 0);
    for (const key of ["marketLaborForce", "craft", "servants", "clergy", "construction", "residual"] as const) add(key, c[key]);
    for (const [key, value] of Object.entries(c.townServices)) add(`service_${key}`, value);
    shares.push(c.marketUnemployment);
    if ((burg.population ?? 0) >= 1) freightPer1000.push((1000 * c.townServices.freight) / burg.population!);
  }
  const at = (list: number[], q: number) => list.sort((a, b) => a - b)[Math.floor(q * (list.length - 1))];
  const haulage = { tradeKg: 0, buildingKg: 0, drinkLiters: 0 };
  for (const market of getMarkets()) {
    const mean = getMeanTownHaulage(market);
    haulage.tradeKg += mean.tradeKg;
    haulage.buildingKg += mean.buildingKg;
    haulage.drinkLiters += mean.drinkLiters;
  }
  const spread = { shares: [0.1, 0.5, 0.9].map(q => at(shares, q)), freight: [0.1, 0.5, 0.9].map(q => at(freightPer1000, q)) };
  appendFileSync(output, `${JSON.stringify({ month, towns, spread, haulage })}\n`);
}
process.exit(0);
