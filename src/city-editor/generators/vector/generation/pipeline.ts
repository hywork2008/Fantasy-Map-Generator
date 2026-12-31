import { bulkGatePoint } from "@/city-editor/generators/commerceGateFacilities";
import { type GenerationTimingObserver, generationTiming } from "@/city-editor/generators/generationTiming";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource, removeVectorPath } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { densify } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorHarborWater, vectorPortWater } from "@/city-editor/generators/vector/harbor";
import { hasFortStrongholdRelief } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { ResolvedCastlePlacementMode, ResolvedFortApproachMode } from "@/city-editor/types/castle";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { BASTION_REGION_PREFIX, reserveVectorBastions } from "./bastions";
import { raiseVectorCastle } from "./castle";
import { detachedVectorCastleSite } from "./castleDetachedSite";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "./castleIds";
import { applyCastleSiteLandform, castleLandformFootprint } from "./castleLandform";
import {
  castlePlacementFallbackOrder,
  isWallIntegratedPlacement,
  resolveCastlePlacementMode
} from "./castlePlacementMode";
import { raiseCastlePostern } from "./castlePostern";
import { vectorCastleProfile } from "./castleProfile";
import { castleSiteToAvoid, reserveVectorCastle } from "./castleSite";
import { connectVectorCivicCentre } from "./civic";
import { raiseVectorPlazaFurniture, vectorCrossTown, vectorPlazaKeepsBasin } from "./civicFurniture";
import { raiseVectorCommerce, vectorCommerceRoles, widenVectorMarketStreet } from "./commerce";
import { raiseExtramuralLand } from "./extramuralLand";
import { raiseVectorFerries } from "./ferries";
import { raiseVectorForest, vectorForestSettings } from "./forest";
import { generationFingerprint } from "./generationFingerprint";
import { FAIR_FEATURE_ID } from "./growthPlan";
import { raiseVectorGuilds } from "./guilds";
import { cutInnerWall, type DeferredInnerWall } from "./innerWall";
import { raiseVectorInns } from "./inns";
import { unavailableRoadBearings } from "./input";
import { layIrregularTown, resetTownPlan, seedPlannedCivicCentre } from "./irregularTown";
import { deriveVectorBlocks, freeLand } from "./landBlocks";
import { raiseVectorOpenLandmarks } from "./landmarks";
import { raiseVectorLandUse } from "./landUse";
import { CIVIC_PLAZA_ID, HARBOR_MARKET_ID, raiseVectorPlazaMarket } from "./market";
import { raiseVectorMonasteries } from "./monasteries";
import { hasParishChurches, PARISH_CHURCH_PREFIX, raiseParishChurches } from "./parishChurches";
import { raisePortHarbor } from "./portHarbor";
import { assertRoadsBridged, bridgeRivers } from "./riverBridges";
import { joinedRoads, portClearOfEdges, roadEndpoints } from "./roadPorts";
import { type RouteLink, skeletonRoutes } from "./routes";
import { GENERATED_HARBOR_ID } from "./seaHarbor";
import { isCompoundSkeleton } from "./settlementGroup";
import { layConcentricStreets, MINOR_STREET_WIDTH_RATIO } from "./streetRuns";
import { clipVectorDomainToWall } from "./suburbs";
import { raiseTownGuildhall, townGuildhallRole } from "./townGuildhall";
import { placeTownWall } from "./townWallPlacement";
import { vectorWallSettings } from "./wallShape";
import { raiseVectorWatermills } from "./watermills";

export const DEFAULT_VECTOR_GENERATION: VectorGenerationSettings = {
  seed: "meshless",
  roadWidthMeters: 5,
  clearanceMeters: 0.5,
  // A town's streets come from its approaches and the lanes round every block (§8.25): no extra main road is laid
  // out to fixed points on a ring.
  branches: 0,
  wall: "none"
};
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
  const parishes = Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith(PARISH_CHURCH_PREFIX));
  for (const id of [FAIR_FEATURE_ID, HARBOR_MARKET_ID, ...parishes]) {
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
  let deferredInner: DeferredInnerWall | undefined;
  const hasWall = settings.wall !== "none" || Object.values(doc.paths).some(p => p.role === "wall");
  // Read only without a town wall: searching the hills round a walled town would be for nothing.
  const hasNaturalDetachedHill =
    !hasWall &&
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
    const placed = placeTownWall(
      doc,
      settings,
      extended,
      {
        preferred: preferredCastlePlacement,
        order: castlePlacementOrder,
        avoid: options.castleAvoid,
        unplaced: options.castleUnplaced
      },
      diagnostics
    );
    doc = placed.document;
    wallSides = placed.sides;
    wallTown = placed.wallTown;
    deferredInner = placed.deferredInner;
    resolvedCastlePlacement = placed.castlePlacement;
  }
  doc = bridgeRivers(doc, settings, before, diagnostics);
  assertRoadsBridged(doc);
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
  /** The town's land before the castle's hill is taken from it. */
  const beforeHill = free;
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
    } else if (
      doc.regions[CASTLE_SITE_ID] &&
      endpoints.some(e => containsRegion(beforeHill, evaluateAnchor(road, e)))
    ) {
      // The castle's hill stands on the ground a gate's road comes in on: no street would reach that gate.
      const { outer, holes } = doc.regions[CASTLE_SITE_ID];
      throw new CastleBlockedError(castleSiteToAvoid(doc, settings, { outer, holes }));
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
  connectVectorCivicCentre(doc, !compound && hasParishChurches(doc, settings));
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
    doc = cutInnerWall(doc, settings, deferredInner, diagnostics);
    rebuildRoadGraph(doc);
  }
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
    // A castle on the town wall has a way out of its own.
    const opened = raiseCastlePostern(doc, settings);
    if (opened) doc = opened;
    else diagnostics.push({ code: "castle-postern-unplaced", entityId: CASTLE_FEATURE_ID, severity: "warning" });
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
  if (settings.port) doc = raisePortHarbor(doc, settings, patches, diagnostics);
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
  // The lesser parish churches, once the religious houses have their blocks. Only a town laid with a varied centre
  // (`VectorCivicOptions.varied`) keeps them; its site was sized for them.
  if (!compound && hasParishChurches(doc, settings)) {
    const parishes = raiseParishChurches(doc);
    if (parishes.placed < parishes.wanted)
      diagnostics.push({
        code: "parish-church-unplaced",
        entityId: String(parishes.wanted - parishes.placed),
        severity: "warning"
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
  if (!compound) doc = raiseExtramuralLand(doc, settings, patches, roadside, diagnostics, timed);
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
