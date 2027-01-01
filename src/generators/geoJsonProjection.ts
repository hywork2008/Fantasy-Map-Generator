/**
 * Places GeoJSON degrees on the map (docs/plan/geojson-importer.md §5.1) and projects polygons.
 * Pure: everything is read from the arguments.
 */
import { earthRegionAspect, KM_PER_DEG_LAT } from "@/data/earthConfig";
import type {
  AreaPart,
  GeoBounds,
  GeoJsonCoordinateMode,
  GeoJsonProjection,
  GeoPosition,
  MapRect,
  PolygonRings
} from "@/types/geoJsonImport";
import type { EarthRegionGeoref } from "@/types/WorldState";
import { georefLonLatToMap } from "@/utils/localTerrainGeoref";
import { isInsideRing } from "./earthRegionRaster";

/** A file with a single point, or a line of them, still needs a window of some size. */
const MIN_FIT_SPAN_DEG = 0.01;

export interface ProjectionMap {
  readonly graphWidth: number;
  readonly graphHeight: number;
  /**
   * `options.earthRegion`. It tells where the terrain really lies, also after the World Configurator has
   * moved the climate window (`mapCoordinates`), so borders keep to the coast.
   */
  readonly georef?: EarthRegionGeoref;
  readonly mapCoordinates?: { lonW?: number; lonT?: number; latN?: number; latT?: number };
}

type Window = { lonW: number; lonT: number; latN: number; latT: number };

function readWindow(coordinates: ProjectionMap["mapCoordinates"]): Window | null {
  const { lonW, lonT, latN, latT } = coordinates ?? {};
  if (![lonW, lonT, latN, latT].every(Number.isFinite)) return null;
  return (lonT as number) > 0 && (latT as number) > 0 ? ({ lonW, lonT, latN, latT } as Window) : null;
}

/** The mode a map calls for: real terrain first, then the map's own degrees, else the file is fitted in. */
export function defaultCoordinateMode(map: ProjectionMap): GeoJsonCoordinateMode {
  if (map.georef) return "earth-region";
  return readWindow(map.mapCoordinates) ? "map-coordinates" : "fit-bounds";
}

/** Bounds of every position given, or null for none. */
export function geoBounds(positions: Iterable<GeoPosition>): GeoBounds | null {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of positions) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return west <= east ? { west, east, south, north } : null;
}

/** The projection of a mode, or null when the map (or, for `fit-bounds`, the file) lacks what it needs. */
export function createGeoJsonProjection(
  mode: GeoJsonCoordinateMode,
  map: ProjectionMap,
  /** For `fit-bounds`: what the file covers, and the part of the map to fit it in (default the whole). */
  fit: { readonly bounds?: GeoBounds | null; readonly target?: MapRect } = {}
): GeoJsonProjection | null {
  const { graphWidth, graphHeight, georef } = map;
  if (!(graphWidth > 0) || !(graphHeight > 0)) return null;

  if (mode === "earth-region") {
    if (!georef) return null;
    return {
      mode,
      kmPerPixel: ((georef.north - georef.south) * KM_PER_DEG_LAT) / graphHeight,
      toMap: (lon, lat) => {
        const { x, y } = georefLonLatToMap(georef, lon, lat, graphWidth, graphHeight);
        return [x, y];
      }
    };
  }

  if (mode === "map-coordinates") {
    const window = readWindow(map.mapCoordinates);
    if (!window) return null;
    const { lonW, lonT, latN, latT } = window;
    return {
      mode,
      kmPerPixel: (latT * KM_PER_DEG_LAT) / graphHeight,
      toMap: (lon, lat) => [((lon - lonW) / lonT) * graphWidth, ((latN - lat) / latT) * graphHeight]
    };
  }

  const { bounds, target = { x: 0, y: 0, width: graphWidth, height: graphHeight } } = fit;
  if (!bounds || !(target.width > 0) || !(target.height > 0)) return null;
  const midLon = (bounds.west + bounds.east) / 2;
  const midLat = (bounds.south + bounds.north) / 2;
  const lonSpan = Math.max(bounds.east - bounds.west, MIN_FIT_SPAN_DEG);
  const latSpan = Math.max(bounds.north - bounds.south, MIN_FIT_SPAN_DEG);
  const aspect = earthRegionAspect({
    west: midLon - lonSpan / 2,
    east: midLon + lonSpan / 2,
    south: midLat - latSpan / 2,
    north: midLat + latSpan / 2
  });
  const height = Math.min(target.height, target.width / aspect);
  const pixelsPerLat = height / latSpan;
  const pixelsPerLon = (height * aspect) / lonSpan;
  const centerX = target.x + target.width / 2;
  const centerY = target.y + target.height / 2;
  return {
    mode,
    kmPerPixel: KM_PER_DEG_LAT / pixelsPerLat,
    toMap: (lon, lat) => [centerX + (lon - midLon) * pixelsPerLon, centerY - (lat - midLat) * pixelsPerLat]
  };
}

/** Twice the signed area and the area-weighted centre of a ring, closed or not. */
function measureRing(ring: readonly GeoPosition[]): { area: number; x: number; y: number } {
  let [twiceArea, x, y] = [0, 0, 0];
  const [originX, originY] = ring[0] ?? [0, 0];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = [ring[j][0] - originX, ring[j][1] - originY];
    const [bx, by] = [ring[i][0] - originX, ring[i][1] - originY];
    const cross = ax * by - bx * ay;
    twiceArea += cross;
    x += (ax + bx) * cross;
    y += (ay + by) * cross;
  }
  if (!twiceArea) return { area: 0, x: originX, y: originY };
  return {
    area: Math.abs(twiceArea) / 2,
    x: originX + x / (3 * twiceArea),
    y: originY + y / (3 * twiceArea)
  };
}

/** Projects polygons into parts. One with an outline of no area cannot hold a cell and is dropped. */
export function projectParts(polygons: readonly PolygonRings[], projection: GeoJsonProjection): AreaPart[] {
  return polygons.flatMap(polygon => {
    const rings = polygon.map(ring => ring.map(([lon, lat]) => projection.toMap(lon, lat)));
    const outline = measureRing(rings[0] ?? []).area;
    if (!(outline > 0)) return [];
    const box = geoBounds(rings[0]) as GeoBounds;
    const holes = rings.slice(1).reduce((sum, ring) => sum + measureRing(ring).area, 0);
    return [
      {
        rings,
        minX: box.west,
        maxX: box.east,
        minY: box.south,
        maxY: box.north,
        netArea: Math.max(0, outline - holes)
      }
    ];
  });
}

/** Whether a map point lies within the outline and in none of the holes. */
export function isInsidePart(part: AreaPart, x: number, y: number): boolean {
  if (x < part.minX || x > part.maxX || y < part.minY || y > part.maxY) return false;
  const [outline, ...holes] = part.rings;
  return isInsideRing(outline, x, y) && !holes.some(hole => isInsideRing(hole, x, y));
}

/** Centre of a part's outline. A crescent's may lie outside it. */
export function partCenter(part: AreaPart): [number, number] {
  const { x, y } = measureRing(part.rings[0]);
  return [x, y];
}

/** Distance in pixels from a map point to the nearest edge of a part. */
export function distanceToPart(part: AreaPart, x: number, y: number): number {
  let best = Infinity;
  for (const ring of part.rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j];
      const [dx, dy] = [ring[i][0] - ax, ring[i][1] - ay];
      const length2 = dx * dx + dy * dy;
      const t = length2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0;
      best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
  }
  return best;
}
