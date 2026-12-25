import { planCirculadeLayout } from "@/city-editor/generators/circuladeLayout";
import { bulkGatePoint } from "@/city-editor/generators/commerceGateFacilities";
import { barbicanEra, MAX_BARBICAN_REACH_METERS } from "@/city-editor/generators/defenseClearance";
import { type GenerationTimingObserver, generationTiming } from "@/city-editor/generators/generationTiming";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import {
  bramCoreRadiusMeters,
  planPolygonalCirculadeLayout,
  urbanDiskRadiusMeters
} from "@/city-editor/generators/polygonalCirculadeLayout";
import { economyHorseMills } from "@/city-editor/generators/populationFacilityRequests";
import { mapDocumentAnchors } from "@/city-editor/generators/vector/editing/anchors";
import {
  createVectorGate,
  joinVectorGenerationAnchors,
  proposeSquareBridge,
  rebuildRoadGraph,
  setWallCircuit,
  withInPlaceEdits
} from "@/city-editor/generators/vector/editing/network";
import { curveSource, removeVectorPath } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor, pathIsClosed, pathSegmentIds } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import {
  bridgeGeometry,
  distance,
  gateOpening,
  nearestRoadAnchor,
  unit,
  widthAt
} from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionContains,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { compactRing, offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { pointSegmentDistance, samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater, vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { vectorHarborWater, vectorPortWater } from "@/city-editor/generators/vector/harbor";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { hasFortStrongholdRelief } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import {
  assertVectorDocument,
  validateVectorDocument,
  withDeferredValidation
} from "@/city-editor/generators/vector/validation/document";
import type { ResolvedCastlePlacementMode, ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { WallShape } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type {
  VectorBlock,
  VectorGeneration,
  VectorGenerationSettings,
  VectorPolygon
} from "@/city-editor/types/vector/generation";
import { BASTION_REGION_PREFIX, reserveVectorBastions } from "./bastions";
import { raiseVectorCastle } from "./castle";
import { fortKeepsToItsBank } from "./castleChoice";
import { detachedVectorCastleSite } from "./castleDetachedSite";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import { integratedVectorCastleSite } from "./castleIntegratedSite";
import { applyCastleSiteLandform, castleLandformFootprint } from "./castleLandform";
import {
  castlePlacementFallbackOrder,
  isWallIntegratedPlacement,
  resolveCastlePlacementMode
} from "./castlePlacementMode";
import { vectorCastleProfile } from "./castleProfile";
import { castleSiteToAvoid, reserveVectorCastle } from "./castleSite";
import { connectVectorCivicCentre } from "./civic";
import { raiseVectorPlazaFurniture, vectorCrossTown, vectorPlazaKeepsBasin } from "./civicFurniture";
import { raiseVectorCommerce, vectorCommerceRoles, widenVectorMarketStreet } from "./commerce";
import { ringsClearOf } from "./concentricRings";
import { isFerryRiver, raiseVectorFerries } from "./ferries";
import { raiseVectorForest, vectorForestSettings } from "./forest";
import { spreadApproaches, squareWallCrossings } from "./gateApproaches";
import { generationFingerprint } from "./generationFingerprint";
import { FAIR_FEATURE_ID, raiseVectorFair, vectorGrowthPlan } from "./growthPlan";
import { raiseVectorGuilds } from "./guilds";
import { vectorTownCulture, vectorTownProfile } from "./housingCulture";
import { vectorHousingHeights } from "./housingHeights";
import { raiseVectorInns } from "./inns";
import { unavailableRoadBearings } from "./input";
import { layIrregularTown, resetTownPlan, seedPlannedCivicCentre } from "./irregularTown";
import { raiseVectorOpenLandmarks } from "./landmarks";
import { raiseVectorLandUse } from "./landUse";
import {
  CIVIC_PLAZA_ID,
  HARBOR_MARKET_ID,
  raiseVectorHarborMarket,
  raiseVectorMarketDay,
  raiseVectorPlazaMarket
} from "./market";
import { vectorMiningTown } from "./miningGround";
import { raiseVectorMonasteries } from "./monasteries";
import { raiseVectorPortLand } from "./portLand";
import { raiseVectorQuayWarehouses } from "./quayWarehouses";
import { riverBankWall, riverBankWallScale } from "./riverBankWall";
import { type RouteLink, skeletonRoutes } from "./routes";
import { GENERATED_HARBOR_ID, raiseVectorHarbor } from "./seaHarbor";
import { isCompoundSkeleton, vectorSettlementGroupOf } from "./settlementGroup";
import { raiseVectorShantyLand, wantsShanty } from "./shanty";
import { clipVectorDomainToWall, raiseVectorRibbonLand, vectorFacilityLand, vectorRibbonShortfall } from "./suburbs";
import { raiseTownGuildhall, townGuildhallRole } from "./townGuildhall";
import { raiseTownRoadside } from "./townOutskirts";
import {
  isVectorWallShape,
  VECTOR_WALL_WIDTH_METERS,
  vectorBastionCount,
  vectorUnitWallRing,
  vectorWallSettings
} from "./wallShape";
import { fitWallToGround, vectorWallGround } from "./wallTerrain";
import { raiseVectorWatermills } from "./watermills";

/** Sine of the shallowest angle a road or river may cross a generated wall shape at (20 degrees). */
/** Free stretches of shore, 20 m apart, an unwalled town in uneven blocks tries for its harbour. */
const PORT_STRETCHES = 12;
const WALL_CROSSING_SINE = Math.sin((20 * Math.PI) / 180);
/** Side street width relative to a main street (5 m to 3 m by default). */
const MINOR_STREET_WIDTH_RATIO = 0.6;
/** Where a ring touches itself: a vertex on a non-adjacent edge (a pinch the validator rejects). */
/** How far a port's closed sea wall keeps off the sea: the quayside's land before it (P9g-2). */
const SEA_WALL_QUAYSIDE_METERS = 50;

function contourFaults(ring: Point[]): Point[] {
  if (simpleContour(ring, true)) return [];
  const n = ring.length,
    faults: Point[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (j === i || (j + 1) % n === i) continue;
      if (pointSegmentDistance(ring[i], ring[j], ring[(j + 1) % n]) < 0.05) faults.push(ring[i]);
    }
  return faults.length ? faults : [polygonCentroid(ring)];
}

export const DEFAULT_VECTOR_GENERATION: VectorGenerationSettings = {
  seed: "meshless",
  roadWidthMeters: 5,
  clearanceMeters: 0.5,
  // A town's streets come from its approaches and the lanes round every block (§8.25): no extra main road is laid
  // out to fixed points on a ring.
  branches: 0,
  wall: "none"
};
export { joinVectorGenerationAnchors } from "@/city-editor/generators/vector/editing/network";
export { generationFingerprint };

function walls(doc: VectorCityDocument): VectorPolygon[] {
  return Object.values(doc.paths)
    .filter(p => p.role === "wall")
    .flatMap(p =>
      regionBoolean(
        [pathSurface(p)],
        Object.values(doc.connections.gates)
          .filter(g => g.wallPathId === p.id)
          .map(g => ({ outer: gateOpening(doc, g), holes: [] })),
        "difference"
      )
    );
}
function freeLand(doc: VectorCityDocument): VectorPolygon[] {
  const obstacles = [
    ...featureReservations(doc),
    ...allVectorWater(doc),
    ...walls(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind === "reservation")
      .map(r => ({ outer: r.outer, holes: r.holes })),
    ...vectorOccupiedSites(doc, "reserved")
  ];
  return regionBoolean(doc.site!.domain, obstacles, "difference");
}
function roadEndpoints(path: VectorPath): CurveAnchor[] {
  const ids = pathSegmentIds(path);
  return [
    { pathId: path.id, segmentId: ids[0], t: 0 },
    { pathId: path.id, segmentId: ids.at(-1)!, t: 1 }
  ];
}
/**
 * A wall shape can pass inside the end of an approach road that a site-sized ellipse always enclosed: a square's
 * sides run 0.71 of the way out. Such a road is continued straight toward the centre until just inside the wall,
 * so it reaches the town through a gate as the mesh editor's approach roads do (P4a). A continuation that would
 * cross water or miss the wall is not drawn.
 */
function extendApproachesThroughWall(
  doc: VectorCityDocument,
  wallId: string,
  center: Point,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const wall = doc.paths[wallId],
    ring = samplePath(wall).map(s => s.point),
    water = allVectorWater(doc),
    inset = wall.width.leftMeters + wall.width.rightMeters + settings.clearanceMeters + settings.roadWidthMeters;
  let number = 0;
  for (const road of Object.values(doc.paths).filter(
    p => p.role === "road" && !pathIsClosed(p) && !extended.has(p.id)
  )) {
    const inner = roadEndpoints(road).sort(
        (a, b) => distance(evaluateAnchor(road, a), center) - distance(evaluateAnchor(road, b), center)
      )[0],
      from = evaluateAnchor(road, inner);
    // A road that already reaches the centre (an FMG road) needs no continuation.
    if (distance(from, center) < 1) continue;
    const dir = unit([center[0] - from[0], center[1] - from[1]]),
      inside = pointInPolygon(from, ring),
      // An end inside the wall but within the gate's reach stops in the gate itself; it is carried on too.
      clear = ring.every((p, i) => distanceToSegment(from, p, ring[(i + 1) % ring.length]) >= inset);
    if (inside && clear) continue;
    let hit: Point | undefined = inside ? from : undefined,
      best = Infinity;
    for (let i = 0; i < ring.length && !inside; i++) {
      const t = segmentHit(from, center, ring[i], ring[(i + 1) % ring.length]);
      if (t !== undefined && t < best) {
        best = t;
        hit = [from[0] + (center[0] - from[0]) * t, from[1] + (center[1] - from[1]) * t];
      }
    }
    if (!hit) continue;
    const to: Point = [hit[0] + dir[0] * inset, hit[1] + dir[1] * inset];
    if (distance(from, center) <= distance(to, from)) continue;
    let id = `auto-approach:${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `auto-approach:${number++}`;
    const path: VectorPath = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([from, to], "polyline", false),
      width: { leftMeters: road.width.leftMeters, rightMeters: road.width.rightMeters, stations: [] }
    };
    if (regionsOverlap([pathSurface(path)], water, 1e-5)) continue;
    doc.paths[id] = path;
    joinVectorGenerationAnchors(doc, [inner, { pathId: id, segmentId: pathSegmentIds(path)[0], t: 0 }]);
    extended.add(road.id);
  }
}
/**
 * Whether every road and river crosses `wall` at 20 degrees or more and away from its corners, so each gate
 * opening lies on one straight run (P4a). With `blocked`, gates must also keep apart from one another and off
 * those sites (P4b: an old-town wall cut into laid streets).
 */
function wallCrossingsFit(
  wall: VectorPath,
  crossers: VectorPath[],
  settings: VectorGenerationSettings,
  blocked?: VectorPolygon[],
  /** Let the wall itself cross the blocked sites; only its gates must keep off them. */
  crossSites = false
): boolean {
  const ring = samplePath(wall)
      .map(s => s.point)
      .filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6),
    thickness = wall.width.leftMeters + wall.width.rightMeters,
    corners = (distance(ring[0], ring.at(-1)!) <= 1e-6 ? ring.slice(0, -1) : ring).filter((p, i, all) => {
      const a = all[(i + all.length - 1) % all.length],
        b = all[(i + 1) % all.length],
        u = unit([p[0] - a[0], p[1] - a[1]]),
        v = unit([b[0] - p[0], b[1] - p[1]]);
      return u[0] * v[0] + u[1] * v[1] < Math.cos((15 * Math.PI) / 180);
    }),
    gates: { at: Point; opening: number }[] = [];
  if (blocked && !crossSites && regionsOverlap([pathSurface(wall)], blocked, 1e-5)) return false;
  for (const other of crossers)
    for (const hit of pathIntersections(wall, other)) {
      const a = unit(evaluateAnchor(wall, hit.a, true)),
        b = unit(evaluateAnchor(other, hit.b, true)),
        sine = Math.abs(a[0] * b[1] - a[1] * b[0]);
      if (sine < WALL_CROSSING_SINE) return false;
      const width = widthAt(other, hit.b),
        at = evaluateAnchor(wall, hit.a),
        opening = (width.left + width.right) / sine + 2 * settings.clearanceMeters + 0.1;
      if (corners.some(c => distance(c, at) < opening * 0.75 + thickness)) return false;
      // Two openings in one stretch of wall (a meander grazing it, in and out) would overlap.
      if (gates.some(g => distance(g.at, at) < (g.opening + opening) / 2 + thickness)) return false;
      if (blocked) {
        const reach = opening / 2 + thickness;
        if (blocked.some(r => containsRegion([r], at) || ringDistance(at, r.outer) < reach)) return false;
      }
      gates.push({ at, opening });
    }
  return true;
}
export const TOWN_MOAT_ID = "auto-moat";
/** The mesh editor's town moat (`circuits.ts`: 12 m) and the berm between it and the wall foot. */
const TOWN_MOAT_WIDTH_METERS = 12,
  MOAT_BERM_METERS = 6;
/**
 * A wet moat round the outer wall (P4c-2): a closed water course a berm outside the wall foot, with a straight
 * bridge wherever a road crosses it. The bridges keep to the shared skew policy through document validation; a
 * wall turned so that a road meets the moat obliquely is rejected and the next rotation tried.
 */
function addTownMoat(doc: VectorCityDocument, wallId: string, settings: VectorGenerationSettings): VectorCityDocument {
  const wall = doc.paths[wallId],
    sampled = samplePath(wall)
      .map(s => s.point)
      .filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6),
    ring = compactRing(distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled, 0.05),
    half = TOWN_MOAT_WIDTH_METERS / 2,
    line = offsetRing(ring, Math.max(wall.width.leftMeters, wall.width.rightMeters) + MOAT_BERM_METERS + half);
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
/** Gates wherever a road or river crosses the wall. */
function gateWall(doc: VectorCityDocument, id: string, settings: VectorGenerationSettings): VectorCityDocument {
  // Each gate is an edit of its own; the wall with all its gates is validated once.
  // The working copy is the attempt's own (`skeleton` discards it on failure), so the gates are added in place.
  return withDeferredValidation(() => withInPlaceEdits(() => gateEachCrossing(doc, id, settings)));
}
function gateEachCrossing(doc: VectorCityDocument, id: string, settings: VectorGenerationSettings): VectorCityDocument {
  for (const path of Object.values(doc.paths).filter(p => p.id !== id && (p.role === "road" || p.role === "river")))
    for (const hit of pathIntersections(doc.paths[id], path)) {
      const tangent = unit(evaluateAnchor(doc.paths[id], hit.a, true)),
        axis = unit(evaluateAnchor(path, hit.b, true)),
        width = widthAt(path, hit.b),
        angle = Math.abs(tangent[0] * axis[1] - tangent[1] * axis[0]);
      if (angle < 0.1) throw new Error("gate-access");
      const opening = (width.left + width.right) / angle + 2 * settings.clearanceMeters + 0.1;
      const prior = Object.values(doc.connections.gates).find(
        g =>
          g.wallPathId === id &&
          distance(evaluateAnchor(doc.paths[id], g.anchor), evaluateAnchor(doc.paths[id], hit.a)) < 1e-5
      );
      if (prior) {
        prior.widthMeters = Math.max(prior.widthMeters, opening);
        joinVectorGenerationAnchors(doc, [prior.anchor, hit.b]);
      } else doc = createVectorGate(doc, hit.a, hit.b, opening, path.role === "road" ? "passage" : "water");
    }
  return doc;
}
/**
 * The mesh editor's concentric plans (P4d), laid before the routed streets: a circulade's organic rings, spokes
 * and through street (`planCirculadeLayout`), or Bram's sixteen-sided core (`planPolygonalCirculadeLayout`), around
 * the site centre and sized to the built-up disc as the mesh editor sizes them. Rings and spokes are side streets;
 * the through street is a main street. Each line breaks where it would cross water, a precinct or a wall; the rings
 * and spokes are first carried round the civic centre (`ringsClearOf`).
 */
function layConcentricStreets(doc: VectorCityDocument, settings: VectorGenerationSettings, extended: Set<string>) {
  const hub = doc.site!.center,
    radius = Math.max(...doc.site!.domain.flatMap(d => d.outer.map(p => distance(p, hub)))),
    walled = Object.values(doc.paths).some(p => p.role === "wall"),
    urban = urbanDiskRadiusMeters(radius, walled),
    plan =
      settings.layout === "bram"
        ? planPolygonalCirculadeLayout(hub, settings.seed, bramCoreRadiusMeters(urban), true, 16)
        : planCirculadeLayout(hub, urban, settings.seed, true),
    main = settings.roadWidthMeters / 2,
    side = main * MINOR_STREET_WIDTH_RATIO;
  // The rings wrap the civic centre instead of breaking at it (P9h-3), kept off it as `layRoadRuns` keeps them off.
  const civic = Object.entries(doc.environment?.features ?? {})
      .filter(([id]) => id.startsWith("feature:civic-"))
      .map(([, f]) => f.boundary),
    reach = side + settings.clearanceMeters + 1.5,
    { rings, spokes } = civic.length
      ? ringsClearOf(
          hub,
          plan.ringRoads,
          plan.radialRoads,
          p => containsRegion(civic, p) || civic.some(c => ringDistance(p, c.outer) <= reach)
        )
      : { rings: plan.ringRoads, spokes: plan.radialRoads };
  for (const ring of rings) layRoadRuns(doc, ring, true, "auto-ring", side, settings, extended);
  for (const spoke of spokes) layRoadRuns(doc, spoke, false, "auto-spoke", side, settings, extended);
  layRoadRuns(doc, plan.throughRoad, false, "auto-through", main, settings, extended);
}
/** The line of a razed wall as open road runs, cut back from water by the road's clearance (P4b). The runs are
 * reached by the street routing, so their ends are no route ports. */
function boulevard(
  doc: VectorCityDocument,
  line: VectorPath,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const points = samplePath(line).map(s => s.point);
  layRoadRuns(doc, points, true, "auto-boulevard", settings.roadWidthMeters / 2, settings, extended);
}
/**
 * Lay `points` as generated roads, broken wherever they would enter water, a reserved precinct, a wall or the
 * site edge (kept off by the road's clearance). A closed line that stays clear is one closed road. Runs shorter
 * than 10 m are dropped; the ends of the runs are no route ports, the street routing reaches them.
 */
function layRoadRuns(
  doc: VectorCityDocument,
  points: Point[],
  closed: boolean,
  prefix: string,
  half: number,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const line = closed && distance(points[0], points.at(-1)!) >= 1e-6 ? [...points, points[0]] : points,
    keepOff = [
      ...allVectorWater(doc).map(w => ({ outer: w.outer, holes: w.holes })),
      ...featureReservations(doc),
      ...walls(doc)
    ],
    reach = half + settings.clearanceMeters + 1,
    clear = (p: Point) =>
      containsRegion(doc.site!.domain, p) &&
      doc.site!.domain.every(d => ringDistance(p, d.outer) > reach) &&
      !keepOff.some(w => containsRegion([w], p)) &&
      keepOff.every(w => ringDistance(p, w.outer) > reach && w.holes.every(h => ringDistance(p, h) > reach)),
    dense = densify(line, 2, closed);
  let number = 0;
  const road = (run: Point[], isClosed: boolean) => {
    let id = `${prefix}:${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `${prefix}:${number++}`;
    doc.paths[id] = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(run, "freehand", isClosed, 0.1),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
    extended.add(id);
  };
  if (closed && dense.every(clear)) {
    road(dense, true);
    return;
  }
  let run: Point[] = [];
  const flush = () => {
    if (run.length >= 2) {
      let length = 0;
      for (let i = 1; i < run.length; i++) length += distance(run[i - 1], run[i]);
      if (length > 10) road(run, false);
    }
    run = [];
  };
  // A closed line starts its walk at a blocked point so no run is split across the seam.
  const start = closed ? dense.findIndex(p => !clear(p)) : -1;
  for (let i = 1; i <= dense.length; i++) {
    const p = dense[closed ? (start + i) % dense.length : i - 1];
    if (!clear(p)) flush();
    else if (!run.length || distance(run.at(-1)!, p) > 1e-3) run.push(p);
  }
  flush();
}
function densify(ring: Point[], step: number, closed = true): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i],
      b = ring[i + 1],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 0; k < n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (!out.length || distance(out.at(-1)!, p) > 1e-3) out.push(p);
    }
  }
  if (!closed) {
    if (distance(out.at(-1)!, ring.at(-1)!) > 1e-3) out.push(ring.at(-1)!);
    return out;
  }
  // The closing point repeats the first; the ring is returned open.
  while (out.length > 1 && distance(out[0], out.at(-1)!) <= 1e-3) out.pop();
  return out;
}
const ringDistance = (p: Point, ring: Point[]) =>
  Math.min(...ring.map((a, i) => distanceToSegment(p, a, ring[(i + 1) % ring.length])));
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
/** Parameter along `a`→`b` where it crosses segment `c`→`d`, if it does. */
function segmentHit(a: Point, b: Point, c: Point, d: Point): number | undefined {
  const r: Point = [b[0] - a[0], b[1] - a[1]],
    q: Point = [d[0] - c[0], d[1] - c[1]],
    den = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(den) < 1e-12) return undefined;
  const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den,
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}
export function reachablePaths(doc: VectorCityDocument, center: Point): Set<string> {
  const nodes = Object.values(doc.connections.nodes);
  if (!nodes.length) return new Set();
  const root = [...nodes].sort((a, b) => distance(a.position, center) - distance(b.position, center))[0],
    reached = new Set([root.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of Object.values(doc.connections.edges))
      if (reached.has(edge.fromNodeId) || reached.has(edge.toNodeId)) {
        if (!reached.has(edge.fromNodeId) || !reached.has(edge.toNodeId)) changed = true;
        reached.add(edge.fromNodeId);
        reached.add(edge.toNodeId);
      }
  }
  return new Set(
    Object.values(doc.connections.edges)
      .filter(e => reached.has(e.fromNodeId) && reached.has(e.toNodeId))
      .map(e => e.pathId)
  );
}
export function frontages(region: VectorPolygon, road: VectorPath): VectorBlock["frontage"] {
  const result: VectorBlock["frontage"] = [],
    surface = pathSurface(road);
  for (const ring of [region.outer, ...region.holes])
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        len = Math.hypot(dx, dy);
      if (len < 1e-7) continue;
      for (const boundary of [surface.outer, ...surface.holes])
        for (let j = 0; j < boundary.length; j++) {
          const p = boundary[j],
            q = boundary[(j + 1) % boundary.length];
          if (
            Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len > 1e-5 ||
            Math.abs(dx * (q[1] - a[1]) - dy * (q[0] - a[0])) / len > 1e-5
          )
            continue;
          const t = (r: Point) => ((r[0] - a[0]) * dx + (r[1] - a[1]) * dy) / (len * len),
            lo = Math.max(0, Math.min(t(p), t(q))),
            hi = Math.min(1, Math.max(t(p), t(q)));
          if ((hi - lo) * len > 1e-5)
            result.push({
              pathId: road.id,
              from: [a[0] + dx * lo, a[1] + dy * lo],
              to: [a[0] + dx * hi, a[1] + dy * hi],
              lengthMeters: (hi - lo) * len
            });
        }
    }
  return result;
}
/** Clipping can leave a zero-width spike (A, B, A) where a lane end touches a block edge. The spike encloses
 * no land, so removing it keeps the area while making the ring simple; rings that collapse are dropped. */
