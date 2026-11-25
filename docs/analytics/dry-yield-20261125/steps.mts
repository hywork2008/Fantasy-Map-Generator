/**
 * The 50 mm rain steps on a map made with the half-unit flag (docs/plan/dry-side-crop-yield.md §4.5):
 * after loading, rural people, harvest per sown hectare and field adults over adults by 50 mm step
 * up to 1,000 mm, and the share of cells with the flag.
 *
 *   npx tsx docs/analytics/dry-yield-20261125/steps.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import {
  getCultivatedArea,
  getFarmLaborRequired,
  getYieldPerArea
} from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getAnnualPrecipitationProxy } from "../../../src/utils/precipitationUnits";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const world = getWorldContext();
const c = world.pack.cells;
const rate = world.populationRate ?? 1000;
const ha = getCultivatedArea();
const y = getYieldPerArea();
const lab = getFarmLaborRequired();
const half = world.grid.cells.precHalf;
const steps: Record<string, Record<string, number>> = {};
let land = 0;
let flagged = 0;
for (const i of c.i) {
  if (c.h[i] < 20) continue;
  const g = c.g?.[i] ?? i;
  land++;
  if (half?.[g]) flagged++;
  if (!(ha[i] > 0)) continue;
  const prec = getAnnualPrecipitationProxy(world.grid.cells, g) ?? 0;
  if (prec >= 10) continue;
  const s = (steps[String(Math.round(prec * 100)).padStart(4, "0")] ??= {
    cells: 0,
    people: 0,
    adults: 0,
    fieldAdults: 0,
    ha: 0,
    harvestKg: 0
  });
  s.cells++;
  s.people += (c.pop[i] ?? 0) * rate;
  s.adults += ((c.maleAdults?.[i] ?? 0) + (c.femaleAdults?.[i] ?? 0)) * rate;
  s.fieldAdults += (lab[i] ?? 0) * rate;
  s.ha += ha[i];
  s.harvestKg += ha[i] * (y[i] ?? 0);
}
const out: Record<string, unknown> = { hasFlag: Boolean(half), flaggedLandShare: +(flagged / land).toFixed(3) };
for (const [k, s] of Object.entries(steps).sort())
  out[`${Number(k)}mm`] = {
    cells: s.cells,
    people: Math.round(s.people),
    yieldKg: Math.round(s.harvestKg / s.ha),
    fieldAdultsOfAdults: +(s.fieldAdults / s.adults).toFixed(2)
  };
console.log(JSON.stringify(out, null, 1));
