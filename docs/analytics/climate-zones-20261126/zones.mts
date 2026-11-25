/**
 * Prototype of the climate zones in docs/plan/harvest-weather-variability.md §4.2: region growing on
 * land cells with similar temperature and precipitation, stopped by high mountains (elevation > 85,
 * as precipitationModel.ts stops humidity), wind-tier boundaries (30° latitude) and the sea, then a
 * radius cap and a merge of small zones. Prints zone counts and sizes, and the correlation of the
 * weather value between adjacent zones for a few smoothing weights.
 *
 *   npx tsx docs/analytics/climate-zones-20261126/zones.mts <map.fmg> [radiusKm] [tempC] [precRatio] [minAreaKm2]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getAnnualPrecipitationProxy } from "../../../src/utils/precipitationUnits";

const [, , mapPath, radiusArg, tempArg, precArg, minAreaArg, outArg] = process.argv;
const RADIUS_KM = Number(radiusArg ?? 250);
const TEMP_C = Number(tempArg ?? 3);
const PREC_RATIO = Number(precArg ?? 1.4);
const MIN_AREA_KM2 = Number(minAreaArg ?? 20000);
const BARRIER = 85;

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(mapPath)));
await host.prepare();
const world = getWorldContext();
const c = world.pack.cells;
const gc = world.grid.cells;
const km = world.distanceScale || 1;
const { latN = 90, latT = 180 } = world.mapCoordinates as { latN?: number; latT?: number };
const n = c.i.length;
const land = (i: number) => c.h[i] >= 20;
const g = (i: number) => c.g?.[i] ?? i;
const temp = (i: number) => gc.temp[g(i)] ?? 0;
const prec = (i: number) => Math.max(0.5, getAnnualPrecipitationProxy(gc, g(i)) ?? 0.5);
const tier = (i: number) => Math.floor(Math.abs(latN - (c.p[i][1] / world.graphHeight) * latT - 89) / 30);
const area = (i: number) => Math.max(0, c.area?.[i] ?? 0) * km * km;
const dist = (a: number, b: number) => Math.hypot(c.p[a][0] - c.p[b][0], c.p[a][1] - c.p[b][1]) * km;
const people = (i: number) => (c.pop?.[i] ?? 0) * (world.populationRate ?? 1000);

const zone = new Int32Array(n).fill(-1);
const seeds: number[] = [];
const similar = (a: number, b: number) =>
  Math.abs(temp(a) - temp(b)) <= TEMP_C && Math.abs(Math.log(prec(a) / prec(b))) <= Math.log(PREC_RATIO);

// 1. Grow from the lowest unassigned passable land cell id, comparing to the seed (no drift).
for (let s = 0; s < n; s++) {
  if (!land(s) || c.h[s] > BARRIER || zone[s] >= 0) continue;
  const z = seeds.length;
  seeds.push(s);
  zone[s] = z;
  const queue = [s];
  for (let q = 0; q < queue.length; q++) {
    for (const j of c.c[queue[q]]) {
      if (zone[j] >= 0 || !land(j) || c.h[j] > BARRIER) continue;
      if (tier(j) !== tier(s) || dist(s, j) > RADIUS_KM || !similar(s, j)) continue;
      zone[j] = z;
      queue.push(j);
    }
  }
}
// 2. Mountain cells join the adjacent zone whose seed is closest in temperature.
for (let pass = 0; pass < 50; pass++) {
  let left = 0;
  for (let i = 0; i < n; i++) {
    if (!land(i) || zone[i] >= 0) continue;
    let best = -1;
    for (const j of c.c[i]) if (zone[j] >= 0 && (best < 0 || Math.abs(temp(seeds[zone[j]]) - temp(i)) < Math.abs(temp(seeds[best]) - temp(i)))) best = zone[j];
    if (best >= 0) zone[i] = best; else left++;
  }
  if (!left) break;
}
// 3. Merge small zones into the most similar adjacent zone (any tier); isolated small islands stay.
const zoneArea = () => {
  const a = new Map<number, number>();
  for (let i = 0; i < n; i++) if (zone[i] >= 0) a.set(zone[i], (a.get(zone[i]) ?? 0) + area(i));
  return a;
};
for (let round = 0; round < 10; round++) {
  const a = zoneArea();
  const small = [...a.entries()].filter(([, v]) => v < MIN_AREA_KM2).sort((x, y) => x[1] - y[1]);
  let merged = 0;
  for (const [z] of small) {
    const border = new Map<number, number>();
    for (let i = 0; i < n; i++) if (zone[i] === z) for (const j of c.c[i]) if (zone[j] >= 0 && zone[j] !== z) border.set(zone[j], (border.get(zone[j]) ?? 0) + 1);
    if (!border.size) continue;
    const s = seeds[z];
    const score = (o: number) => Math.abs(temp(seeds[o]) - temp(s)) / TEMP_C + Math.abs(Math.log(prec(seeds[o]) / prec(s))) / Math.log(PREC_RATIO);
    const target = [...border.keys()].sort((x, y) => score(x) - score(y) || x - y)[0];
    for (let i = 0; i < n; i++) if (zone[i] === z) zone[i] = target;
    merged++;
  }
  if (!merged) break;
}

// Summary.
const zones = new Map<number, { cells: number; area: number; people: number; states: Set<number>; tMin: number; tMax: number; pMin: number; pMax: number; extent: number }>();
for (let i = 0; i < n; i++) {
  if (zone[i] < 0) continue;
  const z = zones.get(zone[i]) ?? { cells: 0, area: 0, people: 0, states: new Set<number>(), tMin: 99, tMax: -99, pMin: 999, pMax: 0, extent: 0 };
  z.cells++;
  z.area += area(i);
  z.people += people(i);
  if (c.state?.[i]) z.states.add(c.state[i]);
  z.tMin = Math.min(z.tMin, temp(i)); z.tMax = Math.max(z.tMax, temp(i));
  z.pMin = Math.min(z.pMin, prec(i)); z.pMax = Math.max(z.pMax, prec(i));
  z.extent = Math.max(z.extent, dist(i, seeds[zone[i]]));
  zones.set(zone[i], z);
}
const list = [...zones.values()];
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const landArea = list.reduce((s, z) => s + z.area, 0);
const peopled = list.filter(z => z.people > 0);
const stateZones = new Map<number, number>();
for (const z of list) for (const s of z.states) stateZones.set(s, (stateZones.get(s) ?? 0) + 1);

// Adjacency for weather correlation.
const ids = [...zones.keys()];
const idx = new Map(ids.map((z, k) => [z, k]));
const adj = ids.map(() => new Set<number>());
for (let i = 0; i < n; i++) if (zone[i] >= 0) for (const j of c.c[i]) if (zone[j] >= 0 && zone[j] !== zone[i]) adj[idx.get(zone[i])!].add(idx.get(zone[j])!);
let seed = 777;
const uniform = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) + 0.5) / 2147483648;
const gauss = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
const corr = (alpha: number) => {
  const pairs: [number, number][] = [];
  adj.forEach((s, a) => s.forEach(b => { if (a < b) pairs.push([a, b]); }));
  let sxy = 0, sxx = 0;
  for (let t = 0; t < 4000; t++) {
    const e = ids.map(gauss);
    const z = e.map((v, k) => { let sum = v, w = 1; for (const o of adj[k]) { sum += alpha * e[o]; w += alpha * alpha; } return sum / Math.sqrt(w); });
    for (const [a, b] of pairs) { sxy += z[a] * z[b]; sxx += (z[a] ** 2 + z[b] ** 2) / 2; }
  }
  return sxy / sxx;
};
const result = {
  map: mapPath, params: { RADIUS_KM, TEMP_C, PREC_RATIO, MIN_AREA_KM2 },
  distanceScaleKmPerPx: km, mapKm: [world.graphWidth * km, world.graphHeight * km], latT,
  landCells: [...Array(n).keys()].filter(land).length, states: stateZones.size,
  zones: list.length, zonesWithPeople: peopled.length, islandsUnderMin: list.filter(z => z.area < MIN_AREA_KM2).length,
  areaKm2: { p10: Math.round(q(list.map(z => z.area), 0.1)), median: Math.round(q(list.map(z => z.area), 0.5)), p90: Math.round(q(list.map(z => z.area), 0.9)), max: Math.round(Math.max(...list.map(z => z.area))), meanLand: Math.round(landArea / list.length) },
  radiusKm: { median: Math.round(q(list.map(z => z.extent), 0.5)), p90: Math.round(q(list.map(z => z.extent), 0.9)) },
  tempSpreadC: { median: q(list.map(z => z.tMax - z.tMin), 0.5), p90: q(list.map(z => z.tMax - z.tMin), 0.9) },
  precSpreadMm: { median: q(list.map(z => (z.pMax - z.pMin) * 100), 0.5), p90: q(list.map(z => (z.pMax - z.pMin) * 100), 0.9) },
  zonesPerState: { median: q([...stateZones.values()], 0.5), p90: q([...stateZones.values()], 0.9), max: Math.max(...stateZones.values()) },
  statesPerPeopledZone: { median: q(peopled.map(z => z.states.size), 0.5), max: Math.max(...peopled.map(z => z.states.size)) },
  neighbours: { median: q(adj.map(s => s.size), 0.5) },
  adjacentCorrelation: Object.fromEntries([0, 0.2, 0.3, 0.5].map(a => [a, Number(corr(a).toFixed(2))]))
};
console.log(JSON.stringify(result, null, 1));
if (outArg) writeFileSync(outArg, JSON.stringify(result, null, 1));
process.exit(0);
