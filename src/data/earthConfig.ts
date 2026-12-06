import { pow } from "@/simulation/deterministicMath";
import { minmax, rn } from "@/utils/numberUtils";

/** Earth-equivalent equatorial circumference used to calibrate generated map distances. */
export const EARTH_EQUATORIAL_CIRCUMFERENCE_KM = 40_075;

/** Mean length of a degree of latitude. */
export const KM_PER_DEG_LAT = 110.57;
/** Length of a degree of longitude at the equator. */
export const KM_PER_DEG_LON_EQUATOR = 111.32;

export interface EarthBBox {
  west: number;
  east: number;
  south: number;
  north: number;
}

const EARTH_RADIUS_KM = EARTH_EQUATORIAL_CIRCUMFERENCE_KM / (2 * Math.PI);

type MapCoordinates = {
  latT?: number;
  latN?: number;
  latS?: number;
  lonT?: number;
  lonW?: number;
  lonE?: number;
};

export type EarthMappedWorld = {
  graphWidth: number;
  graphHeight: number;
  mapCoordinates: MapCoordinates;
  distanceScale: number;
};

/**
 * A 12.9% equatorial-width slice is about 5,170 km wide at the equator.
 * This is the standard generated-map extent; larger extents remain available as
 * explicit World Configurator choices.
 */
export const EARTH_DEFAULT_MAP_SIZE = 12.9;

/** Earth-like baseline temperatures for the World Configurator, in degrees Celsius. */
export const EARTH_TEMPERATURE_PRESET = {
  equator: 27,
  northPole: -18,
  southPole: -18
} as const;

/**
 * Latitude of the Arctic/Antarctic Circle, in degrees — the conventional boundary between
 * the temperate and cold (polar) climate zones. Shared by `getGeozone()`
 * (`src/services/cellInfoService.ts`, geozone classification for the cell info panel) and
 * `defineMapSize()` (`src/generators/mapCoordinates.ts`, bounds the World Configurator's random `latitude` draw
 * so a freshly generated map's pole-ward edge never drifts far past this line).
 */
export const ARCTIC_CIRCLE_LATITUDE_DEG = 66.5;

/**
 * Earth's axial tilt (obliquity), in degrees. Default value for the World Configurator's
 * `axialTilt` option, which drives the seasonal temperature swing (see
 * `src/utils/seasonUtils.ts`'s `getSeasonalTemperatureOffset`). 0° means no seasons at all;
 * larger values widen the seasonal swing at a given latitude.
 */
export const EARTH_AXIAL_TILT_DEG = 23.5;

/** Prevailing wind directions (degrees) of the six 30° latitude tiers, north to south. */
export const DEFAULT_WINDS: readonly [number, number, number, number, number, number] = [225, 45, 225, 315, 135, 315];

/**
 * Converts an Earth-relative map extent to kilometres per map pixel.
 *
 * `mapSize` represents the equatorial-width share, so the map's full width is
 * calibrated against the Earth's equatorial circumference.
 */
export function getEarthDistanceScale(mapSize: number, graphWidth: number): number {
  if (!Number.isFinite(mapSize) || !Number.isFinite(graphWidth) || graphWidth <= 0) return 0;
  return (EARTH_EQUATORIAL_CIRCUMFERENCE_KM * mapSize) / (100 * graphWidth);
}

/**
 * World-configurator placement on the globe. Earth-region heightmaps only seed
 * the initial `mapSize` / `latitude` / `longitude` via `climateAnchor`; this
 * function always honors the live options so a Japan-shaped map can be moved
 * to the pole, the equator, or anywhere in the visible hemisphere.
 */
export function computeMapCoordinates(
  options: { mapSize: number; latitude: number; longitude: number },
  graphWidth: number,
  graphHeight: number,
  /** Template-aware span (`getTemplateLatitudeSpan`); defaults to the equirectangular span. */
  latitudeSpan = getEarthMapLatitudeSpan(options.mapSize, graphWidth, graphHeight)
): Required<MapCoordinates> {
  const sizeFraction = options.mapSize / 100;
  const lonShift = options.longitude / 100;
  const lonT = rn(sizeFraction * 360, 1);
  const latT = rn(latitudeSpan, 1);
  const maxCenterLatitude = 90 - latT / 2;
  const centerLatitude = minmax(options.latitude, -maxCenterLatitude, maxCenterLatitude);
  const latN = rn(centerLatitude + latT / 2, 1);
  const latS = rn(latN - latT, 1);
  const lonE = rn(180 - (360 - lonT) * lonShift, 1);
  const lonW = rn(lonE - lonT, 1);
  return { latT, latN, latS, lonT, lonW, lonE };
}

