/**
 * How many watermills a stream keeps turning, from the width of its water (docs/plan/watermill-stream-capacity.md).
 * City Editor caps the mills it draws on a river by it; the economy caps the mills that grind a town's grain.
 */

/**
 * A stream's discharge from its width: the downstream hydraulic geometry of natural channels, width growing with the
 * square root of discharge (Leopold & Maddock, w = a·Q^0.5), with a = 3.5 in metres and m³/s. Depth grows with the
 * same discharge, so a shallow stream is a narrow one here.
 */
const STREAM_WIDTH_PER_ROOT_DISCHARGE = 3.5;
/** Below this a stream turns no wheel, even one fed from a millpond for part of the day (about 0.8 m wide). */
export const WATERMILL_MIN_DISCHARGE = 0.05;
/** One mill's water: a pair of stones (1.5 kW) on a breastshot wheel under a 2 m head at 45% (ρ·g·Q·H·η). */
export const WATERMILL_DISCHARGE = 0.17;

/** A stream's discharge in m³/s from its water's width in metres. */
export function streamDischarge(widthMeters: number): number {
  if (widthMeters <= 0) return 0;
  const rootDischarge = widthMeters / STREAM_WIDTH_PER_ROOT_DISCHARGE;
  return rootDischarge * rootDischarge;
}

/**
 * How many mills a stream of this width keeps turning: none below `WATERMILL_MIN_DISCHARGE`, else one for each
 * `WATERMILL_DISCHARGE` and at least one. A headwater brook takes none or one; a lake-fed river is wide from its source.
 */
export function watermillStreamCapacity(widthMeters: number): number {
  const discharge = streamDischarge(widthMeters);
  return discharge < WATERMILL_MIN_DISCHARGE ? 0 : Math.max(1, Math.floor(discharge / WATERMILL_DISCHARGE));
}
