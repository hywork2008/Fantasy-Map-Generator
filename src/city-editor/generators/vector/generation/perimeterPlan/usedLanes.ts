import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { drawsPlannedLine } from "@/city-editor/generators/vector/generation/townDeadEnds";
import type { Point } from "@/city-editor/types/document";
import type { CellPlan, FabricLine } from "./types";

/** Lanes meet within this. */
const LANE_JOIN_METERS = 0.1;
/** A lane ends on a street within this (`T_JUNCTION_TOLERANCE_M`). */
const LANE_STREET_METERS = 1.5;

/** Streets the lanes kept lead onto. Lanes joined to one another reach a street along the open country (`back`) only when
 * they reach no other street or road. */
export function streetsOfLanes(
  cell: CellPlan,
  lanes: ReadonlySet<number>,
  streets: readonly FabricLine[],
  back: ReadonlySet<number> | undefined
): Set<number> {
  const out = new Set<number>(),
    seen = new Set<number>(),
    ends = (i: number) => [cell.lanes[i].points[0], cell.lanes[i].points.at(-1)!],
    meets = (i: number, line: FabricLine, within: number) =>
      ends(i).some(p => nearestOnPolyline(p, line.points).dist <= within) ||
      [line.points[0], line.points.at(-1)!].some(p => nearestOnPolyline(p, cell.lanes[i].points).dist <= within);
  for (const start of lanes) {
    if (seen.has(start)) continue;
    const joined = new Set([start]);
    for (const i of joined)
      for (const j of lanes) if (!joined.has(j) && meets(i, cell.lanes[j], LANE_JOIN_METERS)) joined.add(j);
    for (const i of joined) seen.add(i);
    // A lane can end on a street its record does not name (the end of one a hair off the outline).
    const reached = streets.flatMap((s, k) =>
        cell.attachments.some(a => a.street === k && joined.has(a.lane)) ||
        [...joined].some(i => meets(i, s, LANE_STREET_METERS))
          ? [k]
          : []
      ),
      fronts = reached.filter(k => !back?.has(k));
    for (const k of fronts) out.add(k);
    if (!fronts.length && reached.length && !cell.mouths.some(m => joined.has(m.lane))) out.add(reached[0]);
  }
  return out;
}

/** Lanes of a street block a door opens onto, or that lead from one of those to a street. */
export function usedLanes(
  cell: CellPlan,
  houses: readonly { entrance: number[] }[],
  origin: Point,
  doorLines: ReadonlySet<string>,
  detached: readonly Point[][]
): Set<number> {
  const at = (p: Point, lane: number) => nearestOnPolyline(p, cell.lanes[lane].points).dist,
    used = new Set<number>(),
    doors = houses.map((h): Point => [origin[0] + h.entrance[2] / 100, origin[1] + h.entrance[3] / 100]);
  cell.lanes.forEach(({ points }, i) => {
    if (
      doorLines.has(`${cell.id}~l${i}`) ||
      doors.some(p => at(p, i) <= 0.5) ||
      detached.some(d => drawsPlannedLine(d, points))
    )
      used.add(i);
  });
  for (const i of used)
    for (const end of [0, 1] as const) {
      if (cell.attachments.some(a => a.lane === i && a.end === end)) continue;
      const p = end === 0 ? cell.lanes[i].points[0] : cell.lanes[i].points.at(-1)!;
      // Joining a growing set: a lane added here is followed in its turn.
      cell.lanes.forEach((_, j) => {
        if (j !== i && at(p, j) <= LANE_JOIN_METERS) used.add(j);
      });
    }
  // Lanes still cut off from every street and road: the shortest way out over the lanes that end on them.
  const outlet = (i: number) => cell.attachments.some(a => a.lane === i) || cell.mouths.some(m => m.lane === i),
    meet = (i: number, j: number) =>
      [cell.lanes[i].points[0], cell.lanes[i].points.at(-1)!].some(p => at(p, j) <= LANE_JOIN_METERS) ||
      [cell.lanes[j].points[0], cell.lanes[j].points.at(-1)!].some(p => at(p, i) <= LANE_JOIN_METERS);
  for (const start of [...used]) {
    const from = new Map<number, number | undefined>([[start, undefined]]);
    let out: number | undefined;
    for (const i of from.keys()) {
      if (outlet(i)) {
        out = i;
        break;
      }
      cell.lanes.forEach((_, j) => {
        if (!from.has(j) && meet(i, j)) from.set(j, i);
      });
    }
    for (let i = out; i !== undefined; i = from.get(i)) used.add(i);
  }
  return used;
}
