import RBush from "rbush";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { fabricLineSurface } from "@/city-editor/generators/vector/editing/fabricLineSurface";
import { fabricLaneId, fabricStreetId } from "@/city-editor/generators/vector/fabric/lines";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type Box, boxOf } from "./perimeterPlan/boxes";
import { recordableCellRing } from "./perimeterPlan/records";
import type { VectorPerimeterPlan } from "./perimeterPlan/types";

/** Margin each side of a recorded line's surface, beyond its centimetre rounding. */
const LINE_MARGIN_METERS = 0.1;

/** A street or lane of the CE plan. */
export interface FabricLine {
  points: Point[];
  widthMeters: number;
  /** Its id in the fabric records. */
  fabric: string;
  road?: undefined;
  /** A street along the open country (`withBackStreets`), which no door faces and no parcel stands across. */
  back?: true;
}

/** A line a facility's front may face: a street or lane of the plan (by its fabric id) or a main road (by path id). */
export type FacilityLine =
  | FabricLine
  | { points: Point[]; widthMeters: number; road: string; fabric?: undefined; back?: undefined };

/** The plan's streets and lanes, district by district. */
export function fabricLines(plan: VectorPerimeterPlan): FabricLine[] {
  const lines: FabricLine[] = [];
  for (const d of plan.districts) {
    for (const [k, l] of d.streets.entries())
      lines.push({
        points: l.points,
        widthMeters: l.widthMeters,
        fabric: fabricStreetId(d.id, k),
        ...(d.back?.has(k) ? { back: true as const } : {})
      });
    // A street block the record cannot keep loses its lanes with it: no door opens onto them.
    for (const c of d.cells.filter(c => c.lanes.length && recordableCellRing(c.ring)))
      for (const [k, l] of c.lanes.entries())
        lines.push({ points: l.points, widthMeters: l.widthMeters, fabric: fabricLaneId(c.id, k) });
  }
  return lines;
}

export type FacilityLines = ReturnType<typeof facilityLines>;

/** The lines a facility's front may face, with their indexes and their recorded surfaces. */
export function facilityLines(doc: VectorCityDocument, plan: VectorPerimeterPlan) {
  const lines: FacilityLine[] = fabricLines(plan);
  for (const p of Object.values(doc.paths).filter(p => p.role === "road"))
    lines.push({ points: samplePath(p).map(s => s.point), widthMeters: 0, road: p.id });
  const surfaces = new Map<number, VectorPolygon | undefined>();
  const surfaceOf = (k: number) => {
    if (!surfaces.has(k))
      try {
        // A few centimetres wider: the fabric records the lines rounded to the centimetre, and the check on the
        // recorded lines (reattachFabricEntrances) must find no sliver the rounding moved onto the parcel.
        // Its ends are drawn out by the margin too: a street ending square on a parcel's edge has its flat end moved
        // onto the parcel by the rounding as well (docs/analytics/ce-meshless-fmg-20261205.md).
        surfaces.set(
          k,
          fabricLineSurface({
            points: lengthened(lines[k].points, LINE_MARGIN_METERS / 2),
            widthMeters: lines[k].widthMeters + LINE_MARGIN_METERS
          })
        );
      } catch {
        surfaces.set(k, undefined);
      }
    return surfaces.get(k);
  };
  /** The lines a door may face. */
  const lineIndex = new RBush<Box & { k: number }>(),
    /** The lines no parcel stands across. */
    crossIndex = new RBush<Box & { k: number }>(),
    items = lines.map((l, k) => ({ ...boxOf(l.points), k }));
  lineIndex.load(items.filter(item => !lines[item.k].back));
  crossIndex.load(items);
  return { lines, lineIndex, crossIndex, surfaceOf };
}

/** A polyline with its first and last points moved outward along their segments by `by` metres. */
function lengthened(points: Point[], by: number): Point[] {
  if (points.length < 2) return points;
  const out = (end: Point, next: Point): Point => {
    const d = Math.hypot(end[0] - next[0], end[1] - next[1]);
    return d < 1e-9 ? end : [end[0] + ((end[0] - next[0]) / d) * by, end[1] + ((end[1] - next[1]) / d) * by];
  };
  return [out(points[0], points[1]), ...points.slice(1, -1), out(points.at(-1)!, points.at(-2)!)];
}

/** Whether the surface of the line piece ab (its centre and both edges, every half metre) reaches into `ring`. */
export function segmentMeets(a: Point, b: Point, widthMeters: number, ring: Point[]): boolean {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
    n: Point = l ? [(-(b[1] - a[1]) / l) * (widthMeters / 2), ((b[0] - a[0]) / l) * (widthMeters / 2)] : [0, 0];
  for (let t = 0; t <= l; t += 0.5) {
    const q: Point = [a[0] + ((b[0] - a[0]) * t) / l, a[1] + ((b[1] - a[1]) * t) / l];
    if (
      [q, [q[0] + n[0], q[1] + n[1]] as Point, [q[0] - n[0], q[1] - n[1]] as Point].some(r => pointInPolygon(r, ring))
    )
      return true;
  }
  return false;
}