function withoutSpikes(ring: Point[]): Point[] {
  const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) <= 1e-9 && Math.abs(a[1] - b[1]) <= 1e-9;
  const result = ring.slice();
  let changed = true;
  while (changed && result.length >= 3) {
    changed = false;
    for (let i = 0; i < result.length && result.length >= 3; i++) {
      const previous = result[(i - 1 + result.length) % result.length],
        next = result[(i + 1) % result.length];
      if (same(result[i], next)) {
        result.splice(i, 1);
        changed = true;
        break;
      }
      if (same(previous, next)) {
        // Drop the spike tip and the duplicate that returns to its base.
        const j = (i + 1) % result.length;
        result.splice(Math.max(i, j), 1);
        result.splice(Math.min(i, j), 1);
        changed = true;
        break;
      }
    }
  }
  return result;
}
function despike(polygons: VectorPolygon[]): VectorPolygon[] {
  return polygons.flatMap(p => {
    const outer = withoutSpikes(p.outer);
    if (outer.length < 3 || regionArea({ outer, holes: [] }) <= 1e-9) return [];
    const holes = p.holes.map(withoutSpikes).filter(h => h.length >= 3 && regionArea({ outer: h, holes: [] }) > 1e-9);
    return [{ outer, holes }];
  });
}
/** The clipping library may return a hole that touches its outer ring at a vertex (a reservation box against a
 * road, say). A saved block needs every hole strictly inside, so such a hole is grown by 1 cm about its centre
 * and cut again: it becomes a notch in the outline. Seeds whose skeleton hit this failed to generate at all. */
