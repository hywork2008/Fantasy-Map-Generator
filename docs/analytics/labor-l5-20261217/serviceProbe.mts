// docs/plan/labor-per-good.md §10 L5: each month, per town, the employment ledger's (getBurgEmploymentComposition)
// craftsmen, the services counted from the townspeople's use of them (townServices), and the craftsmen × the ratio
// (craftServices) it keeps to compare. L5 changes no simulation state, so the run is L4's.
// Rows: { month, towns: [[burgId, population, craft, craftServices, laundry, barbering, waterCarrying, portage,
//   marketLaborForce, residual]] }. Units: population points.
// Peace, no caravan raids, normal weather, as laborProbe.mts (labor-l2-20261217).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgEmploymentComposition } from "../../../src/extensions/economy/generators/burgEmploymentComposition";
import { getBasicWorkersBreakdownByBurg } from "../../../src/extensions/economy/generators/craftWorkforce";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on",
  ...JSON.parse(process.env.PROBE_WORLD_SETTINGS || "{}")
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const burgs = getWorldContext().pack.burgs as any[];
  const basic = getBasicWorkersBreakdownByBurg(burgs);
  const towns: unknown[] = [];
  for (const burg of burgs) {
    if (!burg?.i || burg.removed) continue;
    const c = getBurgEmploymentComposition(burg.i, basic);
    if (!c) continue;
    const s = c.townServices;
    towns.push([
      burg.i,
      burg.population,
      c.craft,
      c.craftServices,
      s.laundry,
      s.barbering,
      s.waterCarrying,
      s.portage,
      c.marketLaborForce,
      c.residual
    ]);
  }
  appendFileSync(output, `${JSON.stringify({ month, towns })}\n`);
}
process.exit(0);