/**
 * The map size, central latitude and longitude shift a map's coordinates were computed from
 * (inverse of `computeMapCoordinates`), or `null` when the coordinates are incomplete.
 */
export function mapExtentFromCoordinates(
  coordinates: MapCoordinates | undefined
): { mapSize: number; latitude: number; longitude: number } | null {
  const { lonT, latN, latS, lonE } = coordinates ?? {};
  if (![lonT, latN, latS, lonE].every(Number.isFinite)) return null;
  const longitudeSpan = lonT as number;
  const mapSize = rn((longitudeSpan / 360) * 100, 1);
  const latitude = rn(((latN as number) + (latS as number)) / 2, 1);
  const longitude = longitudeSpan >= 360 ? 50 : rn(((180 - (lonE as number)) / (360 - longitudeSpan)) * 100, 1);
  return { mapSize, latitude, longitude };
}

/** Allowed central-latitude range so the map stays on the globe. */
export function mapLatitudeSliderRange(
  mapSize: number,
  graphWidth: number,
  graphHeight: number,
  /** Template-aware span (`getTemplateLatitudeSpan`); defaults to the equirectangular span. */
  latT = getEarthMapLatitudeSpan(mapSize, graphWidth, graphHeight)
): { min: number; max: number } {
  const maxCenter = Math.max(0, 90 - latT / 2);
  return { min: -maxCenter, max: maxCenter };
}

/** Returns the map's north-to-south extent in geographic degrees. */
export function getEarthMapLatitudeSpan(mapSize: number, graphWidth: number, graphHeight: number): number {
  if (
    !Number.isFinite(mapSize) ||
    !Number.isFinite(graphWidth) ||
    !Number.isFinite(graphHeight) ||
    graphWidth <= 0 ||
    graphHeight <= 0
  ) {
    return 0;
  }

  const longitudeSpan = Math.min((mapSize / 100) * 360, 360);
  return mapSize >= 100 ? 180 : Math.min(longitudeSpan / (graphWidth / graphHeight), 180);
}

/** True map width/height ratio for an Earth-region bbox (km, mid-latitude). */
export function earthRegionAspect(region: EarthBBox): number {
  const midLat = ((region.north + region.south) / 2) * (Math.PI / 180);
  const cosLat = Math.max(Math.cos(midLat), 0.05);
  const geoW = (region.east - region.west) * KM_PER_DEG_LON_EQUATOR * cosLat;
  const geoH = (region.north - region.south) * KM_PER_DEG_LAT;
  if (!(geoH > 0)) return 1;
  return geoW / geoH;
}

/**
 * Largest graph that fits in `maxWidth` × `maxHeight` while keeping the
 * region's true shape. Leftover window is off-map (the existing black
 * letterbox), not extra ocean cells.
 */
export function earthRegionFitGraph(
  region: EarthBBox,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (!(maxWidth > 0) || !(maxHeight > 0)) return { width: maxWidth, height: maxHeight };
  const aspect = earthRegionAspect(region);
  if (maxWidth / maxHeight > aspect) {
    return { width: Math.max(1, Math.round(maxHeight * aspect)), height: maxHeight };
  }
  return { width: maxWidth, height: Math.max(1, Math.round(maxWidth / aspect)) };
}

/**
 * Geographic window painted onto the graph. The graph is expected to already
 * match the region's aspect (`earthRegionFitGraph`); leftover browser chrome
 * is outside the graph, not extra longitude/latitude.
 */
export function earthRegionView(region: EarthBBox, _graphWidth?: number, _graphHeight?: number): EarthBBox {
  return { west: region.west, east: region.east, south: region.south, north: region.north };
}

