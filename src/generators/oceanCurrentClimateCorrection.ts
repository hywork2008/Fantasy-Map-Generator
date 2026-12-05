/**
 * Warm/cold ocean current temperature correction (docs/plan/ocean-current-temperature-correction.md §5).
 * Earth-region maps sample the baked anomaly raster at each grid cell's latitude/longitude ("raster"
 * source); other maps can use the anomaly simulated from the solved currents ("simulated" source,
 * docs/plan/ocean-current-gyre-climate.md §3). The annual offset is added in calculateTemperatures().
 */
import { getEarthRegion } from "../data/earthRegions";
import {
  OCEAN_CURRENT_CLIMATE_EFFECTS,
  type OceanCurrentClimateEffect,
  oceanCurrentClimateTableHash
} from "../data/oceanCurrentClimate";
import {
  decodeOceanCurrentClimateRaster,
  OCEAN_CURRENT_RASTER_PATH,
  type OceanCurrentClimateRaster,
  sampleOceanCurrentClimateRaster
} from "../data/oceanCurrentClimateRaster";
import { loadEarthRasterBytes } from "./earthRegionHeightmap";
import { normalizeOceanCurrentDynamics } from "./oceanCurrentDynamics";
import { computeSimulatedCurrentClimate, type SimulatedCurrentClimateWorld } from "./oceanCurrentGyreClimate";

export type OceanCurrentClimateMode = "auto" | "earth" | "simulated" | "off";
export const OCEAN_CURRENT_CLIMATE_MODES = [
  "auto",
  "earth",
  "simulated",
  "off"
] as const satisfies readonly OceanCurrentClimateMode[];
export const OCEAN_CURRENT_CLIMATE_STRENGTH_MAX = 1.5;

/** Saved in world options. Absent in older saves, which means "off". */
export interface OceanCurrentClimateOptions {
  readonly mode: OceanCurrentClimateMode;
  /** Effect multiplier, 0–1.5. */
  readonly strength: number;
  /** Earth-region template the map was generated from; `auto` needs it (saves don't keep the template). */
  readonly region?: string;
}

export function normalizeOceanCurrentClimate(value: unknown): OceanCurrentClimateOptions {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const mode = OCEAN_CURRENT_CLIMATE_MODES.includes(raw.mode as OceanCurrentClimateMode)
    ? (raw.mode as OceanCurrentClimateMode)
    : "off";
  const strength = Number(raw.strength);
  return {
    mode,
    strength: Number.isFinite(strength) ? Math.min(Math.max(strength, 0), OCEAN_CURRENT_CLIMATE_STRENGTH_MAX) : 1,
    ...(typeof raw.region === "string" && getEarthRegion(raw.region) ? { region: raw.region } : {})
  };
}

/** Options for a new map from the UI store values and the selected heightmap template. */
export function buildOceanCurrentClimateOptions(
  mode: OceanCurrentClimateMode,
  strength: number,
  template: string
): OceanCurrentClimateOptions {
  return normalizeOceanCurrentClimate({ mode, strength, region: template });
}

/** Map coordinates within this many degrees of the region bbox count as the region's own window. */
const ANCHOR_TOLERANCE_DEG = 0.25;

type MapWindow = { latN?: number; latS?: number; lonW?: number; lonE?: number };

/**
 * True when the map window is the region's real bbox: the climate anchor, unmoved and unscoped
 * (docs §5.1). A moved latitude/longitude or a Province/Islet window no longer matches the terrain.
 */
export function isOceanCurrentClimateAnchored(regionId: string | undefined, coords: MapWindow): boolean {
  const region = regionId ? getEarthRegion(regionId) : undefined;
  if (!region) return false;
  const pairs: [number | undefined, number][] = [
    [coords.latN, region.north],
    [coords.latS, region.south],
    [coords.lonW, region.west],
    [coords.lonE, region.east]
  ];
  return pairs.every(
    ([value, expected]) => Number.isFinite(value) && Math.abs(value! - expected) <= ANCHOR_TOLERANCE_DEG
  );
}

