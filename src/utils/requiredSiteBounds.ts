/** Mandatory display bounds in metres relative to the unchanged town origin. */
export interface RequiredSiteBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export function isRequiredSiteBounds(value: unknown): value is RequiredSiteBounds {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const b = value as RequiredSiteBounds;
  return (
    Object.keys(b).sort().join() === "maxX,maxY,minX,minY" &&
    [b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite) &&
    b.minX <= b.maxX &&
    b.minY <= b.maxY &&
    Number.isFinite(requiredSiteExtent(b))
  );
}
/** A centred square contains asymmetric bounds without moving the origin. */
export function requiredSiteExtent(bounds: RequiredSiteBounds): number {
  return 2 * Math.max(Math.abs(bounds.minX), Math.abs(bounds.minY), Math.abs(bounds.maxX), Math.abs(bounds.maxY));
}

/** Population-derived city window: round(radius × 6), clamped to 1,500–4,500 m. */
export const POPULATION_WINDOW_MIN_M = 1500;
export const POPULATION_WINDOW_MAX_M = 4500;

/** The meshless editor's generation range in town radii (docs/plan/ce-meshless-widened-frame.md §5, decision 4):
 * FMG hands a city over on a window this wide, up to `POPULATION_WINDOW_MAX_M`. */
export const MESHLESS_GENERATION_RANGE_RADII = 10;

export function populationWindowMeters(cityRadiusMeters: number): number {
  const natural = Math.round(cityRadiusMeters * 6);
  return Math.min(POPULATION_WINDOW_MAX_M, Math.max(POPULATION_WINDOW_MIN_M, natural));
}
