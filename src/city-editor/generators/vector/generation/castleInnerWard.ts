/** Whether a castle takes a second curtain within its first, and where that curtain and its towers stand. */

import { type FortressPlan, outwardCorner, type TowerGeometry } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { insetConvexKernel } from "@/city-editor/generators/lotGeometry";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import type { Point } from "@/city-editor/types/primitives";
import { ringDistance } from "./castleRings";

/**
 * The ward between the two curtains, centre line to centre line: 15% of the castle's side, within these bounds. At
 * the least, two 4.2 m curtains leave some 8 m between their faces, and some 3 m where two of their towers face each
 * other. The style templates drew it 7.5 m (11 m for a honmaru) towards the castle's centre, which on the long side
 * of an oblong castle comes to nearly nothing.
 */
export const OUTER_WARD = { share: 0.15, min: 12, max: 20 };
/**
 * A second circuit was the work of rich builders on roomy sites; a small castle, or one on a narrow rock, had one
 * curtain and kept its room for its court. A castle under this area within its curtain takes one, as a fort does
 * (`buildFortMultiWardPlan`).
 */
const DOUBLE_CURTAIN_MIN_AREA_M2 = 4000;
/** The least an inner curtain encloses, and the least half-width it leaves for its court. */
const INNER_WARD_MIN_AREA_M2 = 600;
const INNER_WARD_MIN_HALF_WIDTH_METERS = 10;
/** Corners nearer than this take one tower between them, not two run together. */
const MIN_SIDE_METERS = 10;
/** The way kept open between an inner tower and any other tower, or the outer curtain's centre line. */
const TOWER_PASSAGE_METERS = 2;
/** Half the outer gate's passage, and a little: no corner tower stands in it. */
const GATE_HALF_WIDTH_METERS = 2.6;

/** The inner curtain at least `OUTER_WARD.min` within `ring` all along it; undefined where the castle takes only one. */
export function innerCurtainRing(ring: Point[]): Point[] | undefined {
  const area = Math.abs(polygonArea(ring));
  if (area < DOUBLE_CURTAIN_MIN_AREA_M2) return undefined;
  const ward = Math.min(OUTER_WARD.max, Math.max(OUTER_WARD.min, Math.sqrt(area) * OUTER_WARD.share));
  for (const width of [ward, OUTER_WARD.min])
    for (const inset of [insetRing, insetKernel]) {
      const inner = inset(ring, width);
      if (inner && keepsItsWard(inner, ring)) return inner;
    }
  return undefined;
}

/** A true inset: the ward is as wide along every side. */
function insetRing(ring: Point[], width: number): Point[] | undefined {
  try {
    return offsetRing(ring, -width);
  } catch {
    return undefined;
  }
}

/**
 * Where the inset swallows a short side or a bay (a curtain drawn to a hill's brow has both), `offsetRing` has no ring
 * to give: the ground behind every side's inset line, its short sides cut off, keeps the ward as wide or wider.
 */
function insetKernel(ring: Point[], width: number): Point[] | undefined {
  const kernel = insetConvexKernel(
    ring,
    ring.map(() => width)
  );
  while (kernel.length > 4) {
    const lengths = kernel.map((p, i) => {
        const q = kernel[(i + 1) % kernel.length];
        return Math.hypot(q[0] - p[0], q[1] - p[1]);
      }),
      shortest = lengths.indexOf(Math.min(...lengths));
    if (lengths[shortest] >= MIN_SIDE_METERS) break;
    // Of its two ends, the one whose corner cuts off less ground.
    const next = (shortest + 1) % kernel.length;
    kernel.splice(cornerArea(kernel, shortest) <= cornerArea(kernel, next) ? shortest : next, 1);
  }
  if (kernel.length < 3) return undefined;
  return Math.sign(polygonArea(kernel)) === Math.sign(polygonArea(ring)) ? kernel : kernel.reverse();
}

