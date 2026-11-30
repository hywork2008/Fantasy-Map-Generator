/**
 * Stage 1 of docs/plan/grain-ration-1300.md: at load, the grain need, fields, field labour and
 * land shortfall under the historical ration (§3.1), without changing the fields.
 *
 *   npx tsx docs/analytics/grain-ration-20261125/stage1.mts <map.fmg> [townShare=0.75] [monthsToAdvance=0]
 */
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  getCropLaborCoverage,
  getCultivatedArea,
  getFoodPotential,
  getFarmLaborRequired,
  getRuralFoodCapacity,
  getYieldPerArea
} from "../../../src/extensions/economy/context/agriculture";
import { getMarketCellColumn } from "../../../src/extensions/economy/context/cellTables";
import { getCroplandConstraints } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { WAIN_KG } from "../../../src/extensions/economy/generators/goodMeasureCatalog";
import { getRuralGrainDietShare } from "../../../src/extensions/economy/generators/ruralDiet";
import { ANNUAL_SOWN_SHARE } from "../../../src/generators/settlementClearance";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";

// The ration and edible share in the code when this stage was measured (removed in stage 2).
const STAPLE_NEED_KG_PER_PERSON_YEAR = 200;
const EDIBLE_SHARE_AFTER_SEED_LOSS_STOCK = 0.65;
const townShare = Number(process.argv[3] ?? 0.75);
const FULL_GRAIN_KG = (2000 * 365.24) / 3400;
const RURAL_BASE = FULL_GRAIN_KG * (0.9 / 0.8 + 0.1 / 0.3);
const TOWN_BASE = FULL_GRAIN_KG * (0.9 / 0.8);

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const advanceMonths = Number(process.argv[4] ?? 0);
if (advanceMonths > 0) await advanceWorld(host, { months: advanceMonths });
const { pack, populationRate = 1000, urbanization = 1 } = getWorldContext();
const rate = Math.max(1, populationRate);
const cells = pack.cells;
const capacity = getRuralFoodCapacity();
const cultivated = getCultivatedArea();
const yieldPerArea = getYieldPerArea();
const labour = getFarmLaborRequired();
const marketOf = getMarketCellColumn();
const potential = getFoodPotential();
const coverage = getCropLaborCoverage();
const world = getWorldContext();

