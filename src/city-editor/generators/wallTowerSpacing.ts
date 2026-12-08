import type { Point } from "@/city-editor/types/primitives";

/**
 * Curtain towers of a town wall: how far apart they stand, and where, so that neighbouring towers can shoot along
 * the wall between them. Town walls of the 13th–15th centuries put them about 30–75 m apart (Ávila about 29 m,
 * Conwy about 46 m, Caernarfon about 73 m); Vitruvius asks for no more than a bowshot.
 */
export const DEFAULT_WALL_TOWER_SPACING_METERS = 50;
export const WALL_TOWER_SPACING_RANGE = { min: 20, max: 100 } as const;
/** The longest gap a skipped tower may leave, as a multiple of the spacing: 70 m at the default 50 m. */
export const WALL_TOWER_MAX_GAP_RATIO = 1.4;

/** The setting's spacing, or the default when it is absent or not a number; clamped to the range. */
export function wallTowerSpacingMeters(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_WALL_TOWER_SPACING_METERS;
  return Math.min(WALL_TOWER_SPACING_RANGE.max, Math.max(WALL_TOWER_SPACING_RANGE.min, Math.round(value)));
}

export interface CurtainTowerStation {
  point: Point;
  /** Index of the segment's end point: the tower stands between `points[segment - 1]` and `points[segment]`. */
  segment: number;
  /** Distance along the whole line, in metres. */
  along: number;
}

/**
 * Towers along a wall centre line, evenly spaced at no more than `spacing` (the line is divided into equal steps,
 * half a step in from each end). Where a tower may not stand (`skip`: a river, a gate), it moves to the nearest
 * free point that keeps it within `maxGap` of the previous tower. Where no such point exists the blocked stretch
 * is left without towers, and the next tower stands half a step past its far edge.
 */
export function curtainTowerStations(
  points: readonly Point[],
  spacing: number,
  skip: (position: Point) => boolean,
  maxGap = spacing * WALL_TOWER_MAX_GAP_RATIO
): CurtainTowerStation[] {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++)
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const total = cumulative.at(-1) ?? 0;
  if (!(total > 1e-6) || !(spacing > 0)) return [];
  const step = total / Math.max(1, Math.ceil(total / spacing));
  const minGap = step / 2;
  const at = (along: number): CurtainTowerStation => {
    let segment = 1;
    while (segment < points.length - 1 && cumulative[segment] < along) segment++;
    const a = points[segment - 1],
      b = points[segment],
      length = cumulative[segment] - cumulative[segment - 1],
      t = length > 1e-9 ? (along - cumulative[segment - 1]) / length : 0;
    return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], segment, along };
  };
  const free = (along: number) => along >= 0 && along <= total && !skip(at(along).point);
  const out: CurtainTowerStation[] = [];
  const last = total - step / 2 + 1e-6;
  let previous = -step / 2;
  while (previous + step <= last) {
    const target = previous + step;
    let chosen: number | undefined = free(target) ? target : undefined;
    for (let shift = 1; chosen === undefined && shift <= maxGap; shift++)
      for (const candidate of [target - shift, target + shift]) {
        const gap = candidate - previous;
        if (gap >= minGap && gap <= maxGap && free(candidate)) {
          chosen = candidate;
          break;
        }
      }
    if (chosen === undefined) {
      let exit = previous + maxGap;
      while (exit <= total && !free(exit)) exit += 1;
      if (exit > total) break;
      previous = exit - step / 2;
      continue;
    }
    out.push(at(chosen));
    previous = chosen;
  }
  return out;
}
