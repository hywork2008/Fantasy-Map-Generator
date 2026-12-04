/**
 * P6-1 check (docs/plan/ocean-current-gyre-climate.md §2.4): re-solves the ocean currents of a saved
 * map with "wind-drag" and "beta-gyre" and reports speed percentiles, western vs eastern boundary
 * meridional speed, convergence (1500 vs 3000 iterations) and time. Read-only: the map is not saved.
 *
 * Usage: npx tsx scripts/probeMapOceanGyre.mts input.fmg [output.json]
 * With output.json, also writes <output>-<dynamics>.png (land grey, ocean shaded by speed, arrows
 * every 3 cells).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { PNG } from "pngjs";
import { appServices } from "../src/context/appServices";
import { viewContext } from "../src/context/viewContext";
import { FluidSolverConstants } from "../src/data/constants";
import type { OceanCurrentDynamics } from "../src/generators/oceanCurrentDynamics";
import { OceanCurrents } from "../src/generators/oceanCurrents";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";
import type { WorldState } from "../src/types/WorldState";

const [input, output] = process.argv.slice(2);
if (!input) throw new Error("Usage: probeMapOceanGyre.mts input.fmg [output.json]");

/** Ocean cells this many cells from land on one side and open water on the other count as a boundary. */
const SHORE_CELLS = 4;
const OPEN_CELLS = 20;

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const world = host.world;
const { grid, mapCoordinates: mc, graphHeight } = world;
const { cellsX, cellsY } = grid;
const n = cellsX * cellsY;
const latOf = (i: number) => (mc.latN as number) - (grid.points[i][1] / graphHeight) * (mc.latT as number);
const isOcean = (i: number) => grid.cells.h[i] < 20 && grid.features[grid.cells.f[i]]?.type === "ocean";

// Distance (cells) to the nearest non-ocean cell westward / eastward along the row, capped.
const landWest = new Uint8Array(n);
const landEast = new Uint8Array(n);
for (let y = 0; y < cellsY; y++)
  for (let x = 0; x < cellsX; x++) {
    const i = y * cellsX + x;
    if (!isOcean(i)) continue;
    const scan = (dir: number) => {
      for (let d = 1; d <= OPEN_CELLS; d++) {
        const xx = x + dir * d;
        if (xx < 0 || xx >= cellsX) return OPEN_CELLS + 1; // map edge: treated as open water
        if (!isOcean(y * cellsX + xx)) return d;
      }
      return OPEN_CELLS + 1;
    };
    landWest[i] = scan(-1);
    landEast[i] = scan(1);
  }

function solve(dynamics: OceanCurrentDynamics, iterations: number) {
  (FluidSolverConstants as { ITERATIONS_FULL_GENERATION: number }).ITERATIONS_FULL_GENERATION = iterations;
  world.options.oceanCurrentDynamics = dynamics;
  const state = { grid, options: world.options } as unknown as WorldState;
  const t0 = performance.now();
  OceanCurrents.generate(world, viewContext, appServices, state, "full");
  const ms = performance.now() - t0;
  const vx = new Float32Array(n);
  const vy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (grid.cells.currentAngle[i] * Math.PI) / 180;
    vx[i] = grid.cells.currentSpeed[i] * Math.cos(a);
    vy[i] = grid.cells.currentSpeed[i] * Math.sin(a);
  }
  return { vx, vy, ms, ambient: grid.cells.ambientCurrentSpeed.slice() };
}