/** "raster": the baked Earth anomaly. "simulated": the anomaly from the solved currents (D method). */
export type OceanCurrentClimateSource = "raster" | "simulated";

export type OceanCurrentClimateStatus =
  | { readonly active: true; readonly source: OceanCurrentClimateSource }
  | { readonly active: false; readonly reason: "off" | "needs-beta-gyre" | "moved" | "raster-unavailable" };

type OceanCurrentClimateStatusOptions = { oceanCurrentClimate?: unknown; oceanCurrentDynamics?: unknown };

let rasterCache: OceanCurrentClimateRaster | null | undefined;
let rasterLoading: Promise<OceanCurrentClimateRaster | null> | undefined;

/** Loads (once) and validates the baked raster; null when missing or baked from another table. */
export function loadOceanCurrentClimateRaster(): Promise<OceanCurrentClimateRaster | null> {
  if (rasterCache !== undefined) return Promise.resolve(rasterCache);
  rasterLoading ??= loadEarthRasterBytes(OCEAN_CURRENT_RASTER_PATH)
    .then(bytes => {
      const raster = decodeOceanCurrentClimateRaster(bytes);
      if (raster.tableHash !== oceanCurrentClimateTableHash()) {
        console.warn("Ocean current climate raster was baked from another effect table; correction disabled");
        return null;
      }
      return raster;
    })
    .catch(error => {
      console.warn("Ocean current climate raster unavailable; correction disabled", error);
      return null;
    })
    .then(raster => {
      rasterCache = raster;
      return raster;
    });
  return rasterLoading;
}

/** Synchronous access for calculateTemperatures(); undefined until loadOceanCurrentClimateRaster() settles. */
export function getLoadedOceanCurrentClimateRaster(): OceanCurrentClimateRaster | null | undefined {
  return rasterCache;
}

/** Await before any synchronous temperature/climate pass that may need the raster (generation, load). */
export async function preloadOceanCurrentClimate(options: { oceanCurrentClimate?: unknown }): Promise<void> {
  if (normalizeOceanCurrentClimate(options.oceanCurrentClimate).mode !== "off") await loadOceanCurrentClimateRaster();
}

/** Test seam. */
export function setOceanCurrentClimateRasterForTests(raster: OceanCurrentClimateRaster | null | undefined): void {
  rasterCache = raster;
  rasterLoading = undefined;
}

/**
 * Which correction applies (docs/plan/ocean-current-gyre-climate.md §4). `auto`: the raster on an
 * anchored Earth-region map, otherwise the simulated anomaly when the currents are `beta-gyre` (the
 * wind-drag field carries heat the wrong way). `simulated` runs on either current dynamics.
 */
export function getOceanCurrentClimateStatus(
  options: OceanCurrentClimateStatusOptions,
  coords: MapWindow
): OceanCurrentClimateStatus {
  const settings = normalizeOceanCurrentClimate(options.oceanCurrentClimate);
  if (settings.mode === "off") return { active: false, reason: "off" };
  if (settings.mode === "simulated") return { active: true, source: "simulated" };
  if (settings.mode === "auto" && !isOceanCurrentClimateAnchored(settings.region, coords)) {
    if (normalizeOceanCurrentDynamics(options.oceanCurrentDynamics) === "beta-gyre")
      return { active: true, source: "simulated" };
    return { active: false, reason: settings.region ? "moved" : "needs-beta-gyre" };
  }
  if (!rasterCache) return { active: false, reason: "raster-unavailable" };
  return { active: true, source: "raster" };
}

export interface OceanCurrentClimateWorld {
  readonly options: OceanCurrentClimateStatusOptions & Partial<SimulatedCurrentClimateWorld["options"]>;
  readonly mapCoordinates: { latN?: number; latS?: number; latT?: number; lonW?: number; lonE?: number; lonT?: number };
  readonly graphWidth: number;
  readonly graphHeight: number;
  /** `features` and `cells` are read by the simulated source only. */
  readonly grid: {
    readonly points: readonly (readonly [number, number])[];
    readonly features?: SimulatedCurrentClimateWorld["grid"]["features"];
    readonly cells?: Partial<SimulatedCurrentClimateWorld["grid"]["cells"]>;
  };
}

