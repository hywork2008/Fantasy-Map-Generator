import { type EarthRegion, getEarthRegion } from "@/data/earthRegions";

export type MapWindow = { latN?: number; latS?: number; lonW?: number; lonE?: number };

/** Map coordinates within this many degrees of the region bbox count as the region's own window. */
const ANCHOR_TOLERANCE_DEG = 0.25;

/**
 * True when the map window is the region's real bbox: the climate anchor, unmoved and unscoped
 * (docs/plan/ocean-current-temperature-correction.md §5.1). A moved latitude/longitude or a
 * Province/Islet window no longer matches the terrain, so real-world climate data must not apply.
 */
export function isEarthRegionWindow(regionId: string | undefined, coords: MapWindow): boolean {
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

/** The Earth region the map was made from, while the map still shows that region's window. */
export function getShownEarthRegion(world: {
  readonly options?: { readonly earthRegion?: { readonly id: string } };
  readonly mapCoordinates?: MapWindow;
}): EarthRegion | undefined {
  const id = world.options?.earthRegion?.id;
  return id && isEarthRegionWindow(id, world.mapCoordinates ?? {}) ? getEarthRegion(id) : undefined;
}