function openTouchingHoles(polygons: VectorPolygon[]): VectorPolygon[] {
  // Opening one hole can leave another touching the new outline (a crossing restored a few ulps off a grid line):
  // opened again, a few times at most.
  for (let round = 0; round < 3 && polygons.some(touchingHoles); round++) polygons = openTouchingHolesOnce(polygons);
  return polygons;
}
const touchingHoles = (polygon: VectorPolygon) =>
  polygon.holes.some(h => h.some(p => !pointInPolygon(p, polygon.outer)));
function openTouchingHolesOnce(polygons: VectorPolygon[]): VectorPolygon[] {
  return polygons.flatMap(polygon => {
    const touching = polygon.holes.filter(h => h.some(p => !pointInPolygon(p, polygon.outer)));
    if (!touching.length) return [polygon];
    const grown = touching.map(hole => {
      const c = polygonCentroid(hole);
      return {
        outer: hole.map(p => {
          const d = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1;
          return [p[0] + ((p[0] - c[0]) / d) * 0.01, p[1] + ((p[1] - c[1]) / d) * 0.01] as Point;
        }),
        holes: []
      };
    });
    return regionBoolean(
      [{ outer: polygon.outer, holes: polygon.holes.filter(h => !touching.includes(h)) }],
      grown,
      "difference"
    );
  });
}
/** A road whose side lies exactly on a block edge can leave the clipped land as one ring whose edges overlap
 * (two blocks joined along a shared line), which is not a simple outline. Such a ring is shaved by 1 cm along
 * every edge, which separates the pieces; simple outlines are kept untouched. */
function splitOverlappingOutlines(polygons: VectorPolygon[]): VectorPolygon[] {
  return polygons.flatMap(polygon => {
    if (simpleContour(polygon.outer, true)) return [polygon];
    const ring = polygon.outer,
      shave = ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length],
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          l = Math.hypot(dx, dy) || 1,
          nx = (-dy / l) * 0.01,
          ny = (dx / l) * 0.01,
          ex = (dx / l) * 0.01,
          ey = (dy / l) * 0.01;
        return {
          outer: [
            [a[0] - ex + nx, a[1] - ey + ny],
            [b[0] + ex + nx, b[1] + ey + ny],
            [b[0] + ex - nx, b[1] + ey - ny],
            [a[0] - ex - nx, a[1] - ey - ny]
          ] as Point[],
          holes: []
        };
      });
    return regionBoolean([polygon], shave, "difference");
  });
}
/** Farthest a road's port is moved back along it to clear the edge of the free land. */
const PORT_PULLBACK_METERS = 40;
/**
 * The end `end` of `road`, or where the street search can start from it: a street keeps `clearance` from the edge of
 * the free land, so an end closer to it (an approach run down to the bank beside a bridge) is moved back along the
 * road to its first sample that keeps it, within PORT_PULLBACK_METERS; the stub beyond stays the road's own.
 */
