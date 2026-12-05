/**
 * P6-5 ② (docs/plan/ocean-current-gyre-climate.md §8): what the current dynamics change on a generated
 * map — temperature, biomes, glaciers, population, ports, sea routes and their current-driven travel
 * time. Run once per map and compare the JSON of a "wind-drag" and a "beta-gyre" map of the same seed.
 *
 * Usage: npx tsx scripts/summarizeOceanCurrentImpact.mts input.fmg output.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getBiomeKey } from "../src/data/biomeCatalog";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: summarizeOceanCurrentImpact.mts input.fmg output.json");
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const { grid, pack, options, biomesData } = host.world;

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);
const pct = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
};

const landTemp: number[] = [];
for (let i = 0; i < grid.cells.h.length; i++) if (grid.cells.h[i] >= 20) landTemp.push(grid.cells.temp[i]);

const biomes: Record<string, number> = {};
let rural = 0;
for (let i = 0; i < pack.cells.i.length; i++) {
  if (pack.cells.h[i] < 20) continue;
  const b = String(getBiomeKey(biomesData, pack.cells.biomeCode[i]) ?? pack.cells.biomeCode[i]);
  biomes[b] = (biomes[b] ?? 0) + 1;
  rural += pack.cells.pop[i] ?? 0;
}
const burgs = pack.burgs.filter(b => b?.i && !b.removed);
const seaPorts = burgs.filter(b => b.port && pack.features[b.port]?.type === "ocean").length;

/** Same rule as getSeaConditionMultiplier (caravanMovement.ts) at strength 1; time relative to no current. */
function legFactor(points: readonly (readonly number[])[], forward: boolean): number {
  const ordered = forward ? points : [...points].reverse();
  let withCurrent = 0;
  let still = 0;
  for (let k = 0; k + 1 < ordered.length; k++) {
    const [x0, y0, c0] = ordered[k];
    const [x1, y1] = ordered[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (!len) continue;
    const g = pack.cells.g[c0];
    const a = (grid.cells.currentAngle[g] * Math.PI) / 180;
    const s = grid.cells.currentSpeed[g];
    const alignment = Math.max(-1, Math.min(1, ((Math.cos(a) * s * (x1 - x0)) + Math.sin(a) * s * (y1 - y0)) / len / 255));
    withCurrent += len / Math.max(0.1, Math.min(2, 1 + alignment));
    still += len;
  }
  return still ? withCurrent / still : 1;
}
const routeFactors: number[] = [];
const asymmetry: number[] = [];
for (const route of pack.routes ?? []) {
  if (route.group !== "searoutes" || !route.points?.length) continue;
  const f = legFactor(route.points, true);
  const b = legFactor(route.points, false);
  routeFactors.push((f + b) / 2);
  asymmetry.push(Math.abs(f - b) / ((f + b) / 2));
}

let enclosed = 0;
const enclosure = (pack.cells as unknown as { enclosure?: ArrayLike<number> }).enclosure;
if (enclosure) for (let i = 0; i < enclosure.length; i++) if (enclosure[i]) enclosed++;

const report = {
  input,
  dynamics: options.oceanCurrentDynamics,
  oceanCurrentClimate: options.oceanCurrentClimate,
  landTemp: { mean: round(mean(landTemp)), p05: pct(landTemp, 0.05), p95: pct(landTemp, 0.95) },
  biomes,
  glacierCells: biomes.glacier ?? 0,
  population: { rural: round(rural), burgs: round(burgs.reduce((s, b) => s + (b.population ?? 0), 0)), burgCount: burgs.length, seaPorts },
  seaRoutes: {
    count: routeFactors.length,
    timeFactorMean: round(mean(routeFactors), 3),
    asymmetryP50: round(pct(asymmetry, 0.5), 3),
    asymmetryP90: round(pct(asymmetry, 0.9), 3)
  },
  currentSpeed: { p50: pct(Array.from(grid.cells.currentSpeed).filter((_, i) => grid.cells.h[i] < 20), 0.5), p90: pct(Array.from(grid.cells.currentSpeed).filter((_, i) => grid.cells.h[i] < 20), 0.9) },
  enclosedPackCells: enclosure ? enclosed : null,
  biomeCells: Array.from(pack.cells.biomeCode),
  packH: Array.from(pack.cells.h)
};
writeFileSync(output, JSON.stringify(report));
process.exit(0);
