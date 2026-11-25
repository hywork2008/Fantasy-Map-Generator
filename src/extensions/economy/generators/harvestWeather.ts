/**
 * Year-to-year harvest weather (docs/plan/harvest-weather-variability.md §4.3–§4.4). Each climate
 * zone draws one weather value z per year (mean 0, standard deviation 1, positive = a bad year),
 * linked to its neighbouring zones and weakly to last year's. A cell's harvest factor is
 * h = max(0, 1 − σz) / m(σ): normal-year yields stay the long-run mean, and σ grows as the land
 * gets drier.
 */

/** Share of last year's weather kept (Campbell & Ó Gráda: a bad harvest raised the next year's odds 1.2–1.3×). */
export const HARVEST_WEATHER_PERSISTENCE = 0.1;
/** Weight of each adjacent zone's draw; adjacent zones correlate at about 0.4 (§4.2). */
export const HARVEST_WEATHER_NEIGHBOUR_WEIGHT = 0.2;
/** Share of σ removed at full irrigation development (irrigated rice: CV 6% against 26% rainfed). */
export const HARVEST_IRRIGATION_VARIABILITY_MITIGATION = 0.8;
/** Extra σ per unit of Little-Ice-Age episode depth (Kelly & Ó Gráda: cold eras were more volatile). */
export const HARVEST_COLD_EPISODE_VARIABILITY = 0.5;
/** z is kept within ±this many standard deviations. */
const HARVEST_WEATHER_Z_LIMIT = 4;

/**
 * Harvest standard deviation at a precipitation proxy (100 mm units, 50 mm steps): 0.18 from 600 mm
 * (medieval England), 0.30 at 400 mm, 0.60 at 250 mm and below (modern Morocco, Spain, Australia; §3.1).
 */
export function getHarvestBaseVariability(precipitation: number): number {
  if (!(precipitation < 6)) return 0.18;
  if (precipitation >= 4) return 0.3 - ((precipitation - 4) / 2) * 0.12;
  if (precipitation > 2.5) return 0.6 - ((precipitation - 2.5) / 1.5) * 0.3;
  return 0.6;
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** Standard normal cumulative distribution (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** E[max(0, 1 − σz)] for standard normal z: the floor at 0 lifts the mean by this factor. */
export function getHarvestFloorMean(sigma: number): number {
  if (!(sigma > 0)) return 1;
  const a = 1 / sigma;
  return 1 + sigma * (Math.exp(-(a * a) / 2) / SQRT_2PI - a * (1 - normalCdf(a)));
}

/** This year's harvest factor for one cell; long-run mean 1. */
export function getHarvestWeatherFactor(sigma: number, z: number): number {
  if (!(sigma > 0)) return 1;
  return Math.max(0, 1 - sigma * z) / getHarvestFloorMean(sigma);
}

/** σ for one cell: base by precipitation, eased by irrigation, scaled by the setting and cold eras. */
export function getCellHarvestVariability(
  precipitation: number,
  irrigationDevelopment: number,
  setting: number,
  coldEpisodeDepth: number
): number {
  const irrigation = Math.min(1, Math.max(0, irrigationDevelopment || 0));
  return (
    getHarvestBaseVariability(precipitation) *
    (1 - irrigation * HARVEST_IRRIGATION_VARIABILITY_MITIGATION) *
    Math.max(0, setting) *
    (1 + HARVEST_COLD_EPISODE_VARIABILITY * Math.max(0, coldEpisodeDepth || 0))
  );
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let k = 0; k < value.length; k++) {
    hash ^= value.charCodeAt(k);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic uniform stream from the map seed and year, apart from the simulation RNG. */
function createYearStream(seed: string, year: number): () => number {
  let state = hashString(`${seed}:harvest-weather:${year}`) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * This year's new weather for every zone: one standard normal draw per zone, mixed with the adjacent
 * zones' draws and rescaled to standard deviation 1.
 */
export function drawZoneWeatherShocks(
  seed: string,
  year: number,
  neighbours: readonly (readonly number[])[]
): Float64Array {
  const next = createYearStream(seed, year);
  const draws = new Float64Array(neighbours.length);
  for (let k = 0; k < draws.length; k++) {
    const u = 1 - next();
    draws[k] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  }
  const alpha = HARVEST_WEATHER_NEIGHBOUR_WEIGHT;
  const shocks = new Float64Array(draws.length);
  for (let k = 0; k < draws.length; k++) {
    let sum = draws[k];
    for (const other of neighbours[k]) sum += alpha * draws[other];
    shocks[k] = sum / Math.sqrt(1 + alpha * alpha * neighbours[k].length);
  }
  return shocks;
}

/** z = ρ × last year's z + √(1 − ρ²) × this year's shock. A missing or mismatched history starts at 0. */
export function advanceZoneWeather(previous: ArrayLike<number> | undefined, shocks: Float64Array): Float32Array {
  const rho = HARVEST_WEATHER_PERSISTENCE;
  const keep = previous && previous.length === shocks.length ? previous : undefined;
  const z = new Float32Array(shocks.length);
  for (let k = 0; k < shocks.length; k++) {
    const value = rho * (Number(keep?.[k]) || 0) + Math.sqrt(1 - rho * rho) * shocks[k];
    z[k] = Math.max(-HARVEST_WEATHER_Z_LIMIT, Math.min(HARVEST_WEATHER_Z_LIMIT, value));
  }
  return z;
}
