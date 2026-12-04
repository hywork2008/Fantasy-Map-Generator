import { pow } from "../simulation/deterministicMath";
import { rn } from "./numberUtils";

/**
 * Where a river that runs off the map (`cells` ending in -1) meets the map border.
 *
 * Legacy rule: the foot of the perpendicular from the last cell centre to the nearest border.
 * Harbour-model maps (`alongCourse`, docs/plan/fmg-harbour-model.md §21.3) continue the last reach
 * (previous centre → last centre) to the border instead, so the exit stub does not turn sharply
 * and fold the physical banks. A continuation longer than 3× the perpendicular (a river running
 * nearly parallel to the border) keeps the perpendicular.
 */
export function riverExitPoint(
  last: readonly [number, number],
  before: readonly [number, number] | undefined,
  width: number,
  height: number,
  alongCourse = false
): [number, number] {
  const [x, y] = last;
  const min = Math.min(y, height - y, x, width - x);
  const perpendicular: [number, number] =
    min === y ? [x, 0] : min === height - y ? [x, height] : min === x ? [0, y] : [width, y];
  if (!alongCourse || !before) return perpendicular;
  const dx = x - before[0],
    dy = y - before[1];
  const t = Math.min(
    dx < 0 ? -x / dx : dx > 0 ? (width - x) / dx : Infinity,
    dy < 0 ? -y / dy : dy > 0 ? (height - y) / dy : Infinity
  );
  if (!Number.isFinite(t) || t < 0) return perpendicular;
  const reach = Math.hypot(dx * t, dy * t);
  if (reach > 3 * Math.hypot(perpendicular[0] - x, perpendicular[1] - y) + 1e-9) return perpendicular;
  return [x + dx * t, y + dy * t];
}

/** Existing FMG shape/width rules, shared without a mutable Rivers singleton. */
export function meanderRiverPoints(
  input: {
    cells: readonly number[];
    points: readonly (readonly [number, number])[];
    flux: ArrayLike<number>;
    heights: ArrayLike<number>;
    /** Harbour-model maps: an exit point on top of the last centre (a cell centre on the map
     * border) is a zero-length reach with no tangent; the river ends at that centre. */
    dropCoincidentExit?: boolean;
  },
  meandering = 0.5
): [number, number, number][] {
  const { cells, points, flux, heights } = input;
  const result: [number, number, number][] = [];
  let step = heights[cells[0]] < 20 ? 1 : 10;
  for (let i = 0; i < points.length; i++, step++) {
    const cell = cells[i],
      [x1, y1] = points[i];
    result.push([x1, y1, flux[cell]]);
    if (i === points.length - 1) break;
    const [x2, y2] = points[i + 1];
    if (cells[i + 1] === -1) {
      if (!(input.dropCoincidentExit && x2 === x1 && y2 === y1)) result.push([x2, y2, flux[cell]]);
      break;
    }
    const distanceSquared = pow(x2 - x1, 2) + pow(y2 - y1, 2);
    if (distanceSquared <= 25 && cells.length >= 6) continue;
    const meander = meandering + 1 / step + Math.max(meandering - step / 100, 0);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const sin = Math.sin(angle) * meander,
      cos = Math.cos(angle) * meander;
    if (step < 20 && (distanceSquared > 64 || (distanceSquared > 36 && cells.length < 5))) {
      result.push(
        [(x1 * 2 + x2) / 3 - sin, (y1 * 2 + y2) / 3 + cos, 0],
        [(x1 + x2 * 2) / 3 + sin / 2, (y1 + y2 * 2) / 3 - cos / 2, 0]
      );
    } else if (distanceSquared > 25 || cells.length < 6) {
      result.push([(x1 + x2) / 2 - sin, (y1 + y2) / 2 + cos, 0]);
    }
  }
  return result;
}
const LENGTH_PROGRESSION = [1, 1, 2, 3, 5, 8, 13, 21, 34].map(n => n / 200);
export function riverDisplayOffset(input: {
  flux: number;
  pointIndex: number;
  widthFactor: number;
  startingWidth: number;
}): number {
  const { flux, pointIndex, widthFactor, startingWidth } = input;
  if (pointIndex === 0) return startingWidth;
  const fluxWidth = Math.min(pow(flux, 0.7) / 500, 1);
  const lengthWidth = pointIndex * (1 / 200) + (LENGTH_PROGRESSION[pointIndex] || LENGTH_PROGRESSION.at(-1)!);
  return widthFactor * (lengthWidth + fluxWidth) + startingWidth;
}
/** Width in FMG distance units, retaining the existing rounding rule. */
export function physicalRiverWidth(offset: number): number {
  return rn(pow(offset / 1.5, 1.8), 2);
}

/**
 * Drawn half-width at a zoom (docs/plan/fmg-harbour-model.md §6.4, stage H2b): the larger of the
 * physical half-width and the display half-width kept at its zoom-1 thickness on screen. At zoom 1
 * the river looks as before; zooming in, it narrows on screen toward its physical width, where the
 * towns, roads and bridges placed against that water lie. Zoom below 1 draws as zoom 1.
 */
export function riverDrawOffset(displayOffset: number, zoom: number): number {
  const z = Number.isFinite(zoom) && zoom > 1 ? zoom : 1;
  return Math.max(physicalRiverWidth(displayOffset) / 2, displayOffset / z);
}

/**
 * Decimals for the SVG river path at a drawing zoom. The path was always rounded to 0.1 map units
 * (0.1 px at zoom 1); at H2b's drawn widths a zoomed-in river is only a few hundredths of a unit
 * wide, so that grid snapped both banks onto the same points and the river vanished in pieces.
 * One more decimal per decade of zoom keeps the rounding at or under 0.1 px on screen.
 */
export function riverPathDecimals(drawZoom: number | undefined): number {
  if (drawZoom === undefined || !Number.isFinite(drawZoom) || drawZoom <= 1) return 1;
  return 1 + Math.ceil(Math.log10(drawZoom) - 1e-9);
}

/** Zoom levels rivers are redrawn at: quarter octaves (each step ×1.19), so panning never redraws. */
export function riverDrawZoom(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 1) return 1;
  return pow(2, Math.round(Math.log2(scale) * 4) / 4);
}