/** The roads joined end to end (an end within a metre of the other road) to `reached`, these included. */
function joinedRoads(reached: VectorPath[], roads: VectorPath[]): Set<string> {
  const joined = new Set(reached.map(r => r.id)),
    lines = new Map(roads.map(r => [r.id, samplePath(r).map(s => s.point)]));
  const meets = (p: Point, line: Point[]) => line.slice(1).some((b, i) => pointSegmentDistance(p, line[i], b) <= 1);
  for (let grown = true; grown; ) {
    grown = false;
    for (const road of roads) {
      if (joined.has(road.id)) continue;
      const line = lines.get(road.id)!,
        ends = [line[0], line.at(-1)!];
      if (
        [...joined].some(
          id =>
            ends.some(p => meets(p, lines.get(id)!)) ||
            lines
              .get(id)!
              .filter((_, k, l) => k === 0 || k === l.length - 1)
              .some(p => meets(p, line))
        )
      ) {
        joined.add(road.id);
        grown = true;
      }
    }
  }
  return joined;
}
function portClearOfEdges(road: VectorPath, end: CurveAnchor, free: VectorPolygon[], clearance: number): CurveAnchor {
  const edgeGap = (p: Point) => {
    let gap = Infinity;
    for (const polygon of free)
      for (const ring of [polygon.outer, ...polygon.holes])
        for (let i = 0; i < ring.length; i++)
          gap = Math.min(gap, pointSegmentDistance(p, ring[i], ring[(i + 1) % ring.length]));
    return gap;
  };
  const at = evaluateAnchor(road, end);
  if (edgeGap(at) >= clearance) return end;
  const samples = samplePath(road),
    fromStart = distance(samples[0].point, at) <= distance(samples.at(-1)!.point, at),
    along = fromStart ? samples : [...samples].reverse();
  // Every metre along the road's samples (a straight approach has only its two ends).
  for (let k = 1, walked = 0; k < along.length && walked <= PORT_PULLBACK_METERS; k++) {
    const a = along[k - 1].point,
      b = along[k].point,
      l = distance(a, b);
    for (let d = 1; d <= l && walked + d <= PORT_PULLBACK_METERS; d++) {
      const q: Point = [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l];
      if (!containsRegion(free, q) || edgeGap(q) < clearance) continue;
      const anchor = nearestRoadAnchor(road, q, samples),
        p = evaluateAnchor(road, anchor);
      if (containsRegion(free, p) && edgeGap(p) >= clearance) return anchor;
    }
    walked += l;
  }
  return end;
}
export function deriveVectorBlocks(doc: VectorCityDocument, extra: VectorPolygon[] = []): VectorBlock[] {
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    land = splitOverlappingOutlines(
      openTouchingHoles(despike(regionBoolean(freeLand(doc), [...roads.map(pathSurface), ...extra], "difference")))
      // A thread the clip leaves where three street ends meet folds onto itself and encloses nothing.
    ).filter(p => regionArea(p) >= 1e-3 || simpleContour(p.outer, true)),
    reachable = reachablePaths(doc, doc.site!.center);
  return land.map((polygon, i) => {
    const frontage = roads.flatMap(p => frontages(polygon, p));
    return {
      id: `block:${i}`,
      outer: polygon.outer,
      holes: polygon.holes,
      areaMeters2: regionArea(polygon),
      frontage,
      reachable: frontage.some(f => reachable.has(f.pathId))
    };
  });
}
export interface VectorGenerationResult {
  document: VectorCityDocument;
  stages: { id: "inputs" | "skeleton" | "regions"; document: VectorCityDocument }[];
}
export interface VectorSkeletonOptions {
  /** An urban pass follows at once (a whole city): work it redoes or drops is skipped. */
  urbanFollows?: boolean;
}
interface SkeletonPass extends VectorSkeletonOptions {
  /** Castle sites that cut an approach off from the centre in an earlier pass: the next pass sites elsewhere. */
  castleAvoid?: VectorPolygon[];
  /** Every site tried cut the town apart: this pass raises no castle. */
  castleUnplaced?: boolean;
}
/** A castle precinct reserved before the streets that leaves an approach without a way to the centre. */
class CastleBlockedError extends Error {
  constructor(readonly site: VectorPolygon) {
    super("fixed-port-unreachable");
  }
}
/** Castle sites tried before the town is laid out without its castle (castle overhaul §4.5). */
const CASTLE_SITE_ATTEMPTS = 6;
/** Adopted geometry is computed here, never while rendering or loading a document. */
export function generateVectorSkeleton(
  input: VectorCityDocument,
  settings: VectorGenerationSettings = DEFAULT_VECTOR_GENERATION,
  timings?: GenerationTimingObserver,
  routingTimings?: GenerationTimingObserver,
  options: VectorSkeletonOptions = {}
): VectorGenerationResult {
  // A castle never costs the town its generation (castle overhaul §4.5): a site that blocks the streets is avoided
  // in the next pass, and after the last one the town is laid out without the castle.
  const castleAvoid: VectorPolygon[] = [];
  for (let attempt = 1; ; attempt++)
    try {
      return skeletonWithFallbacks(input, settings, timings, routingTimings, {
        ...options,
        castleAvoid,
        castleUnplaced: !!settings.castle && attempt > CASTLE_SITE_ATTEMPTS
      });
    } catch (error) {
      if (!(error instanceof CastleBlockedError)) throw error;
      castleAvoid.push(error.site);
    }
}
function skeletonWithFallbacks(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  timings: GenerationTimingObserver | undefined,
  routingTimings: GenerationTimingObserver | undefined,
  options: SkeletonPass
): VectorGenerationResult {
  try {
    return skeleton(input, settings, timings, routingTimings, options);
  } catch (error) {
    // A wall holding a share of the town (P9h-3) can leave outskirts land that no gate reaches (a river between the
    // wall and an approach), or find no line round the civic centre: the wall then holds the whole town, and says so.
    if (settings.wallShare && !(error instanceof CastleBlockedError)) {
      const { wallShare: _, ...whole } = settings,
        result = skeletonWithFallbacks(input, whole, undefined, undefined, options);
      for (const doc of [result.document, ...result.stages.map(s => s.document)])
        doc.generation?.diagnostics.push({
          code: "wall-share-unavailable",
          entityId: "auto-wall",
          severity: "warning"
        });
      return result;
    }
    // An old town walled before its streets can leave land between the walls that no approach reaches (a river
    // cutting the ring). The mesh editor then falls back too; here the old-town wall is cut into the laid streets.
    if (settings.innerWall?.order !== "inner-first" || String(error) !== "Error: fixed-port-unreachable") throw error;
    const result = skeleton(
      input,
      { ...settings, innerWall: { ...settings.innerWall, order: "outer-first" } },
      undefined,
      undefined,
      options
    );
    for (const doc of [result.document, ...result.stages.map(s => s.document)])
      doc.generation?.diagnostics.push({
        code: "inner-first-fallback",
        entityId: "auto-inner-wall",
        severity: "warning"
      });
    return result;
  }
}
function skeleton(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  timings?: GenerationTimingObserver,
  routingTimings?: GenerationTimingObserver,
  options: SkeletonPass = {}
): VectorGenerationResult {
  const timed = generationTiming(timings);
  assertVectorDocument(input);
  if (input.urban) throw new Error("urban-generated");
  if (!input.site) throw new Error("site-required");
  if (
    !(
      Number.isFinite(settings.roadWidthMeters) &&
      settings.roadWidthMeters > 0 &&
      settings.roadWidthMeters <= 50 &&
      Number.isFinite(settings.clearanceMeters) &&
      settings.clearanceMeters >= 0 &&
      settings.clearanceMeters <= 30 &&
      Number.isInteger(settings.branches) &&
      settings.branches >= 0 &&
      settings.branches <= 24 &&
      settings.seed.length <= 256 &&
      vectorWallSettings(settings)
    )
  )
    throw new Error("invalid-generation-settings");
  let doc = structuredClone(input);
  // The cargo gate works and quay warehouses (P9f-2, P9g-2), the watermills (P9g-4), the fairground and the harbour
  // market with their stalls (P9e-2, P9f-3) are generated only, never input: a regeneration or a replayed recipe
  // lays them again.
  if (doc.environment?.commerce) delete doc.environment.commerce;
  if (doc.environment?.watermills) delete doc.environment.watermills;
  for (const id of [FAIR_FEATURE_ID, HARBOR_MARKET_ID]) {
    const feature = doc.environment?.features[id];
    if (!feature) continue;
    for (const placement of feature.placementIds) delete doc.placements[placement];
    delete doc.environment!.features[id];
  }
  const old = doc.generation;
  if (old) {
    const ids = new Set(Object.keys(old.pathRevisions));
    if (
      Object.entries(old.pathRevisions).some(
        ([id, revision]) =>
          doc.paths[id]?.revision !== revision ||
          doc.paths[id].origin !== "automatic" ||
          doc.paths[id].editPolicy !== "editable"
      ) ||
      old.connectionFingerprint !== generationFingerprint(doc, ids)
    )
      throw new Error("edited-generation");
    delete doc.generation;
    resetTownPlan(doc);
    // A generated castle goes with the paths it owns.
    if (doc.environment?.features[CASTLE_FEATURE_ID]) {
      for (const placement of doc.environment.features[CASTLE_FEATURE_ID].placementIds)
        delete doc.placements[placement];
      delete doc.environment.features[CASTLE_FEATURE_ID];
    }
    for (const id of Object.keys(doc.regions)) if (id.startsWith(BASTION_REGION_PREFIX)) delete doc.regions[id];
    // So does a generated harbour (P5b).
    if (doc.environment?.harbor?.id === GENERATED_HARBOR_ID) delete doc.environment.harbor;
    if (doc.environment?.ferries) delete doc.environment.ferries;
    if (doc.environment?.monasteries) delete doc.environment.monasteries;
    if (doc.environment?.guilds) delete doc.environment.guilds;
    if (doc.environment?.inns) delete doc.environment.inns;
    if (doc.environment?.landmarks) delete doc.environment.landmarks;

    if (doc.environment?.forest) delete doc.environment.forest;
    if (doc.environment?.landUse) delete doc.environment.landUse;
    // The plaza's market day is laid again on the new streets.
    for (const id of Object.keys(doc.placements)) if (id.startsWith("civic:market-stall:")) delete doc.placements[id];
    const plaza = doc.environment?.features[CIVIC_PLAZA_ID];
    if (plaza) {
      plaza.pieces = plaza.pieces.filter(p => !p.id.includes(":aisle:"));
      plaza.placementIds = plaza.placementIds.filter(id => !id.startsWith("civic:market-stall:"));
      plaza.settings.activity = "closed";
    }
    for (const id of [...ids].sort(
      (a, b) => Number(doc.paths[a].role === "wall") - Number(doc.paths[b].role === "wall")
    ))
      doc = removeVectorPath(doc, id);
  }
  delete doc.generation;
  // An unwalled town laid out in uneven blocks (docs/plan/ce-meshless-unwalled-irregular-town.md): its roads are routed
  // on the round site before anything stands in their way. A wall picked after all takes the round town.
  const patches =
    !!doc.context.townPlan &&
    settings.wall === "none" &&
    !isCompoundSkeleton(settings) &&
    !Object.values(doc.paths).some(p => p.role === "wall");
  if (!patches) seedPlannedCivicCentre(doc);
  const stages: VectorGenerationResult["stages"] = [{ id: "inputs", document: structuredClone(doc) }],
    before = new Set(Object.keys(doc.paths)),
    center = doc.site!.center;
  const diagnostics: VectorGeneration["diagnostics"] = [];
  // A stronghold asked higher than its ways up can climb stands at the cap, and says so
  // (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §5.2).
  const stronghold = doc.context.fortStronghold;
  if (stronghold?.askedRiseMeters !== undefined)
    diagnostics.push({
      code: "fort-relief-capped",
      entityId: "fort-stronghold",
      severity: "warning",
      reason: `${stronghold.reliefClass}/${Math.round(stronghold.askedRiseMeters)}/${Math.round(stronghold.castleRiseMeters)}`
    });
  /** A skeleton for the compound engine (docs/plan/ce-meshless-burg-group-generation.md §4.0): the castle, roads and
   * waters of a fort without the town's dressing. */
  const compound = isCompoundSkeleton(settings);
  timed("source-validation-and-clone");
  /** Fixed roads continued through a wall shape by a generated approach; their own ends are no route ports. */
  const extended = new Set<string>();
  /** A bastioned wall's bastions, as many as its size needs (`vectorBastionCount`). */
  let wallSides = settings.wallSides;
  /** A wall holding a share of the town (P9h-3): the line it would take round the whole town. */
  let wallTown: Point[] | undefined;
  let deferredInner:
    | { make: (scale: number, turn?: number) => VectorPath; parent: string; scale: number; turns: boolean }
    | undefined;
  const hasWall = settings.wall !== "none" || Object.values(doc.paths).some(p => p.role === "wall");
  const hasNaturalDetachedHill =
    !!settings.castle &&
    !!doc.environment?.relief &&
    !options.castleUnplaced &&
    !!detachedVectorCastleSite(doc, settings, options.castleAvoid);
  const preferredCastlePlacement = settings.castle
    ? resolveCastlePlacementMode(doc, settings, {
        hasWall,
        hasNaturalDetachedHill,
        bastionCitadel: vectorCastleProfile(doc, settings, true).profile.style === "bastion-citadel"
      })
    : undefined;
  const castlePlacementOrder = preferredCastlePlacement
    ? castlePlacementFallbackOrder(preferredCastlePlacement, hasWall)
    : [];
  let resolvedCastlePlacement: ResolvedCastlePlacementMode | undefined;
  let castleExistingHill = false;
  let castleApproachKeepOut: VectorPolygon | undefined;
  if (settings.wall !== "none" && !Object.values(doc.paths).some(p => p.role === "wall")) {
    const ring = doc.site!.domain[0].outer,
      minX = Math.min(...ring.map(p => p[0])),
      maxX = Math.max(...ring.map(p => p[0])),
      minY = Math.min(...ring.map(p => p[1])),
      maxY = Math.max(...ring.map(p => p[1]));
    const id = "auto-wall",
      center: Point = [(minX + maxX) / 2, (minY + maxY) / 2],
      // A single wall holding a share of the town (P9h-3) stands inside the site: the land beyond it, the town's
      // residential outskirts, keeps its blocks (`clipVectorDomainToWall`).
      wallScale = Math.sqrt(settings.wallShare ?? 1),
      half = ((maxX - minX) / 2) * wallScale,
      halfY = ((maxY - minY) / 2) * wallScale,
      shape = settings.wall,
      sides =
        shape === "bastioned"
          ? vectorBastionCount(settings.seed, Math.max(half, halfY), settings.wallSides)
          : wallSides,
      // The sea side of a walled harbour town (P5b-2, the mesh editor's Wall coast): `open` leaves the waterfront
      // unwalled, `opening` keeps the sea wall with one harbour gap; either leaves an open wall line ending at the
      // shore, which has no circuit, so no old-town wall or town moat rides on it.
      seaWater = doc.site!.water.some(w => !w.riverPathId),
      openCoast = seaWater && (settings.wallCoast === "open" || settings.wallCoast === "opening"),
      inner = openCoast ? undefined : settings.innerWall,
      innerId = "auto-inner-wall",
      // The old town takes `share` of the walled area; outlines scale about the centre.
      innerScale = Math.sqrt(inner?.share ?? 1);
    wallSides = sides;
    const attempts: { rotation: number; scale: number }[] = [];
    /** Outlines drawn further in or out, tried only after every other outline failed without a moat too: found only
     * then, as testing them is as costly as testing every turn. */
    let resized: () => { rotation: number; scale: number }[] = () => [];
    // A wall holding a share of the town (P9h-3) takes in the civic centre, as the old-town wall does: it grows from
    // the share's size until it clears the plaza, church and churchyard, at most to the whole town's.
    const wallShareScales =
        wallScale < 1
          ? Array.from({ length: 40 }, (_, i) => 1 + i * 0.04).filter(k => k * wallScale <= 1.0001)
          : undefined,
      civicSites = Object.entries(doc.environment?.features ?? {})
        .filter(([fid]) => fid.startsWith("feature:civic-"))
        .map(([, f]) => f.boundary),
      holdsCivic = (path: VectorPath) => {
        if (!wallShareScales || !civicSites.length) return true;
        const line = samplePath(path).map(q => q.point),
          clear = Math.max(path.width.leftMeters, path.width.rightMeters) + 4;
        return civicSites.every(c => c.outer.every(q => pointInPolygon(q, line) && ringDistance(q, line) > clear));
      };
    // Approaches that would gate the wall close together join outside it, so the gates spread round the wall (U1).
    {
      const reach = Math.max(half, halfY);
      for (const m of spreadApproaches(doc, center, reach, reach + Math.max(30, reach * 0.3))) extended.add(m.roadId);
    }
    const wallPath = (source: VectorPath["source"], pathId = id): VectorPath => ({
      id: pathId,
      revision: 0,
      role: "wall",
      origin: "automatic",
      editPolicy: "editable",
      source,
      width: settings.wallMaterial
        ? {
            leftMeters: VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2,
            rightMeters: VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2,
            stations: []
          }
        : { leftMeters: 1, rightMeters: 1, stations: [] }
    });
    // Standing water (sea, lake) the wall must keep off: as the mesh editor's `placeRing`, the outline is pulled in
    // ray by ray to stay clear of it, and straight sides survive where the water does not reach them (P5a).
    // A port's closed sea wall stands back a quayside's depth, the harbour on the shore before it (P9g-2), as the
    // mesh editor's harbour wards lie outside the wall on the shore cells.
    const seaRings = doc.site!.water.filter(w => !w.riverPathId).flatMap(w => w.polygons),
      seaClearance = settings.port && seaWater && !openCoast && vectorPortWater(doc)() ? SEA_WALL_QUAYSIDE_METERS : 6;
    // The sea's edges near the town, for the distance tests every outline makes (a coast ring can run for tens of
    // kilometres): a point inside `seaReach` of the centre is nearer an edge kept than `SEA_NEAR_MARGIN` to any other.
    const seaReach = Math.max(half, halfY) * 2,
      SEA_NEAR_MARGIN = seaClearance + 2,
      nearSea = seaRings
        .flatMap(w => [w.outer, ...w.holes])
        .flatMap(r => r.map((a, i): [Point, Point] => [a, r[(i + 1) % r.length]]))
        .filter(([a, b]) =>
          [0, 1].every(
            k =>
              Math.max(a[k], b[k]) >= center[k] - seaReach - SEA_NEAR_MARGIN &&
              Math.min(a[k], b[k]) <= center[k] + seaReach + SEA_NEAR_MARGIN
          )
        ),
      // The same crossing test as `containsRegion`, visiting only the edges at the point's height.
      inSea = seaRings.map(regionContains),
      /** Whether `p` lies within `gap` (at most `SEA_NEAR_MARGIN`) of the sea's edge. */
      nearSeaEdge = (p: Point, gap: number) =>
        Math.abs(p[0] - center[0]) <= seaReach && Math.abs(p[1] - center[1]) <= seaReach
          ? nearSea.some(([a, b]) => distanceToSegment(p, a, b) < gap)
          : seaRings.some(w => [w.outer, ...w.holes].some(r => ringDistance(p, r) < gap));
    const clearOfSea = (ring: Point[]): Point[] => {
      if (!seaRings.length) return ring;
      const wet = (p: Point) => inSea.some(contains => contains(p)) || nearSeaEdge(p, seaClearance);
      const dense = densify([...ring, ring[0]], 4);
      if (!dense.some(wet)) return ring;
      const pulled = dense.map(p => {
        if (!wet(p)) return p;
        let lo = 0,
          hi = 1;
        for (let i = 0; i < 20; i++) {
          const mid = (lo + hi) / 2,
            q: Point = [center[0] + (p[0] - center[0]) * mid, center[1] + (p[1] - center[1]) * mid];
          if (wet(q)) hi = mid;
          else lo = mid;
        }
        return [center[0] + (p[0] - center[0]) * lo, center[1] + (p[1] - center[1]) * lo] as Point;
      });
      // Eased by the wall's own thickness, so the pulled line has no kinks narrower than the wall.
      const simple = simplifyFreehand([...pulled, pulled[0]], 4.5).slice(0, -1);
      return simple.filter((p, i) => i === 0 || distance(p, simple[i - 1]) > 0.05);
    };
    // On natural relief the outline keeps off steep slopes at a slant and to the top of a steep fall (§6.5); a
    // bastioned trace is a geometric figure and keeps its form.
    const wallGround =
        shape === "bastioned" ? undefined : vectorWallGround(doc, center, Math.max(half, halfY) * 1.1 + 40),
      siteDomain = doc.site!.domain,
      // The same answers as `containsRegion(siteDomain, p)`, indexed: every turn's fitting asks it at each place it
      // tries (docs/analytics/ce-meshless-fmg-20261205.md D).
      onSite = (() => {
        const probes = siteDomain.map(regionContains);
        return (p: Point) => probes.some(contains => contains(p));
      })();
    // Each turn's line is asked for again by the attempts: it is fitted once.
    const fitted = new Map<string, Point[]>();
    const ringAt = (rotation: number, scale = 1): Point[] => {
      const key = `${rotation}:${scale}`;
      let line = fitted.get(key);
      if (!line) {
        const ring = vectorUnitWallRing(settings.seed, shape as WallShape, sides, rotation).map(
          ([x, y]) => [center[0] + x * half * scale, center[1] + y * halfY * scale] as Point
        );
        line = clearOfSea(wallGround ? fitWallToGround(ring, center, wallGround, onSite) : ring);
        fitted.set(key, line);
      }
      return line.map(p => [p[0], p[1]] as Point);
    };
    /** The pulled ring opened where it runs along the sea, its ends carried out to the shore. */
    const opened = (ring: Point[]): Point[] | undefined => {
      const dense = densify([...ring, ring[0]], 4).slice(0, -1),
        n = dense.length,
        seaside = dense.map(p => nearSeaEdge(p, seaClearance + 1.5));
      if (!seaside.some(Boolean) || seaside.every(Boolean)) return undefined;
      // The longest run of the line along the sea, walked from a dry point so no run is split across the seam.
      const startAt = seaside.findIndex(w => !w);
      let best: [number, number] = [0, 0];
      for (let k = 0, run = -1; k <= n; k++) {
        const i = (startAt + k) % n;
        if (k < n && seaside[i]) {
          if (run < 0) run = k;
        } else if (run >= 0) {
          if (k - run > best[1] - best[0]) best = [run, k];
          run = -1;
        }
      }
      let [from, to] = best;
      if (settings.wallCoast === "opening") {
        // One harbour gap of up to 120 m, centred on the sea-side point nearest the town centre.
        const mid = Array.from({ length: to - from }, (_, k) => from + k).sort(
            (a, b) => distance(dense[(startAt + a) % n], center) - distance(dense[(startAt + b) % n], center)
          )[0],
          half = 15;
        from = Math.max(from, mid - half);
        to = Math.min(to, mid + half);
      }
      if (to - from < 3) return undefined;
      // The kept line is eased by the wall's thickness again: the 4 m samples are finer than the wall is wide.
      const kept = simplifyFreehand(
        Array.from({ length: n - (to - from) + 2 }, (_, k) => dense[(startAt + to - 1 + k) % n]),
        4.5
      );
      // Each end is carried straight to the nearest shore, stopping its half width and a little short of the water.
      const halfWall = settings.wallMaterial ? VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2 : 1;
      const reachShore = (end: Point): Point => {
        let best: Point = end,
          bestD = Infinity;
        for (const r of seaRings.flatMap(w => [w.outer, ...w.holes]))
          for (let k = 0; k < r.length; k++) {
            const a = r[k],
              b = r[(k + 1) % r.length],
              dx = b[0] - a[0],
              dy = b[1] - a[1],
              t = Math.max(0, Math.min(1, ((end[0] - a[0]) * dx + (end[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))),
              q: Point = [a[0] + dx * t, a[1] + dy * t],
              d = distance(end, q);
            if (d < bestD) {
              bestD = d;
              best = q;
            }
          }
        const stop = halfWall + 0.5;
        if (bestD <= stop) return end;
        return [
          end[0] + ((best[0] - end[0]) * (bestD - stop)) / bestD,
          end[1] + ((best[1] - end[1]) * (bestD - stop)) / bestD
        ];
      };
      // An end that would turn back on the line (a fold no wall's width can take) is carried from an earlier point.
      const turn = (a: Point, b: Point, c: Point) => {
        const u: Point = [b[0] - a[0], b[1] - a[1]],
          v: Point = [c[0] - b[0], c[1] - b[1]];
        return Math.acos(
          Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)))
        );
      };
      // A stub shorter than the wall is wide cannot take its width: the end then runs to the shore itself.
      // A run to the shore must not cross the water on its way.
      const dry = (a: Point, b: Point) => {
        const d = distance(a, b) || 1,
          n: Point = [(-(b[1] - a[1]) / d) * halfWall, ((b[0] - a[0]) / d) * halfWall],
          strip = {
            outer: [
              [a[0] + n[0], a[1] + n[1]],
              [b[0] + n[0], b[1] + n[1]],
              [b[0] - n[0], b[1] - n[1]],
              [a[0] - n[0], a[1] - n[1]]
            ] as Point[],
            holes: []
          };
        return regionBoolean([strip], seaRings, "intersection").reduce((sum, r) => sum + regionArea(r), 0) < 0.2;
      };
      const carry = (line: Point[]) => {
        for (let tries = 0; tries < 8 && line.length > 3; tries++) {
          const shore = reachShore(line[0]),
            stub = distance(shore, line[0]);
          if (stub < 0.5) return;
          if (stub >= 4 * halfWall && turn(shore, line[0], line[1]) < (2 * Math.PI) / 3 && dry(shore, line[0])) {
            line.unshift(shore);
            return;
          }
          if (stub < 4 * halfWall && turn(shore, line[1], line[2]) < (2 * Math.PI) / 3 && dry(shore, line[1])) {
            line[0] = shore;
            return;
          }
          line.shift();
        }
        line.unshift(reachShore(line[0]));
      };
      carry(kept);
      kept.reverse();
      carry(kept);
      kept.reverse();
      return kept.filter((p, i) => i === 0 || distance(p, kept[i - 1]) > 0.05);
    };
    // A wall on one bank of a river runs straight down to the bank and leaves the waterfront open (the user's decision
    // 2026-12-05), drawn in so it holds the land its closed outline would. Not for a bastioned trace, an old-town wall
    // or a town moat, which keep their circuit, nor a share of the town.
    const riverWater =
        isVectorWallShape(shape) &&
        shape !== "bastioned" &&
        !openCoast &&
        !inner &&
        !settings.townMoat &&
        wallScale === 1
          ? (() => {
              const represented = new Set(doc.site!.water.flatMap(w => (w.riverPathId ? [w.riverPathId] : [])));
              return [
                ...doc.site!.water.filter(w => w.riverPathId).flatMap(w => w.polygons),
                ...Object.values(doc.paths)
                  .filter(p => p.role === "river" && p.id !== TOWN_MOAT_ID && !represented.has(p.id))
                  .map(pathSurface)
              ];
            })()
          : [],
      halfWallWidth = settings.wallMaterial ? VECTOR_WALL_WIDTH_METERS[settings.wallMaterial] / 2 : 1,
      riverScales = new Map<number, number | undefined>();
    /** The scale a wall opened on the river is drawn in by, or undefined when it is not opened. */
    const riverScale = (scale: number) => {
      if (!riverWater.length) return undefined;
      if (!riverScales.has(scale))
        riverScales.set(
          scale,
          riverBankWallScale(k => ringAt(0, scale * k), center, siteDomain, riverWater, halfWallWidth)
        );
      return riverScales.get(scale);
    };
    /** The outline the outer wall follows: on a river bank, drawn in (`riverScale`). */
    const outerRing = (rotation: number, scale = 1) => ringAt(rotation, scale * (riverScale(scale) ?? 1));
    /** The wall's line on that outline: opened on the sea side, or on the river bank. */
    const openLine = (ring: Point[], scale: number) =>
      openCoast
        ? opened(ring)
        : riverScale(scale) !== undefined
          ? riverBankWall(ring, center, riverWater, halfWallWidth)
          : undefined;
    /** The outer wall's line: the ring, or opened on the sea side or the river bank. */
    const outerSource = (rotation: number, scale = 1) => {
      const ring = outerRing(rotation, scale),
        open = openLine(ring, scale);
      return open ? curveSource(open, "polyline", false) : curveSource(ring, "polyline", true);
    };
    const preset = (pathId: string, scale: number) => {
      const raw = wallPath(
        {
          kind: "preset",
          preset: shape as "rectangle" | "ellipse",
          center,
          widthMeters: half * 2 * scale,
          heightMeters: halfY * 2 * scale,
          bearingDegrees: 90
        },
        pathId
      );
      if (!seaRings.length) return raw;
      const ring = samplePath(raw).map(s => s.point);
      if (ring.length > 1 && distance(ring[0], ring.at(-1)!) < 1e-6) ring.pop();
      const cleared = clearOfSea(ring);
      if (cleared === ring) return raw;
      const open = openCoast && pathId === id ? opened(cleared) : undefined;
      return wallPath(open ? curveSource(open, "polyline", false) : curveSource(cleared, "polyline", true), pathId);
    };
    if (isVectorWallShape(shape)) {
      // A shape is turned (48 steps) until every road and river crosses it at a gate-worthy angle (P4a); the mesh editor
      // squares the wall at rivers instead, which an outline drawn on the site has no cells to do.
      const fixed = Object.values(doc.paths).filter(p => p.role === "road" || p.role === "river"),
        // An approach continued through the wall runs from the road's inner end toward the centre.
        approaches = fixed
          .filter(p => p.role === "road" && !pathIsClosed(p) && !extended.has(p.id))
          .flatMap((road, i): VectorPath[] => {
            const end = roadEndpoints(road)
              .map(a => evaluateAnchor(road, a))
              .sort((a, b) => distance(a, center) - distance(b, center))[0];
            return distance(end, center) > 1
              ? [{ ...road, id: `approach-probe:${i}`, source: curveSource([end, center], "polyline", false) }]
              : [];
          }),
        crossers = [...fixed, ...approaches],
        // The site's own bridges (a synthesized river, an FMG crossing) stand clear of the wall.
        siteDecks = Object.values(doc.connections.bridges).map(b => ({
          outer: bridgeGeometry(doc, b, vectorWaterSurfaces(doc)).deck,
          holes: []
        })),
        steepEnough = (path: VectorPath) => {
          try {
            return wallCrossingsFit(path, crossers, settings) && !regionsOverlap([pathSurface(path)], siteDecks, 1e-5);
          } catch {
            // An outline the polygon operations cannot take is no candidate.
            return false;
          }
        };
      // A wall that cannot clear the site's own bridges at any turn is drawn a little inside the site edge.
      const turns = (wallShareScales ?? [1, 0.94, 0.88]).flatMap(scale =>
          Array.from({ length: 48 }, (_, k) => ({ rotation: (k * Math.PI) / 24, scale }))
        ),
        fits = turns.filter(
          ({ rotation, scale }) =>
            steepEnough(wallPath(outerSource(rotation, scale))) &&
            (!inner ||
              steepEnough(wallPath(curveSource(ringAt(rotation, innerScale * scale), "polyline", true), innerId)))
        );
      // The checks above are geometric; a rotation whose gates still fail validation gives way to the next one.
      // A river that grazes the outline (in and out within one stretch of wall) does so at every turn of a round
      // outline; drawn a little smaller, the wall stands clear of the bend.
      attempts.push(
        ...fits,
        ...turns.filter(t => t.scale === 1 && !fits.includes(t)),
        ...turns.filter(t => t.scale !== 1 && !fits.includes(t))
      );
      // Last, drawn further in or out: a fixed FMG bridge lying across the wall's band at every size above is left
      // outside the town, or taken inside it. Only outlines clear of every road, river and deck are tried; a moat
      // is dropped before the wall is resized.
      if (!wallShareScales) {
        let found: { rotation: number; scale: number }[] | undefined;
        resized = () =>
          (found ??= [0.8, 0.72, 1.2, 1.45, 1.6].flatMap(scale =>
            Array.from({ length: 48 }, (_, k) => ({ rotation: (k * Math.PI) / 24, scale })).filter(({ rotation }) =>
              steepEnough(wallPath(outerSource(rotation, scale)))
            )
          ));
      }
    }
    // A preset outline cannot turn; eased in or out a little it meets a river or road that grazes it (a meandering
    // river can run along it) at a steeper angle (docs/plan/ce-outskirts-workshop-sizes.md §8.23).
    else attempts.push(...(wallShareScales ?? [1, 0.96, 1.04, 0.92, 1.08]).map(scale => ({ rotation: 0, scale })));
    const start = doc;
    let failure: unknown;
    // A town moat that no rotation can bridge squarely gives way to the wall alone, as the mesh editor's
    // fallback drops a moat it cannot fit.
    if (openCoast && settings.innerWall)
      diagnostics.push({ code: "inner-wall-unplaced", entityId: innerId, severity: "warning" });
    if (openCoast && settings.townMoat)
      diagnostics.push({ code: "town-moat-unplaced", entityId: TOWN_MOAT_ID, severity: "warning" });
    for (const withMoat of settings.townMoat && !openCoast ? [true, false] : [false]) {
      failure = undefined;
      if (!withMoat && settings.townMoat && !openCoast)
        diagnostics.push({ code: "town-moat-unplaced", entityId: TOWN_MOAT_ID, severity: "warning" });
      // A bastioned town's roads enter through its curtains where any turn allows it; otherwise through a bastion,
      // whose ground then stays open (`reserveVectorBastions`).
      function* outlines() {
        yield* attempts;
        if (!withMoat) yield* resized();
      }
      function* tries() {
        for (const curtainGates of shape === "bastioned" ? [true, false] : [false])
          for (const a of outlines()) yield { ...a, curtainGates };
      }
      for (const { rotation, scale: outerScale, curtainGates } of tries()) {
        try {
          const tried = new Set(extended);
          let next = structuredClone(start);
          if (isVectorWallShape(shape)) {
            next.paths[id] = wallPath(outerSource(rotation, outerScale));
            if (inner)
              next.paths[innerId] = wallPath(
                curveSource(ringAt(rotation, innerScale * outerScale), "polyline", true),
                innerId
              );
          } else {
            next.paths[id] = preset(id, outerScale);
            if (inner) next.paths[innerId] = preset(innerId, innerScale * outerScale);
          }
          if (!holdsCivic(next.paths[id])) throw new Error("wall-share-civic");
          // A castle integrated with the town wall (ce-meshless-castle-placement-variants.md §4.2):
          // tries `inner-wall` (4), `outer-wall` (2), or `straddling` (3) in the resolved order before gates are made.
          let wallCastlePlacement: ResolvedCastlePlacementMode | undefined;
          if (
            settings.castle &&
            preferredCastlePlacement &&
            isWallIntegratedPlacement(preferredCastlePlacement) &&
            !options.castleUnplaced &&
            isVectorWallShape(shape)
          ) {
            const wallModes = castlePlacementOrder.filter(isWallIntegratedPlacement);
            for (const mode of wallModes) {
              const castle = integratedVectorCastleSite(
                next,
                settings,
                outerRing(rotation, outerScale),
                options.castleAvoid,
                ring => {
                  if (!pathIsClosed(next.paths[id])) {
                    const open = openLine(ring, outerScale);
                    return open && { wall: open, closed: false };
                  }
                  return { wall: ring, closed: true };
                },
                mode
              );
              if (castle) {
                next.paths[id] = wallPath(curveSource(castle.wall, "polyline", castle.closed));
                next.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...castle.site };
                wallCastlePlacement = mode;
                break;
              }
            }
          }
          const outerClosed = pathIsClosed(next.paths[id]);
          if (outerClosed) next = setWallCircuit(next, id);
          if (isVectorWallShape(shape) || inner) extendApproachesThroughWall(next, id, center, settings, tried);
          // With a moat the straight run reaches past it, so its bridge stands on one straight piece of road.
          squareWallCrossings(next, id, withMoat ? MOAT_BERM_METERS + TOWN_MOAT_WIDTH_METERS + 4 : undefined);
          next = gateWall(next, id, settings);
          // Two gates whose openings overlap (a meander grazing the wall, in and out) fail validation: the next turn.
          {
            const openings = Object.values(next.connections.gates)
              .filter(g => g.wallPathId === id)
              .map(g => ({ at: evaluateAnchor(next.paths[id], g.anchor), width: g.widthMeters }));
            if (
              openings.some((g, i) =>
                openings.slice(i + 1).some(h => distance(g.at, h.at) < (g.width + h.width) / 2 + 1)
              )
            )
              throw new Error("gate-overlap");
          }
          // A road enters a bastioned town through a curtain: the bastion is the gun platform, and its narrow gorge
          // can leave a road through it no way on to the streets.
          if (curtainGates) {
            const unit = vectorUnitWallRing(settings.seed, "bastioned", sides, rotation).map(
                ([x, y]) => [center[0] + x * half * outerScale, center[1] + y * halfY * outerScale] as Point
              ),
              bastions = Array.from({ length: unit.length / 5 }, (_, i) => unit.slice(i * 5, i * 5 + 5));
            for (const gate of Object.values(next.connections.gates))
              if (gate.wallPathId === id && gate.kind === "passage") {
                const at = evaluateAnchor(next.paths[id], gate.anchor);
                if (bastions.some(b => pointInPolygon(at, b) || ringDistance(at, b) < gate.widthMeters / 2))
                  throw new Error("gate-in-bastion");
              }
          }
          if (withMoat) {
            next = addTownMoat(next, id, settings);
            assertVectorDocument(next);
          }
          deferredInner = undefined;
          if (inner) {
            const outerCircuit = Object.values(next.connections.circuits).find(c => c.pathId === id)!.id;
            if (inner.state === "razed") {
              // A razed old-town wall leaves its line as a boulevard as wide as the main roads (mesh editor §4.3),
              // broken where water runs through it.
              const line = next.paths[innerId];
              delete next.paths[innerId];
              boulevard(next, line, settings, tried);
            } else if (inner.order === "inner-first") {
              // The old town is walled before any street: gates open only where the approaches run in, and the
              // streets reach the old town through them (mesh editor inner-first).
              next = setWallCircuit(next, innerId, outerCircuit);
              extendApproachesThroughWall(next, innerId, center, settings, tried);
              next = gateWall(next, innerId, settings);
            } else {
              // Outer-first, the mesh editor's historical order: the old-town wall is cut into the streets
              // afterwards, with a gate wherever a street crosses it.
              const turned = rotation;
              deferredInner = {
                make: (scale, turn = 0) =>
                  isVectorWallShape(shape)
                    ? wallPath(
                        curveSource(ringAt(turned + turn, innerScale * outerScale * scale), "polyline", true),
                        innerId
                      )
                    : preset(innerId, innerScale * outerScale * scale),
                parent: outerCircuit,
                scale: innerScale,
                turns: isVectorWallShape(shape)
              };
              delete next.paths[innerId];
            }
          }
          doc = next;
          resolvedCastlePlacement = wallCastlePlacement;
          for (const road of tried) extended.add(road);
          // The line the wall would take round the whole town bounds its residential outskirts (P9h-3).
          if (wallScale < 1)
            wallTown = isVectorWallShape(shape)
              ? ringAt(rotation, 1 / wallScale)
              : samplePath(preset("wall-town", 1 / wallScale)).map(q => q.point);
          failure = undefined;
          break;
        } catch (error) {
          failure ??= error;
        }
      }
      if (!failure) break;
    }
    if (failure) throw failure;
  }
  let bridgeNumber = 0;
  for (const river of Object.values(doc.paths).filter(p => p.role === "river" && p.id !== TOWN_MOAT_ID)) {
    // A bastioned town's routes bridge the river out beyond the works (P9h-4): the town still needs its own bridge.
    const fortress = !!Object.keys(doc.environment?.defenses ?? {}).length;
    if (
      Object.values(doc.connections.bridges).some(
        b =>
          b.riverAnchor?.pathId === river.id &&
          (!fortress || containsRegion(doc.site!.domain, evaluateAnchor(river, b.riverAnchor)))
      )
    )
      continue;
    // A river FMG crosses by ferry has no bridge of the period; its roads end at ferry landings (P5b-4).
    if (isFerryRiver(doc, river)) continue;
    // A fort keeping to its own bank builds no bridge of its own (`fortKeepsToItsBank`).
    if (fortKeepsToItsBank(vectorSettlementGroupOf(settings) === "fort", doc.site)) continue;
    const samples = samplePath(river).filter(s => containsRegion(doc.site!.domain, s.point));
    const candidate = samples.sort((a, b) => distance(a.point, center) - distance(b.point, center))[0];
    // Linear paths need interior candidates too; samples intentionally do not densify straight source segments.
    let anchors = candidate ? [candidate.anchor] : [];
    if (river.source.kind === "curve") {
      const candidates = river.source.segments
        .flatMap(s => Array.from({ length: 17 }, (_, i) => ({ pathId: river.id, segmentId: s.id, t: i / 16 })))
        .filter(a => containsRegion(doc.site!.domain, evaluateAnchor(river, a)))
        .sort((a, b) => distance(evaluateAnchor(river, a), center) - distance(evaluateAnchor(river, b), center));
      if (candidates.length) anchors = candidates;
    }
    if (!anchors.length) continue;
    try {
      // Nearest the centre first; where a meander bends too tightly there for a square bridge, the next places
      // along it in turn (docs/plan/ce-outskirts-workshop-sizes.md §8.23).
      let failure: unknown;
      let bridged: VectorCityDocument | undefined;
      for (const anchor of anchors) {
        try {
          bridged = proposeSquareBridge(
            doc,
            anchor,
            settings.roadWidthMeters,
            settings.roadWidthMeters / 2 + settings.clearanceMeters + 2,
            "stone"
          );
          break;
        } catch (error) {
          failure ??= error;
        }
      }
      if (!bridged) throw failure;
      doc = bridged;
      const created = Object.values(doc.connections.bridges).find(
        b => !before.has(b.roadPathId) && !b.roadPathId.startsWith("auto-bridge-road:")
      );
      if (created) {
        const oldId = created.roadPathId;
        let newId = `auto-bridge-road:${bridgeNumber++}`;
        while (Object.hasOwn(doc.paths, newId)) newId = `auto-bridge-road:${bridgeNumber++}`;
        doc.paths[newId] = { ...doc.paths[oldId], id: newId };
        delete doc.paths[oldId];
        mapDocumentAnchors(doc, a => (a.pathId === oldId ? { ...a, pathId: newId } : a));
        for (const edge of Object.values(doc.connections.edges)) if (edge.pathId === oldId) edge.pathId = newId;
        created.roadPathId = newId;
      }
    } catch {
      diagnostics.push({ code: "bridge-unavailable", entityId: river.id, severity: "warning" });
    }
  }
  const waters = allVectorWater(doc),
    decks = Object.values(doc.connections.bridges).map(b => ({
      outer: bridgeGeometry(doc, b, vectorWaterSurfaces(doc)).deck,
      holes: []
    }));
  for (const road of Object.values(doc.paths).filter(p => p.role === "road")) {
    const inDomain = regionBoolean([pathSurface(road)], doc.site!.domain, "intersection");
    const exposed = regionBoolean(inDomain, decks, "difference");
    if (regionsOverlap(exposed, waters, 1e-5)) throw new Error(`unbridged-road:${road.id}`);
  }
  timed("walls-gates-bridges");
  if (settings.layout === "circulade" || settings.layout === "bram") layConcentricStreets(doc, settings, extended);
  // A castle asked for on the town wall (P9h-1 / placementMode) that no wall line takes falls back and says so.
  const askedWallIntegrated =
    settings.castle?.relationship === "integrated" ||
    (!!settings.castle?.placementMode &&
      settings.castle.placementMode !== "auto" &&
      isWallIntegratedPlacement(settings.castle.placementMode));
  if (askedWallIntegrated && !doc.regions[CASTLE_SITE_ID] && !options.castleUnplaced)
    diagnostics.push({ code: "castle-integration-unavailable", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  // Non-integrated placements (`detached` and `interior`) tried in fallback order when not already placed on the wall.
  let castleReason = "blocks-streets";
  const siteCastle = () => {
    if (settings.castle && !doc.regions[CASTLE_SITE_ID] && !options.castleUnplaced) {
      const nonWallModes = castlePlacementOrder.filter(m => !isWallIntegratedPlacement(m));
      const modesToTry: ResolvedCastlePlacementMode[] = nonWallModes.length ? nonWallModes : ["detached", "interior"];
      for (const mode of modesToTry) {
        if (mode === "detached") {
          const apart = detachedVectorCastleSite(doc, settings, options.castleAvoid, {
            allowAnyLand: true,
            onExistingHill: v => (castleExistingHill = v)
          });
          if (apart) {
            doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...apart };
            resolvedCastlePlacement = "detached";
            break;
          }
        } else if (
          reserveVectorCastle(doc, settings, options.castleAvoid, {
            ...(patches ? { preferEdge: true } : { preferInterior: true }),
            why: reason => (castleReason = reason),
            approachKeepOut: keepOut => (castleApproachKeepOut = keepOut)
          })
        ) {
          resolvedCastlePlacement = "interior";
          break;
        }
      }
    }
    if (settings.castle && doc.regions[CASTLE_SITE_ID] && resolvedCastlePlacement) {
      applyCastleSiteLandform(
        doc,
        settings,
        doc.regions[CASTLE_SITE_ID],
        resolvedCastlePlacement,
        castleExistingHill || (settings.settlement === "fort" && hasFortStrongholdRelief(doc))
      );
    }
    if (settings.castle && !doc.regions[CASTLE_SITE_ID])
      diagnostics.push({
        code: "castle-unplaced",
        entityId: CASTLE_FEATURE_ID,
        severity: "warning",
        reason: castleReason
      });
  };
  if (!patches) siteCastle();
  // A bastioned wall's bastions are gun platforms: reserved before the streets, so no block or house stands there.
  if (settings.wall === "bastioned" && doc.paths["auto-wall"]) reserveVectorBastions(doc, "auto-wall", wallSides ?? 6);
  // The town's land ends at its wall; beyond it the town grows only along the approaches (gate-ribbon plan W1).
  doc = clipVectorDomainToWall(doc, wallTown);
  let free = freeLand(doc);
  // The streets keep off a castle's hill (F0) and a fort's gate approach ground (design doc 1 §4.1.1).
  const castleLandform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  for (const keepOut of [
    ...(castleLandform?.kind === "castle-landform" ? [castleLandformFootprint(castleLandform, 4)] : []),
    ...(castleApproachKeepOut && doc.regions[CASTLE_SITE_ID] ? [castleApproachKeepOut] : [])
  ]) {
    try {
      const carved = regionBoolean(free, [keepOut], "difference");
      if (containsRegion(carved, center)) free = carved;
    } catch {
      // keep free as-is if boolean fails
    }
  }
  if (!containsRegion(free, center)) throw new Error("site-center-blocked");
  const ports: Point[] = [[...center]],
    bindings: CurveAnchor[][] = [[]],
    portRoads: (VectorPath | undefined)[] = [undefined];
  for (const road of Object.values(doc.paths).filter(
    p => p.role === "road" && !pathIsClosed(p) && !extended.has(p.id)
  )) {
    const endpoints = roadEndpoints(road).sort(
      (a, b) => distance(evaluateAnchor(road, a), center) - distance(evaluateAnchor(road, b), center)
    );
    const a = endpoints.find(a => containsRegion(free, evaluateAnchor(road, a)));
    if (a) {
      const port = portClearOfEdges(road, a, free, settings.roadWidthMeters / 2 + settings.clearanceMeters + 0.011);
      ports.push(evaluateAnchor(road, port));
      bindings.push([port]);
      portRoads.push(road);
    }
  }
  const required = ports.length;
  const bounds = doc.site!.domain[0].outer,
    radius =
      Math.min(
        Math.max(...bounds.map(p => Math.abs(p[0] - center[0]))),
        Math.max(...bounds.map(p => Math.abs(p[1] - center[1])))
      ) * 0.72;
  let hash = 2166136261;
  for (const c of settings.seed) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  for (let i = 0; i < settings.branches; i++) {
    const angle = (i / settings.branches + (hash >>> 0) / 2 ** 32) * 2 * Math.PI,
      p: Point = [center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius];
    if (containsRegion(free, p)) {
      ports.push(p);
      bindings.push([]);
    }
  }
  // A port's quays need a street down to the water (P5b): one to the bank nearest the centre, ended a few metres
  // inland. The rest of the town is reached by the lanes round its blocks.
  // Only a water whose port toggle is on takes quays.
  const quayWater = () => {
    const served = vectorPortWater(doc);
    return vectorHarborWater(doc)?.flatMap(b => (served(b.river) ? [b.polygon] : [])) ?? allVectorWater(doc);
  };
  if (settings.port) {
    const portWater = quayWater();
    const shore = portWater
      .flatMap(w => [w.outer, ...w.holes])
      .flatMap(r => densify([...r, r[0]], 4))
      .filter(p => containsRegion(doc.site!.domain, p))
      .sort((a, b) => distance(a, center) - distance(b, center));
    quay: for (const p of shore.slice(0, 40)) {
      const d = distance(p, center);
      if (d < 1) continue;
      for (const inland of [12, 20, 30, 45]) {
        const q: Point = [p[0] + ((center[0] - p[0]) / d) * inland, p[1] + ((center[1] - p[1]) / d) * inland];
        if (!containsRegion(free, q)) continue;
        ports.push(q);
        bindings.push([]);
        break quay;
      }
    }
  }
  const links: RouteLink[] = Object.values(doc.connections.bridges).map(b => {
    const road = doc.paths[b.roadPathId],
      ends = roadEndpoints(road);
    return {
      from: evaluateAnchor(road, ends[0]),
      to: evaluateAnchor(road, ends[1]),
      cost: samplePath(road).at(-1)!.distance,
      pathId: road.id
    };
  });
  timed("road-free-land-and-ports");
  const route = skeletonRoutes(
    free,
    ports,
    links,
    settings.roadWidthMeters / 2 + settings.clearanceMeters + 0.011,
    routingTimings,
    required
  );
  timed("road-search");
  // A road whose end meets a road the search did reach (a fixed bridge's approach where FMG's road ends, on the edge
  // of the town's land) is joined to the town by that road, though no way of its own reaches its end.
  const joined = joinedRoads(
    portRoads.filter((r, i): r is VectorPath => !!r && !route.unreachable.includes(i)),
    Object.values(doc.paths).filter(p => p.role === "road")
  );
  route.unreachable = route.unreachable.filter(i => !(i < required && portRoads[i] && joined.has(portRoads[i]!.id)));
  if (route.unreachable.some(i => i < required)) {
    const castleSite = doc.regions[CASTLE_SITE_ID];
    throw castleSite
      ? new CastleBlockedError(castleSiteToAvoid(doc, settings, { outer: castleSite.outer, holes: castleSite.holes }))
      : new Error("fixed-port-unreachable");
  }
  for (const i of route.unreachable)
    diagnostics.push({ code: "branch-unreachable", entityId: `target:${i}`, severity: "warning" });
  while (bindings.length < route.points.length) bindings.push([]);
  let number = 0;
  for (const edge of route.edges) {
    if (edge.pathId) {
      const ends = roadEndpoints(doc.paths[edge.pathId]);
      for (const end of ends) {
        const p = evaluateAnchor(doc.paths[end.pathId], end),
          i = route.points.findIndex(q => distance(p, q) < 1e-6);
        if (i >= 0) bindings[i].push(end);
      }
      continue;
    }
    const from = route.points[edge.a],
      to = route.points[edge.b];
    if (distance(from, to) < 1e-6) continue;
    // Side streets are narrower than the main streets that run from the gates to the centre.
    const half = (settings.roadWidthMeters * (edge.minor ? MINOR_STREET_WIDTH_RATIO : 1)) / 2;
    let id = `auto-road:${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `auto-road:${number++}`;
    doc.paths[id] = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([from, to], "polyline", false),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
    bindings[edge.a].push({ pathId: id, segmentId: "segment:0", t: 0 });
    bindings[edge.b].push({ pathId: id, segmentId: "segment:0", t: 1 });
  }
  for (let i = 0; i < bindings.length; i++) {
    const all = bindings.flatMap((b, j) => (distance(route.points[i], route.points[j]) < 1e-6 ? b : []));
    joinVectorGenerationAnchors(doc, all);
  }
  timed("road-materialization");
  let roadside: VectorPolygon[] = [];
  if (patches) {
    // The town after its main roads: the castle at its edge, its land and streets, its civic centre.
    rebuildRoadGraph(doc);
    siteCastle();
    const hill = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
    roadside = layIrregularTown(
      doc,
      hill?.kind === "castle-landform" ? [castleLandformFootprint(hill, 4)] : [],
      settings.port ? quayWater() : [],
      deriveVectorBlocks
    );
    free = freeLand(doc);
    timed("town-blocks");
  }
  const roads = Object.values(doc.paths).filter(p => p.role === "road");
  for (let i = 0; i < roads.length; i++)
    for (let j = i + 1; j < roads.length; j++)
      for (const hit of pathIntersections(roads[i], roads[j]))
        if (containsRegion(free, evaluateAnchor(roads[i], hit.a))) joinVectorGenerationAnchors(doc, [hit.a, hit.b]);
  rebuildRoadGraph(doc);
  timed("connections-and-validation/road-joins");
  // The market street of a town with approach commerce, a step wider inside its gate (P9f-2).
  widenVectorMarketStreet(doc);
  connectVectorCivicCentre(doc);
  // An English-style town's guildhall stands in its market place before the stalls set out round it (plan W5c). A
  // square too small for it keeps the hall among the town's facilities, as designed, so nothing is reported.
  const townHall = doc.environment?.features[CIVIC_PLAZA_ID] && townGuildhallRole(doc);
  if (townHall) raiseTownGuildhall(doc, townHall);
  // The civic plaza holds a market day once its streets are laid (P6b).
  let marketReason = "";
  if (
    doc.environment?.features[CIVIC_PLAZA_ID] &&
    !raiseVectorPlazaMarket(doc, reason => (marketReason = reason), vectorPlazaKeepsBasin(doc))
  )
    diagnostics.push({
      code: "market-unplaced",
      entityId: CIVIC_PLAZA_ID,
      severity: "warning",
      ...(marketReason ? { reason: marketReason } : {})
    });
  // The square's stocks or cross (B6b), after its stalls and aisles.
  // Only a Christian town's square takes one; any other keeps the public basin in its middle (`wells.ts`).
  if (doc.environment?.features[CIVIC_PLAZA_ID] && vectorCrossTown(doc) && !raiseVectorPlazaFurniture(doc))
    diagnostics.push({ code: "plaza-furniture-unplaced", entityId: CIVIC_PLAZA_ID, severity: "warning" });
  // An FMG city or a synthesized site whose roads and water left no room for the civic centre it asks for (P9d).
  const burg = doc.site?.kind === "fmg" ? doc.site.descriptor?.burg : undefined;
  if (
    burg &&
    !compound &&
    (burg.plaza || burg.temple) &&
    !Object.keys(doc.environment?.features ?? {}).some(id => id.startsWith("feature:civic-"))
  )
    diagnostics.push({ code: "civic-centre-unplaced", entityId: doc.site!.id, severity: "warning" });
  timed("connections-and-validation/civic-centre");
  if (deferredInner) {
    // The line is eased in or out a little until every street crosses it steeply, clear of its corners, of the
    // next gate and of protected sites; the streets were laid without it.
    const crossers = Object.values(doc.paths).filter(p => p.role === "road" || p.role === "river"),
      blocked = [...vectorOccupiedSites(doc, "reserved"), ...featureReservations(doc)],
      // The old town takes in the civic centre, so the line may also grow until it clears those sites.
      // A polygonal old town may also turn a little on its own, so that a river or street that meets it at a corner
      // (a meandering river does so more often) crosses a side instead; unturned lines come first.
      turns = deferredInner.turns ? [0, 0.12, -0.12, 0.24, -0.24] : [0],
      candidates = turns.flatMap(turn =>
        [0, ...Array.from({ length: 40 }, (_, i) => (i % 4 === 3 ? -1 : 1) * 0.02 * (1 + (i >> 1)))]
          .filter(d => deferredInner!.scale * (1 + d) <= 0.9)
          .map(d => deferredInner!.make(1 + d, turn))
      ),
      // A line clear of the civic sites is preferred; one through a precinct too large for the old town comes next.
      // A line whose gates still fail validation gives way to the next one.
      clear = candidates.filter(c => wallCrossingsFit(c, crossers, settings, blocked)),
      ordered = [
        ...clear,
        ...candidates.filter(c => !clear.includes(c) && wallCrossingsFit(c, crossers, settings, blocked, true))
      ];
    let placed = false;
    for (const path of ordered)
      try {
        let next = structuredClone(doc);
        next.paths[path.id] = path;
        next = setWallCircuit(next, path.id, deferredInner.parent);
        next = gateWall(next, path.id, settings);
        rebuildRoadGraph(next);
        assertVectorDocument(next);
        doc = next;
        placed = true;
        break;
      } catch {
        // the next line
      }
    // As the mesh editor's single-wall fallback: no line through the streets takes gates cleanly, so the town
    // keeps its outer wall alone.
    if (!placed) diagnostics.push({ code: "inner-wall-unplaced", entityId: "auto-inner-wall", severity: "warning" });
  }
  if (deferredInner) rebuildRoadGraph(doc);
  timed("connections-and-validation/inner-wall");
  let resolvedCastleApproach: ResolvedFortApproachMode | "none" | undefined;
  if (doc.regions[CASTLE_SITE_ID]) {
    const castleSite = doc.regions[CASTLE_SITE_ID];
    doc = raiseVectorCastle(
      doc,
      resolvedCastlePlacement && settings.castle
        ? { ...settings, castle: { ...settings.castle, placement: resolvedCastlePlacement } }
        : settings,
      diagnostics,
      mode => {
        resolvedCastleApproach = mode;
      }
    );
    // A castle that no road reaches from its gate (apart on a height, or on a bastioned trace whose town side is
    // all bastion) is sought elsewhere, or in the town, in the next pass (C7; 2026-11-27).
    if (!doc.environment?.features[CASTLE_FEATURE_ID])
      throw new CastleBlockedError(
        castleSiteToAvoid(doc, settings, { outer: castleSite.outer, holes: castleSite.holes })
      );
    if (!doc.environment?.features[CASTLE_FEATURE_ID])
      diagnostics.push({ code: "castle-unplaced", entityId: CASTLE_FEATURE_ID, severity: "warning" });
  }
  // A burial culture with nowhere to bury (a riverbank rite with no river, no room beside an approach road) leaves the
  // town without a cemetery, as the mesh editor's zoning does; it is said rather than moved into the town (P6a).
  const civicIds = Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"));
  if (civicIds.length && !civicIds.includes("feature:civic-cemetery"))
    diagnostics.push({
      code: "cemetery-unplaced",
      entityId: civicIds.includes("feature:civic-church") ? "feature:civic-church" : civicIds[0],
      severity: "warning"
    });
  timed("connections-and-validation/castle");
  // Ferries where the roads end on the bank of a river no bridge of the period spans (P5b-4); the harbour keeps off
  // their landings.
  const ferried = raiseVectorFerries(doc);
  doc = ferried.document;
  for (const road of ferried.failures)
    diagnostics.push({ code: "ferry-unplaced", entityId: road, severity: "warning" });
  timed("connections-and-validation/ferries");
  // The harbour comes last: its quays link to the laid streets and keep off the walls and precincts (P5b).
  if (settings.port) {
    // The land blocks are cut round the harbour next. Where the polygon kernel cannot cut them round it, or a block's
    // outline would touch itself, the shores at the fault are left out and the harbour is raised again.
    let outcome = "";
    // A port whose water lies beyond its land takes a port quarter on the shore, reached by a harbour road (P9g-1).
    // Where no harbour can be raised with it, the town's own shore is tried without it.
    const landward = doc,
      port = raiseVectorPortLand(doc),
      tries: (() => { document: VectorCityDocument; reachMeters?: number } | undefined)[] =
        port.document === landward ? [() => port] : [() => port, () => ({ document: landward })];
    // Last, a port quarter laid as a fallback (`raiseVectorPortLand`): where the town's edge runs too near the shore,
    // its wall stops at the shore, or the shore turns before a village.
    tries.push(() => {
      const fallback = raiseVectorPortLand(landward, true);
      return fallback.document === landward ? undefined : fallback;
    });
    // An unwalled town in uneven blocks then looks along the shore.
    if (patches)
      for (let stretch = 1; stretch <= PORT_STRETCHES; stretch++)
        tries.push(() => {
          const along = raiseVectorPortLand(landward, true, stretch);
          return along.document === landward ? undefined : along;
        });
    for (const next of tries) {
      const tried = next();
      if (!tried) continue;
      const avoid: Point[] = [];
      let failure = "harbor-geometry";
      doc = tried.document;
      for (let attempt = 0; attempt < 4; attempt++) {
        const harbor = raiseVectorHarbor(doc, settings, avoid, tried.reachMeters);
        if (!("document" in harbor)) {
          failure = attempt ? "harbor-geometry" : harbor.failure;
          break;
        }
        let faults: Point[];
        try {
          faults = deriveVectorBlocks(harbor.document).flatMap(b => [b.outer, ...b.holes].flatMap(contourFaults));
        } catch (error) {
          faults = [...String(error).matchAll(/\[(-?[\d.]+),\s*(-?[\d.]+)\]/g)].map(m => [Number(m[1]), Number(m[2])]);
          if (!faults.length) break;
        }
        if (!faults.length) {
          doc = harbor.document;
          failure = "";
          break;
        }
        avoid.push(...faults);
      }
      if (!failure) {
        outcome = "";
        break;
      }
      // The first try's failure is the one reported: the port quarter is the harbour's own ground.
      outcome ||= failure;
    }
    if (outcome) {
      // No harbour: the port quarter laid for it goes too.
      doc = landward;
      diagnostics.push({ code: "harbor-unplaced", entityId: outcome, severity: "warning" });
    }
    // A port's fish market behind its quays (P9f-3), unless the land blocks cannot be cut round it.
    if (doc.environment?.harbor) {
      const before = structuredClone(doc),
        known = new Set(validateVectorDocument(doc));
      let marketReason: string | undefined;
      let placed = raiseVectorHarborMarket(doc, reason => {
        marketReason = reason;
      });
      if (placed)
        try {
          if (
            deriveVectorBlocks(doc).some(b => [b.outer, ...b.holes].some(r => contourFaults(r).length)) ||
            validateVectorDocument(doc).some(e => !known.has(e))
          ) {
            placed = false;
            marketReason = "invalid";
          }
        } catch {
          placed = false;
          marketReason = "invalid";
        }
      if (!placed) {
        doc = before;
        diagnostics.push({
          code: "harbor-market-unplaced",
          entityId: HARBOR_MARKET_ID,
          severity: "warning",
          ...(marketReason ? { reason: marketReason } : {})
        });
      }
      // The port's warehouses on its quays, by its economy's port profile (P9g-2).
      const stored = raiseVectorQuayWarehouses(doc, deriveVectorBlocks(doc));
      doc = stored.document;
      if (stored.wanted && !stored.placed)
        diagnostics.push({ code: "warehouse-unplaced", entityId: GENERATED_HARBOR_ID, severity: "warning" });
    }
  }
  timed("connections-and-validation/harbor");
  // Watermills on the river banks, after the harbour and the ferries have their shores (P9g-4).
  // An isolated fort compound has no peasant village or grain hinterland to sustain banal river mills.
  if (settings.settlement !== "fort") {
    const milled = raiseVectorWatermills(doc);
    doc = milled.document;
    // A river whose every bank site lies beyond the map's edge takes its mills there (the user's decision 2026-12-05).
    if (milled.placed < milled.wanted && milled.reason !== "frame")
      diagnostics.push({
        code: "watermill-unplaced",
        entityId: String(milled.wanted - milled.placed),
        severity: "warning",
        ...(milled.reason ? { reason: milled.reason } : {})
      });
  }
  // A compound's own engine lays its precinct, inns and works: the town's are never founded (burg-group plan §4.0 (4)).
  if (!compound) {
    // Religious houses take whole land blocks between the streets (P6c), after the harbour has its
    // shore, as the mesh editor keeps harbour wards from them.
    const housed = raiseVectorMonasteries(doc, deriveVectorBlocks(doc));
    doc = housed.document;
    const founded = Object.keys(doc.environment?.monasteries ?? {}).length;
    if (founded < housed.wanted)
      diagnostics.push({
        code: "monastery-unplaced",
        entityId: String(housed.wanted - founded),
        severity: "warning",
        ...(housed.reason ? { reason: housed.reason } : {})
      });
  }
  timed("connections-and-validation/monasteries");
  if (!compound) {
    // The guilds of an FMG town's economy: halls in the core, yards outside the town (P6d).
    const guilds = raiseVectorGuilds(
      doc,
      deriveVectorBlocks(doc),
      bulkGatePoint(vectorCommerceRoles(doc)) ?? undefined
    );
    doc = guilds.document;
    if (guilds.placed < guilds.wanted)
      diagnostics.push({
        code: "guild-unplaced",
        entityId: String(guilds.wanted - guilds.placed),
        severity: "warning"
      });
  }
  timed("connections-and-validation/guilds");
  if (!compound) {
    // Inns and caravanserais on the busiest approach, beyond the town (P6e).
    const lodged = raiseVectorInns(doc, deriveVectorBlocks(doc));
    doc = lodged.document;
    if (lodged.placed < lodged.wanted)
      diagnostics.push({ code: "inn-unplaced", entityId: String(lodged.wanted - lodged.placed), severity: "warning" });
    // The cargo gate works of a town with approach commerce (P9f-2), after the wayside inn as in the mesh editor.
    const traded = raiseVectorCommerce(doc, deriveVectorBlocks(doc));
    doc = traded.document;
    if (traded.placed < traded.wanted)
      diagnostics.push({
        code: "commerce-unplaced",
        entityId: String(traded.wanted - traded.placed),
        severity: "warning"
      });
  }
  timed("connections-and-validation/inns");
  // A compound has no shanty, roadside ribbon or fair (burg-group plan §4.0 (4)).
  if (!compound) {
    // Land for the extramural shanty along the busiest approaches beyond the wall (P6h), before the open landmarks.
    const faubourg = raiseVectorShantyLand(doc, !!settings.wallShare);
    doc = faubourg.document;
    // A castle's curtain does not make the town walled, and a fort has no shanty (castle overhaul §6.2). A town whose
    // wall holds a share of it finds its shanty on its residential outskirts (P9h-3).
    if (wantsShanty(doc) && !faubourg.grown && !settings.wallShare && townWallPaths(doc).length)
      diagnostics.push({ code: "shanty-unplaced", entityId: "land", severity: "warning" });
    timed("connections-and-validation/shanty");
    // Land for the roadside ribbon along each approach beyond the glacis (P7a).
    // Dwellings the interior cannot hold lengthen the ribbon, which keeps a barbican's reach in its era (W2).
    // The interior is counted at the storeys its houses take: a tradition without varied heights builds every house
    // at its period's standard (docs/analytics/ce-meshless-fmg-20261205.md, L).
    // A town in uneven blocks lines its main roads with the blocks beside them instead, unless its growth plan (P9b)
    // lays out the roadside.
    const ownRoadside = patches && !doc.site?.descriptor?.urbanMorphology;
    if (ownRoadside) doc = raiseTownRoadside(doc, roadside);
    const period = doc.context.historicalPeriod ?? "ageOfExploration",
      shortfall = vectorRibbonShortfall(
        doc,
        vectorHousingHeights(doc).expectedStoreys,
        1,
        vectorFacilityLand(
          doc.context.targetPopulation ?? 0,
          period,
          !!doc.site?.descriptor?.burg.port,
          doc.context.requestedSettings?.facilityLayout,
          vectorTownCulture(vectorTownProfile(doc)),
          economyHorseMills(doc.site?.descriptor?.economy),
          vectorMiningTown(doc)
        ),
        !!settings.wallShare
      );
    const ribbon = ownRoadside
      ? { document: doc, unplacedLength: 0 }
      : raiseVectorRibbonLand(
          doc,
          !!faubourg.added,
          shortfall.dwellings,
          barbicanEra(period) ? MAX_BARBICAN_REACH_METERS : 0,
          shortfall.riverside,
          !!settings.wallShare,
          shortfall.works
        );
    doc = ribbon.document;
    if (ribbon.unplacedLength > 0)
      diagnostics.push({
        code: "ribbon-extent",
        entityId: String(Math.round(ribbon.unplacedLength)),
        severity: "warning"
      });
    // The fairground of an FMG burg that holds a fair, beside its busiest major approach (P9e-2).
    const fair = raiseVectorFair(doc);
    doc = fair.document;
    // The fair holds its market day (P9f-3).
    if (fair.placed) raiseVectorMarketDay(doc, FAIR_FEATURE_ID, { port: false, stallPrefix: "growth:fair-stall" });
    if (!fair.placed && vectorGrowthPlan(doc)?.fair)
      diagnostics.push({
        code: "fair-unplaced",
        entityId: FAIR_FEATURE_ID,
        severity: "warning",
        ...(fair.reason ? { reason: fair.reason } : {})
      });
  }
  timed("connections-and-validation/ribbon");
  // The gallows and the windmills on open ground beyond the town (P6f).
  const marks = raiseVectorOpenLandmarks(doc, deriveVectorBlocks(doc));
  doc = marks.document;
  // Those whose distance from the town lies beyond the map's edge are no shortcoming (the user's decision 2026-12-05).
  const unplacedMarks = marks.wanted - marks.placed - marks.beyondFrame;
  if (unplacedMarks > 0)
    diagnostics.push({
      code: "landmark-unplaced",
      entityId: String(unplacedMarks),
      severity: "warning",
      ...(marks.reason ? { reason: marks.reason } : {})
    });
  // The open land by use (U5b), then woodland over its wild ground by the forest settings, last: both keep clear of
  // everything raised before (P7b).
  timed("connections-and-validation/landmarks");
  // The urban pass splits the open land again round the finished town and drops this split: before it, the split is
  // drawn only for the woodland, which keeps off the farmed land, and its furlongs not at all.
  if (!options.urbanFollows) doc = raiseVectorLandUse(doc);
  else if (vectorForestSettings(doc)?.mode === "surroundings") doc = raiseVectorLandUse(doc, [], { furlongs: false });
  timed("connections-and-validation/land-use");
  doc = raiseVectorForest(doc);
  timed("connections-and-validation/forest");
  doc.revision++;
  assertVectorDocument(doc);
  timed("connections-and-validation/validation");
  stages.push({ id: "skeleton", document: structuredClone(doc) });
  const blocks = deriveVectorBlocks(doc);
  for (const b of blocks)
    if (!b.reachable) diagnostics.push({ code: "land-without-frontage", entityId: b.id, severity: "warning" });
  timed("land-blocks");
  // A requested approach bearing no road of the town comes in from (out to sea, across a meander twice, or ended at a
  // river no bridge could span) is reported.
  for (const bearing of unavailableRoadBearings(doc))
    diagnostics.push({ code: "approach-bearing-unavailable", entityId: `bearing:${bearing}`, severity: "warning" });
  const owned = Object.values(doc.paths).filter(p => !before.has(p.id));
  doc.revision++;
  doc.generation = {
    algorithm: "vector-skeleton-v1",
    sourceRevision: doc.site!.revision,
    // Where the castle stood is kept with the settings, so its 3D is laid out again the same (C7).
    settings: structuredClone(
      settings.castle &&
        doc.environment?.features[CASTLE_FEATURE_ID] &&
        (resolvedCastlePlacement || resolvedCastleApproach)
        ? {
            ...settings,
            castle: {
              ...settings.castle,
              ...(resolvedCastlePlacement ? { placement: resolvedCastlePlacement } : {}),
              ...(resolvedCastleApproach ? { resolvedApproach: resolvedCastleApproach } : {})
            }
          }
        : settings
    ),
    pathRevisions: Object.fromEntries(owned.map(p => [p.id, p.revision])),
    connectionFingerprint: generationFingerprint(doc, new Set(owned.map(p => p.id))),
    blocks,
    diagnostics,
    inputNodes: Object.values(structuredClone(stages[0].document.connections.nodes)),
    inputRevision: doc.revision
  };
  assertVectorDocument(doc);
  stages.push({ id: "regions", document: structuredClone(doc) });
  timed("ledger-validation-and-snapshots");
  return { document: doc, stages };
}
