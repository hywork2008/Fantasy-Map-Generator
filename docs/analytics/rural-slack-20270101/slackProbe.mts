// Why the countryside has adults to spare (docs/analytics/rural-slack-20270101.md): the year's work of the rural
// adults and children by kind, the work done outside the field calendar (which `farmLaborRequired` leaves out), and
// what holds each cell's fields to their size. Reads a map as loaded; `months` is not used.
// Work is in person-days a year, people and hectares are real. Cells of States with rural adults only.
// Usage: npm run measure:maps -- --probe docs/analytics/rural-slack-20270101/slackProbe.mts --out <dir> --months 1 <maps>
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  getFieldDrainage,
  getFishingWorkers,
  getHouseholdTextileWorkers,
  getHuntingWorkers,
  getHusbandryMonthlyWorkDays,
  getVillageMillerWorkers,
  getViticultureWorkers
} from "../../../src/extensions/economy/economyContext";
import {
  FARM_LABOUR_SAFETY_MARGIN,
  getCroplandConstraints,
  getPotentialFieldAreaHectares,
  WORKABLE_DAYS_PER_ADULT
} from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { DevelopmentPotential } from "../../../src/extensions/economy/generators/developmentPotential";
import { calculateHusbandryDemand } from "../../../src/extensions/economy/generators/husbandry";
import { CHILD_HERDING_SHARE } from "../../../src/extensions/economy/generators/ruralOccupationAllocation";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();

const profile = DevelopmentPotential.generate() as unknown as Record<string, Float32Array>;
const { pack, populationRate: rate } = getWorldContext();
const { cells } = pack;
const husbandryDays = getHusbandryMonthlyWorkDays();
const textile = getHouseholdTextileWorkers();
const millers = getVillageMillerWorkers();
const hunting = getHuntingWorkers();
const viticulture = getViticultureWorkers();
const fishing = getFishingWorkers();
const drainage = getFieldDrainage();

type Row = Record<string, number>;
const rows: Record<string, Row> = {};
const add = (group: string, values: Row) => {
  rows[group] ??= {};
  for (const [key, value] of Object.entries(values)) rows[group][key] = (rows[group][key] ?? 0) + value;
};
// Fishing workers sit on the cell of the fish, which may be water: only the map's sum is known.
let fishingDays = 0;
for (const cell of cells.i) fishingDays += (fishing[cell] ?? 0) * WORKABLE_DAYS_PER_ADULT;

for (const cell of cells.i) {
  const adults = ((cells.maleAdults?.[cell] ?? 0) + (cells.femaleAdults?.[cell] ?? 0)) * rate;
  if (!cells.state[cell] || !(adults > 0)) continue;
  const people = (cells.pop[cell] ?? 0) * rate;
  const children = Math.max(0, people - adults);
  let crop = 0;
  let livestock = 0;
  let livestockChildren = 0;
  const demand = calculateHusbandryDemand(getWorldContext(), cell);
  const childMonth = (children * CHILD_HERDING_SHARE * WORKABLE_DAYS_PER_ADULT) / 12;
  for (let month = 0; month < 12; month++) {
    crop += profile.cropLaborDaysByMonth[cell * 12 + month] ?? 0;
    const days = husbandryDays[cell * 12 + month] ?? 0;
    livestock += days;
    // The children's routine care (0.8 of the care work); their part of the hay is left with the adults.
    livestockChildren += Math.min(days, childMonth, ((demand.careWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT * 0.8) / 12);
  }
  const land = pack.landUse?.cells[cell];
  const fields = profile.cultivatedArea[cell] ?? 0;
  const constraints = getCroplandConstraints(getWorldContext(), cell);
  const potential = constraints ? getPotentialFieldAreaHectares(constraints, drainage[cell] ?? 0) : 0;
  const calendar = (profile.farmLaborRequired[cell] ?? 0) * rate * WORKABLE_DAYS_PER_ADULT;
  const values: Row = {
    cells: 1,
    people,
    adults,
    children,
    free: (profile.migratableAdults[cell] ?? 0) * rate,
    calendar,
    crop,
    livestock,
    livestockChildren,
    textile: (textile[cell] ?? 0) * WORKABLE_DAYS_PER_ADULT,
    milling: (millers[cell] ?? 0) * WORKABLE_DAYS_PER_ADULT,
    hunting: (hunting[cell] ?? 0) * WORKABLE_DAYS_PER_ADULT,
    viticulture: (viticulture[cell] ?? 0) * WORKABLE_DAYS_PER_ADULT,
    fields,
    potential: Math.max(potential, fields),
    required: land?.requiredAreaHa ?? 0,
    unmet: land?.unallocatedAreaHa ?? 0,
    grain: fields * (profile.yieldPerArea[cell] ?? 0)
  };
  add("all", values);
  // What stops the fields: no more ploughland, no more hands, or no more mouths (the food need times 1.1).
  const full = potential <= fields * 1.02;
  const busy = crop * FARM_LABOUR_SAFETY_MARGIN >= adults * WORKABLE_DAYS_PER_ADULT;
  add(full ? (busy ? "landAndLabour" : "land") : busy ? "labour" : "need", values);
}
writeFileSync(output, `${JSON.stringify({ file: input, fishingDays, rows })}\n`);
process.exit(0);
