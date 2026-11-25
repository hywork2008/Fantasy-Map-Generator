/**
 * What a dry-side pastoral diet share would do in the low-yield dry fields (grain-ration-20261125.md
 * §5, docs/plan/dry-pastoral-diet.md): the crops' dry-side rainfall suitability, the herds' food against
 * the residents' need, today's grain share, and the field adults against all adults.
 *
 *   npx tsx docs/analytics/grain-ration-20261125/drypastoral.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { STAPLE_CROP_LIST } from "../../../src/data/stapleCrops";
import {
  getCultivatedArea,
  getFarmLaborRequired,
  getIrrigatedArea,
  getRuralFoodCapacity,
  getYieldPerArea
} from "../../../src/extensions/economy/context/agriculture";
import { getFaunaStockTable } from "../../../src/extensions/economy/context/cellTables";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { calculatePhysicalAreaHectares } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { getHerdFoodKcal, HERD_MEAT_OFFTAKE } from "../../../src/extensions/economy/generators/herdDiet";
import { getCurrentCropMix } from "../../../src/extensions/economy/generators/production-utils";
import { getRuralGrainDietShare } from "../../../src/extensions/economy/generators/ruralDiet";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

void STAPLE_CROP_LIST;
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const world = getWorldContext();
const { pack, biomesData, populationRate = 1000 } = world;
const c = pack.cells;
const ha = getCultivatedArea();
const y = getYieldPerArea();
const lab = getFarmLaborRequired();
const food = getRuralFoodCapacity();
const irrigated = getIrrigatedArea();
const stock = getFaunaStockTable();
const crops = getGoods().filter(g => Boolean(g.crop));
const KCAL = 2000 * 365.24;
const dry = (value: number, r: { min: number; idealMin: number }) =>
  value <= r.min ? 0 : value < r.idealMin ? (value - r.min) / (r.idealMin - r.min) : 1;

type Band = Record<string, number>;
const bands: Record<string, Band> = {};
// Rural people per km² over all land, and over the high-yield field cells, for comparison.
const totals = { landKm2: 0, people: 0, highKm2: 0, highPeople: 0 };
for (const i of c.i) {
  if (c.h[i] < 20) continue;
  const km2 = calculatePhysicalAreaHectares(world, i) / 100;
  const p = (c.pop[i] ?? 0) * populationRate;
  totals.landKm2 += km2;
  totals.people += p;
  if (ha[i] > 0 && y[i] >= 250) {
    totals.highKm2 += km2;
    totals.highPeople += p;
  }
}
for (const i of c.i) {
  if (c.h[i] < 20 || !(ha[i] > 0) || !(y[i] < 250)) continue;
  const prec = world.grid?.cells.prec?.[c.g?.[i] ?? i] ?? 0;
  const mix = getCurrentCropMix(world, i, crops);
  if (!mix.length) continue;
  const pDry = mix.reduce((s, e) => s + e.share * dry(prec, e.good.crop!.precipitation), 0);
  if (!(pDry < 1)) continue;
  const people = (c.pop[i] ?? 0) * populationRate;
  const adults = ((c.maleAdults?.[i] ?? 0) + (c.femaleAdults?.[i] ?? 0)) * populationRate;
  const herds = stock
    ? Object.fromEntries(Object.keys(HERD_MEAT_OFFTAKE).map(s => [s, stock[`${i}:${s}`]]))
    : {};
  const herdShare = people > 0 ? getHerdFoodKcal(herds) / (people * KCAL) : 0;
  const key = biomesData.name[c.biomeCode[i]];
  const b = (bands[key] ??= {});
  const add = (k: string, v: number) => (b[k] = (b[k] ?? 0) + v);
  add("cells", 1);
  add("km2", calculatePhysicalAreaHectares(world, i) / 100);
  add("people", people);
  add("adults", adults);
  add("fieldAdults", (lab[i] ?? 0) * populationRate);
  add("pDry", pDry * people);
  add("prec", prec * people);
  add("herdShare", Math.min(1, herdShare) * people);
  add("grainShare", getRuralGrainDietShare(c, i, food) * people);
  add("irrigatedHa", irrigated[i] ?? 0);
  add("ha", ha[i]);
}
const out: Record<string, unknown> = {};
for (const [k, b] of Object.entries(bands).sort((a, z) => z[1].people - a[1].people)) {
  out[k] = {
    cells: b.cells,
    people: Math.round(b.people),
    perKm2: +(b.people / b.km2).toFixed(1),
    precMm: Math.round((b.prec / b.people) * 100),
    pDry: +(b.pDry / b.people).toFixed(3),
    herdShare: +(b.herdShare / b.people).toFixed(3),
    grainShare: +(b.grainShare / b.people).toFixed(3),
    fieldAdultsOfAdults: +(b.fieldAdults / b.adults).toFixed(2),
    irrigatedShare: +(b.irrigatedHa / b.ha).toFixed(3)
  };
}
out.all = {
  perKm2: +(totals.people / totals.landKm2).toFixed(1),
  highYieldPerKm2: +(totals.highPeople / totals.highKm2).toFixed(1)
};
console.log(JSON.stringify(out));
