import FlatQueue from "flatqueue";
import { SimulatedCurrentClimateConstants as C } from "../data/constants";
import { type SeaLevelTemperatureSettings, seaLevelTemperatureC } from "../utils/seaLevelTemperature";
import { smoothedWindVector } from "./oceanCurrentDynamics";

/**
 * Simulated ocean current climate correction — the plan's "D" method
 * (docs/plan/ocean-current-gyre-climate.md §3), for maps without real-world coordinates.
 *
 * 1. Sea: the latitude baseline sea temperature is advected along the solved current field
 *    (`grid.cells.currentAngle`/`currentSpeed`) to a steady state, relaxing back to the baseline
 *    over `RELAX_LENGTH_KM` (scaled by speed) along the flow. The anomaly is the steady temperature minus the
 *    baseline. It never reads `grid.cells.temp`, so adding it to `temp` cannot compound.
 * 2. Land: the anomaly spreads over the sea and inland along the path that keeps the largest
 *    |anomaly| × weight (Dijkstra on −ln of it). Each step multiplies by exp(−km / reach), where the reach
 *    grows when the smoothed wind blows along the step (onshore westerlies carry sea air deep
 *    inland, offshore wind barely), and entering high ground multiplies by `BARRIER_FACTOR`.
 * 3. Seasonal half-amplitude: −AMPLITUDE_PER_WARM_C × the warm anomaly (milder winters).
 */
export interface SimulatedCurrentClimateWorld {
  readonly options: SeaLevelTemperatureSettings & { readonly winds: readonly number[] };
  readonly mapCoordinates: { readonly latN?: number; readonly latT?: number };
  readonly graphHeight: number;
  readonly grid: {
    readonly points: readonly (readonly [number, number])[];
    readonly features: readonly ({ readonly type?: string } | number | undefined)[];
    readonly cells: {
      readonly h: ArrayLike<number>;
      readonly f: ArrayLike<number>;
      readonly c: readonly (readonly number[])[];
      readonly currentAngle?: ArrayLike<number>;
      readonly currentSpeed?: ArrayLike<number>;
    };
  };
}

export interface SimulatedCurrentClimate {
  /** Annual-mean anomaly per grid cell, °C (strength not applied). */
  readonly annual: Float32Array;
  /** Seasonal half-amplitude change per grid cell, °C (strength not applied). */
  readonly amplitude: Float32Array;
}

const KM_PER_DEGREE_LATITUDE = 111.2;
/** Anomalies (and carried values) below this, °C, neither start nor continue the inland spread. */
const MIN_SOURCE_ANOMALY_C = 0.01;

let cache: { inputs: readonly unknown[]; result: SimulatedCurrentClimate | null } | undefined;

/** Null when the map has no solved currents, no ocean, or no usable latitude span. Memoized on its inputs. */
export function computeSimulatedCurrentClimate(world: SimulatedCurrentClimateWorld): SimulatedCurrentClimate | null {
  const { cells } = world.grid;
  const { options, mapCoordinates } = world;
  const inputs = [
    cells.currentAngle,
    cells.currentSpeed,
    cells.h,
    world.grid.points,
    mapCoordinates.latN,
    mapCoordinates.latT,
    world.graphHeight,
    options.temperatureEquator,
    options.temperatureNorthPole,
    options.temperatureSouthPole,
    options.winds.join(",")
  ];
  if (cache && cache.inputs.length === inputs.length && cache.inputs.every((value, i) => value === inputs[i]))
    return cache.result;
  const result = compute(world);
  cache = { inputs, result };
  return result;
}

function compute(world: SimulatedCurrentClimateWorld): SimulatedCurrentClimate | null {
  const { cells, points, features } = world.grid;
  const { currentAngle, currentSpeed } = cells;
  const latN = world.mapCoordinates.latN;
  const latT = world.mapCoordinates.latT;
  if (!currentAngle || !currentSpeed || !Number.isFinite(latN) || !Number.isFinite(latT)) return null;
  const kmPerPx = (Math.abs(latT!) * KM_PER_DEGREE_LATITUDE) / world.graphHeight;
  if (!(kmPerPx > 0)) return null;

  const n = points.length;
  const isOcean = new Uint8Array(n);
  let oceanCount = 0;
  for (let i = 0; i < n; i++) {
    const feature = features[cells.f[i]];
    if (cells.h[i] < 20 && typeof feature === "object" && feature?.type === "ocean") {
      isOcean[i] = 1;
      oceanCount++;
    }
  }
  if (!oceanCount) return null;

  const latitude = new Float32Array(n);
  const baseline = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    latitude[i] = latN! - (points[i][1] / world.graphHeight) * latT!;
    baseline[i] = seaLevelTemperatureC(latitude[i], world.options);
  }

  const seaAnomaly = steadySeaAnomaly(world, isOcean, baseline, kmPerPx);
  const annual = spreadInland(world, isOcean, seaAnomaly, latitude, kmPerPx);
  for (let i = 0; i < n; i++) annual[i] *= C.ANOMALY_SCALE;
  const amplitude = new Float32Array(n);
  for (let i = 0; i < n; i++) if (annual[i] > 0) amplitude[i] = -C.AMPLITUDE_PER_WARM_C * annual[i];
  return { annual, amplitude };
}

