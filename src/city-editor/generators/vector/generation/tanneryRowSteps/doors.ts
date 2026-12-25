import { nearestOnPolyline } from "@/city-editor/generators/geom";
import type { FacilityLines } from "@/city-editor/generators/vector/generation/facilityLines";
import type { UnplacedFacility } from "@/city-editor/generators/vector/generation/facilityLotSteps/result";
import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";

/** Farthest a yard's door may stand from the street or road it opens onto. */
const ROW_ACCESS_METERS = 40;

/** The reserved yards joined to the street, lane or road before their doors; a yard with none in reach is dropped. */
export function connectTanneryRow(
  doc: VectorCityDocument,
  ids: readonly string[],
  ctx: FacilityLines
): { placed: string[]; unplaced: UnplacedFacility[] } {
  const placed: string[] = [],
    unplaced: UnplacedFacility[] = [];
  for (const id of ids) {
    const p = doc.placements[id],
      e = p?.building?.entrances[0];
    if (!p || !e) continue;
    const door = e.point,
      front = e.outward;
    let best: { k: number; end: Point; d: number } | undefined;
    for (const item of ctx.lineIndex.search(boxOf([door], ROW_ACCESS_METERS))) {
      const hit = nearestOnPolyline(door, ctx.lines[item.k].points);
      if ((hit.point[0] - door[0]) * front[0] + (hit.point[1] - door[1]) * front[1] < 0) continue;
      if (hit.dist <= ROW_ACCESS_METERS && (!best || hit.dist < best.d))
        best = { k: item.k, end: hit.point, d: hit.dist };
    }
    const line = best && ctx.lines[best.k];
    let access: CurveAnchor | undefined,
      end = best?.end;
    if (line && line.fabric === undefined) {
      access = nearestRoadAnchor(doc.paths[line.road], door);
      end = evaluateAnchor(doc.paths[line.road], access);
    }
    const reach = end ? Math.hypot(end[0] - door[0], end[1] - door[1]) : 0;
    // A street or lane of the plan that still runs into the yard (a sliver block beside it) takes the bank back.
    const reserved = p.building!.reserved,
      crossed = ctx.crossIndex
        .search(
          boxOf(
            reserved.flatMap(r => r.outer),
            8
          )
        )
        .some(item => {
          if (!ctx.lines[item.k].fabric) return false;
          const surface = ctx.surfaceOf(item.k);
          return !!surface && regionsOverlap(reserved, [surface], 1e-6);
        });
    if (crossed || !line || !end || reach < 0.01) {
      delete doc.placements[id];
      unplaced.push({ id: id.replace(/^urban:/, "").replace(/x+$/, ""), reason: "river" });
      continue;
    }
    p.accesses = access ? [access] : [];
    p.building!.entrances = [
      {
        id: e.id,
        point: door,
        outward: [(end[0] - door[0]) / reach, (end[1] - door[1]) / reach],
        widthMeters: e.widthMeters,
        connector: [door, end],
        ...(access ? { accessIndex: 0 } : { fabricLine: line.fabric })
      }
    ];
    placed.push(id);
  }
  return { placed, unplaced };
}
