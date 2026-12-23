import castleIndex from "@/city-editor/data/references/castles/index.json";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

const EARTH_RADIUS_METERS = 6378137;
const EQUATOR_METERS_PER_PIXEL_Z0 = (2 * Math.PI * EARTH_RADIUS_METERS) / 256;
const CASTLE_REFERENCE_PREFIX = "castle-reference:";

export interface GeoCoord {
  lat: number;
  lon: number;
}

export interface ReferenceOrigin extends GeoCoord {
  label?: string;
}

export interface SvgViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Convert local east/north meters (around an origin lat/lon) to WGS84 latitude/longitude. */
export function localMetersToLatLon(
  originLat: number,
  originLon: number,
  eastMeters: number,
  northMeters: number
): GeoCoord {
  const latRad = (originLat * Math.PI) / 180;
  const dLat = (northMeters / EARTH_RADIUS_METERS) * (180 / Math.PI);
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  const dLon = (eastMeters / (EARTH_RADIUS_METERS * cosLat)) * (180 / Math.PI);
  return {
    lat: Math.max(-85.05112878, Math.min(85.05112878, originLat + dLat)),
    lon: originLon + dLon
  };
}

/** Convert WGS84 latitude/longitude to local east/north meters around an origin lat/lon. */
export function latLonToLocalMeters(originLat: number, originLon: number, lat: number, lon: number): [number, number] {
  const latRad = (originLat * Math.PI) / 180;
  const northMeters = ((lat - originLat) * Math.PI * EARTH_RADIUS_METERS) / 180;
  const eastMeters = ((lon - originLon) * Math.PI * EARTH_RADIUS_METERS * Math.cos(latRad)) / 180;
  return [eastMeters, northMeters];
}

/** Ground resolution (meters per CSS pixel) in Web Mercator at a given latitude and Google Maps zoom level. */
export function metersPerPixelAtZoom(lat: number, zoom: number): number {
  const cosLat = Math.max(1e-6, Math.cos((lat * Math.PI) / 180));
  return (EQUATOR_METERS_PER_PIXEL_Z0 * cosLat) / 2 ** zoom;
}

/** Google Maps Web Mercator zoom level matching a given ground resolution (meters per CSS pixel). */
export function zoomForMetersPerPixel(lat: number, metersPerPixel: number): number {
  const cosLat = Math.max(1e-6, Math.cos((lat * Math.PI) / 180));
  const safeMpp = Math.max(1e-4, metersPerPixel);
  return Math.log2((EQUATOR_METERS_PER_PIXEL_Z0 * cosLat) / safeMpp);
}

/** Build a Google Maps satellite URL centered on (lat, lon) at zoom level z (no API key required). */
export function buildGoogleMapsSatelliteUrl(lat: number, lon: number, zoom: number): string {
  const clampedZoom = Math.max(1, Math.min(22, zoom));
  return `https://www.google.com/maps/@${lat.toFixed(6)},${lon.toFixed(6)},${clampedZoom.toFixed(2)}z/data=!3m1!1e3`;
}

/** Build a Google Earth Web URL centered on (lat, lon) at a camera distance matching the current view (no API key). */
export function buildGoogleEarthUrl(lat: number, lon: number, distanceMeters: number, altitudeMeters = 0): string {
  const clampedDistance = Math.max(50, Math.min(200000, distanceMeters));
  const safeAlt = Number.isFinite(altitudeMeters) ? Math.round(altitudeMeters) : 0;
  return `https://earth.google.com/web/@${lat.toFixed(6)},${lon.toFixed(6)},${safeAlt}a,${Math.round(clampedDistance)}d,35y,0h,0t,0r`;
}

/** Parse an SVG viewBox attribute string into numeric bounds. */
export function parseSvgViewBox(viewBoxAttr: string | null | undefined): SvgViewBox | null {
  if (!viewBoxAttr) return null;
  const parts = viewBoxAttr.trim().split(/\s+/).map(Number);
  if (parts.length !== 4 || !parts.every(Number.isFinite) || !(parts[2] > 0 && parts[3] > 0)) return null;
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

/**
 * Compute ground resolution (meters per CSS pixel) of a rendered CE 2D SVG (`preserveAspectRatio="xMidYMid meet"`).
 */
export function svgMetersPerPixel(viewBox: SvgViewBox, viewportWidthPx: number, viewportHeightPx: number): number {
  if (!(viewportWidthPx > 0 && viewportHeightPx > 0)) return 1;
  return Math.max(viewBox.width / viewportWidthPx, viewBox.height / viewportHeightPx);
}

/**
 * Compute a square SVG viewBox centered at the same plan point whose rendered scale matches Google Maps `zoom`.
 */
export function viewBoxForGoogleZoom(
  current: SvgViewBox,
  lat: number,
  zoom: number,
  viewportWidthPx: number,
  viewportHeightPx: number,
  maxExtentMeters: number
): SvgViewBox {
  const centerX = current.x + current.width / 2;
  const centerY = current.y + current.height / 2;
  const minViewportPx = Math.max(1, Math.min(viewportWidthPx, viewportHeightPx));
  const targetMpp = metersPerPixelAtZoom(lat, zoom);
  const rawSize = targetMpp * minViewportPx;
  const minSize = Math.max(10, maxExtentMeters / 40);
  const size = Math.max(minSize, Math.min(maxExtentMeters, rawSize));
  return {
    x: centerX - size / 2,
    y: centerY - size / 2,
    width: size,
    height: size
  };
}

/** Compute real-world width/height (in meters) for an imported map screenshot captured at `zoom` and `pixelRatio`. */
export function imageWorldDimensionsMeters(
  pixelWidth: number,
  pixelHeight: number,
  lat: number,
  zoom: number,
  pixelRatio = 1
): { widthMeters: number; heightMeters: number } {
  const safeRatio = Math.max(0.25, pixelRatio);
  const mpp = metersPerPixelAtZoom(lat, zoom);
  return {
    widthMeters: (pixelWidth / safeRatio) * mpp,
    heightMeters: (pixelHeight / safeRatio) * mpp
  };
}

/**
 * Resolve the geographic origin (lat, lon of local [0, 0]) for a built-in castle reference document.
 * Accounts for `frameOffsetMeters` when the frame center is shifted from the castle center (e.g. Edinburgh, Conwy).
 */
export function resolveReferenceOrigin(document: VectorCityDocument): ReferenceOrigin | null {
  const siteId = document.site?.id ?? document.recipe?.seed ?? "";
  if (!siteId.startsWith(CASTLE_REFERENCE_PREFIX)) return null;
  const castleId = siteId.slice(CASTLE_REFERENCE_PREFIX.length);
  const entry = castleIndex.castles.find(c => c.id === castleId) as
    | { id: string; name: string; center: [number, number]; frameOffsetMeters?: [number, number] }
    | undefined;
  if (!entry) return null;
  const [lat, lon] = entry.center;
  const offset = entry.frameOffsetMeters;
  if (!offset) return { lat, lon, label: entry.name };
  const shifted = localMetersToLatLon(lat, lon, offset[0], offset[1]);
  return { ...shifted, label: entry.name };
}