/**
 * Annual-mean offset per grid cell, °C (strength applied), or null when the correction is inactive.
 * Coordinates follow calculateTemperatures(): lat = latN − y/graphHeight·latT, lon = lonW + x/graphWidth·lonT.
 */
export function computeOceanCurrentAnnualOffset(world: OceanCurrentClimateWorld): Float32Array | null {
  return computeOceanCurrentOffset(world, "annual");
}

/**
 * Seasonal half-amplitude change per grid cell, °C (strength applied, Earth's tilt), or null when inactive.
 * cellClimateNormals adds it to the earth-like amplitude (docs §5.3).
 */
export function computeOceanCurrentAmplitudeOffset(world: OceanCurrentClimateWorld): Float32Array | null {
  return computeOceanCurrentOffset(world, "amplitude");
}

/**
 * Cache-key fragment for consumers of the offsets: settings, whether the raster is loaded and valid,
 * and for the simulated source the current dynamics plus `currentsKey` (a hash of the solved currents,
 * which the simulated anomaly is built from).
 */
export function oceanCurrentClimateKey(options: OceanCurrentClimateStatusOptions, currentsKey = ""): string {
  const { mode, strength, region } = normalizeOceanCurrentClimate(options.oceanCurrentClimate);
  if (mode === "off") return "off";
  const dynamics = normalizeOceanCurrentDynamics(options.oceanCurrentDynamics);
  const simulated = mode === "simulated" || (mode === "auto" && dynamics === "beta-gyre");
  return `${mode}:${strength}:${region ?? ""}:${rasterCache ? rasterCache.tableHash : String(rasterCache)}${simulated ? `:${dynamics}:${currentsKey}` : ""}`;
}

function computeOceanCurrentOffset(
  world: OceanCurrentClimateWorld,
  field: "annual" | "amplitude"
): Float32Array | null {
  const { mapCoordinates: coords } = world;
  const status = getOceanCurrentClimateStatus(world.options, coords);
  if (!status.active) return null;
  const { strength } = normalizeOceanCurrentClimate(world.options.oceanCurrentClimate);
  if (status.source === "simulated") return simulatedOffset(world, field, strength);
  if (!rasterCache) return null;
  const { latN, latT, lonW, lonT } = coords;
  if (![latN, latT, lonW, lonT].every(Number.isFinite) || !(world.graphWidth > 0) || !(world.graphHeight > 0))
    return null;
  const offset = new Float32Array(world.grid.points.length);
  for (let i = 0; i < offset.length; i++) {
    const [x, y] = world.grid.points[i];
    const lat = latN! - (y / world.graphHeight) * latT!;
    const lon = lonW! + (x / world.graphWidth) * lonT!;
    offset[i] = strength * sampleOceanCurrentClimateRaster(rasterCache, field, lon, lat);
  }
  return offset;
}

function simulatedOffset(
  world: OceanCurrentClimateWorld,
  field: "annual" | "amplitude",
  strength: number
): Float32Array | null {
  const { options, grid } = world;
  const cells = grid.cells;
  if (!grid.features || !cells?.h || !cells.f || !cells.c || !options.winds) return null;
  if (![options.temperatureEquator, options.temperatureNorthPole, options.temperatureSouthPole].every(Number.isFinite))
    return null;
  const simulated = computeSimulatedCurrentClimate(world as unknown as SimulatedCurrentClimateWorld);
  if (!simulated) return null;
  const source = simulated[field];
  const offset = new Float32Array(source.length);
  for (let i = 0; i < offset.length; i++) offset[i] = strength * source[i];
  return offset;
}

const KM_PER_DEG = 111.2;
/** Step used to densify current axes when measuring their distance to the map window. */
const AXIS_STEP_DEG = 0.5;

