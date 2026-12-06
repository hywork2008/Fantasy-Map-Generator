import { planAxes } from "@/buildings/placementContract";
import { placementFootprint } from "@/buildings/placementModels";
import { type DesignatedMarket, MARKET_HALL_IDS, marketRectangle } from "@/city-editor/generators/designatedMarket";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { buildVectorFeature } from "@/city-editor/generators/vector/featureBuild";
import { deleteVectorFeature } from "@/city-editor/generators/vector/features";
import { raiseVectorMarketDay } from "@/city-editor/generators/vector/generation/market";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { commitVectorBeside } from "./objects";

/** Ids of the market areas the user designates (P9k-2), as the mesh editor's market-area controls do. */
export const VECTOR_MARKET_AREA_PREFIX = "feature:market-area:";
export const isVectorMarketArea = (id: string) => id.startsWith(VECTOR_MARKET_AREA_PREFIX);
/** The mesh editor's limits: 128 markets, and a street within 16 m of the area's middle, corners or sides. */
const MARKET_LIMIT = 128;
const STREET_REACH_METERS = 16;

export type VectorMarketAreaDraft = Omit<DesignatedMarket, "id">;

/** A designated market's survey rectangle (the mesh editor's `marketRectangle`), or null when its size is out of
 * the 12-120 m range. */
export function vectorMarketRectangle(draft: VectorMarketAreaDraft): Point[] | null {
  return marketRectangle({ ...draft, id: "area" });
}

/** Where a market hall's front lies: its centre, the outward axis and the hall's half depth. */
export function vectorHallFront(doc: Readonly<VectorCityDocument>, hallId: string) {
  const hall = doc.placements[hallId];
  if (!hall || !MARKET_HALL_IDS.includes(hall.modelId)) return undefined;
  const footprint = placementFootprint(hall.modelId, hall.appearance?.quality);
  if (!footprint) return undefined;
  return {
    hall,
    axis: planAxes((hall.facingDegrees * Math.PI) / 180).axisZ,
    halfDepth: footprint.halfZ
  };
}

/** The centre of a market area of `depthMeters` before a hall's front, as the mesh editor's "use selection" puts it. */
export function vectorHallFrontCenter(
  doc: Readonly<VectorCityDocument>,
  hallId: string,
  depthMeters: number
): { center: Point; rotationDegrees: number } | undefined {
  const front = vectorHallFront(doc, hallId);
  if (!front) return undefined;
  const reach = front.halfDepth + depthMeters / 2 + 6;
  return {
    center: [front.hall.position[0] + front.axis[0] * reach, front.hall.position[1] + front.axis[1] * reach],
    rotationDegrees: front.hall.facingDegrees
  };
}

/**
 * Designates a market area and lays its market day by the mesh editor's rules (`placeDesignatedMarket`): a street
 * market reached from a road within 16 m, a market before a market hall's front (within 60 m, clear of the hall), or
 * a freeform market on an imported Freeform site. The area takes free ground only, as the object tool does: no house,
 * placement, road, wall, water or other precinct may lie under it, and its stalls are the catalogue's, in two rows
 * along its long sides with aisles from its streets. Nothing generated around it is rebuilt.
 */
