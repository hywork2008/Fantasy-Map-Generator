/**
 * P6-0 probe (docs/plan/ocean-current-gyre-climate.md §2.4): runs the D2Q9 ocean-current solve on a
 * walled rectangular basin and reports western intensification, density deviation, convergence and
 * time for three variants — the current tiered wind ("wind-drag"), smoothed wind belts without beta,
 * and smoothed wind belts with the beta term ("beta-gyre").
 *
 * Usage: npx tsx scripts/probeOceanGyre.mts [dxKm ...] [--width-km 5000] [--lat 15,60] [--stommel-km 100]
 *        [--force 0.0003] [--drag 0.003]
 */
import { performance } from "node:perf_hooks";
import { FluidSolverConstants, OceanCurrentConstants } from "../src/data/constants";
import { createLattice, type FluidLattice, step } from "../src/generators/fluidSolver";

const DEFAULT_WINDS = [225, 45, 225, 315, 135, 315];
const KM_PER_DEGREE = 111.2;

interface Args {
  dxList: number[];
  widthKm: number;
  latS: number;
  latN: number;
  stommelKm: number;
  force: number;
  drag: number;
  iterations: number;
  /** Upper bound on the slowest Rossby-wave basin crossing, in solver steps (0 = no bound). */
  crossSteps: number;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    dxList: [],
    widthKm: 5000,
    latS: 15,
    latN: 60,
    stommelKm: 100,
    force: OceanCurrentConstants.WIND_FORCE_MAGNITUDE,
    drag: OceanCurrentConstants.DRAG_COEFFICIENT,
    iterations: FluidSolverConstants.ITERATIONS_FULL_GENERATION,
    crossSteps: 3500
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--width-km") out.widthKm = Number(argv[++i]);
    else if (a === "--lat") [out.latS, out.latN] = argv[++i].split(",").map(Number);
    else if (a === "--stommel-km") out.stommelKm = Number(argv[++i]);
    else if (a === "--force") out.force = Number(argv[++i]);
    else if (a === "--drag") out.drag = Number(argv[++i]);
    else if (a === "--iterations") out.iterations = Number(argv[++i]);
    else if (a === "--cross-steps") out.crossSteps = Number(argv[++i]);
    else out.dxList.push(Number(a));
  }
  if (!out.dxList.length) out.dxList = [30, 15];
  return out;
}

function tierOf(lat: number): number {
  return Math.min(5, (Math.abs(lat - 89) / 30) | 0);
}

/** Wind unit vector (screen axes) for the current tiered belts. */
function tieredWind(lat: number): [number, number] {
  const a = (DEFAULT_WINDS[tierOf(lat)] * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a)];
}

/** §2.3: cosine blend between neighbouring tier centres (75, 45, 15, -15, -45, -75). */
function smoothWind(lat: number): [number, number] {
  const centres = [75, 45, 15, -15, -45, -75];
  if (lat >= centres[0]) return tieredWind(centres[0]);
  if (lat <= centres[5]) return tieredWind(centres[5]);
  let k = 0;
  while (!(lat <= centres[k] && lat >= centres[k + 1])) k++;
  const t = (centres[k] - lat) / 30;
  const s = (1 - Math.cos(Math.PI * t)) / 2;
  const [ax, ay] = tieredWind(centres[k]);
  const [bx, by] = tieredWind(centres[k + 1]);
  return [ax * (1 - s) + bx * s, ay * (1 - s) + by * s];
}

interface Variant {
  name: string;
  smooth: boolean;
  beta: boolean;
}

