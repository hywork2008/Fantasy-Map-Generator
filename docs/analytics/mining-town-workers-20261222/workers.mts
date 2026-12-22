// The mining towns' people against the crews their mines and smelters hire (docs/analytics/mining-town-workers-20261222.md).
// At each checkpoint, for every mining town: its people and adults, and for each mine and smelter that belongs to it the
// crew at full staffing, the share of it hired at the site's prices (hiringShare) and the crew now, all in real people
// (getExtractionStaffing). Also the market's adults left by the towns' own slots, which the crews are drawn from.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <month,month,...>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getMineOperations, getMineralDeposits, getSmelterOperations, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getExtractionStaffing } from "../../../src/extensions/economy/generators/basicEmployment";
import { MINING_TOWN_GROUP } from "../../../src/generators/burgDemographics";
import { getBurgDemographics } from "../../../src/generators/demographicTransfer";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, checkpoints] = process.argv.slice(2);
const months = checkpoints.split(",").map(Number);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
writeFileSync(output, "");

const report = (month: number) => {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1);
  const staffing = getExtractionStaffing();
  const deposits = new Map(getMineralDeposits().map(d => [d.i, d]));
  const mines = new Map(getMineOperations().map(m => [m.i, m]));
  const smelters = new Map(getSmelterOperations().map(s => [s.i, s]));
  const towns = [];
  for (const town of world.pack.burgs) {
    if (!town?.i || town.removed || town.group !== MINING_TOWN_GROUP) continue;
    const demo = getBurgDemographics(town);
    const market = staffing.get(town.market ?? 0);
    const sites = (market?.rows ?? [])
      .filter(row => (row.kind === "mine" ? mines.get(row.id)?.burgId : smelters.get(row.id)?.burgId) === town.i)
      .map(row => ({
        kind: row.kind,
        id: row.id,
        type: deposits.get(row.depositId)?.type,
        crew: Math.round(row.crewPoints * rate),
        hiringShare: Number(row.hiringShare.toFixed(3)),
        workers: Math.round(row.workerPoints * rate)
      }));
    towns.push({
      burgId: town.i,
      marketId: town.market,
      people: Math.round((town.population ?? 0) * rate),
      adults: Math.round((demo.maleAdults + demo.femaleAdults) * rate),
      marketAdultsFree: Math.round((market?.adults ?? 0) * rate),
      marketCrewNow: Math.round((market?.rows ?? []).reduce((s, r) => s + r.workerPoints, 0) * rate),
      sites
    });
  }
  appendFileSync(output, `${JSON.stringify({ month, towns })}\n`);
};

let done = 0;
for (const month of months) {
  if (month > done) await advanceWorld(host, { months: month - done });
  done = month;
  report(month);
}
