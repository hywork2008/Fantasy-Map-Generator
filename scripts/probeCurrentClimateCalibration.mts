/**
 * P6-5 calibration (docs/plan/ocean-current-gyre-climate.md §8): on an Earth-region map (e.g. the
 * `atlantics` template), compares the simulated ocean current correction with the Earth raster
 * correction, at the reference cities and over all land, while sweeping SimulatedCurrentClimateConstants.
 * The map's saved currents are used as they are (generate it with the dynamics to test).
 *
 * Usage: npx tsx scripts/probeCurrentClimateCalibration.mts input.fmg [output.json] [sweep.json]
 * FLOW='{"DRAG_COEFFICIENT":0.0015}' (env, optional): override OceanCurrentConstants / FluidSolverConstants
 * entries and re-solve the currents ("beta-gyre", full iterations) before evaluating.
 * sweep.json: { "RELAX_LENGTH_KM": [1000, 2000], ... } — every combination is evaluated.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { appServices } from "../src/context/appServices";
import { viewContext } from "../src/context/viewContext";
import { FluidSolverConstants, OceanCurrentConstants, SimulatedCurrentClimateConstants } from "../src/data/constants";
import { OceanCurrents } from "../src/generators/oceanCurrents";
import type { WorldState } from "../src/types/WorldState";
import {
  computeOceanCurrentAnnualOffset,
  loadOceanCurrentClimateRaster
} from "../src/generators/oceanCurrentClimateCorrection";
import {
  computeSimulatedCurrentClimate,
  type SimulatedCurrentClimateWorld
} from "../src/generators/oceanCurrentGyreClimate";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";

const [input, output, sweepFile] = process.argv.slice(2);
if (!input) throw new Error("Usage: probeCurrentClimateCalibration.mts input.fmg [output.json] [sweep.json]");

/** docs/plan/ocean-current-temperature-correction.md §6.1, the ones inside the atlantics window. */
const CITIES = [
  { id: "brest", lat: 48.39, lon: -4.49 },
  { id: "london", lat: 51.51, lon: -0.13 },
  { id: "dublin", lat: 53.35, lon: -6.26 },
  { id: "bergen", lat: 60.39, lon: 5.32 },
  { id: "warsaw", lat: 52.23, lon: 21.01 },
  { id: "moscow", lat: 55.76, lon: 37.62 },
  { id: "rome", lat: 41.9, lon: 12.5 },
  { id: "nouadhibou", lat: 20.93, lon: -17.03 },
  { id: "nain", lat: 56.54, lon: -61.69 },
  { id: "new-york", lat: 40.71, lon: -74.0 }
];
/**
 * Acceptance set (§8 P6-5): the plan's five minus New York, whose error comes from the Gulf Stream not
 * separating from the coast in the solved flow (§3.5), not from these constants.
 */
const KEY_CITIES = new Set(["brest", "bergen", "nouadhibou", "nain"]);

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const world = host.world;
const { grid, mapCoordinates: mc, graphWidth, graphHeight } = world;
const n = grid.points.length;
const flow: Record<string, number> = process.env.FLOW ? JSON.parse(process.env.FLOW) : {};
if (process.env.FLOW) {
  for (const [key, value] of Object.entries(flow)) {
    const target = key in OceanCurrentConstants ? OceanCurrentConstants : FluidSolverConstants;
    if (!(key in target)) throw new Error(`Unknown flow constant ${key}`);
    (target as unknown as Record<string, number>)[key] = value;
  }
  world.options.oceanCurrentDynamics = "beta-gyre";
  const state = { grid, options: world.options } as unknown as WorldState;
  const iterations = FluidSolverConstants.ITERATIONS_FULL_GENERATION;
  // Convergence: the same solve with twice the iterations, mean |Δv| / mean |v| over the ocean.
  (FluidSolverConstants as unknown as Record<string, number>).ITERATIONS_FULL_GENERATION = iterations * 2;
  OceanCurrents.solveFlow(world, viewContext, appServices, state, "full");
  const longAngle = grid.cells.currentAngle;
  const longSpeed = grid.cells.currentSpeed;
  (FluidSolverConstants as unknown as Record<string, number>).ITERATIONS_FULL_GENERATION = iterations;
  OceanCurrents.solveFlow(world, viewContext, appServices, state, "full");
  const vec = (angle: ArrayLike<number>, speed: ArrayLike<number>, i: number) => {
    const a = (angle[i] * Math.PI) / 180;
    return [speed[i] * Math.cos(a), speed[i] * Math.sin(a)];
  };
  let diff = 0;
  let base = 0;
  const speeds: number[] = [];
  for (let i = 0; i < n; i++) {
    if (grid.cells.h[i] >= 20) continue;
    const [ax, ay] = vec(grid.cells.currentAngle, grid.cells.currentSpeed, i);
    const [bx, by] = vec(longAngle, longSpeed, i);
    diff += Math.hypot(ax - bx, ay - by);
    base += Math.hypot(ax, ay);
    speeds.push(grid.cells.currentSpeed[i]);
  }
  speeds.sort((a, b) => a - b);
  const pct = (q: number) => speeds[Math.min(speeds.length - 1, Math.floor(q * speeds.length))];
  console.log(
    `flow: density deviation ${OceanCurrents.lastDensityDeviation.toFixed(4)}, convergence ${((diff / base) * 100).toFixed(2)}%, speed p50/p90/max ${pct(0.5)}/${pct(0.9)}/${speeds[speeds.length - 1]}`
  );
}
const isLand = (i: number) => grid.cells.h[i] >= 20;