const PX = 8;
function writePng(path: string, vx: Float32Array, vy: Float32Array) {
  const png = new PNG({ width: cellsX * PX, height: cellsY * PX });
  const put = (px: number, py: number, r: number, g: number, b: number) => {
    if (px < 0 || py < 0 || px >= png.width || py >= png.height) return;
    const o = (py * png.width + px) * 4;
    png.data[o] = r;
    png.data[o + 1] = g;
    png.data[o + 2] = b;
    png.data[o + 3] = 255;
  };
  for (let i = 0; i < n; i++) {
    const cx = (i % cellsX) * PX;
    const cy = Math.floor(i / cellsX) * PX;
    const t = Math.min(1, Math.hypot(vx[i], vy[i]) / 80);
    const [r, g, b] = isOcean(i) ? [255 - 200 * t, 255 - 120 * t, 255 - 30 * t] : [170, 170, 160];
    for (let dy = 0; dy < PX; dy++) for (let dx = 0; dx < PX; dx++) put(cx + dx, cy + dy, r, g, b);
  }
  for (let y = 1; y < cellsY; y += 3)
    for (let x = 1; x < cellsX; x += 3) {
      const i = y * cellsX + x;
      const s = Math.hypot(vx[i], vy[i]);
      if (!isOcean(i) || s < 1) continue;
      const len = 3 + Math.min(1, s / 60) * PX * 2;
      const ux = vx[i] / s;
      const uy = vy[i] / s;
      const ox = x * PX + PX / 2;
      const oy = y * PX + PX / 2;
      for (let k = 0; k <= len; k++) put(Math.round(ox + ux * k), Math.round(oy + uy * k), 20, 20, 60);
      for (let k = 0; k < 3; k++) put(Math.round(ox + ux * len), Math.round(oy + uy * len) + k - 1, 200, 30, 30);
    }
  writeFileSync(path, PNG.sync.write(png));
}

function percentile(values: number[], p: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function summarize(dynamics: OceanCurrentDynamics) {
  const a = solve(dynamics, 1500);
  const b = solve(dynamics, 3000);
  const speeds: number[] = [];
  const west: number[] = [];
  const east: number[] = [];
  let diff = 0;
  let base = 0;
  for (let i = 0; i < n; i++) {
    if (!isOcean(i)) continue;
    const s = Math.hypot(a.vx[i], a.vy[i]);
    speeds.push(s);
    diff += Math.hypot(a.vx[i] - b.vx[i], a.vy[i] - b.vy[i]);
    base += s;
    const lat = Math.abs(latOf(i));
    if (lat < 10 || lat > 55) continue;
    const v = Math.abs(a.vy[i]);
    // Land close on the west and open water to the east: the western boundary of a basin.
    if (landWest[i] <= SHORE_CELLS && landEast[i] > OPEN_CELLS) west.push(v);
    if (landEast[i] <= SHORE_CELLS && landWest[i] > OPEN_CELLS) east.push(v);
  }
  const ambient = Array.from(a.ambient).filter((_, i) => isOcean(i));
  if (output) writePng(output.replace(/\.json$/, `-${dynamics}.png`), a.vx, a.vy);
  const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
  return {
    dynamics,
    oceanCells: speeds.length,
    speed: { p50: round(percentile(speeds, 0.5)), p90: round(percentile(speeds, 0.9)), p99: round(percentile(speeds, 0.99)), max: round(Math.max(...speeds)) },
    ambientP50: round(percentile(ambient, 0.5)),
    westBoundary: { cells: west.length, p90: round(percentile(west, 0.9)), max: round(Math.max(0, ...west)) },
    eastBoundary: { cells: east.length, p90: round(percentile(east, 0.9)), max: round(Math.max(0, ...east)) },
    westEastP90Ratio: round(percentile(west, 0.9) / Math.max(1e-9, percentile(east, 0.9)), 2),
    convergence: round(diff / Math.max(1e-9, base), 4),
    ms1500: Math.round(a.ms)
  };
}

const result = {
  input,
  lattice: `${cellsX}x${cellsY}`,
  latitude: [mc.latS, mc.latN],
  cellKm: Math.round(((Math.abs(mc.latT as number) * 111.2) / cellsY) * 10) / 10,
  modes: [summarize("wind-drag"), summarize("beta-gyre")]
};
console.log(JSON.stringify(result, null, 1));
if (output) writeFileSync(output, `${JSON.stringify(result, null, 1)}\n`);
