// What the herds' care and its hands give, month by month (docs/analytics/rural-slack-20270101.md §10): the milk and
// wool made, the heads, the share of the care that was done, the days of livestock work and the adults free to leave.
// Cells of States with rural people. Peace, no caravan raids, normal weather.
// Usage: FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/rural-slack-20270101/careProbe.mts \
//   --out <dir> --months 12 <maps>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  getHusbandryMonthlyWorkDays,
  getMigratableAdults,
  getOrCreateFaunaStockTable
} from "../../../src/extensions/economy/economyContext";
import { getMilkOutput } from "../../../src/extensions/economy/generators/dairy";
import { getHusbandryCareFactor } from "../../../src/extensions/economy/generators/husbandry";
import { getWoolOutput } from "../../../src/extensions/economy/generators/woolProduction";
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
  const { pack, populationRate: rate } = getWorldContext();
  const { cells } = pack;
  const herds = getOrCreateFaunaStockTable() ?? {};
  const days = getHusbandryMonthlyWorkDays();
  const free = getMigratableAdults();
  const row: Record<string, number> = { month, people: 0, adults: 0, free: 0, livestockDays: 0, milk: 0, wool: 0 };
  let herdHeads = 0;
  let caredHeads = 0;
  let shortHeads = 0;
  for (const cell of cells.i) {
    if (!cells.state[cell] || !(cells.pop[cell] > 0)) continue;
    row.people += cells.pop[cell] * rate;
    row.adults += ((cells.maleAdults?.[cell] ?? 0) + (cells.femaleAdults?.[cell] ?? 0)) * rate;
    row.free += (free[cell] ?? 0) * rate;
    for (let m = 0; m < 12; m++) row.livestockDays += days[cell * 12 + m] ?? 0;
    row.milk += getMilkOutput(cell);
    row.wool += getWoolOutput(cell);
    let heads = 0;
    for (const species of ["Sheep", "Cattle", "Goats", "Horses"]) {
      const herd = herds[`${cell}:${species}`];
      const count = herd ? herd.young + herd.breeding + herd.old : 0;
      row[species] = (row[species] ?? 0) + count;
      heads += count;
    }
    if (!(heads > 0)) continue;
    const care = getHusbandryCareFactor(cell);
    herdHeads += heads;
    caredHeads += heads * care;
    if (care < 0.95) shortHeads += heads;
  }
  row.care = caredHeads / herdHeads;
  row.shortShare = shortHeads / herdHeads;
  appendFileSync(output, `${JSON.stringify(row)}\n`);
}
process.exit(0);
