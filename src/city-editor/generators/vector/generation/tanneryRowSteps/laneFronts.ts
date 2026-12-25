import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type LaneObstacles, TANNERS_LANE_METERS } from "./laneObstacles";

/** A yard's front point, a lane's width before its door. */
export interface YardFront {
  id: string;
  point: Point;
  outward: Point;
}

export function yardFronts(doc: VectorCityDocument, placed: readonly string[]): YardFront[] {
  const offset = TANNERS_LANE_METERS / 2 + 0.5;
  return placed.map(id => {
    const { point, outward } = doc.placements[id].building!.entrances[0];
    return { id, point: [point[0] + outward[0] * offset, point[1] + outward[1] * offset], outward };
  });
}

/** The fronts in runs, each closer along the row than `gapMeters`. */
export function frontGroups(fronts: readonly YardFront[], gapMeters: number): YardFront[][] {
  const groups: YardFront[][] = [];
  for (const f of fronts) {
    const g = groups.at(-1),
      last = g?.at(-1);
    if (g && last && Math.hypot(f.point[0] - last.point[0], f.point[1] - last.point[1]) <= gapMeters) g.push(f);
    else groups.push([f]);
  }
  return groups;
}

/** Landward waypoints tried between two fronts: where their offset lines meet, then nudges outward at the midpoint. */
function cornerCandidates(a: YardFront, b: YardFront): Point[] {
  const candidates: Point[] = [];
  const d = Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]);
  const det = a.outward[0] * b.outward[1] - a.outward[1] * b.outward[0];
  if (Math.abs(det) > 0.05) {
    const da = a.outward[0] * a.point[0] + a.outward[1] * a.point[1],
      db = b.outward[0] * b.point[0] + b.outward[1] * b.point[1],
      c: Point = [(da * b.outward[1] - a.outward[1] * db) / det, (a.outward[0] * db - da * b.outward[0]) / det];
    if (Math.hypot(c[0] - a.point[0], c[1] - a.point[1]) < d && Math.hypot(c[0] - b.point[0], c[1] - b.point[1]) < d)
      candidates.push(c);
  }
  const nx = a.outward[0] + b.outward[0],
    ny = a.outward[1] + b.outward[1],
    nl = Math.hypot(nx, ny);
  if (nl > 1e-6) {
    const mx = (a.point[0] + b.point[0]) / 2,
      my = (a.point[1] + b.point[1]) / 2,
      ux = nx / nl,
      uy = ny / nl;
    for (const push of [1, 2, 3, 4.5]) candidates.push([mx + ux * push, my + uy * push]);
  }
  return candidates;
}

/**
 * The lane's line along consecutive fronts. When a river bends convexly toward land, the chord between two adjacent
 * yards' front points can clip a yard corner: one landward waypoint there keeps the whole row on one continuous lane
 * instead of splitting it into multiple approach roads.
 */
export function createRowLine(obstacles: LaneObstacles): (order: readonly YardFront[]) => Point[] {
  const corners = new Map<string, Point | undefined>();
  const cornerBetween = (a: YardFront, b: YardFront): Point | undefined => {
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (corners.has(key)) return corners.get(key);
    const corner = obstacles.laneClear([a.point, b.point], false)
      ? undefined
      : cornerCandidates(a, b).find(c => obstacles.laneClear([a.point, c, b.point], false));
    corners.set(key, corner);
    return corner;
  };
  return order =>
    order.flatMap((front, i) => {
      const corner = i ? cornerBetween(order[i - 1], front) : undefined;
      return corner ? [corner, front.point] : [front.point];
    });
}