function cornerArea(ring: Point[], i: number): number {
  return Math.abs(polygonArea([ring[(i + ring.length - 1) % ring.length], ring[i], ring[(i + 1) % ring.length]]));
}

function keepsItsWard(inner: Point[], ring: Point[]): boolean {
  if (Math.abs(polygonArea(inner)) < INNER_WARD_MIN_AREA_M2) return false;
  if (!inner.every(p => pointInPolygon(p, ring))) return false;
  const gap = Math.min(...inner.map(p => ringDistance(p, ring)), ...ring.map(p => ringDistance(p, inner)));
  if (gap < OUTER_WARD.min - 1e-6) return false;
  const court = insetConvexKernel(
    inner,
    inner.map(() => INNER_WARD_MIN_HALF_WIDTH_METERS)
  );
  return court.length >= 3;
}

/** The style's inner curtain set where `innerCurtainRing` finds room for it, or taken away with all that stood on it. */
export function layInnerCurtain(plan: FortressPlan, ring: Point[], gatePoint: Point, single: boolean): void {
  const wall = plan.ramparts.find(r => r.kind === "inner_wall");
  if (!wall) return;
  const old = wall.polygon,
    inner = single ? undefined : innerCurtainRing(ring),
    onOld = (t: TowerGeometry) => old.some(p => Math.hypot(p[0] - t.point[0], p[1] - t.point[1]) < 1e-6),
    replaced = plan.towers.filter(onOld);
  plan.towers = plan.towers.filter(t => !replaced.includes(t));
  // A honmaru's stone base goes with its wall: only the plan's own inner circuit is drawn round `old`.
  plan.ramparts = plan.ramparts.filter(r => r.kind !== "stone_slope" || !old.every(p => pointInPolygon(p, r.polygon)));
  for (const court of plan.courtyards) if (court.polygon === old) court.polygon = inner ?? ring;
  if (inner) wall.polygon = inner;
  else plan.ramparts = plan.ramparts.filter(r => r !== wall);
  if (!replaced.length) return;
  const model = replaced.reduce((a, b) => ((b.radius ?? 0) > (a.radius ?? 0) ? b : a));
  armOuterCorners(plan, ring, gatePoint, model);
  for (const point of inner ?? []) plan.towers.push({ ...model, point });
}

/** The outer corners the style's own inner towers had crowded out (`fitTowers`) take their towers again. */
function armOuterCorners(plan: FortressPlan, ring: Point[], gatePoint: Point, model: TowerGeometry): void {
  const radius = model.radius ?? 3.5,
    apart = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]),
    atCorner = (t: TowerGeometry) => ring.some(p => apart(p, t.point) < 1e-6);
  ring.forEach((point, i) => {
    if (!outwardCorner(ring, i) || apart(point, gatePoint) < radius + GATE_HALF_WIDTH_METERS) return;
    if (plan.towers.some(t => atCorner(t) && apart(point, t.point) < radius + (t.radius ?? 3.5) + 1)) return;
    plan.towers.push({ ...model, point });
  });
}

/** Inner towers that would close the ward, or run into one another, are left out: the outer circuit's stand. */
export function clearInnerTowers(plan: FortressPlan, ring: Point[]): void {
  const inner = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon;
  if (!inner) return;
  const reach = (t: TowerGeometry) => t.radius ?? 3.5,
    isInner = (t: TowerGeometry) => ringDistance(t.point, inner) < 1e-6,
    kept = plan.towers.filter(t => !isInner(t));
  for (const tower of plan.towers.filter(isInner))
    if (
      ringDistance(tower.point, ring) >= reach(tower) + TOWER_PASSAGE_METERS &&
      kept.every(
        o =>
          Math.hypot(o.point[0] - tower.point[0], o.point[1] - tower.point[1]) >=
          reach(o) + reach(tower) + TOWER_PASSAGE_METERS
      )
    )
      kept.push(tower);
  plan.towers = kept;
}
