/**
 * Why town cargo waits in port for a hull while hulls lie free (docs/plan/shipbuilding-viability.md §9.7 4).
 * Advances a world and writes one JSON line per counted wait (`setTownHullWaitObserver`): the cargo's
 * slots, whether the whole reservation failed, and the free hulls at the port town and its market.
 * Usage: tsx scripts/diagnoseTownHullWaits.mts <archive.fmg> <output.jsonl> [months=12]
 * Raids off, harvest variability 0, FMG_CONFLICT_AUTONOMY as in auditShipEarnings.mts.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { setTownHullWaitObserver } from "../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { setMarketSettings } from "../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "./lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "12"] = process.argv.slice(2);
const months = Number(length);
if (!input || !output || !Number.isSafeInteger(months) || months < 1)
  throw new Error("Usage: diagnoseTownHullWaits.mts <archive.fmg> <output.jsonl> [months=12]");

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: Number(process.env.FMG_HARVEST_VARIABILITY ?? 0) });

setTownHullWaitObserver(event => {
  appendFileSync(output, `${JSON.stringify({ date: [sim.currentYear, sim.currentMonth, sim.currentDay], ...event })}\n`);
});
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  console.error(`[town-hull-waits] month ${month}`);
}
setTownHullWaitObserver(null);
