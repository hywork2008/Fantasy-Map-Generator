// The countryside's adults by livelihood and what they do (docs/analytics/labor-l6-20261231.md): the year-round work
// (farmLaborRequired), the adults free to leave (migratableAdults) and this year's young adults (children / 15),
// in population points, after the months given (measure:maps passes them; 1 settles the ledgers).
// Usage: npm run measure:maps -- --probe docs/analytics/labor-l6-20261231/ruralProbe.mts --out <dir> --months 1 <maps>
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getFarmLaborRequired, getMigratableAdults } from "../../../src/extensions/economy/economyContext";
import { getReservedAdultOutflowPoints } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, output, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
await advanceWorld(host, { months: Number(months) });

const { cells } = getWorldContext().pack;
const work = getFarmLaborRequired();
const free = getMigratableAdults();
const rows: Record<string, Record<string, number>> = {};
for (const cell of cells.i) {
  const adults = (cells.maleAdults?.[cell] ?? 0) + (cells.femaleAdults?.[cell] ?? 0);
  if (!cells.state[cell] || !(adults > 0)) continue;
  for (const key of ["all", `livelihood${cells.livelihood?.[cell] ?? 0}`]) {
    rows[key] ??= { cells: 0, adults: 0, work: 0, free: 0, young: 0 };
    const row = rows[key];
    row.cells += 1;
    row.adults += adults;
    row.work += work[cell] ?? 0;
    row.free += free[cell] ?? 0;
    row.young += getReservedAdultOutflowPoints(cells, cell);
  }
}
for (const row of Object.values(rows)) {
  for (const key of ["work", "free", "young"]) row[`${key}Share`] = row[key] / row.adults;
}
writeFileSync(output, `${JSON.stringify({ file: input, rows })}\n`);
process.exit(0);
