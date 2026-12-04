/**
 * T5 of docs/plan/economy/settlement-remaining-tasks.md (docs/analytics/settlement-t5-20261204.md): milk factors at
 * the rural production step, and the hay cut and the markets' purchase around the forage step, every month.
 * Run from the root of the code to measure (commits 755647528 and 448526e14 were measured in worktrees):
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/settlement-t5-20261204/probe.mts <map.fmg> <out.json> [months=25]
 *
 * Hay fields are in Fodder lots (FODDER_DM_KG_PER_LOT); `own` is the farms' own cut before drying losses.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/context/cellTables";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMilkOutput } from "../../../src/extensions/economy/generators/dairy";
import {
  ANNUAL_LITERS_PER_LACTATING_FEMALE,
  LACTATING_SHARE_OF_BREEDING_COHORT
} from "../../../src/extensions/economy/generators/dairyProductionPolicy";
import { LITERS_PER_MILK_LOT } from "../../../src/extensions/economy/generators/foodLots";
import { getHusbandryCareFactor } from "../../../src/extensions/economy/generators/husbandry";
import { FODDER_DM_KG_PER_LOT, HAY_DRY_MATTER_RETENTION } from "../../../src/extensions/economy/generators/livestockFeedPolicy";
import { getLivestockFeedCoverage } from "../../../src/extensions/economy/generators/livestockFeedState";
import { addTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "25"] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
const sim = host.simulation as unknown as {
  worldSettings?: Record<string, string>;
  currentYear: number;
  currentMonth: number;
  pack?: unknown;
};
if (process.env.FMG_CARAVAN_RAIDS === "off") sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

type Row = Record<string, number>;
let current: Row = {};
const months: Row[] = [];
let marketsBefore = new Map<number, { stock: number; use: number }>();
let fodderGood = -1;

function cells(): number[] {
  const t = getOrCreateLivestockFeedTable();
  return t ? Object.keys(t).map(Number) : [];
}

function milk(): void {
  const fauna = getOrCreateFaunaStockTable();
  // milk / rawCareCov is the lean factor and the lactation gate together.
  const r: Row = { raw: 0, rawCare: 0, rawCareCov: 0, milk: 0, cattle: 0, sheep: 0, goats: 0 };
  const seen = new Set<number>();
  for (const key of Object.keys(fauna ?? {})) seen.add(Number(key.split(":")[0]));
  for (const cell of seen) {
    let raw = 0;
    for (const [species, liters] of Object.entries(ANNUAL_LITERS_PER_LACTATING_FEMALE)) {
      const heads = fauna?.[`${cell}:${species}`]?.breeding ?? 0;
      r[species.toLowerCase()] += heads;
      raw += (heads * LACTATING_SHARE_OF_BREEDING_COHORT * liters) / 8 / LITERS_PER_MILK_LOT;
    }
    if (!(raw > 0)) continue;
    const care = getHusbandryCareFactor(cell);
    const cov = getLivestockFeedCoverage(cell);
    r.raw += raw;
    r.rawCare += raw * care;
    r.rawCareCov += raw * care * cov;
    r.milk += getMilkOutput(cell);
  }
  Object.assign(current, r);
}

function marketSnapshot() {
  const out = new Map<number, { stock: number; use: number }>();
  for (const m of getMarkets())
    out.set(m.i, { stock: m.goods[fodderGood]?.stock ?? 0, use: m.foodLedger?.fodderAnnualUseLots ?? 0 });
  return out;
}

function forageAfter(): void {
  const t = getOrCreateLivestockFeedTable() ?? {};
  let period = -1;
  for (const c of cells()) period = Math.max(period, t[c].harvestPeriod ?? -1);
  const r: Row = {
    grown: 0,
    grazing: 0,
    standingIn: 0,
    harvested: 0,
    own: 0,
    sold: 0,
    unharvested: 0,
    standingOut: 0,
    barn: 0
  };
  for (const c of cells()) {
    const row = t[c];
    if (row.harvestPeriod !== period) continue;
    r.grown += row.pastureGrownKg;
    r.grazing += row.grazingReservedKg;
    r.standingIn += row.standingInKg ?? 0;
    r.harvested += row.harvestedKg;
    r.sold += row.soldKg;
    r.own += row.harvestedKg - row.soldKg / HAY_DRY_MATTER_RETENTION;
    r.unharvested += row.unharvestedKg;
    r.standingOut += row.standingKg ?? 0;
    r.barn += row.hayKg;
  }
  for (const k of Object.keys(r)) r[k] /= FODDER_DM_KG_PER_LOT;
  // Market side: bought lots, the annual-use want and how many markets bought up to it.
  let bought = 0;
  let want = 0;
  let wantBound = 0;
  let buying = 0;
  for (const m of getMarkets()) {
    const before = marketsBefore.get(m.i);
    if (!before) continue;
    const after = m.goods[fodderGood]?.stock ?? 0;
    const b = after - before.stock;
    const use = m.foodLedger?.fodderAnnualUseLots ?? 0;
    const w = Math.max(0, use - before.stock);
    want += w;
    if (b > 1e-6) {
      bought += b;
      buying++;
      if (Math.abs(b - w) < Math.max(1, 0.01 * w)) wantBound++;
    }
  }
  Object.assign(current, r, { period, bought, want, wantBound, buying });
}

/** What the herds ate, after the feed step (fields of LivestockFeedLedger, in Fodder lots). */
function feedAfter(): void {
  const t = getOrCreateLivestockFeedTable() ?? {};
  const keys = [
    "requiredKg",
    "pastureConsumedKg",
    "hayConsumedKg",
    "arableWinterFodderKg",
    "cropResidueFeedKg",
    "grainFeedKg",
    "ownGrainFeedKg",
    "purchasedKg",
    "storageLossKg",
    "unmetKg",
    "refedKg"
  ] as const;
  const r: Row = {};
  for (const k of keys) r[`feed.${k}`] = 0;
  for (const c of cells()) for (const k of keys) r[`feed.${k}`] += (t[c][k] ?? 0) / FODDER_DM_KG_PER_LOT;
  Object.assign(current, r);
}

addTickStepObserver({
  enter(label) {
    if (label === "production:rural") milk();
    if (label === "production:forageHarvest") {
      marketsBefore = marketSnapshot();
    }
  },
  exit(label) {
    if (label === "production:forageHarvest") forageAfter();
    if (label === "production:livestockFeed") feedAfter();
  }
});

const { getGoods } = await import("../../../src/extensions/economy/context/trade");
fodderGood = getGoods().find(g => g.name === "Fodder")?.i ?? -1;

for (let m = 1; m <= Number(monthsArg); m++) {
  current = {};
  await advanceWorld(host, { months: 1 });
  months.push({ m, year: sim.currentYear, month: sim.currentMonth, ...current });
  writeFileSync(output, `${JSON.stringify(months)}\n`);
  console.error(`[t5] month ${m} ${sim.currentYear}-${sim.currentMonth}`);
}
process.exit(0);
