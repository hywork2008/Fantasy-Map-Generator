import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { distance, unit, widthAt } from "@/city-editor/generators/vector/geometry/network";
import { offsetSimpleRing } from "@/city-editor/generators/vector/geometry/regions";
import { compactRing, offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";

export const TOWN_MOAT_ID = "auto-moat";
/** Whether a river-role path is an artificial defensive moat (town or castle moat), not a natural river. */
export const isMoatPath = (path: Pick<VectorPath, "id" | "role">): boolean =>
  path.role === "river" && (path.id === TOWN_MOAT_ID || path.id.includes("moat"));
/** Natural river paths, excluding artificial town and castle moats. */
export const isNaturalRiverPath = (path: Pick<VectorPath, "id" | "role">): boolean =>
  path.role === "river" && !isMoatPath(path);
/** The mesh editor's town moat (`circuits.ts`: 12 m) and the berm between it and the wall foot. */
export const TOWN_MOAT_WIDTH_METERS = 12,
  MOAT_BERM_METERS = 6;
/**
 * A wet moat round the outer wall (P4c-2): a closed water course a berm outside the wall foot, with a straight
 * bridge wherever a road crosses it. The bridges keep to the shared skew policy through document validation; a
 * wall turned so that a road meets the moat obliquely is rejected and the next rotation tried.
 */
export function addTownMoat(
  doc: VectorCityDocument,
  wallId: string,
  settings: VectorGenerationSettings
): VectorCityDocument {
  const wall = doc.paths[wallId],
    sampled = samplePath(wall)
      .map(s => s.point)
      .filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6),
    ring = compactRing(distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled, 0.05),
    half = TOWN_MOAT_WIDTH_METERS / 2,
    moatOffset = Math.max(wall.width.leftMeters, wall.width.rightMeters) + MOAT_BERM_METERS + half,
    line = outerMoatLine(ring, moatOffset);
  doc.paths[TOWN_MOAT_ID] = {
    id: TOWN_MOAT_ID,
    revision: 0,
    role: "river",
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(line, "polyline", true),
    width: { leftMeters: half, rightMeters: half, stations: [] }
  };
  const moat = doc.paths[TOWN_MOAT_ID];
  let number = 0;
  for (const road of Object.values(doc.paths).filter(p => p.role === "road"))
    for (const hit of pathIntersections(moat, road)) {
      const segment =
        road.source.kind === "curve" ? road.source.segments.find(s => s.id === hit.b.segmentId) : undefined;
      if (segment?.kind !== "line") throw new Error("moat-bridge");
      const tangent = unit(evaluateAnchor(moat, hit.a, true)),
        axis = unit(evaluateAnchor(road, hit.b, true)),
        sine = Math.abs(tangent[0] * axis[1] - tangent[1] * axis[0]),
        width = widthAt(road, hit.b),
        // Water plus a dry landing each side, measured along the road, plus the deck's own half width.
        cosine = Math.sqrt(Math.max(0, 1 - sine * sine)),
        span =
          (half + 1.2 + (Math.max(width.left, width.right) * cosine) / Math.max(sine, 0.1)) / Math.max(sine, 0.1) + 0.5,
        dt = span / distance(segment.from, segment.to);
      if (hit.b.t - dt <= 0 || hit.b.t + dt >= 1) throw new Error("moat-bridge");
      let bridgeId = `auto-moat-bridge:${number++}`;
      while (Object.hasOwn(doc.connections.bridges, bridgeId)) bridgeId = `auto-moat-bridge:${number++}`;
      doc.connections.bridges[bridgeId] = {
        id: bridgeId,
        roadPathId: road.id,
        riverAnchor: hit.a,
        from: { ...hit.b, t: hit.b.t - dt },
        to: { ...hit.b, t: hit.b.t + dt },
        structure: settings.wallMaterial === "wood" ? "timber" : "stone",
        dryLandingMeters: 1,
        editPolicy: "editable"
      };
    }
  return doc;
}

/** Offset the wall ring outward for the moat, falling back to Clipper round-offset when short castle-junction steps fold. */
function outerMoatLine(ring: Point[], meters: number): Point[] {
  try {
    return offsetRing(ring, meters);
  } catch {
    const offset = offsetSimpleRing(ring, meters);
    if (!offset) throw new Error("offset-split");
    const rounded = compactRing(offset, 0.5);
    if (!simpleContour(rounded, true)) throw new Error("offset-split");
    return rounded;
  }
}
