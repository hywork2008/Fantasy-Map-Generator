import { nearestOnPolyline } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { fabricLines, segmentMeets } from "./facilityLines";
import type { VectorPerimeterPlan } from "./perimeterPlan/types";

/**
 * Facilities kept from before an edit (facility mode) against the CE plan laid again: a facility whose door still
 * meets a street or lane of the new plan takes that line's id; one whose line is gone, or that a new line crosses,
 * is released so it is placed again with the others. Returns the released placement ids, already removed.
 */
export function refitRetainedFacilities(doc: VectorCityDocument, plan: VectorPerimeterPlan, ids: readonly string[]) {
  const lines = fabricLines(plan);
  const released: string[] = [];
  for (const id of ids) {
    const p = doc.placements[id];
    // A rear works follows its house, below.
    if (p?.building?.annexOf) continue;
    if (!p?.building?.entrances.some(e => e.fabricLine !== undefined)) continue;
    const ring = p.site.outer;
    const crossed = lines.some(l =>
      l.points.slice(1).some((b, k) => segmentMeets(l.points[k], b, l.widthMeters, ring))
    );
    let ok = !crossed;
    for (const e of p.building.entrances) {
      if (!ok || e.fabricLine === undefined) continue;
      // The same line drawn again keeps the door as it was.
      const same = lines.find(l => l.fabric === e.fabricLine);
      if (same && nearestOnPolyline(e.connector.at(-1)!, same.points).dist <= 0.02) continue;
      let best: { id: string; point: Point; d: number } | undefined;
      for (const l of lines) {
        const hit = nearestOnPolyline(e.point, l.points);
        if (!best || hit.dist < best.d) best = { id: l.fabric, point: hit.point, d: hit.dist };
      }
      const reach = Math.hypot(e.connector.at(-1)![0] - e.point[0], e.connector.at(-1)![1] - e.point[1]) + 2;
      if (!best || best.d > reach || best.d < 0.001) {
        ok = false;
        continue;
      }
      e.fabricLine = best.id;
      e.connector = [e.point, best.point];
      e.outward = [(best.point[0] - e.point[0]) / best.d, (best.point[1] - e.point[1]) / best.d];
    }
    if (!ok) {
      delete doc.placements[id];
      released.push(id);
    }
  }
  // A rear works goes with its house, and keeps its way out through it (docs/plan/ce-town-trade-rear-works.md R2).
  for (const id of ids) {
    const p = doc.placements[id],
      annexOf = p?.building?.annexOf;
    if (!annexOf) continue;
    const house = doc.placements[annexOf]?.building?.entrances[0];
    if (!house) {
      delete doc.placements[id];
      released.push(id);
      continue;
    }
    p.accesses = structuredClone(doc.placements[annexOf].accesses);
    for (const e of p.building!.entrances) {
      e.connector = [e.point, ...house.connector];
      if (house.fabricLine !== undefined) e.fabricLine = house.fabricLine;
    }
  }
  return released;
}
