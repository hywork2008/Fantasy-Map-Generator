// The rural livestock and its work by kind (docs/analytics/rural-slack-20270101.md): heads by species, and the days
// a year `calculateHusbandryDemand` asks for care, hay, slaughter and crop residues. Reads a map as loaded.
// Usage: npm run measure:maps -- --probe docs/analytics/rural-slack-20270101/herdProbe.mts --out <dir> --months 1 <maps>
import { readFileSync, writeFileSync } from "node:fs";
import { getOrCreateFaunaStockTable, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { WORKABLE_DAYS_PER_ADULT } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { calculateHusbandryDemand } from "../../../src/extensions/economy/generators/husbandry";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const world = getWorldContext();
const { cells } = world.pack;
const inState = (cell: number) => cells.state[cell] && (cells.pop[cell] ?? 0) > 0;

const heads: Record<string, number> = {};
const breeding: Record<string, number> = {};
for (const [key, herd] of Object.entries(getOrCreateFaunaStockTable() ?? {})) {
  const [cell, species] = [Number(key.slice(0, key.indexOf(":"))), key.slice(key.indexOf(":") + 1)];
  if (!inState(cell)) continue;
  heads[species] = (heads[species] ?? 0) + herd.young + herd.breeding + herd.old;
  breeding[species] = (breeding[species] ?? 0) + herd.breeding;
}
const days = { care: 0, hay: 0, slaughter: 0, residue: 0 };
let people = 0;
for (const cell of cells.i) {
  if (!inState(cell)) continue;
  people += cells.pop[cell] * world.populationRate;
  const demand = calculateHusbandryDemand(world, cell);
  days.care += (demand.careWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT;
  days.hay += (demand.hayWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT;
  days.slaughter += (demand.slaughterWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT;
  days.residue += (demand.residueWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT;
}
writeFileSync(output, `${JSON.stringify({ file: input, people, heads, breeding, days })}\n`);
process.exit(0);
