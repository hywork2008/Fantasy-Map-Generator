// When the countryside has hands to spare and when it has none (docs/analytics/rural-slack-20270101.md §13): by month,
// the field work, the livestock work and the milking against the days the adults can give, the share of adults who live
// in cells whose fields alone take every day, and the towns' helpers sent out. Reads a map as loaded; days in thousands.
// Usage: npm run measure:maps -- --probe docs/analytics/rural-slack-20270101/monthProbe.mts --out <dir> --months 1 <maps>
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  getHusbandryMonthlyWorkDays,
  getMilkingMonthlyWorkDays,
  getTownHarvestHelperDays
} from "../../../src/extensions/economy/economyContext";
import {
  getMonthlyWorkDaysPerAdult,
  WORKABLE_DAYS_PER_ADULT
} from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { DevelopmentPotential } from "../../../src/extensions/economy/generators/developmentPotential";
import { calculateHusbandryDemand } from "../../../src/extensions/economy/generators/husbandry";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const profile = DevelopmentPotential.generate() as unknown as Record<string, Float32Array>;
const world = getWorldContext();
const { cells, burgs } = world.pack;
const livestock = getHusbandryMonthlyWorkDays();
const milking = getMilkingMonthlyWorkDays();
const helpers = getTownHarvestHelperDays();
const rows = Array.from({ length: 12 }, (_, month) => ({
  month: month + 1,
  capacity: 0,
  crop: 0,
  livestock: 0,
  milking: 0,
  milkingWanted: 0,
  hayWanted: 0,
  fullShare: 0,
  idleInOtherCells: 0,
  townHelpers: 0
}));
let adultsAll = 0;
for (const cell of cells.i) {
  const adults = ((cells.maleAdults?.[cell] ?? 0) + (cells.femaleAdults?.[cell] ?? 0)) * world.populationRate;
  if (!cells.state[cell] || !(adults > 0)) continue;
  adultsAll += adults;
  const perAdult = getMonthlyWorkDaysPerAdult(profile.cropLaborDaysByMonth, cell * 12);
  const demand = calculateHusbandryDemand(world, cell);
  for (const row of rows) {
    const m = row.month - 1;
    const crop = profile.cropLaborDaysByMonth[cell * 12 + m];
    const capacity = adults * perAdult[m];
    row.capacity += capacity / 1000;
    row.crop += crop / 1000;
    row.livestock += livestock[cell * 12 + m] / 1000;
    row.milking += (milking[cell * 12 + m] ?? 0) / 1000;
    row.milkingWanted +=
      ((demand.milkingWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT * (demand.milkingMonthlyLaborWeights?.[m] ?? 0)) / 1000;
    row.hayWanted += ((demand.hayWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT * (demand.hayMonthlyLaborWeights?.[m] ?? 0)) / 1000;
    if (crop >= capacity) row.fullShare += adults;
    else row.idleInOtherCells += (capacity - crop) / 1000;
  }
}
for (const row of rows) {
  row.fullShare /= adultsAll;
  for (const burg of burgs) if (burg?.i) row.townHelpers += (helpers[burg.i * 12 + row.month - 1] ?? 0) / 1000;
}
let townAdults = 0;
for (const burg of burgs)
  if (burg?.i && !burg.removed && burg.demographics)
    townAdults += (burg.demographics.maleAdults + burg.demographics.femaleAdults) * world.populationRate;
writeFileSync(output, `${JSON.stringify({ file: input, ruralAdults: adultsAll, townAdults, rows })}\n`);
process.exit(0);
