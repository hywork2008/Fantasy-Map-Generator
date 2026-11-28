import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import { type ApproachCommercePlan, type ApproachCommerceRoad, resolveApproachCommerce } from "../../approachCommerce";
import { pointInPolygon, polygonCentroid } from "../../geom";
import { evaluateAnchor } from "../geometry/curves";
import { descriptorRoadIndex, vectorApproachBands } from "./approachBands";
import { CIVIC_PLAZA_ID } from "./market";

/** A town's gates as the mesh editor's ward and commerce rules read them: where each road enters the town. */
export interface VectorTownGate {
  point: Point;
  /** The descriptor road it carries, when it is an FMG road or one of its branches. */
  roadIndex?: number;
}

/**
 * Where the town's roads enter it: the passage gates of its wall, or where an open town's approaches leave its land
 * (the start of their land-use bands, P9e-1). A gate carrying no road is kept, without a road index.
 */
export function vectorTownGates(doc: VectorCityDocument): VectorTownGate[] {
  const roads = doc.site?.descriptor?.roads ?? [],
    index = (pathId: string) => {
      const i = descriptorRoadIndex(roads, pathId);
      return i >= 0 ? { roadIndex: i } : {};
    },
    walled = Object.values(doc.connections.gates).filter(g => g.kind === "passage" && doc.paths[g.wallPathId]);
  if (walled.length)
    return walled.map(g => {
      const road = doc.connections.nodes[g.nodeId]?.anchors.find(a => doc.paths[a.pathId]?.role === "road");
      return { point: evaluateAnchor(doc.paths[g.wallPathId], g.anchor), ...(road ? index(road.pathId) : {}) };
    });
  const { bands, open } = vectorApproachBands(doc);
  return open ? bands.map(b => ({ point: b.points[0], ...index(b.groupId) })) : [];
}

/**
 * The market street of an FMG city generated with `approachCommerce: "on"` (approach-commerce-quarters.md §6.1,
 * feature parity P9f): the busiest gate by its measured cargo (or the through axis of two gates, or a sea landing that
 * outweighs them) and the street from it to the plaza. Null when the setting is off, the town is not an FMG city, or
 * no gate carries a measured profile, as in the mesh editor.
 */
export function vectorCommercePlan(doc: VectorCityDocument): ApproachCommercePlan | null {
  const descriptor = doc.site?.descriptor;
  if (!descriptor || doc.context.requestedSettings?.approachCommerce !== "on") return null;
  const roads = descriptor.roads as readonly ApproachCommerceRoad[],
    plaza = doc.environment?.features[CIVIC_PLAZA_ID],
    harbor = Object.values(doc.environment?.features ?? {}).find(f => f.kind === "harbor");
  return resolveApproachCommerce({
    roads,
    importedRoads: roads.map((_, sourceIndex) => ({ sourceIndex })),
    gates: vectorTownGates(doc).map(g => ({
      point: g.point,
      ...(g.roadIndex !== undefined ? { roadIndex: g.roadIndex } : {}),
      water: false
    })),
    plaza: plaza ? polygonCentroid(plaza.boundary.outer) : (doc.site?.center ?? null),
    landing: harbor ? polygonCentroid(harbor.boundary.outer) : null,
    port: !!descriptor.burg.port,
    extentMeters: doc.frame.extentMeters
  });
}

/** Whether a lot stands on the open market ground inside the main gate (`marketFunnelDisks`). */
export function inMarketFunnel(plan: ApproachCommercePlan | null, polygon: readonly Point[]): boolean {
  if (!plan?.funnel.length) return false;
  return plan.funnel.some(
    d =>
      pointInPolygon(d.center, polygon as Point[]) ||
      polygon.some((p, i) => {
        const q = polygon[(i + 1) % polygon.length],
          dx = q[0] - p[0],
          dy = q[1] - p[1],
          l2 = dx * dx + dy * dy || 1,
          t = Math.max(0, Math.min(1, ((d.center[0] - p[0]) * dx + (d.center[1] - p[1]) * dy) / l2));
        return Math.hypot(p[0] + dx * t - d.center[0], p[1] + dy * t - d.center[1]) < d.radius;
      })
  );
}
