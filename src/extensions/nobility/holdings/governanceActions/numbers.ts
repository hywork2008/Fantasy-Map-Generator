/** Rounding and bounds of the governance figures. */

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
