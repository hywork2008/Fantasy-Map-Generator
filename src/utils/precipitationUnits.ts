/** Display calibration for FMG's stored 0–255 annual precipitation proxy. */
export const ANNUAL_PRECIPITATION_MILLIMETERS_PER_PROXY_UNIT = 100;

/** Converts the stored annual precipitation proxy into the millimetre values shown to users. */
export function precipitationProxyToMillimeters(precipitation: number): number {
  return precipitation * ANNUAL_PRECIPITATION_MILLIMETERS_PER_PROXY_UNIT;
}

/**
 * Annual precipitation proxy at 50 mm resolution: the stored integer plus the half-unit flag
 * (docs/plan/dry-side-crop-yield.md §4.5). Crops, initial food, monthly climate and climate displays
 * read this; rivers, lakes, biomes and routes keep the integer `prec`.
 */
export function getAnnualPrecipitationProxy(
  cells: { readonly prec?: ArrayLike<number>; readonly precHalf?: ArrayLike<number> },
  gridCellId: number
): number | undefined {
  const value = cells.prec?.[gridCellId];
  if (value === undefined) return undefined;
  return value + 0.5 * (cells.precHalf?.[gridCellId] ?? 0);
}
