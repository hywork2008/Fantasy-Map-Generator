/**
 * Dry-side yield redesign estimate (docs/plan/dry-side-crop-yield.md): in the low-yield dry fields,
 * today's dry-side rainfall suitability (a straight line from ECOCROP min to idealMin) against the
 * proposed low-input curve (full yield at min + (idealMin - min) / 3; wheat min 250 mm). The crop
 * mix is held fixed, so the estimate is a lower bound: the mix would move to the crops that gain.
 *
 *   npx tsx docs/analytics/dry-yield-20261125/estimate.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { getCultivatedArea, getFarmLaborRequired, getYieldPerArea } from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { getCurrentCropMix } from "../../../src/extensions/economy/generators/production-utils";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const world = getWorldContext();
const { pack, biomesData, populationRate = 1000 } = world;
const c = pack.cells;
const ha = getCultivatedArea();
const y = getYieldPerArea();
const lab = getFarmLaborRequired();
const crops = getGoods().filter(g => Boolean(g.crop));

type Range = { min: number; idealMin: number };
const oldDry = (v: number, r: Range) => (v <= r.min ? 0 : v < r.idealMin ? (v - r.min) / (r.idealMin - r.min) : 1);
const NEW_MIN: Record<string, number> = { Wheat: 2.5 };
const newDry = (v: number, r: Range, name: string) => {
  const min = NEW_MIN[name] ?? r.min;
  const full = min + (r.idealMin - min) / 3;
  return v <= min ? 0 : v < full ? (v - min) / (full - min) : 1;
};

const bands: Record<string, Record<string, number>> = {};
// Every cultivated cell by 100 mm rain band, to see what the curve does outside the dry fields.
const byRain: Record<string, Record<string, number>> = {};
const shareByCrop: Record<string, number> = {};
for (const i of c.i) {
  if (c.h[i] < 20 || !(ha[i] > 0)) continue;
  const prec = world.grid?.cells.prec?.[c.g?.[i] ?? i] ?? 0;
  const mix = getCurrentCropMix(world, i, crops);
  if (!mix.length) continue;
  let oldSum = 0;
  let newSum = 0;
  for (const e of mix) {
    const crop = e.good.crop!;
    const o = oldDry(prec, crop.precipitation);
    const n = newDry(prec, crop.precipitation, e.good.name);
    const rest = o > 0 ? e.suitability / o : 0;
    oldSum += e.share * e.suitability * crop.yieldMultiplier;
    newSum += e.share * rest * n * crop.yieldMultiplier;
  }
  if (!(oldSum > 0)) continue;
  const people = (c.pop[i] ?? 0) * populationRate;
  const adults = ((c.maleAdults?.[i] ?? 0) + (c.femaleAdults?.[i] ?? 0)) * populationRate;
  for (const e of mix) shareByCrop[e.good.name] = (shareByCrop[e.good.name] ?? 0) + e.share * people;
  const ratio = newSum / oldSum;
  const band = (byRain[prec < 10 ? `0${Math.floor(prec)}00mm` : `${Math.min(30, Math.floor(prec / 5) * 5)}00mm+`] ??= {});
  band.people = (band.people ?? 0) + people;
  band.yield = (band.yield ?? 0) + y[i] * people;
  band.newYield = (band.newYield ?? 0) + y[i] * ratio * people;
  if (!(y[i] < 250)) continue;
  const b = (bands[biomesData.name[c.biomeCode[i]]] ??= {});
  const add = (k: string, v: number) => (b[k] = (b[k] ?? 0) + v);
  add("cells", 1);
  add("people", people);
  add("adults", adults);
  add("prec", prec * people);
  add("yield", y[i] * people);
  add("newYield", y[i] * ratio * people);
  add("fieldAdults", (lab[i] ?? 0) * populationRate);
  // Field work scales with hectares (people x ration / yield); the threshing quarter follows yield,
  // so the field adults scale by (0.75 / ratio + 0.25).
  add("newFieldAdults", (lab[i] ?? 0) * populationRate * (0.75 / ratio + 0.25));
}
const out: Record<string, unknown> = {};
for (const [k, b] of Object.entries(bands).sort((a, z) => z[1].people - a[1].people)) {
  out[k] = {
    cells: b.cells,
    people: Math.round(b.people),
    precMm: Math.round((b.prec / b.people) * 100),
    yieldKg: Math.round(b.yield / b.people),
    newYieldKg: Math.round(b.newYield / b.people),
    fieldAdultsOfAdults: +(b.fieldAdults / b.adults).toFixed(2),
    newFieldAdultsOfAdults: +(b.newFieldAdults / b.adults).toFixed(2)
  };
}
out.byRain = Object.fromEntries(
  Object.entries(byRain)
    .sort()
    .map(([k, b]) => [k, { people: Math.round(b.people), yieldKg: Math.round(b.yield / b.people), newYieldKg: Math.round(b.newYield / b.people) }])
);
const total = Object.values(shareByCrop).reduce((s, v) => s + v, 0);
out.cropShare = Object.fromEntries(
  Object.entries(shareByCrop)
    .sort((a, z) => z[1] - a[1])
    .map(([k, v]) => [k, +(v / total).toFixed(3)])
);
console.log(JSON.stringify(out, null, 1));