/**
 * Returns the maximum absolute center `latitude` for a map of the given latitude span such
 * that a random draw never places the map's pole-ward edge (`|center| + span / 2`) past the
 * Arctic/Antarctic Circle — the temperate/cold climate transition (`ARCTIC_CIRCLE_LATITUDE_DEG`).
 * At this bound the edge exactly reaches that line; drawing any `|center|` up to this value
 * keeps the map on the warm side. `maxCenterLatitude` (typically `90 - span / 2`, the limit
 * that keeps the map within ±90°) is applied as an outer clamp for oversized spans where the
 * Arctic bound alone would place the center out of range.
 *
 * Used by `defineMapSize()` (`src/generators/mapCoordinates.ts`) to bound the World Configurator's automatic
 * `latitude` draw. Does not affect manually setting `latitude` after unlocking it — that can
 * still place the map deep in an uninhabitably cold band.
 */
export function getTemperateLatitudeBound(latitudeSpan: number, maxCenterLatitude: number): number {
  if (!Number.isFinite(latitudeSpan) || !Number.isFinite(maxCenterLatitude)) return 0;
  const edgeBound = Math.max(0, ARCTIC_CIRCLE_LATITUDE_DEG - latitudeSpan / 2);
  return Math.min(edgeBound, maxCenterLatitude);
}

/**
 * Converts a pre-"geographic-latitude-v1" `latitude` value (a legacy 0–100 north/south
 * shift fraction) to the current geographic center-latitude representation, in degrees.
 *
 * The legacy formula placed the map's northern edge at
 * `90 - (180 - legacyLatT) * (legacyLatitude / 100)`, where `legacyLatT` is the map's
 * legacy latitude span (`legacyMapSize / 100 * 180` — the pre-Earth-calibration meaning of
 * `mapSize`, a share of a fixed 180° pole-to-pole extent). This reconstructs that edge from
 * the map's legacy size and re-centers it, rather than assuming an infinitesimally small
 * map (`legacyLatT = 0`), which is only exact at `legacyLatitude === 50` or for legacy map
 * sizes near 0. When `legacyMapSize` isn't available, it degrades to that same `latT = 0`
 * approximation.
 */
export function convertLegacyLatitudeToGeographic(legacyLatitude: number, legacyMapSize?: number): number {
  const legacyLatT =
    typeof legacyMapSize === "number" && Number.isFinite(legacyMapSize)
      ? (Math.min(Math.max(legacyMapSize, 0), 100) / 100) * 180
      : 0;
  const legacyLatN = 90 - (180 - legacyLatT) * (legacyLatitude / 100);
  const centerLatitude = legacyLatN - legacyLatT / 2;
  return Math.min(Math.max(centerLatitude, -90), 90);
}

/** Returns the latitude and longitude represented by a map-space point. */
export function getEarthCoordinatesAtMapPoint(
  world: Pick<EarthMappedWorld, "graphWidth" | "graphHeight" | "mapCoordinates">,
  [x, y]: readonly [number, number]
): { latitude: number; longitude: number } | null {
  const { graphWidth, graphHeight, mapCoordinates } = world;
  const { latT, latN, lonT, lonW } = mapCoordinates;
  if (
    !Number.isFinite(graphWidth) ||
    !Number.isFinite(graphHeight) ||
    graphWidth <= 0 ||
    graphHeight <= 0 ||
    typeof latT !== "number" ||
    typeof latN !== "number" ||
    typeof lonT !== "number" ||
    typeof lonW !== "number" ||
    !Number.isFinite(latT) ||
    !Number.isFinite(latN) ||
    !Number.isFinite(lonT) ||
    !Number.isFinite(lonW)
  ) {
    return null;
  }

  return {
    latitude: latN - (y / graphHeight) * latT,
    longitude: lonW + (x / graphWidth) * lonT
  };
}

