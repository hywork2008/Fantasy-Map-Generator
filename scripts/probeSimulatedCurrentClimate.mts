/**
 * P6-3 check (docs/plan/ocean-current-gyre-climate.md §3): re-solves the ocean currents of a saved map
 * with "wind-drag" and "beta-gyre", builds the simulated ocean current climate correction from each,
 * and reports the sea and land anomaly, the coasts with the sea on the west vs on the east, and time.
 * Read-only: the map is not saved.
 *
 * Usage: npx tsx scripts/probeSimulatedCurrentClimate.mts input.fmg [output.json]
 * With output.json, also writes <output>-<dynamics>.png (annual anomaly: red warm, blue cold, ±8 °C;
 * land drawn darker).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { PNG } from "pngjs";
import { appServices } from "../src/context/appServices";
import { viewContext } from "../src/context/viewContext";
import type { OceanCurrentDynamics } from "../src/generators/oceanCurrentDynamics";
import {
  computeSimulatedCurrentClimate,
  type SimulatedCurrentClimateWorld
} from "../src/generators/oceanCurrentGyreClimate";
import { OceanCurrents } from "../src/generators/oceanCurrents";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";
import type { WorldState } from "../src/types/WorldState";

const [input, output] = process.argv.slice(2);
if (!input) throw new Error("Usage: probeSimulatedCurrentClimate.mts input.fmg [output.json]");

/** Land cells within this many cells of the sea along their row count as coast. */
const COAST_CELLS = 3;

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const world = host.world;
const { grid, mapCoordinates: mc, graphHeight } = world;
const { cellsX, cellsY } = grid;
const n = cellsX * cellsY;
const latOf = (i: number) => (mc.latN as number) - (grid.points[i][1] / graphHeight) * (mc.latT as number);
const isOcean = (i: number) => grid.cells.h[i] < 20 && grid.features[grid.cells.f[i]]?.type === "ocean";

// Land cells with the ocean close on one side of the row only.
const seaWest: number[] = [];
const seaEast: number[] = [];
for (let y = 0; y < cellsY; y++)
  for (let x = 0; x < cellsX; x++) {
    const i = y * cellsX + x;
    if (isOcean(i)) continue;
    const near = (dir: number) => {
      for (let d = 1; d <= COAST_CELLS; d++) {
        const xx = x + dir * d;
        if (xx < 0 || xx >= cellsX) return false;
        if (isOcean(y * cellsX + xx)) return true;
      }
      return false;
    };
    const west = near(-1);
    const east = near(1);
    if (west && !east) seaWest.push(i);
    if (east && !west) seaEast.push(i);
  }

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
function stats(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const p = (q: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
  return {
    cells: values.length,
    mean: round(values.reduce((s, v) => s + v, 0) / values.length),
    p05: p(0.05),
    p50: p(0.5),
    p95: p(0.95),
    min: round(sorted[0]),
    max: round(sorted[sorted.length - 1])
  };
}

const PX = 6;
function writePng(path: string, annual: Float32Array) {
  const png = new PNG({ width: cellsX * PX, height: cellsY * PX });
  for (let i = 0; i < n; i++) {
    const t = Math.max(-1, Math.min(1, annual[i] / 8));
    let [r, g, b] = t >= 0 ? [255, 255 - 220 * t, 255 - 220 * t] : [255 + 220 * t, 255 + 220 * t, 255];
    if (!isOcean(i)) [r, g, b] = [r * 0.75, g * 0.75, b * 0.75];
    const cx = (i % cellsX) * PX;
    const cy = Math.floor(i / cellsX) * PX;
    for (let dy = 0; dy < PX; dy++)
      for (let dx = 0; dx < PX; dx++) {
        const o = ((cy + dy) * png.width + cx + dx) * 4;
        png.data[o] = r;
        png.data[o + 1] = g;
        png.data[o + 2] = b;
        png.data[o + 3] = 255;
      }
  }
  writeFileSync(path, PNG.sync.write(png));
}

function summarize(dynamics: OceanCurrentDynamics) {
  world.options.oceanCurrentDynamics = dynamics;
  const state = { grid, options: world.options } as unknown as WorldState;
  OceanCurrents.solveFlow(world, viewContext, appServices, state, "full");
  const t0 = performance.now();
  const result = computeSimulatedCurrentClimate(world as unknown as SimulatedCurrentClimateWorld);
  const ms = performance.now() - t0;
  if (!result) throw new Error("no simulated climate");
  const { annual, amplitude } = result;
  const sea: number[] = [];
  const coastalSea: number[] = [];
  for (let i = 0; i < n; i++)
    if (isOcean(i) && grid.cells.c[i].some(j => !isOcean(j))) coastalSea.push(annual[i]);
  const land: number[] = [];
  for (let i = 0; i < n; i++) (isOcean(i) ? sea : land).push(annual[i]);
  const band = (cells: number[], lo: number, hi: number) =>
    stats(cells.filter(i => Math.abs(latOf(i)) >= lo && Math.abs(latOf(i)) < hi).map(i => annual[i]));
  if (output) writePng(output.replace(/\.json$/, `-${dynamics}.png`), annual);
  return {
    dynamics,
    ms: Math.round(ms),
    sea: stats(sea),
    coastalSea: stats(coastalSea),
    coastalSeaSpeed: stats(
      Array.from({ length: n }, (_, i) => i)
        .filter(i => isOcean(i) && grid.cells.c[i].some(j => !isOcean(j)))
        .map(i => grid.cells.currentSpeed[i])
    ),
    land: stats(land),
    landAmplitude: stats(Array.from(amplitude).filter((_, i) => !isOcean(i))),
    // Mid latitudes: sea on the west ≈ Europe (onshore westerlies), sea on the east ≈ North American east coast.
    coastSeaWest: { "35-60": band(seaWest, 35, 60), "10-35": band(seaWest, 10, 35) },
    coastSeaEast: { "35-60": band(seaEast, 35, 60), "10-35": band(seaEast, 10, 35) }
  };
}

const report = {
  input,
  latitude: [round(mc.latN as number), round((mc.latN as number) - (mc.latT as number))],
  options: {
    temperatureEquator: world.options.temperatureEquator,
    temperatureNorthPole: world.options.temperatureNorthPole,
    temperatureSouthPole: world.options.temperatureSouthPole,
    winds: world.options.winds
  },
  modes: [summarize("wind-drag"), summarize("beta-gyre")]
};
const text = JSON.stringify(report, null, 1);
if (output) writeFileSync(output, text);
console.log(text);
