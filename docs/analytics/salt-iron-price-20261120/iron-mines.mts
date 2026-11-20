/**
 * Iron deposits and mines (docs/analytics/salt-iron-price-20261120.md): after `months` months, every
 * deposit yielding iron with its capacity, accessibility and whether a mine works it, and for each mine
 * the factors of its extraction share (getMineExtractionFactor) and its hiring share.
 *
 *   npx tsx docs/analytics/salt-iron-price-20261120/iron-mines.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/context/industry";
import {
  getMineDrainageFactor, getMineExtractionFactor, getMineHiringShare, getMineRequiredWorkers
} from "../../../src/extensions/economy/generators/mineOperations";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const months = Number(monthsArg ?? 1);
if (months > 0) await advanceWorld(host, { months });
const mineByDeposit = new Map(getMineOperations().map(m => [m.depositId, m]));
const smelterByDeposit = new Map(getSmelterOperations().map(s => [s.depositId, s]));
const rows = getMineralDeposits()
  .filter(d => d.yields.some(y => y.commodity === "iron"))
  .map(d => {
    const iron = d.yields.find(y => y.commodity === "iron")!;
    const m = mineByDeposit.get(d.i);
    const s = smelterByDeposit.get(d.i);
    return {
      i: d.i, primary: d.primaryCommodity, richness: d.richness, depth: d.depth, accessibility: d.accessibility,
      discovered: d.discovered, exhausted: d.exhausted, ironCapacityTons: iron.annualCapacityTons, reserveTons: iron.reserveTons,
      mine: m && {
        active: m.active, workers: m.workers, required: getMineRequiredWorkers(d), technology: m.technology,
        drainage: getMineDrainageFactor(m, d), fuelAccess: m.fuelAccess, tools: m.toolsInvestmentStock ?? 0,
        extraction: getMineExtractionFactor(m, d), hiring: getMineHiringShare(m, d), ironOutputTons: (m.annualOutputTons as Record<string, number>).iron ?? 0
      },
      smelter: s && { active: s.active, capacityTons: s.annualCapacityTons, workers: s.workers, technology: s.technology, yield: s.smeltingYield }
    };
  });
writeFileSync(output, JSON.stringify({ months, rows }, null, 1));
console.log(`iron deposits ${rows.length}, mined ${rows.filter(r => r.mine?.active).length}`);