const t = {
  ruralPeople: 0, townPeople: 0, ruralGrainPeople: 0,
  legacyKg: 0, newKg: 0, harvestKg: 0,
  cultivableHa: 0, fieldsHa: 0, newFieldsHa: 0, newFieldsCappedHa: 0,
  labourAdults: 0, newLabourAdults: 0, adults: 0,
  shortCells: 0, shortPeople: 0, shortKg: 0,
  overLabourCells: 0, overLabourPeople: 0
};
const byMarket = new Map<number, { legacyKg: number; newKg: number; fieldsHa: number; cultivableHa: number; yieldHa: number }>();
for (const cellId of cells.i) {
  if (cells.h[cellId] < 20) continue;
  const rural = Math.max(0, cells.pop[cellId] ?? 0) * rate;
  const burg = pack.burgs?.[cells.burg?.[cellId] ?? 0];
  const town = burg?.i && !burg.removed ? Math.max(0, burg.population ?? 0) * rate * urbanization : 0;
  const share = getRuralGrainDietShare(cells, cellId, capacity);
  const legacyKg = (rural * share + town) * STAPLE_NEED_KG_PER_PERSON_YEAR;
  const newKg = rural * share * RURAL_BASE + town * townShare * TOWN_BASE;
  const fields = cultivated[cellId] ?? 0;
  // Fields can grow into pasture, forest and waste up to the terrain and biome ceiling.
  const area = Math.max(fields, getCroplandConstraints(world, cellId)?.terrainAndBiomeCeiling ?? 0);
  const harvestKg = (potential[cellId] ?? 0) * (coverage.length ? Math.min(1, coverage[cellId] ?? 1) : 1) * WAIN_KG;
  const y = yieldPerArea[cellId] ?? 0;
  const kgPerHa = ANNUAL_SOWN_SHARE * y * EDIBLE_SHARE_AFTER_SEED_LOSS_STOCK;
  // Fields also carry demand routed in from neighbours; scale them by the cell's own ratio.
  const ratio = legacyKg > 0 ? newKg / legacyKg : 1;
  const newFields = fields * ratio;
  const capped = Math.min(area, newFields);
  const adults = (Math.max(0, cells.maleAdults?.[cellId] ?? 0) + Math.max(0, cells.femaleAdults?.[cellId] ?? 0)) * rate;
  const need = (labour[cellId] ?? 0) * rate;
  const newNeed = fields > 0 ? (need * capped) / fields : 0;
  t.ruralPeople += rural; t.townPeople += town; t.ruralGrainPeople += rural * share;
  t.legacyKg += legacyKg; t.newKg += newKg; t.harvestKg += harvestKg;
  t.cultivableHa += area; t.fieldsHa += fields; t.newFieldsHa += newFields; t.newFieldsCappedHa += capped;
  t.labourAdults += need; t.newLabourAdults += newNeed; t.adults += adults;
  if (newFields > area + 1e-6) {
    t.shortCells++;
    t.shortKg += (newFields - area) * kgPerHa;
    t.shortPeople += rural + town;
  }
  if (newNeed > adults && newNeed > 0) { t.overLabourCells++; t.overLabourPeople += rural + town; }
  const m = marketOf[cellId] ?? 0;
  const row = byMarket.get(m) ?? { legacyKg: 0, newKg: 0, fieldsHa: 0, cultivableHa: 0, yieldHa: 0 };
  row.legacyKg += legacyKg; row.newKg += newKg; row.fieldsHa += fields; row.cultivableHa += area; row.yieldHa += fields * kgPerHa;
  byMarket.set(m, row);
}
// A market region feeds itself if its whole cultivable land at its own yield covers the new need.
let marketsShort = 0;
let marketsShortKg = 0;
for (const row of byMarket.values()) {
  const kgPerHa = row.fieldsHa > 0 ? row.yieldHa / row.fieldsHa : 0;
  const reach = row.cultivableHa * kgPerHa;
  if (row.newKg * 1.1 > reach) { marketsShort++; marketsShortKg += row.newKg * 1.1 - reach; }
}
const people = t.ruralPeople + t.townPeople;
const r = (n: number) => Math.round(n);
console.log(JSON.stringify({
  advanceMonths, townShare, ruralBaseKg: RURAL_BASE, townBaseKg: TOWN_BASE,
  ruralPeople: r(t.ruralPeople), townPeople: r(t.townPeople),
  ruralGrainShare: t.ruralGrainPeople / t.ruralPeople,
  kgPerHead: { legacy: t.legacyKg / people, new: t.newKg / people, harvest: t.harvestKg / people,
    ruralNew: (t.ruralGrainPeople * RURAL_BASE) / t.ruralPeople, townNew: townShare * TOWN_BASE },
  needTonnes: { legacy: r(t.legacyKg / 1000), new: r(t.newKg / 1000), harvestNow: r(t.harvestKg / 1000) },
  fieldsHa: { ceiling: r(t.cultivableHa), now: r(t.fieldsHa), newWanted: r(t.newFieldsHa), newWithinLand: r(t.newFieldsCappedHa),
    nowShareOfCeiling: t.fieldsHa / t.cultivableHa, newShareOfCeiling: t.newFieldsCappedHa / t.cultivableHa },
  landShort: { cells: t.shortCells, peopleInThoseCells: r(t.shortPeople), tonnes: r(t.shortKg / 1000), shareOfNewNeed: t.shortKg / t.newKg },
  labour: { adults: r(t.adults), fieldAdultsNow: r(t.labourAdults), fieldAdultsNew: r(t.newLabourAdults),
    nowShare: t.labourAdults / t.adults, newShare: t.newLabourAdults / t.adults,
    overCells: t.overLabourCells, peopleInOverCells: r(t.overLabourPeople) },
  markets: { count: byMarket.size, shortOfLand: marketsShort, shortTonnes: r(marketsShortKg / 1000) }
}, null, 1));