/** §3.1: upwind steady state of u·∇T = −(|u|/L)(T − T_eq), anomaly T − T_eq on ocean cells. */
function steadySeaAnomaly(
  world: SimulatedCurrentClimateWorld,
  isOcean: Uint8Array,
  baseline: Float32Array,
  kmPerPx: number
): Float32Array {
  const { cells, points } = world.grid;
  const angle = cells.currentAngle!;
  const speed = cells.currentSpeed!;
  const n = points.length;
  const upstream = new Int32Array(n).fill(-1);
  const carry = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!isOcean[i] || !speed[i]) continue;
    const rad = (angle[i] * Math.PI) / 180;
    const vx = Math.cos(rad);
    const vy = Math.sin(rad);
    let best = 0;
    for (const j of cells.c[i]) {
      if (!isOcean[j]) continue;
      // Direction from the neighbour to this cell: aligned with the flow means water arrives from j.
      const dx = points[i][0] - points[j][0];
      const dy = points[i][1] - points[j][1];
      const len = Math.hypot(dx, dy) || 1;
      const alignment = (vx * dx + vy * dy) / len;
      if (alignment > best) {
        best = alignment;
        upstream[i] = j;
        carry[i] = len * kmPerPx;
      }
    }
    if (upstream[i] < 0) continue;
    const speedNorm = Math.min(C.RELAX_MAX_SPEED_RATIO, speed[i] / C.RELAX_REFERENCE_SPEED);
    // Weight of the upstream value: a parcel keeps exp(-Δs/(L·speed)) of its anomaly per step.
    carry[i] = (C.RELAX_LENGTH_KM * speedNorm) / Math.max(carry[i], 1e-6);
  }

  const temp = Float32Array.from(baseline);
  for (let pass = 0; pass < C.RELAX_MAX_PASSES; pass++) {
    let maxChange = 0;
    for (let i = 0; i < n; i++) {
      const j = upstream[i];
      if (j < 0) continue;
      const next = (baseline[i] + carry[i] * temp[j]) / (1 + carry[i]);
      maxChange = Math.max(maxChange, Math.abs(next - temp[i]));
      temp[i] = next;
    }
    if (maxChange < C.RELAX_TOLERANCE_C) break;
  }

  const anomaly = new Float32Array(n);
  for (let i = 0; i < n; i++) if (isOcean[i]) anomaly[i] = temp[i] - baseline[i];
  return anomaly;
}

/**
 * §3.2: ocean cells keep their own anomaly; land/lake cells take the strongest anomaly that reaches them,
 * |a_sea| × the path weight, keeping its sign (Dijkstra on −ln|a| + Σ step cost). The search also runs
 * over the sea: the cells along the coast barely move (the solver's walls), so their own anomaly is
 * small, and the coast should feel the current a few cells offshore.
 */
function spreadInland(
  world: SimulatedCurrentClimateWorld,
  isOcean: Uint8Array,
  seaAnomaly: Float32Array,
  latitude: Float32Array,
  kmPerPx: number
): Float32Array {
  const { cells, points } = world.grid;
  const n = points.length;
  const cost = new Float64Array(n).fill(Infinity);
  const sign = new Int8Array(n);
  const queue = new FlatQueue<number>();
  for (let i = 0; i < n; i++) {
    if (!isOcean[i] || Math.abs(seaAnomaly[i]) < MIN_SOURCE_ANOMALY_C) continue;
    cost[i] = -Math.log(Math.abs(seaAnomaly[i]));
    sign[i] = Math.sign(seaAnomaly[i]);
    queue.push(i, cost[i]);
  }
  const barrierCost = -Math.log(C.BARRIER_FACTOR);
  // Weight below MIN_SOURCE_ANOMALY_C is dropped: it bounds the search on large maps.
  const maxCost = -Math.log(MIN_SOURCE_ANOMALY_C);

  while (queue.length) {
    const priority = queue.peekValue()!;
    const i = queue.pop()!;
    if (priority > cost[i]) continue; // stale entry
    for (const j of cells.c[i]) {
      const dx = points[j][0] - points[i][0];
      const dy = points[j][1] - points[i][1];
      const len = Math.hypot(dx, dy) || 1;
      const [wx, wy] = smoothedWindVector(latitude[j], world.options.winds);
      // Wind blowing along the step (|wind| ≤ 1, so calm belts fall back to the plain reach).
      const along = (wx * dx + wy * dy) / len;
      const reach = Math.max(C.INLAND_REACH_MIN_KM, C.INLAND_REACH_KM * (1 + C.WIND_REACH_GAIN * along));
      const next = cost[i] + (len * kmPerPx) / reach + (cells.h[j] >= C.BARRIER_HEIGHT ? barrierCost : 0);
      if (next >= cost[j] || next > maxCost) continue;
      cost[j] = next;
      sign[j] = sign[i];
      queue.push(j, next);
    }
  }

  const annual = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (isOcean[i]) annual[i] = seaAnomaly[i];
    else if (Number.isFinite(cost[i])) annual[i] = sign[i] * Math.exp(-cost[i]);
  }
  return annual;
}
