import type RBush from "rbush";
import { nearestOnPolyline, pointInPolygon, polygonCentroid, segmentSegmentHit } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/document";
import { boxOf } from "./boxes";
import type { CellPlan } from "./types";

/** A house side this near its plot's front is the house's street front. */
const PLOT_FRONT_METERS = 2;
/** A plot's street runs at most this far from the middle of its front (the street's half width and the setback). */
const PLOT_STREET_REACH_METERS = 6;
/** A plot with no street along its front reaches a line at most this far. */
const PLOT_OPEN_REACH_METERS = 30;

/** A house's way from its door to the line it opens onto. */
export interface HouseDoor {
  from: Point;
  to: Point;
  distance: number;
}
export type LineIndex = RBush<{ minX: number; minY: number; maxX: number; maxY: number; points: Point[] }>;

/** Whether the way from a door to `to` crosses another plot. */
function crossesOtherPlots(from: Point, to: Point, others: readonly NonNullable<CellPlan["plots"]>[number][]): boolean {
  return others.some(
    p =>
      pointInPolygon(to, p.ring) ||
      p.ring.some((a, i) => {
        const hit = segmentSegmentHit(from, to, a, p.ring[(i + 1) % p.ring.length]);
        return !!hit && hit.t > 0.02 && hit.t < 0.98;
      })
  );
}

/**
 * A plot whose front has no street along it (a square, a quay, or a strip the burgage layout fronted onto open
 * ground): the house opens from whichever side reaches a line soonest without crossing another plot.
 */
function openPlotEntrance(
  polygon: Point[],
  plot: NonNullable<CellPlan["plots"]>[number],
  plots: NonNullable<CellPlan["plots"]>,
  lines: LineIndex
): HouseDoor | undefined {
  const others = plots.filter(p => p !== plot),
    crosses = (from: Point, to: Point) => crossesOtherPlots(from, to, others),
    near = lines.search(boxOf(polygon, PLOT_OPEN_REACH_METERS)).map(item => item.points);
  let best: HouseDoor | undefined;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length],
      from: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const points of near) {
      const hit = nearestOnPolyline(from, points);
      if (hit.dist > PLOT_OPEN_REACH_METERS || (best && hit.dist >= best.distance) || crosses(from, hit.point))
        continue;
      best = { from, to: hit.point, distance: hit.dist };
    }
  });
  return best;
}

/**
 * The door of a house on a burgage plot (docs/plan/ce-burgage-plot-fabric.md §5.4): the front house opens onto the
 * plot's street, from its side facing the plot's front. A house behind it (a rear house, a dense plot's range) has no
 * street of its own: it opens onto the court towards the front, and its access is the plot's front on the street,
 * reached through the front house or the side passage, as Lübeck's Buden through the Gänge broken through the front
 * houses, or the Scottish backlands through their closes. Undefined off a plot, or when no street line lies along the
 * plot's front.
 */
export function plotEntrance(
  polygon: Point[],
  plots: NonNullable<CellPlan["plots"]> | undefined,
  lines: LineIndex
): HouseDoor | undefined {
  if (!plots) return;
  const centre = polygonCentroid(polygon),
    plot = plots.find(p => pointInPolygon(centre, p.ring));
  if (!plot) return;
  const [a, b] = plot.front,
    mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    others = plots.filter(p => p !== plot);
  // The middle of the house side nearest the plot's front.
  let door: Point | undefined,
    gap = Infinity;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length],
      m: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
      d = nearestOnPolyline(m, [a, b]).dist;
    if (d < gap) {
      gap = d;
      door = m;
    }
  });
  const frontFallback = (): HouseDoor | undefined => {
    if (!door) return;
    // Stay inside this plot by opening onto its own front boundary (e.g. facing an open court/yard)
    // rather than letting the generic fallback route straight across a neighbour's plot.
    const candidates: Point[] = [
      nearestOnPolyline(door, [a, b]).point,
      mid,
      ...[0.25, 0.75].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as Point)
    ];
    for (const to of candidates) {
      if (!crossesOtherPlots(door, to, others))
        return { from: door, to, distance: Math.hypot(to[0] - door[0], to[1] - door[1]) };
    }
    return undefined;
  };
  // The street the plot fronts: the line nearest the middle of its front.
  const street = lines
    .search(boxOf([mid], PLOT_STREET_REACH_METERS))
    .map(item => ({ points: item.points, hit: nearestOnPolyline(mid, item.points) }))
    .sort((x, y) => x.hit.dist - y.hit.dist)[0];
  if (!street || street.hit.dist > PLOT_STREET_REACH_METERS)
    return openPlotEntrance(polygon, plot, plots, lines) ?? frontFallback();
  if (!door) return;
  // A front house (its side on the plot's front) steps straight out onto that street; a house behind it reaches
  // the street at the middle of the plot's front.
  const target = gap <= PLOT_FRONT_METERS ? nearestOnPolyline(door, street.points).point : street.hit.point;
  if (!crossesOtherPlots(door, target, others))
    return { from: door, to: target, distance: Math.hypot(target[0] - door[0], target[1] - door[1]) };
  // A bent or tapered plot's straight line to the front midpoint can clip a neighbour's plot or house.
  // Try other points along this plot's front onto the same street, then fall back to any non-crossing open side.
  let best: HouseDoor | undefined;
  const frontCandidates: Point[] = [
    nearestOnPolyline(door, [a, b]).point,
    ...[0.2, 0.35, 0.5, 0.65, 0.8].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as Point)
  ];
  for (const fp of frontCandidates) {
    const to = nearestOnPolyline(fp, street.points).point;
    if (crossesOtherPlots(door, to, others)) continue;
    const distance = Math.hypot(to[0] - door[0], to[1] - door[1]);
    if (!best || distance < best.distance) best = { from: door, to, distance };
  }
  if (best) return best;
  return (
    openPlotEntrance(polygon, plot, plots, lines) ??
    frontFallback() ?? {
      from: door,
      to: target,
      distance: Math.hypot(target[0] - door[0], target[1] - door[1])
    }
  );
}
