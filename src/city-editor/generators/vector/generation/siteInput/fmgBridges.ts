import { connectVectorAnchors } from "@/city-editor/generators/vector/editing/network";
import { riverBridgeStructure } from "@/city-editor/generators/vector/generation/ferries";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  bridgeSkewDegrees,
  bridgeStructureForRouteGroup,
  resolveBridgeSkewLimit,
  withinBridgeSkewLimit
} from "@/utils/bridgeSkewPolicy";
import { copy, importedPath } from "./courses";
import type { DescriptorInput } from "./fmgInput";

/** The certified bridges. */
export function layFixedBridges({ doc, d, fixed, site, witnesses }: DescriptorInput) {
  // Fixed deck and approaches are copied, not refitted to the derived river band or a city mesh.
  for (const crossing of fixed?.crossings ?? []) {
    const roadId = `fmg-crossing:${crossing.id}`,
      bridgeId = `fmg-bridge:${crossing.id}`,
      id = crossing.id;
    doc.paths[roadId] = importedPath(
      roadId,
      "road",
      [crossing.approachA, crossing.deckA, crossing.deckB, crossing.approachB].map(copy),
      fixed!.roadWidthMeters
    );
    // FMG certified it at a stone or timber bridge's skew by its road; timber, all an early medieval river has, may
    // stand at the wider of the two.
    const structure =
      riverBridgeStructure(doc) === "timber"
        ? "timber"
        : bridgeStructureForRouteGroup(d.roads.find(r => r.sharedCrossingId === crossing.id)?.group);
    if (
      !withinBridgeSkewLimit(
        bridgeSkewDegrees(crossing.normal, crossing.tangent),
        resolveBridgeSkewLimit(doc.context.historicalPeriod, d.transport, structure)
      )
    )
      throw new Error("fixed-input-invalid");
    doc.connections.bridges[bridgeId] = {
      id: bridgeId,
      roadPathId: roadId,
      riverAnchor: witnesses.get(String(id))!,
      from: { pathId: roadId, segmentId: "segment:1", t: 0 },
      to: { pathId: roadId, segmentId: "segment:1", t: 1 },
      structure,
      dryLandingMeters: 0.01,
      editPolicy: "fixed"
    };
    site.crossings.push({
      id,
      riverId: crossing.riverId,
      geometryVersion: crossing.geometryVersion,
      bridgeId,
      routeIds: [
        ...new Set(
          d.roads
            .filter(r => r.sharedCrossingId === id)
            .flatMap(r => [r.routeId, ...(r.sharedRouteIds ?? []), ...(r.sharedBranches?.map(b => b.routeId) ?? [])])
        )
      ].sort((a, b) => a - b),
      waterA: copy(crossing.waterA),
      waterB: copy(crossing.waterB),
      deckA: copy(crossing.deckA),
      deckB: copy(crossing.deckB),
      approachA: copy(crossing.approachA),
      approachB: copy(crossing.approachB)
    });
  }
}

/** Joins the roads to the certified bridges they cross by. */
export function joinFixedBridges({ doc: laid, d, fixed, site }: DescriptorInput): VectorCityDocument {
  let doc = laid;
  // Attach surveyed water before the shared bridge validator runs.
  doc.site = { ...site, fixedPaths: [] };
  for (const crossing of fixed?.crossings ?? []) {
    const crossingPath = `fmg-crossing:${crossing.id}`;
    for (const [i, road] of d.roads.entries())
      if (road.sharedCrossingId === crossing.id) {
        const pathId = `fmg-road:${road.routeId}:${i}`,
          path = doc.paths[pathId];
        if (path?.source.kind !== "curve") continue;
        const end = path.source.segments.at(-1)!,
          a = crossing.approachA,
          b = crossing.approachB,
          point = end.to;
        const distance = (p: readonly number[]) => Math.hypot(point[0] - p[0], point[1] - p[1]);
        if (Math.min(distance(a), distance(b)) > 1e-6) throw new Error("fixed-route-disconnected");
        doc = connectVectorAnchors(
          doc,
          {
            pathId: crossingPath,
            segmentId: distance(a) < distance(b) ? "segment:0" : "segment:2",
            t: distance(a) < distance(b) ? 0 : 1
          },
          { pathId, segmentId: end.id, t: 1 }
        );
        for (const [j] of (road.sharedBranches ?? []).entries()) {
          const branchId = `fmg-branch:${road.routeId}:${i}:${j}`,
            branch = doc.paths[branchId],
            far = distance(a) < distance(b) ? b : a;
          if (branch.source.kind !== "curve") throw new Error("fixed-route-disconnected");
          const access = branch.source.segments.flatMap(segment => {
            const dx = segment.to[0] - segment.from[0],
              dy = segment.to[1] - segment.from[1],
              t = ((far[0] - segment.from[0]) * dx + (far[1] - segment.from[1]) * dy) / (dx * dx + dy * dy);
            return t >= -1e-9 &&
              t <= 1 + 1e-9 &&
              Math.hypot(segment.from[0] + dx * t - far[0], segment.from[1] + dy * t - far[1]) < 1e-6
              ? [{ pathId: branchId, segmentId: segment.id, t: Math.max(0, Math.min(1, t)) }]
              : [];
          })[0];
          if (!access) throw new Error("fixed-route-disconnected");
          doc = connectVectorAnchors(
            doc,
            {
              pathId: crossingPath,
              segmentId: distance(a) < distance(b) ? "segment:2" : "segment:0",
              t: distance(a) < distance(b) ? 1 : 0
            },
            access
          );
        }
      }
  }
  return doc;
}