/** Shortest distance (km, flat-earth per point) from a lon/lat point to the lat/lon window; 0 inside. */
function distanceToWindowKm(lon: number, lat: number, coords: Required<MapWindow>): number {
  const clampedLat = Math.min(Math.max(lat, coords.latS), coords.latN);
  let best = Infinity;
  for (const shift of [-360, 0, 360]) {
    const shifted = lon + shift;
    const clampedLon = Math.min(Math.max(shifted, coords.lonW), coords.lonE);
    const dy = (lat - clampedLat) * KM_PER_DEG;
    const dx = (shifted - clampedLon) * KM_PER_DEG * Math.cos((((lat + clampedLat) / 2) * Math.PI) / 180);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

/**
 * Effects whose axis comes within reach (sea half-width + inland e-folding distance) of the map window,
 * nearest first. Used to name the currents in the World Configurator status line (docs §5.4).
 */
export function listOceanCurrentEffectsNearWindow(
  coords: MapWindow,
  effects: readonly OceanCurrentClimateEffect[] = OCEAN_CURRENT_CLIMATE_EFFECTS
): OceanCurrentClimateEffect[] {
  const { latN, latS, lonW, lonE } = coords;
  if (![latN, latS, lonW, lonE].every(Number.isFinite)) return [];
  const window = { latN: latN!, latS: latS!, lonW: lonW!, lonE: lonE! };
  const near: { effect: OceanCurrentClimateEffect; distance: number }[] = [];
  for (const effect of effects) {
    let distance = Infinity;
    for (let i = 0; i < effect.path.length; i++) {
      const a = effect.path[i];
      const b = effect.path[Math.min(i + 1, effect.path.length - 1)];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.lon - a.lon, b.lat - a.lat) / AXIS_STEP_DEG));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        distance = Math.min(
          distance,
          distanceToWindowKm(a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t, window)
        );
      }
    }
    if (distance <= effect.seaHalfWidthKm + effect.inlandReachKm) near.push({ effect, distance });
  }
  return near.sort((a, b) => a.distance - b.distance).map(entry => entry.effect);
}

export interface OceanCurrentClimateSummary {
  readonly status: OceanCurrentClimateStatus;
  /** Effect ids near the map window, nearest first; empty when inactive. */
  readonly effectIds: readonly string[];
  /** Mean annual offset over land grid cells (h ≥ 20), °C; null when inactive or without land. */
  readonly landMeanC: number | null;
  /** Land offset with the largest magnitude, °C (sign kept); null when inactive or without land. */
  readonly landPeakC: number | null;
  /** True when the simulated source runs on "wind-drag" currents (no western intensification). */
  readonly simulatedOnWindDrag: boolean;
}

/** Status plus what the active correction does on this map, for the World Configurator (docs §5.4). */
export function summarizeOceanCurrentClimate(
  world: OceanCurrentClimateWorld & { readonly grid: { readonly cells?: { readonly h?: ArrayLike<number> } } }
): OceanCurrentClimateSummary {
  const status = getOceanCurrentClimateStatus(world.options, world.mapCoordinates);
  if (!status.active) return { status, effectIds: [], landMeanC: null, landPeakC: null, simulatedOnWindDrag: false };
  const effectIds =
    status.source === "raster" ? listOceanCurrentEffectsNearWindow(world.mapCoordinates).map(effect => effect.id) : [];
  const offset = computeOceanCurrentAnnualOffset(world);
  const heights = world.grid.cells?.h;
  let sum = 0;
  let count = 0;
  let peak = 0;
  if (offset && heights) {
    for (let i = 0; i < offset.length; i++) {
      if (heights[i] < 20) continue;
      sum += offset[i];
      count++;
      if (Math.abs(offset[i]) > Math.abs(peak)) peak = offset[i];
    }
  }
  return {
    status,
    effectIds,
    landMeanC: count ? sum / count : null,
    landPeakC: count ? peak : null,
    simulatedOnWindDrag:
      status.source === "simulated" && normalizeOceanCurrentDynamics(world.options.oceanCurrentDynamics) === "wind-drag"
  };
}