await loadOceanCurrentClimateRaster();
const raster = computeOceanCurrentAnnualOffset({
  ...world,
  options: { ...world.options, oceanCurrentClimate: { mode: "earth", strength: 1 } }
});
if (!raster) throw new Error("raster correction unavailable");

/** Nearest land grid cell to a city (the coast may shift by a cell on the generated map). */
function cityCell(lat: number, lon: number): number {
  const x = ((lon - (mc.lonW as number)) / (mc.lonT as number)) * graphWidth;
  const y = (((mc.latN as number) - lat) / (mc.latT as number)) * graphHeight;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < n; i++) {
    if (!isLand(i)) continue;
    const d = (grid.points[i][0] - x) ** 2 + (grid.points[i][1] - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
const cities = CITIES.map(city => ({ ...city, cell: cityCell(city.lat, city.lon) }));

const constants = SimulatedCurrentClimateConstants as unknown as Record<string, number>;
const defaults = { ...constants };
const sweep: Record<string, number[]> = sweepFile ? JSON.parse(readFileSync(sweepFile, "utf8")) : {};
const keys = Object.keys(sweep);
const combos: Record<string, number>[] = [{}];
for (const key of keys) {
  const next: Record<string, number>[] = [];
  for (const combo of combos) for (const value of sweep[key]) next.push({ ...combo, [key]: value });
  combos.splice(0, combos.length, ...next);
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const rms = (values: number[]) => Math.sqrt(values.reduce((s, v) => s + v * v, 0) / Math.max(values.length, 1));

function evaluate(params: Record<string, number>) {
  Object.assign(constants, defaults, params);
  // Fresh array references bypass the module's memo (the constants are not part of its key).
  const cells = { ...grid.cells, currentAngle: grid.cells.currentAngle.slice() };
  const simulated = computeSimulatedCurrentClimate({ ...world, grid: { ...grid, cells } } as unknown as SimulatedCurrentClimateWorld);
  if (!simulated) throw new Error("no simulated climate");
  const { annual } = simulated;
  const cityRows = cities.map(city => ({
    id: city.id,
    raster: round(raster![city.cell]),
    simulated: round(annual[city.cell]),
    diff: round(annual[city.cell] - raster![city.cell])
  }));
  const landDiff: number[] = [];
  const strongDiff: number[] = [];
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!isLand(i)) continue;
    const r = raster![i];
    const s = annual[i];
    landDiff.push(s - r);
    if (Math.abs(r) >= 1) strongDiff.push(s - r);
    sx += r;
    sy += s;
    sxx += r * r;
    syy += s * s;
    sxy += r * s;
    count++;
  }
  // Least-squares strength for the key cities: what the strength setting alone could reach.
  const keyRows = cityRows.filter(row => KEY_CITIES.has(row.id));
  const ss = keyRows.reduce((sum, row) => sum + row.simulated * row.simulated, 0);
  const bestScale = ss ? keyRows.reduce((sum, row) => sum + row.simulated * row.raster, 0) / ss : 0;
  const cov = sxy / count - (sx / count) * (sy / count);
  const correlation = cov / Math.sqrt((sxx / count - (sx / count) ** 2) * (syy / count - (sy / count) ** 2));
  return {
    params,
    keyCityRms: round(rms(cityRows.filter(row => KEY_CITIES.has(row.id)).map(row => row.diff))),
    keyCityMaxAbs: round(Math.max(...cityRows.filter(row => KEY_CITIES.has(row.id)).map(row => Math.abs(row.diff)))),
    landRms: round(rms(landDiff)),
    bestScale: round(bestScale),
    keyCityRmsScaled: round(rms(keyRows.map(row => bestScale * row.simulated - row.raster))),
    strongLandRms: round(rms(strongDiff)),
    correlation: round(correlation, 3),
    cities: cityRows
  };
}

const results = combos.map(evaluate).sort((a, b) => a.keyCityRms - b.keyCityRms);
const report = { input, flow, latitude: [mc.latN, (mc.latN as number) - (mc.latT as number)], dynamics: world.options.oceanCurrentDynamics, results };
if (output) writeFileSync(output, JSON.stringify(report, null, 1));
for (const r of results.slice(0, 12))
  console.log(
    JSON.stringify(r.params),
    `key rms ${r.keyCityRms} max ${r.keyCityMaxAbs} (×${r.bestScale} → ${r.keyCityRmsScaled}) | land rms ${r.landRms} strong ${r.strongLandRms} corr ${r.correlation} |`,
    r.cities.map(c => `${c.id} ${c.raster}/${c.simulated}`).join(", ")
  );
process.exit(0);
