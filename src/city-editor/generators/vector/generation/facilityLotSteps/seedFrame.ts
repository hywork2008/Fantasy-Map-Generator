import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { convexHull, pointInPolygon } from "@/city-editor/generators/geom";
import { type Box, boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import type { Point } from "@/city-editor/types/primitives";
import type { FacilityLot, LotFront } from "./lots";

/** Slides of a facility's site along its front, in halves of its width (0 is centred on the seed lot's front). */
const SHIFTS = [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1];
/** Slides that put a side of the building on a lot line, nearest the centre first. */
const ALIGNED_OFFSETS = 12;

type Asset = BVFacilityRequest["asset"];

/** A front's length, its direction and the way into the lot; undefined for a front too short to face a line. */
export function frontAxes({ a, b }: LotFront, polygon: Point[]) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 0.5) return undefined;
  const tangent: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
    mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let inward: Point = [-tangent[1], tangent[0]];
  if (!pointInPolygon([mid[0] + inward[0] * 0.2, mid[1] + inward[1] * 0.2], polygon)) inward = [-inward[0], -inward[1]];
  return { length, tangent, inward };
}

/** A facility turned so that its door faces the line its seed lot fronts. */
export interface SeedFrame {
  seed: FacilityLot;
  front: LotFront;
  length: number;
  tangent: Point;
  inward: Point;
  angle: number;
  rotate: (p: Point) => Point;
  /** The turned outline of its site about the model's origin, and that outline's reach along the front and inward. */
  outline: Point[];
  least: number;
  width: number;
  back: number;
  /** Whether the building stands wholly on its site, the same at every slide: set by the first that asks. */
  holdsBuilding?: boolean;
}

export function seedFrame(
  asset: Asset,
  entrance: Asset["entrances"][number],
  seed: FacilityLot,
  front: LotFront
): SeedFrame | undefined {
  const axes = frontAxes(front, seed.polygon);
  if (!axes) return undefined;
  const { tangent, inward } = axes;
  const angle = Math.atan2(-inward[1], -inward[0]) - Math.atan2(entrance.outward[1], entrance.outward[0]),
    c = Math.cos(angle),
    s = Math.sin(angle),
    rotate = (p: Point): Point => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const outline = convexHull(asset.minimumSite.flatMap(p => p.outer).map(rotate)),
    along = outline.map(p => p[0] * tangent[0] + p[1] * tangent[1]),
    least = Math.min(...along);
  return {
    ...axes,
    seed,
    front,
    angle,
    rotate,
    outline,
    least,
    width: Math.max(...along) - least,
    back: Math.min(...outline.map(p => p[0] * inward[0] + p[1] * inward[1]))
  };
}

/**
 * Offsets along the front, in the order they are tried: every slide that puts a side of the building on a lot line of
 * the row, so the lots beside it stay whole (pre-acceptance U3), then the centred slides.
 */
export function frontOffsets({ front, length, tangent, width }: SeedFrame, rowLots: readonly FacilityLot[]): number[] {
  const centred = SHIFTS.map(shift => (length - width) / 2 + shift * width * 0.5),
    rowLines = rowLots.flatMap(l =>
      l.polygon.map(p => (p[0] - front.a[0]) * tangent[0] + (p[1] - front.a[1]) * tangent[1])
    ),
    aligned = rowLines
      .flatMap(x => [x, x - width])
      .filter(o => o > -width && o < length)
      .map(o => Math.round(o * 20) / 20)
      .filter((o, i, all) => all.indexOf(o) === i)
      .sort((a, b) => Math.abs(a - centred[0]) - Math.abs(b - centred[0]))
      .slice(0, ALIGNED_OFFSETS);
  return [...aligned, ...centred];
}

/** Where the facility stands at an offset along the front. */
export function translationAt({ front, tangent, inward, least, back }: SeedFrame, offset: number): Point {
  return [
    front.a[0] + tangent[0] * (offset - least) + inward[0] * (0.05 - back),
    front.a[1] + tangent[1] * (offset - least) + inward[1] * (0.05 - back)
  ];
}

/** A box round every place the slides of a frame put its outline: they start at most a width and a half before the
 * front, and end as far beyond it. */
export function slidesBox({ front, outline, width, inward, back }: SeedFrame): Box {
  const depth = Math.max(...outline.map(p => p[0] * inward[0] + p[1] * inward[1])) - back;
  return boxOf([front.a, front.b], 2 * width + depth + 1);
}
