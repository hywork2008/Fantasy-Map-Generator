import { fabricCellHash, fabricDistrictHash } from "@/city-editor/generators/vector/fabric/hash";
import { FABRIC_JOIN_METERS, nearestFabricLine } from "@/city-editor/generators/vector/fabric/lines";
import { drawsPlannedLine } from "@/city-editor/generators/vector/generation/townDeadEnds";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabric, VectorFabricCell, VectorFabricDetachedLine } from "@/city-editor/types/vector/fabric";
import { recordableCellRing } from "./records";
import type { FabricLine, PerimeterDistrictResult } from "./types";

/** The points of a road the user made of a street or lane. */
export const detachedPoints = (doc: VectorCityDocument, pathId: string): Point[] => {
  const source = doc.paths[pathId]?.source;
  return source?.kind === "curve" ? [source.segments[0].from, ...source.segments.map(s => s.to)] : [];
};
/**
 * Where a new plan draws the lines the user made roads of, by the record that owns each now: a block laid out afresh
 * has another id, and its lines other numbers. `lost`: the roads whose line the plan no longer draws.
 */
export function carriedDetachedLines(
  doc: VectorCityDocument,
  districts: readonly PerimeterDistrictResult["district"][],
  detachedLines: Record<string, VectorFabricDetachedLine[]>
): { lines: Record<string, VectorFabricDetachedLine[]>; lost: string[] } {
  const lines: Record<string, VectorFabricDetachedLine[]> = {},
    lost: string[] = [],
    owners = districts.flatMap(d => [
      { id: d.id, lines: d.streets },
      ...d.cells.filter(c => recordableCellRing(c.ring)).map(c => ({ id: c.id, lines: c.lanes }))
    ]);
  for (const [owner, list] of Object.entries(detachedLines))
    for (const l of list) {
      const points = detachedPoints(doc, l.pathId),
        at = (o: (typeof owners)[number]) => o.lines.findIndex(line => drawsPlannedLine(points, line.points)),
        now = owners.find(o => o.id === owner && at(o) >= 0) ?? owners.find(o => at(o) >= 0);
      if (!now) lost.push(l.pathId);
      else {
        lines[now.id] ??= [];
        lines[now.id].push({ ...structuredClone(l), index: at(now) });
      }
    }
  for (const list of Object.values(lines)) list.sort((a, b) => a.index - b.index);
  return { lines, lost };
}

/** The lines the user moved to paths as a record keeps them, numbered as its lines are now. A detached line stays
 * detached only where the plan drew the same line again; anything else is refused, because the plan's new line would run
 * beside or across the user's road. */
export function renumberedDetachedLines(
  doc: VectorCityDocument,
  detached: readonly VectorFabricDetachedLine[],
  planned: readonly FabricLine[]
): VectorFabricDetachedLine[] {
  return detached.map(l => {
    const points = detachedPoints(doc, l.pathId),
      drawn = (line: FabricLine | undefined) => !!line && drawsPlannedLine(points, line.points),
      // Its number changes with the lines about it, which stay or go with the houses.
      index = drawn(planned[l.index]) ? l.index : planned.findIndex(drawn);
    if (index < 0) throw new Error(`dependency-protected-path:${l.pathId}`);
    return { ...structuredClone(l), index };
  });
}

/** A join kept from the edited plan ends on a line the new plan may no longer draw; that join goes,
 * as when the line it ended on is detached. The user's road itself stays. */
export function rejoinDetachedLines(doc: VectorCityDocument, fabric: VectorFabric): void {
  for (const r of [...Object.values(fabric.districts), ...Object.values(fabric.cells)]) {
    if (!r.detachedLines?.length) continue;
    let changed = false;
    for (const l of r.detachedLines) {
      const source = doc.paths[l.pathId].source,
        // The lines may be numbered afresh: the one its end meets now.
        joins = l.joins.flatMap(({ end }) => {
          if (source.kind !== "curve") return [];
          const p = end === 0 ? source.segments[0].from : source.segments.at(-1)!.to,
            hit = nearestFabricLine(fabric, p, FABRIC_JOIN_METERS);
          return hit ? [{ end, line: hit.id }] : [];
        });
      if (JSON.stringify(joins) !== JSON.stringify(l.joins)) {
        l.joins = joins;
        changed = true;
      }
    }
    if (!changed) continue;
    const { hash: _hash, ...record } = r;
    r.hash =
      "cellIds" in record ? fabricDistrictHash(record) : fabricCellHash(record as Omit<VectorFabricCell, "hash">);
  }
}