export function addVectorMarketArea(
  source: VectorCityDocument,
  draft: VectorMarketAreaDraft
): { document: VectorCityDocument; featureId: string; stalls: number } {
  const outer = vectorMarketRectangle(draft);
  if (!outer) throw Error("market-area-invalid");
  const half = source.frame.extentMeters / 2;
  if (outer.some(p => Math.abs(p[0]) > half || Math.abs(p[1]) > half)) throw Error("market-area-invalid");
  const features = Object.values(source.environment?.features ?? {}),
    markets = features.filter(f => f.kind === "market");
  if (markets.length >= MARKET_LIMIT) throw Error("market-area-space");
  const boundary = { outer, holes: [] as Point[][] };
  if (
    regionsOverlap(
      [boundary],
      markets.map(f => f.boundary),
      1e-5
    )
  )
    throw Error("market-area-existing");
  if (draft.setting === "freeform" && !source.environment?.freeformSource) throw Error("market-area-freeform");
  // The street it opens on: the nearest road to its middle, corners or side midpoints, within 16 m.
  const probes: Point[] = [
    polygonCentroid(outer),
    ...outer,
    ...outer.map((p, i): Point => [(p[0] + outer[(i + 1) % 4][0]) / 2, (p[1] + outer[(i + 1) % 4][1]) / 2])
  ];
  const street = Object.values(source.paths)
    .filter(p => p.role === "road")
    .flatMap(road => {
      const line = samplePath(road).map(s => s.point);
      return probes.map(p => ({ road, hit: nearestOnPolyline(p, line) }));
    })
    .filter(s => s.hit.dist <= STREET_REACH_METERS)
    .sort((a, b) => a.hit.dist - b.hit.dist)[0];
  if (!street) throw Error("market-area-street");
  if (draft.setting === "hall-front") {
    const front = draft.hallId ? vectorHallFront(source, draft.hallId) : undefined;
    if (!front) throw Error("market-area-hall");
    if (front.hall.editPolicy === "fixed") throw Error("market-area-locked");
    const at = front.hall.position,
      delta: Point = [draft.center[0] - at[0], draft.center[1] - at[1]],
      ahead = (p: Point) => (p[0] - at[0]) * front.axis[0] + (p[1] - at[1]) * front.axis[1];
    if (
      delta[0] * front.axis[0] + delta[1] * front.axis[1] <= front.halfDepth ||
      Math.hypot(...delta) > 60 ||
      outer.some(p => ahead(p) < front.halfDepth + 2)
    )
      throw Error("market-area-hall");
  }
  if (regionsOverlap([boundary], vectorOccupiedSites(source, "site"), 1e-5)) throw Error("market-area-occupied");
  let n = 1;
  while (source.environment?.features[`${VECTOR_MARKET_AREA_PREFIX}${n}`]) n++;
  const featureId = `${VECTOR_MARKET_AREA_PREFIX}${n}`;
  let stalls = 0;
  const document = commitVectorBeside(source, copy => {
    // The urban ledger is refreshed once the area stands; until then the copy is a new revision.
    copy.revision++;
    let doc: VectorCityDocument;
    try {
      doc = buildVectorFeature(
        copy,
        {
          kind: "market",
          boundary,
          roadId: street.road.id,
          density: 0,
          heightMeters: 3,
          activity: "market-day",
          culture: "timber",
          moatWidthMeters: 0,
          accessNear: street.hit.point
        },
        featureId
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      throw Error(
        message === "feature-occupied" || message === "feature-road-inside"
          ? "market-area-occupied"
          : message === "feature-dry-site-required" || message === "feature-access-water"
            ? "market-area-water"
            : message === "feature-access-wall"
              ? "market-area-street"
              : message || "market-area-invalid"
      );
    }
    const feature = doc.environment!.features[featureId];
    // Its way in from the street walks over no house.
    if (
      regionsOverlap(
        feature.pathIds.map(id => pathSurface(doc.paths[id])),
        vectorOccupiedSites(doc, "site"),
        1e-5
      )
    )
      throw Error("market-area-access");
    // The mesh editor's stalls replace the generic ones a market feature is drawn with.
    feature.pieces = feature.pieces.filter(p => p.role !== "stall");
    if (!raiseVectorMarketDay(doc, featureId, { port: false, stallPrefix: `market-area:${n}:stall` }))
      throw Error("market-area-space");
    stalls = feature.placementIds.length;
    return doc;
  });
  return { document, featureId, stalls };
}

/** Opens or closes a designated market's day (the mesh editor's `setMarketActivity`): its stalls take the state;
 * fixed stalls keep theirs. Nothing generated around it is rebuilt. */
export function setVectorMarketAreaActivity(
  source: VectorCityDocument,
  id: string,
  activity: "market-day" | "closed"
): VectorCityDocument {
  const feature = source.environment?.features[id];
  if (feature?.kind !== "market") throw Error("feature-missing");
  if (feature.editPolicy === "fixed") throw Error("feature-fixed");
  return commitVectorBeside(source, doc => {
    const f = doc.environment!.features[id];
    f.settings.activity = activity;
    for (const placementId of f.placementIds) {
      const p = doc.placements[placementId];
      if (p.editPolicy !== "fixed")
        p.appearance = { ...p.appearance, quality: p.appearance?.quality ?? "low", activity };
    }
  });
}

/** Removes a designated market area with its stalls and its way in; nothing generated around it is rebuilt. */
export function removeVectorMarketArea(source: VectorCityDocument, id: string): VectorCityDocument {
  if (!isVectorMarketArea(id) || !source.environment?.features[id]) throw Error("feature-missing");
  return commitVectorBeside(source, doc => {
    doc.revision++;
    deleteVectorFeature(doc, id);
  });
}