/** Great-circle distance between two map-space points, in kilometres. */
export function getEarthDistanceBetweenMapPoints(
  world: Pick<EarthMappedWorld, "graphWidth" | "graphHeight" | "mapCoordinates">,
  start: readonly [number, number],
  end: readonly [number, number]
): number | null {
  const startCoordinates = getEarthCoordinatesAtMapPoint(world, start);
  const endCoordinates = getEarthCoordinatesAtMapPoint(world, end);
  if (!startCoordinates || !endCoordinates) return null;

  const latitudeDelta = toRadians(endCoordinates.latitude - startCoordinates.latitude);
  const longitudeDelta = toRadians(normalizeLongitudeDelta(endCoordinates.longitude - startCoordinates.longitude));
  const startLatitude = toRadians(startCoordinates.latitude);
  const endLatitude = toRadians(endCoordinates.latitude);
  const haversine =
    pow(Math.sin(latitudeDelta / 2), 2) +
    Math.cos(startLatitude) * Math.cos(endLatitude) * pow(Math.sin(longitudeDelta / 2), 2);
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

/** Great-circle length of a polyline expressed in map-space points, in kilometres. */
export function getEarthPathDistance(
  world: Pick<EarthMappedWorld, "graphWidth" | "graphHeight" | "mapCoordinates">,
  points: readonly (readonly [number, number])[]
): number | null {
  if (points.length < 2) return 0;

  let distance = 0;
  for (let index = 1; index < points.length; index++) {
    const segmentDistance = getEarthDistanceBetweenMapPoints(world, points[index - 1], points[index]);
    if (segmentDistance === null) return null;
    distance += segmentDistance;
  }
  return distance;
}

/** Step used by the World Configurator globe's central-meridian control. */
export const GLOBE_MERIDIAN_STEP_DEG = 15;

/** Visible longitude span of the orthographic globe (±90° from the blue line). */
export const GLOBE_VISIBLE_LONGITUDE_SPAN_DEG = 180;

/** Wrap a longitude into (-180, 180]. */
export function wrapLongitude(longitude: number): number {
  if (!Number.isFinite(longitude)) return 0;
  return ((longitude + 540) % 360) - 180;
}

/** Snap a longitude to the nearest World Configurator meridian step, clamped to [-180, 180]. */
export function snapGlobeMeridian(longitude: number, step: number = GLOBE_MERIDIAN_STEP_DEG): number {
  if (!Number.isFinite(longitude) || !Number.isFinite(step) || step <= 0) return 0;
  const snapped = Math.round(longitude / step) * step;
  return Math.min(Math.max(snapped, -180), 180);
}

/** Convert the legacy 0–100 west–east shift into the map's central longitude. */
export function longitudeShiftToCenter(shift: number, lonT: number): number {
  if (!Number.isFinite(shift) || !Number.isFinite(lonT) || !(lonT > 0) || lonT >= 360) return 0;
  const clampedShift = Math.min(Math.max(shift, 0), 100);
  return wrapLongitude(180 - (360 - lonT) * (clampedShift / 100) - lonT / 2);
}

/** Convert a central longitude back into the legacy 0–100 west–east shift. */
export function longitudeCenterToShift(center: number, lonT: number): number {
  if (!Number.isFinite(center) || !Number.isFinite(lonT) || !(lonT > 0) || lonT >= 360) return 50;
  const shift = ((180 - lonT / 2 - wrapLongitude(center)) / (360 - lonT)) * 100;
  return Math.min(Math.max(shift, 0), 100);
}

/**
 * Slider bounds for the map's central longitude. The window is the visible
 * hemisphere around the blue line (`meridian ± 90°`), inset by half the map
 * width so the selection rectangle never disappears behind the globe.
 */
export function globeMeridianSliderRange(centralMeridian: number, lonT = 0): { min: number; max: number } {
  const meridian = Number.isFinite(centralMeridian) ? centralMeridian : 0;
  const halfSpan = GLOBE_VISIBLE_LONGITUDE_SPAN_DEG / 2;
  const halfWidth = Number.isFinite(lonT) && lonT > 0 ? Math.min(Math.max(lonT / 2, 0), halfSpan) : 0;
  return { min: meridian - halfSpan + halfWidth, max: meridian + halfSpan - halfWidth };
}

/**
 * Express `longitude` in the same 360° numbering as `[min, max]` so a slider
 * whose bounds cross ±180° still increases from west to east.
 */
export function unwrapLongitudeForRange(longitude: number, min: number, max: number): number {
  if (!Number.isFinite(longitude) || !Number.isFinite(min) || !Number.isFinite(max)) return 0;
  let value = wrapLongitude(longitude);
  while (value < min) value += 360;
  while (value > max) value -= 360;
  return value;
}

function normalizeLongitudeDelta(longitudeDelta: number): number {
  return wrapLongitude(longitudeDelta);
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