function buildLattice(args: Args, dx: number, variant: Variant) {
  const width = Math.round(args.widthKm / dx) + 2;
  const height = Math.round(((args.latN - args.latS) * KM_PER_DEGREE) / dx) + 2;
  const lattice = createLattice(width, height);
  const latOf = (y: number) => args.latN - ((y - 0.5) / (height - 2)) * (args.latN - args.latS);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        lattice.obstacle[i] = 1;
        continue;
      }
      const [wx, wy] = variant.smooth ? smoothWind(latOf(y)) : tieredWind(latOf(y));
      lattice.forceX[i] = wx * args.force;
      lattice.forceY[i] = wy * args.force;
    }
  }
  let betaLattice = 0;
  if (variant.beta) {
    betaLattice = Math.min(args.drag / 2, (args.drag * dx) / args.stommelKm);
    // Long Rossby waves travel west at c = cs² / (β·Δy²) cells/step at Δy rows from the centre;
    // keep the slowest crossing of the basin width within crossSteps so the solve can settle.
    if (args.crossSteps > 0) {
      const halfRows = (height - 2) / 2;
      betaLattice = Math.min(betaLattice, (args.crossSteps / 3) / ((width - 2) * halfRows * halfRows));
    }
    const coriolis = new Float32Array(width * height);
    const yc = (height - 1) / 2;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) coriolis[y * width + x] = betaLattice * (yc - y);
    lattice.coriolis = coriolis;
  }
  return { lattice, width, height, latOf, betaLattice };
}

function measure(lattice: FluidLattice, width: number, height: number) {
  const inner = width - 2;
  // Middle 60% of the rows: away from the zonal walls, where the gyre interior and its western
  // boundary current sit.
  const rowFrom = 1 + Math.round((height - 2) * 0.2);
  const rowTo = height - 2 - Math.round((height - 2) * 0.2);
  const band = Math.max(1, Math.round(inner * 0.1));
  let westMax = 0;
  let eastMax = 0;
  let rhoDev = 0;
  let speedSum = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      rhoDev = Math.max(rhoDev, Math.abs(lattice.rho[i] - 1));
      speedSum += Math.hypot(lattice.ux[i], lattice.uy[i]);
      count++;
      if (y < rowFrom || y > rowTo) continue;
      const v = Math.abs(lattice.uy[i]);
      if (x <= band) westMax = Math.max(westMax, v);
      if (x > inner - band) eastMax = Math.max(eastMax, v);
    }
  }
  return { ratio: westMax / Math.max(eastMax, 1e-12), westMax, eastMax, rhoDev, meanSpeed: speedSum / count };
}

function run(args: Args, dx: number, variant: Variant) {
  const { lattice, width, height, latOf, betaLattice } = buildLattice(args, dx, variant);
  const tau = FluidSolverConstants.RELAXATION_TIME;
  const t0 = performance.now();
  for (let k = 0; k < args.iterations; k++) step(lattice, tau, args.drag);
  const ms = performance.now() - t0;
  const at = measure(lattice, width, height);
  const ux = lattice.ux.slice();
  const uy = lattice.uy.slice();
  for (let k = 0; k < args.iterations; k++) step(lattice, tau, args.drag);
  let diff = 0;
  let base = 0;
  for (let i = 0; i < ux.length; i++) {
    if (lattice.obstacle[i]) continue;
    diff += Math.hypot(lattice.ux[i] - ux[i], lattice.uy[i] - uy[i]);
    base += Math.hypot(ux[i], uy[i]);
  }
  const later = measure(lattice, width, height);
  return {
    dxKm: dx,
    variant: variant.name,
    size: `${width}x${height}`,
    deltaCells: betaLattice ? Number((args.drag / betaLattice).toFixed(1)) : 0,
    betaLattice: Number(betaLattice.toExponential(2)),
    fMax: Number((betaLattice * ((height - 1) / 2)).toFixed(4)),
    ratio: Number(at.ratio.toFixed(2)),
    ratioLater: Number(later.ratio.toFixed(2)),
    rhoDev: Number(at.rhoDev.toFixed(4)),
    meanSpeed: Number(at.meanSpeed.toFixed(4)),
    convergence: Number((diff / base).toFixed(4)),
    ms: Math.round(ms)
  };
}

const args = parseArgs(process.argv.slice(2));
const variants: Variant[] = [
  { name: "wind-drag", smooth: false, beta: false },
  { name: "smooth", smooth: true, beta: false },
  { name: "beta-gyre", smooth: true, beta: true }
];
const rows = [];
for (const dx of args.dxList) for (const v of variants) rows.push(run(args, dx, v));
console.table(rows);
