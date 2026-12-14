// How the towns' people are employed (docs/plan/town-employment-and-poor.md E0). Each month, per town: from the
// display-only labour ledger (`getBurgEmploymentComposition`, burgEmploymentComposition.ts) the adults, household
// care, the market labour force, the sectors' workers, the service demand and the residual; from the production end
// (`setBurgProductionEndObserver`) the craft workforce and the points the workshops used; the town's people, its
// household wealth and treasury.
// Rows: { month, towns: [[burgId, population, adults, householdCare, marketLaborForce, administration, mining,
// smelting, quarrying, construction, trade, strategicIndustry, craft, serviceDemand, residual, craftWorkforce,
// craftUsed, householdWealth, treasury, craftServices, marketUnemployment]] } (the last two since the ledger's E1 fix). Units are population points (burg.population) unless the ledger says
// otherwise.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS, world settings from
// PROBE_WORLD_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getBurgEmploymentComposition } from "../../../src/extensions/economy/generators/burgEmploymentComposition";
import { setBurgProductionEndObserver } from "../../../src/extensions/economy/generators/production-generator";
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

const round = (value: number, digits = 3) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
let craft = new Map<number, [number, number]>();
setBurgProductionEndObserver(event => craft.set(event.burgId, [event.workforce, event.used]));

writeFileSync(output, `${JSON.stringify({ header: true, file: input, world: process.env.PROBE_WORLD_SETTINGS })}\n`);
for (let month = 1; month <= months; month++) {
  craft = new Map();
  await advanceWorld(host, { months: 1 });
  const towns: number[][] = [];
  for (const burg of getWorldContext().pack.burgs as any[]) {
    if (!burg?.i || burg.removed) continue;
    const c = getBurgEmploymentComposition(burg.i);
    if (!c) continue;
    const [workforce, used] = craft.get(burg.i) ?? [0, 0];
    towns.push(
      [
        burg.i,
        burg.population || 0,
        c.adults,
        c.householdCare,
        c.marketLaborForce,
        c.administration,
        c.mining,
        c.smelting,
        c.quarrying,
        c.construction,
        c.trade,
        c.strategicIndustry,
        c.craft,
        c.serviceDemand,
        c.residual,
        workforce,
        used,
        getHouseholdWealth(burg.i),
        burg.treasury ?? 0,
        c.craftServices ?? 0,
        c.marketUnemployment
      ].map(value => round(value))
    );
  }
  appendFileSync(output, `${JSON.stringify({ month, towns })}\n`);
  console.error(`[employment] month ${month}`);
}
setBurgProductionEndObserver(null);
process.exit(0);
