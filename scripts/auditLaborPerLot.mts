/**
 * The work each town craft good's lot costs today, in the units a source counts
 * (docs/plan/labor-per-good.md, N2 of docs/plan/town-employment-and-poor.md §7.3): person-days a lot,
 * a market unit and a kilogram, at the default population rate (a labor point is 1,000 person-months).
 * Reads the authored tables only; no map or simulation.
 * Usage: npx tsx scripts/auditLaborPerLot.mts [output.json]
 */
import { writeFileSync } from "node:fs";
import {
  GOOD_DEMAND_CALIBRATION,
  UNCALIBRATED_LABOR_POINTS_PER_LOT
} from "../src/extensions/economy/generators/craftDemandCalibration";
import { BOOTS_LABOR_PER_LOT } from "../src/extensions/economy/generators/footwearDemand";
import { GOOD_MEASURES } from "../src/extensions/economy/generators/goodMeasureCatalog";

/** craftDemandCalibration.ts CRAFT_WORK_DAYS_PER_MONTH: about 250 working days a year. */
const WORK_DAYS_PER_MONTH = 250 / 12;
/** A labor point at the default population rate (craftScale.ts DEFAULT_PEOPLE_PER_POPULATION_POINT). */
const PERSON_MONTHS_PER_POINT = 1000;

type Row = {
  good: string;
  table: "calibrated" | "uncalibrated";
  pointsPerLot: number;
  personDaysPerLot: number;
  unit?: string;
  content?: string;
  kgPerLot?: number;
  personDaysPerTonne?: number;
  sources?: readonly string[];
};

function row(good: string, table: Row["table"], points: number, sources?: readonly string[]): Row {
  const personDaysPerLot = points * PERSON_MONTHS_PER_POINT * WORK_DAYS_PER_MONTH;
  const measure = GOOD_MEASURES[good];
  return {
    good,
    table,
    pointsPerLot: points,
    personDaysPerLot,
    unit: measure?.unit,
    content: measure?.content,
    kgPerLot: measure?.kg,
    personDaysPerTonne: measure?.kg ? (personDaysPerLot / measure.kg) * 1000 : undefined,
    sources
  };
}

const rows: Row[] = [
  ...GOOD_DEMAND_CALIBRATION.map(r =>
    row(
      r.goodName,
      "calibrated",
      r.goodName === "Boots" ? BOOTS_LABOR_PER_LOT.perDay : r.laborPointsPerLotAtDefaultRate,
      r.sources
    )
  ),
  // laborPointsForLots reads the calibrated row first; the fallback table counts only goods without one.
  ...Object.entries(UNCALIBRATED_LABOR_POINTS_PER_LOT)
    .filter(([good]) => !GOOD_DEMAND_CALIBRATION.some(r => r.goodName === good))
    .map(([good, points]) => row(good, "uncalibrated", points))
];

const fmt = (value: number | undefined, digits = 3) => (value == null ? "-" : Number(value.toPrecision(digits)).toString());
for (const r of rows)
  console.log(
    [r.table.padEnd(12), r.good.padEnd(24), fmt(r.personDaysPerLot).padStart(10), (r.content ?? "-").padEnd(40), fmt(r.personDaysPerTonne)].join(" ")
  );
if (process.argv[2]) writeFileSync(process.argv[2], `${JSON.stringify(rows, null, 2)}\n`);
