/** The curtain and the tower of a castle that stands in a Japanese castle town. */

import type { FortressPlan } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import type { Point } from "@/city-editor/types/primitives";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { historicalPeriodIndex } from "@/types/historicalPeriod";

/** The step's sides: a quarter of the curtain's shorter side, and room for a turret on either corner of it. */
const STEP_SHARE = 0.25;
const LEAST_STEP_METERS = 13;
const LEAST_SIDE_METERS = 36;
/** The corners of a rectangle with one step. */
export const STEPPED_CORNERS = 6;

/**
 * A rectangle with a step in its corner farthest from `hub`: the walls of a castle stepped back so that each length is
 * shot along from the next (yokoya), and few castles of the plain were true squares.
 */
export function steppedCurtain(ring: Point[], hub: Point): Point[] {
  if (ring.length !== 4) return ring;
  const far = ring.reduce((best, p, i) => (distance(p, hub) > distance(ring[best], hub) ? i : best), 0),
    p = ring[far],
    before = ring[(far + 3) % 4],
    after = ring[(far + 1) % 4],
    sides = [distance(before, p), distance(p, after)];
  if (Math.min(...sides) < LEAST_SIDE_METERS) return ring;
  const step = Math.max(LEAST_STEP_METERS, Math.min(...sides) * STEP_SHARE),
    towards = (q: Point): Point => {
      const l = distance(p, q);
      return [p[0] + ((q[0] - p[0]) / l) * step, p[1] + ((q[1] - p[1]) / l) * step];
    },
    a = towards(before),
    b = towards(after);
  return [...ring.slice(0, far), a, [a[0] + b[0] - p[0], a[1] + b[1] - p[1]], b, ...ring.slice(far + 1)];
}

/** The bearing the style builder lays a Japanese castle's buildings on, whatever way its walls run. */
const TEMPLATE_TURN = 0.15;

/**
 * Sets the castle's buildings square to its walls. Before 1600 a lesser lord had no great tower of five storeys: the
 * name is first used of Azuchi (1576). One turret of the court, a storey or two higher than the rest, stands for it.
 * Mutates the plan.
 */
export function settleTownCastle(plan: FortressPlan, ring: Point[], gate: Point, period: HistoricalPeriod | undefined) {
  const centre = polygonCentroid(ring),
    side = ring
      .map((a, i) => ({ a, b: ring[(i + 1) % ring.length] }))
      .reduce((best, s) => (offLine(gate, s) < offLine(gate, best) ? s : best)),
    wall = Math.atan2(side.b[1] - side.a[1], side.b[0] - side.a[0]),
    // To the nearest quarter: the builder sets out from the east, the gate may face any way.
    turn = wall - Math.round(wall / (Math.PI / 2)) * (Math.PI / 2),
    turned = (p: Point, about: Point, by: number): Point => {
      const [x, y] = [p[0] - about[0], p[1] - about[1]];
      return [about[0] + x * Math.cos(by) - y * Math.sin(by), about[1] + x * Math.sin(by) + y * Math.cos(by)];
    },
    own = (b: { id: string }) => !b.id.startsWith("tamon-");
  const great = plan.buildings.find(b => b.kind === "main_keep");
  if (great && period && historicalPeriodIndex(period) < historicalPeriodIndex("maritimeEra")) {
    const at = polygonCentroid(great.polygon),
      small = plan.buildings.find(b => b.kind === "small_keep");
    plan.ramparts = plan.ramparts.filter(
      r => r.kind !== "stone_slope" || Math.abs(polygonArea(r.polygon)) > 600 || !pointInPolygon(at, r.polygon)
    );
    plan.buildings = plan.buildings.filter(b => b !== great && b.kind !== "watari_yagura");
    if (small) {
      const from = polygonCentroid(small.polygon);
      small.polygon = small.polygon.map(p => [p[0] - from[0] + at[0], p[1] - from[1] + at[1]]);
    }
  }
  for (const b of plan.buildings) {
    if (!own(b)) continue;
    const at = polygonCentroid(b.polygon),
      to = turned(at, centre, turn);
    b.polygon = b.polygon.map(p => {
      const q = turned(p, at, turn - TEMPLATE_TURN);
      return [q[0] - at[0] + to[0], q[1] - at[1] + to[1]];
    });
  }
}

function offLine(p: Point, { a, b }: { a: Point; b: Point }): number {
  const l = distance(a, b) || 1;
  return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
}

/** A corner turret's plan, its walls along the curtain's. */
export function squareTurret(ring: readonly Point[], at: Point, half: number): Point[] {
  const side = ring
      .map((a, i) => ({ a, b: ring[(i + 1) % ring.length] }))
      .reduce((best, s) => (offLine(at, s) < offLine(at, best) ? s : best)),
    l = distance(side.a, side.b) || 1,
    [x, y] = [((side.b[0] - side.a[0]) / l) * half, ((side.b[1] - side.a[1]) / l) * half];
  return [
    [at[0] - x + y, at[1] - y - x],
    [at[0] + x + y, at[1] + y - x],
    [at[0] + x - y, at[1] + y + x],
    [at[0] - x - y, at[1] - y + x]
  ];
}
