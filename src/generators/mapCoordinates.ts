import { worldContext } from "@/context/worldContext";
import {
  computeMapCoordinates,
  EARTH_DEFAULT_MAP_SIZE,
  getEarthMapLatitudeSpan,
  getTemperateLatitudeBound,
  mapExtentFromCoordinates
} from "@/data/earthConfig";
import { getEarthRegion, getTemplateDistanceScale, getTemplateLatitudeSpan } from "@/data/earthRegions";
import { type FixedGenerationValues, generationRequestStore } from "@/state/generationRequestStore";
import { gauss, P, rn } from "@/utils";
import { scopedMapSize } from "@/utils/mapScope";

/** The map's size, central latitude and longitude shift (0–100), as `mapCoordinates` is computed from. */
export interface MapExtent {
  readonly mapSize: number;
  readonly latitude: number;
  readonly longitude: number;
}

/**
 * Picks the map size, latitude, longitude and distance scale for a new map
 * (docs/plan/options-three-sections.md §3.2, K5b). A value the settings model fixed is kept; a `null` one
 * is drawn here. The drawn values go to the map only: the distance scale to the world, the extent to the
 * returned value, which `calculateMapCoordinates` turns into the map's coordinates.
 */
export function defineMapSize(fixed: Pick<FixedGenerationValues, keyof MapExtent | "distanceScale">): MapExtent {
  const request = generationRequestStore.getState();
  const earthRegion = getEarthRegion(request.template);
  // A scoped (Province/Islet) canvas covers a matching share of the globe, keeping km per pixel.
  const scope = worldContext.grid.scope;
  if (earthRegion) {
    const { latitude, longitude } = earthRegion.climateAnchor;
    const mapSize = scopedMapSize(earthRegion.climateAnchor.mapSize, scope);
    if (fixed.distanceScale === null) {
      // The anchor's size, as before, even when the size itself is fixed.
      worldContext.distanceScale = getTemplateDistanceScale(request.template, mapSize, worldContext.graphWidth);
    }
    return {
      mapSize: fixed.mapSize ?? mapSize,
      latitude: fixed.latitude ?? latitude,
      longitude: fixed.longitude ?? longitude
    };
  }
  const mapSize = fixed.mapSize ?? scopedMapSize(EARTH_DEFAULT_MAP_SIZE, scope);
  let latitude = fixed.latitude;
  if (latitude === null) {
    const latT = getEarthMapLatitudeSpan(mapSize, worldContext.graphWidth, worldContext.graphHeight);
    const maxCenterLatitude = 90 - latT / 2;
    // Bias toward temperate latitudes rather than drawing uniformly across the full
    // range: a uniform draw makes near-polar (icy, low-habitability) random maps
    // disproportionately common now that the Earth-realistic pole temperatures
    // (EARTH_TEMPERATURE_PRESET) are asymmetric and quite cold. Cap the CENTER
    // latitude so the map's pole-ward edge (center + latT / 2) never lands past the
    // Arctic/Antarctic Circle — the temperate/cold climate transition also used by
    // getGeozone() (src/services/cellInfoService.ts). At the extreme of the random
    // range the edge just reaches that line rather than drawing deep into the cold
    // zone; the map always ends up on the warm side. This only bounds the automatic
    // draw — unlocking "latitude" and setting it manually can still place the map
    // in an uninhabitably cold band.
    const hemisphereSign = P(0.5) ? 1 : -1;
    const temperateBound = getTemperateLatitudeBound(latT, maxCenterLatitude);
    // A scoped map spans only a degree or two, so its center latitude is its whole climate: keep it
    // well inside the temperate band or a Province/Islet map is often entirely subpolar and empty.
    const magnitude = scope ? gauss(35, 10, 5, Math.min(temperateBound, 50)) : gauss(40, 20, 0, temperateBound);
    latitude = rn(hemisphereSign * magnitude, 1);
  }
  const longitude = fixed.longitude ?? rn(Math.random() * 100, 1);
  if (fixed.distanceScale === null)
    worldContext.distanceScale = getTemplateDistanceScale(request.template, mapSize, worldContext.graphWidth);
  return { mapSize, latitude, longitude };
}

/**
 * Computes the map's coordinates from an extent: the one generation decided, or one a World
 * Configurator or Submap edit asks for. Earth-region templates only seed the initial climate anchor
 * in defineMapSize(); later edits may move that window (e.g. put a Japan-shaped heightmap at the pole),
 * so the coordinates always follow the given extent.
 */
export function calculateMapCoordinates(extent: MapExtent): void {
  const { graphWidth, graphHeight } = worldContext;
  const { template } = generationRequestStore.getState();
  // Earth-region graphs keep their true km shape, so the span comes from the template (not lonT · h/w).
  const latitudeSpan = getTemplateLatitudeSpan(template, extent.mapSize, graphWidth, graphHeight);
  const coordinates = computeMapCoordinates(extent, graphWidth, graphHeight, latitudeSpan);
  worldContext.mapCoordinates = coordinates;
  computedExtent = {
    coordinates,
    extent: { mapSize: extent.mapSize, latitude: extent.latitude, longitude: extent.longitude }
  };
}

/**
 * The extent the current coordinates were computed from in this session. The coordinates are rounded, so
 * recovering the extent from them loses precision; a loaded map, whose coordinates are another object,
 * falls back to that recovery.
 */
let computedExtent: { readonly coordinates: object; readonly extent: MapExtent } | null = null;

/** The current map's extent, or the request's before the map has coordinates. */
export function currentMapExtent(): MapExtent {
  if (computedExtent && computedExtent.coordinates === worldContext.mapCoordinates) return computedExtent.extent;
  const request = generationRequestStore.getState();
  return (
    mapExtentFromCoordinates(worldContext.mapCoordinates) ?? {
      mapSize: request.mapSize,
      latitude: request.latitude,
      longitude: request.longitude
    }
  );
}
