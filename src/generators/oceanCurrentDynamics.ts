/**
 * Ocean current dynamics modes and the pure helpers the "beta-gyre" mode needs
 * (docs/plan/ocean-current-gyre-climate.md §2): smoothed wind belts, so wind stress has curl at
 * every latitude, and a beta-plane Coriolis parameter that produces western boundary currents.
 */

/**
 * "wind-drag": the tiered wind belts pushing a drag-limited flow (no Coriolis).
 * "beta-gyre": smoothed belts plus a beta-plane Coriolis term — subtropical/subpolar gyres with
 * western intensification (Gulf Stream / Kuroshio-like boundary currents).
 */
export type OceanCurrentDynamics = "wind-drag" | "beta-gyre";
export const OCEAN_CURRENT_DYNAMICS = ["wind-drag", "beta-gyre"] as const satisfies readonly OceanCurrentDynamics[];

/** Saved in world options; absent in older saves, which means the original "wind-drag" solve. */
export function normalizeOceanCurrentDynamics(value: unknown): OceanCurrentDynamics {
  return OCEAN_CURRENT_DYNAMICS.includes(value as OceanCurrentDynamics) ? (value as OceanCurrentDynamics) : "wind-drag";
}

/** Same 6-tier lookup `generatePrecipitation()` and the tiered solve use. */
export function windTier(latitude: number): number {
  return Math.min(5, Math.max(0, (Math.abs(latitude - 89) / 30) | 0));
}

/**
 * Unit wind vector (screen axes: x east, y south) of the tier containing `latitude`.
 * `options.winds` holds compass bearings the wind blows TOWARD (0 = north, clockwise —
 * src/utils/windClimate.ts), so east = sin θ and south = −cos θ. The "wind-drag" solve predates
 * this helper and reads the bearing as a math angle (cos θ, sin θ); with the default belts that
 * keeps the northern zonal components but reverses the southern ones and every meridional one.
 * It is left unchanged so existing maps keep their currents (see the plan's §2.6).
 */
export function tieredWindVector(latitude: number, winds: readonly number[]): [number, number] {
  const bearing = (winds[windTier(latitude)] * Math.PI) / 180;
  return [Math.sin(bearing), -Math.cos(bearing)];
}

const TIER_CENTRES = [75, 45, 15, -15, -45, -75] as const;

/**
 * Wind vector blended with a cosine ramp between neighbouring tier centres (§2.3). Opposing belts
 * (trades vs westerlies) cancel at their 30° border and peak at the centres, close to Earth's
 * zonal-mean wind stress profile, so the stress has curl at every latitude instead of only at
 * tier borders. Magnitude is ≤ 1.
 */
export function smoothedWindVector(latitude: number, winds: readonly number[]): [number, number] {
  if (latitude >= TIER_CENTRES[0]) return tieredWindVector(TIER_CENTRES[0], winds);
  if (latitude <= TIER_CENTRES[5]) return tieredWindVector(TIER_CENTRES[5], winds);
  let k = 0;
  while (latitude < TIER_CENTRES[k + 1]) k++;
  const t = (TIER_CENTRES[k] - latitude) / 30;
  const s = (1 - Math.cos(Math.PI * t)) / 2;
  const [ax, ay] = tieredWindVector(TIER_CENTRES[k], winds);
  const [bx, by] = tieredWindVector(TIER_CENTRES[k + 1], winds);
  return [ax * (1 - s) + bx * s, ay * (1 - s) + by * s];
}

/** D2Q9 lattice speed of sound squared. */
const CS2 = 1 / 3;

export interface BetaPlaneInput {
  /** Linear drag coefficient (lattice units). */
  readonly drag: number;
  /** Cell size along a row/column, km. */
  readonly cellKm: number;
  /** Target Stommel boundary-layer width drag/β, km. */
  readonly stommelWidthKm: number;
  /** Minimum boundary-layer width in cells (narrower cannot be resolved on the lattice). */
  readonly minWidthCells: number;
  /** Upper bound on the slowest long-Rossby-wave basin crossing, solver steps. */
  readonly rossbyCrossingSteps: number;
  readonly latticeWidth: number;
  readonly latticeHeight: number;
}

/**
 * β in lattice units (§2.2): the Stommel width drag/β matched to `stommelWidthKm`, never narrower
 * than `minWidthCells`, and small enough that long Rossby waves (westward speed cs²/(β·Δy²) cells
 * per step at Δy rows from the centre) cross the lattice within `rossbyCrossingSteps`.
 */
export function betaPlaneLattice(input: BetaPlaneInput): number {
  const { drag, cellKm, stommelWidthKm, minWidthCells, rossbyCrossingSteps, latticeWidth, latticeHeight } = input;
  if (!(drag > 0) || !(cellKm > 0) || !(stommelWidthKm > 0)) return 0;
  let beta = Math.min((drag * cellKm) / stommelWidthKm, drag / minWidthCells);
  const halfRows = Math.max(1, (latticeHeight - 2) / 2);
  const width = Math.max(1, latticeWidth);
  if (rossbyCrossingSteps > 0) beta = Math.min(beta, (rossbyCrossingSteps * CS2) / (width * halfRows * halfRows));
  return beta;
}
