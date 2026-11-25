/**
 * docs/plan/harvest-weather-variability.md §6.1: 2,000 years of the zone weather and cell harvest
 * factors (the code's own functions, no relief) on a loaded map. Per State: mean, standard deviation,
 * years 20% or more short, the odds of a bad year after a bad year, two years running 10% short, and
 * the stage counts. Also the correlation of adjacent zones' harvest and the zone count.
 *
 *   npx tsx docs/analytics/harvest-weather-20261126/long.mts <map.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getFoodPotential, getIrrigationDevelopment } from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { advanceDisasterStage, type DisasterStage } from "../../../src/extensions/economy/generators/climateDisasters";
import {
  advanceZoneWeather,
  drawZoneWeatherShocks,
  getCellHarvestVariability,
  getHarvestWeatherFactor
} from "../../../src/extensions/economy/generators/harvestWeather";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getClimateZones } from "../../../src/utils/climateZones";
import { getAnnualPrecipitationProxy } from "../../../src/utils/precipitationUnits";

const YEARS = 2000;
const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const world = getWorldContext();
const c = world.pack.cells;
const gc = world.grid.cells;
const coords = world.mapCoordinates as { latN?: number; latT?: number };
const zones = getClimateZones({
  cells: c,
  gridCells: gc,
  latN: coords.latN ?? 90,
  latT: coords.latT ?? 180,
  graphHeight: world.graphHeight,
  distanceScale: world.distanceScale
});
const potential = getFoodPotential();
const irrigation = getIrrigationDevelopment();
const land = [...c.i].filter(i => c.h[i] >= 20 && potential[i] > 0);
const sigma = new Map(land.map(i => [i, getCellHarvestVariability(getAnnualPrecipitationProxy(gc, c.g[i]) ?? 6, irrigation[i] ?? 0, 1, 0)]));
const states = [...new Set(land.map(i => c.state[i]).filter(Boolean))];
const statePrec = new Map(states.map(s => {
  const cells = land.filter(i => c.state[i] === s);
  return [s, Math.round((cells.reduce((a, i) => a + (getAnnualPrecipitationProxy(gc, c.g[i]) ?? 0), 0) / cells.length) * 100)];
}));

let z = new Float32Array(zones.count);
const series = new Map<number, number[]>(states.map(s => [s, []]));
const zoneSeries: number[][] = Array.from({ length: zones.count }, () => []);
for (let year = 0; year < YEARS; year++) {
  z = advanceZoneWeather(z, drawZoneWeatherShocks(world.seed ?? "", year, zones.neighbours));
  const st = new Map<number, [number, number]>();
  const zs = new Map<number, [number, number]>();
  for (const i of land) {
    const zone = zones.zoneByCell[i];
    const h = zone >= 0 ? getHarvestWeatherFactor(sigma.get(i) ?? 0, z[zone]) : 1;
    const w = potential[i];
    const a = st.get(c.state[i]) ?? [0, 0];
    a[0] += w * h;
    a[1] += w;
    st.set(c.state[i], a);
    const b = zs.get(zone) ?? [0, 0];
    b[0] += w * h;
    b[1] += w;
    zs.set(zone, b);
  }
  for (const s of states) {
    const a = st.get(s);
    series.get(s)?.push(a && a[1] > 0 ? a[0] / a[1] : 1);
  }
  for (let k = 0; k < zones.count; k++) {
    const b = zs.get(k);
    zoneSeries[k].push(b && b[1] > 0 ? b[0] / b[1] : 1);
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map(x => (x - m) ** 2)));
};
const result = states.map(s => {
  const h = series.get(s) ?? [];
  const bad = h.map(x => x <= 0.8);
  const badRate = mean(bad.map(Number));
  let pairs = 0;
  let badAfterBad = 0;
  let twoShort = 0;
  for (let t = 1; t < h.length; t++) {
    if (bad[t - 1]) {
      pairs++;
      if (bad[t]) badAfterBad++;
    }
    if (h[t] <= 0.9 && h[t - 1] <= 0.9) twoShort++;
  }
  const stages: Record<DisasterStage, number> = { calm: 0, watch: 0, active: 0, severe: 0, recovering: 0 };
  let stage: DisasterStage = "calm";
  let years = 0;
  for (const x of h) {
    stage = advanceDisasterStage(stage, Math.max(0, 1 - x), years);
    years = stage === "active" || stage === "severe" ? years + 1 : 0;
    stages[stage]++;
  }
  return {
    state: s,
    cells: land.filter(i => c.state[i] === s).length,
    zones: new Set(land.filter(i => c.state[i] === s).map(i => zones.zoneByCell[i])).size,
    meanPrecMm: statePrec.get(s),
    mean: r3(mean(h)),
    sd: r3(sd(h)),
    short20: r3(badRate),
    badAfterBadRatio: pairs && badRate ? r3(badAfterBad / pairs / badRate) : null,
    twoYearsShort10: r3(twoShort / (h.length - 1)),
    stageShare: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, r3(v / h.length)]))
  };
});
let sxy = 0;
let sxx = 0;
let pairCount = 0;
zones.neighbours.forEach((list, a) =>
  list.forEach(b => {
    if (b <= a) return;
    const x = zoneSeries[a];
    const y = zoneSeries[b];
    const mx = mean(x);
    const my = mean(y);
    sxy += mean(x.map((v, t) => (v - mx) * (y[t] - my)));
    sxx += sd(x) * sd(y);
    pairCount++;
  })
);
const out = { input, years: YEARS, zones: zones.count, adjacentZoneHarvestCorrelation: r3(sxy / sxx), pairCount, states: result };
console.log(JSON.stringify({ zones: out.zones, adjacent: out.adjacentZoneHarvestCorrelation }, null, 0));
for (const r of result) console.log(JSON.stringify(r));
writeFileSync(output, JSON.stringify(out, null, 1));
process.exit(0);
