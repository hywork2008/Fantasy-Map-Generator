import { burgageLandFactor, isBurgageFabric } from "@/city-editor/generators/burgage/profiles";
import { bvFacilityAsset } from "@/city-editor/generators/bvFacilityAsset";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { facilityPlacementOrder, facilityUseOf } from "@/city-editor/generators/facilityUses";
import { type GenerationTimingObserver, generationTiming } from "@/city-editor/generators/generationTiming";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import {
  buildPopulationFacilityRequests,
  economyHorseMills
} from "@/city-editor/generators/populationFacilityRequests";
import { isDetachedFabricHouse, reattachFabricEntrances } from "@/city-editor/generators/vector/editing/fabricHouses";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  indexedContains,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorOpenLandmarks } from "@/city-editor/generators/vector/landmark";
import { assertVectorDocument, VECTOR_DOCUMENT_LIMITS } from "@/city-editor/generators/vector/validation/document";
import { vectorUrbanStages } from "@/city-editor/generators/vector/validation/urban";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabricDetachedLine } from "@/city-editor/types/vector/fabric";
import type { VectorLandUse } from "@/city-editor/types/vector/landUse";
import type { VectorStage, VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { vectorCastleGlacis } from "./castleGlacis";
import { inMarketFunnel, vectorCommercePlan } from "./commerce";
import { reserveEdgeWorks } from "./edgeWorks";
import { isWetTannery, placeFacilitiesOnLots, refitRetainedFacilities, reserveTanneryRow } from "./facilityLots";
import { placeFacilitiesOnPlots } from "./facilityPlots";
import { vectorAbsorbedBlocks, vectorGrowthPlan, vectorGrowthRecord, vectorGrowthRegionOf } from "./growthPlan";
import { vectorHousingCulture, vectorTownCulture, vectorTownProfile } from "./housingCulture";
import { deriveVectorBlocks } from "./landBlocks";
import { raiseVectorOpenLandmarks } from "./landmarks";
import { raiseVectorLandUse } from "./landUse";
import { cropVectorCityToMap, vectorTownBounds } from "./mapCrop";
import { vectorMiningTown } from "./miningGround";
import { isMiningWorks, reserveMiningWorks } from "./miningWorks";
import { layoutVectorParks } from "./parks";
import {
  assemblePerimeterDistricts,
  carriedDetachedLines,
  joinPerimeterPlan,
  type PerimeterCellResult,
  type PerimeterRequest,
  type PerimeterStreetPlan,
  perimeterCellJobs,
  perimeterJobs,
  placeVectorPerimeterHouses,
  planPerimeterRequest,
  rememberPerimeterResults,
  type VectorPerimeterPlan,
  vectorPerimeterResidual
} from "./perimeter";
import { isRearWorks } from "./rearWorksAssets";
import { reserveRopewalks } from "./ropewalks";
import { wantsShanty } from "./shanty";
import { vectorApproachBands, vectorSuburbanLots, vectorWallOutskirts } from "./suburbs";
import { trimTownDeadEnds } from "./townDeadEnds";
import { TOWN_GUILDHALL_ID } from "./townGuildhall";
import { townEdgeLand, townOutskirts, withBackStreets } from "./townOutskirts";
import { allocateVectorResidents, vectorPlacementDwellings } from "./urbanCapacity";
import {
  createUrbanPacker,
  FACILITY_SEARCH_LIMITS,
  HOUSING_SEARCH_LIMITS,
  nearestRoadAnchor,
  type UrbanSearchStats,
  waterDistance
} from "./urbanPacking";
import { matchesVectorUrbanFingerprint, vectorUrbanAlgorithm, vectorUrbanFingerprint } from "./urbanState";
import {
  planVillagePerimeter,
  VILLAGE_CORE_SHARE,
  VILLAGE_FACILITY_ROOM,
  VILLAGE_MAX_POPULATION,
  type VillagePerimeter,
  villageReachMeters
} from "./villagePlan";
import { assignVectorWards, streetBlockOf, wardHeightKind } from "./wards";
import { layoutVectorWells } from "./wells";
import { vectorWindmillSiting } from "./windmillSiting";
import { dressWorkhomes } from "./workhomeExteriors";

export const DEFAULT_VECTOR_URBAN: VectorUrbanSettings = {
  mode: "medieval",
  population: 1000,
  houseModelId: "house:mediterranean",
  laneWidthMeters: 2.4,
  laneSpacingMeters: 36,
  maxLanes: 32,
  clearanceMeters: 0.6,
  allowExpansion: true
};
/** The mesh editor's building pattern as a meshless mode: population facilities keep their stage, the
 * medieval and legacy patterns both build the CE perimeter lots (legacy has no meshless counterpart). */
export function vectorUrbanMode(
  settings: Pick<GenerationSettings, "buildingPattern" | "facilityLayout"> | undefined
): VectorUrbanSettings["mode"] {
  return settings?.facilityLayout === "population" ? "medieval-facilities" : "medieval";
}
export interface VectorUrbanProfile {
  lanesMs: number;
  facilityMs: number;
  housingMs: number;
  facilityAttempts: number;
  housingAttempts: number;
  regionMs: number;
  curveMs: number;
  starvedFacilities: number;
  cappedFacilities: number;
  housingStop: "demand-met" | "frontage" | "budget" | "placement-cap";
}
/** Optional search caps and a caller-owned profile. Neither is stored in the city document. */
export interface VectorUrbanRun {
  facilityAttempts?: number;
  requestAttempts?: number;
  housingAttempts?: number;
  profile?: VectorUrbanProfile;
  timings?: GenerationTimingObserver;
  /** Sees the document under construction as each timed span ends, to compare two runs (W1 of
   * docs/plan/ce-meshless-widened-frame.md). It must not change the document. */
  inspect?: (phase: string, doc: VectorCityDocument) => void;
  /** False leaves the open land by use to `raiseVectorUrbanLandUse`, run after the town (ce-meshless-deferred-land-use.md). */
  landUse?: boolean;
  progress?: (phase: "lanes" | "facilities" | "housing" | "validation", completed?: number, total?: number) => void;
  /** Each district request with its plans, in order; a worker hands them to the page to keep (async runs only). */
  planned?: (request: VectorUrbanDistrictRequest, results: PerimeterStreetPlan[] | PerimeterCellResult[]) => void;
}
export interface VectorUrbanContinuation {
  retainedPlacements: string[];
  ownedPaths: string[];
  domain: NonNullable<VectorCityDocument["urban"]>["domain"];
  baseGeneration: NonNullable<VectorCityDocument["generation"]>;
  baseConnections: VectorCityDocument["connections"];
  baseContext: VectorCityDocument["context"];
  /** Highest occupancy draw adopted before the edit, when the source kept fabric records. Regeneration keeps the
   * CE street-block layout and adopts at least every lot up to this draw, so unaffected street blocks keep their
   * houses unchanged. */
  fabricDraw?: number;
  /** Cleared lots of the source records, by street block id. */
  fabricCleared?: Record<string, number[]>;
  /** Lines moved to paths in the source records, by district or street block id. */
  fabricDetachedLines?: Record<string, VectorFabricDetachedLine[]>;
}
/** Work a run hands out: the caller plans it (here, or in workers) and passes the results back in job order. */
export type VectorUrbanDistrictRequest = PerimeterRequest;
type VectorUrbanSteps = Generator<PerimeterRequest, VectorCityDocument, PerimeterStreetPlan[] | PerimeterCellResult[]>;

export function generateVectorUrban(
  input: VectorCityDocument,
  settings: VectorUrbanSettings = DEFAULT_VECTOR_URBAN,
  continuation?: VectorUrbanContinuation,
  run?: VectorUrbanRun
): VectorCityDocument {
  const steps = vectorUrbanSteps(input, settings, continuation, run);
  let step = steps.next();
  while (!step.done) step = steps.next(planPerimeterRequest(step.value));
  return step.value;
}

/**
 * The open land by use of a town generated without it (`VectorUrbanRun.landUse: false`): the same land the urban pass
 * would have split round the finished town (ce-meshless-deferred-land-use.md §3). Undefined for a document with no
 * town, or no open land. The document is not changed.
 */
export function vectorUrbanLandUse(doc: VectorCityDocument): VectorLandUse | undefined {
  if (!doc.urban) return undefined;
  const { landUse: _old, ...environment } = doc.environment ?? { features: {}, hidden: [] },
    bare = doc.environment ? { ...doc, environment } : doc;
  return raiseVectorLandUse(bare, doc.urban.domain).environment?.landUse;
}

/** `doc` with the open land `vectorUrbanLandUse` split for it, or without any; its revision is kept (the land is the
 * town's dressing, not an input of it). */
export function withVectorLandUse(doc: VectorCityDocument, landUse: VectorLandUse | undefined): VectorCityDocument {
  const { landUse: _old, ...environment } = doc.environment ?? { features: {}, hidden: [] };
  return landUse
    ? { ...doc, environment: { ...environment, landUse } }
    : doc.environment
      ? { ...doc, environment }
      : doc;
}

/** Same result as `generateVectorUrban`; `plan` may compute the district plans anywhere, but must return them in
 * job order. Districts are independent (S2.2 ids), so the document does not depend on how they were split. */
export async function generateVectorUrbanAsync(
  input: VectorCityDocument,
  settings: VectorUrbanSettings,
  plan: (request: VectorUrbanDistrictRequest) => Promise<PerimeterStreetPlan[] | PerimeterCellResult[]>,
  continuation?: VectorUrbanContinuation,
  run?: VectorUrbanRun
): Promise<VectorCityDocument> {
  const steps = vectorUrbanSteps(input, settings, continuation, run);
  let step = steps.next();
  while (!step.done) {
    const results = await plan(step.value);
    if (results.length !== step.value.jobs.length) throw new Error("urban-district-plans");
    rememberPerimeterResults(step.value, results);
    run?.planned?.(step.value, results);
    step = steps.next(results);
  }
  return step.value;
}

/** Plans the districts of a regeneration of `input` with `plan` and keeps them here, without building the
 * document. A later dependency update on this thread then reuses every district it leaves unchanged. */
export async function prepareVectorUrbanPlans(
  input: VectorCityDocument,
  settings: VectorUrbanSettings,
  plan: (request: VectorUrbanDistrictRequest) => Promise<PerimeterStreetPlan[] | PerimeterCellResult[]>,
  /** Checked between requests; false stops early. */
  active: () => boolean = () => true
): Promise<void> {
  const steps = vectorUrbanSteps(input, settings);
  try {
    let step = steps.next();
    while (!step.done && active()) {
      const request = step.value,
        results = await plan(request);
      if (!active()) return;
      if (results.length !== request.jobs.length) throw new Error("urban-district-plans");
      rememberPerimeterResults(request, results);
      // Street blocks are the last plans; the steps after them only build the document.
      if (request.kind === "cells") return;
      step = steps.next(results);
    }
  } finally {
    steps.return(input);
  }
}

function* vectorUrbanSteps(
  input: VectorCityDocument,
  settings: VectorUrbanSettings,
  continuation?: VectorUrbanContinuation,
  run?: VectorUrbanRun
): VectorUrbanSteps {
  const timing = generationTiming(run?.timings),
    timed = (phase: string) => {
      timing(phase);
      // The document is cloned before the first span ends.
      run?.inspect?.(phase, doc);
    };
  assertVectorDocument(input);
  if (
    !["medieval", "medieval-facilities"].includes(settings.mode) ||
    !Number.isSafeInteger(settings.population) ||
    settings.population < 0 ||
    settings.population > 220000 ||
    settings.houseModelId !== "house:mediterranean" ||
    !Number.isFinite(settings.laneWidthMeters) ||
    settings.laneWidthMeters < 1.4 ||
    settings.laneWidthMeters > 6 ||
    !Number.isFinite(settings.laneSpacingMeters) ||
    settings.laneSpacingMeters < 15 ||
    settings.laneSpacingMeters > 100 ||
    !Number.isInteger(settings.maxLanes) ||
    settings.maxLanes < 0 ||
    settings.maxLanes > 64 ||
    !Number.isFinite(settings.clearanceMeters) ||
    settings.clearanceMeters < 0.2 ||
    settings.clearanceMeters > 5 ||
    typeof settings.allowExpansion !== "boolean" ||
    (settings.lotOccupancy !== undefined &&
      (!Number.isFinite(settings.lotOccupancy) || settings.lotOccupancy < 0.1 || settings.lotOccupancy > 1)) ||
    (settings.tanneryBends !== undefined && !["continuous", "leat"].includes(settings.tanneryBends))
  )
    throw new Error("invalid-urban-settings");
  // A roadside village is a village: a larger settlement is a town (ce-meshless-roadside-burgage-village.md §14.3).
  if (settings.plotFabric === "burgage-village" && settings.population > VILLAGE_MAX_POPULATION)
    throw new Error("urban-village-population");
  const doc = structuredClone(input);
  // The open land by use is split again round the finished town (U5b): suburbs and leats change it.
  if (doc.environment?.landUse) delete doc.environment.landUse;
  let kept:
    | { cleared: Record<string, number[]>; detachedLines: Record<string, VectorFabricDetachedLine[]> }
    | undefined;
  if (doc.urban) {
    const previous = doc.urban;
    if (
      previous.ownedPaths.some(
        id => doc.paths[id]?.origin !== "automatic" || doc.paths[id]?.editPolicy !== "editable"
      ) ||
      previous.ownedPlacements.some(
        id => doc.placements[id]?.origin !== "automatic" || doc.placements[id]?.editPolicy !== "editable"
      )
    )
      throw new Error("edited-urban");
    if (!matchesVectorUrbanFingerprint(doc, previous.adoptedFingerprint)) throw new Error("edited-urban");
    for (const id of previous.ownedPaths) delete doc.paths[id];
    for (const id of previous.ownedPlacements) delete doc.placements[id];
    // Cleared lots and detached lines are the user's; a fresh run of the same districts keeps them.
    if (doc.fabric && !continuation) {
      const records = [...Object.values(doc.fabric.districts), ...Object.values(doc.fabric.cells)];
      kept = {
        cleared: Object.fromEntries(
          Object.values(doc.fabric.cells)
            .filter(c => c.cleared?.length)
            .map(c => [c.id, c.cleared!])
        ),
        detachedLines: Object.fromEntries(
          records.filter(r => r.detachedLines?.length).map(r => [r.id, r.detachedLines!])
        )
      };
    }
    delete doc.fabric;
    doc.connections = previous.baseConnections;
    doc.generation = previous.baseGeneration;
    doc.context = previous.baseContext;
    delete doc.urban;
    doc.generation.inputRevision = doc.revision;
  }
  if (!doc.site || !doc.generation || doc.generation.inputRevision !== doc.revision)
    throw new Error("urban-skeleton-required");
  if (doc.context.townPlan) delete doc.context.townPlan.vacant;
  const baseGeneration = structuredClone(continuation?.baseGeneration ?? doc.generation),
    baseConnections = structuredClone(continuation?.baseConnections ?? doc.connections),
    baseContext = structuredClone(continuation?.baseContext ?? doc.context),
    basePaths = Object.keys(doc.paths).filter(id => !continuation?.ownedPaths.includes(id)),
    manual = Object.keys(doc.placements).filter(id => !continuation?.retainedPlacements.includes(id)),
    reasons: string[] = [];
  if (baseContext.townPlan) delete baseContext.townPlan.vacant;
  timed("source-validation-and-clone");
  const sourceSite = structuredClone(doc.site),
    required =
      settings.population === 0
        ? 0
        : settings.population === doc.site.descriptor?.burg.population
          ? doc.site.descriptor.burg.dwellings
          : getUrbanDwellings(settings.population);
  const requests =
    settings.mode === "medieval-facilities" && settings.population > 0
      ? facilityPlacementOrder(
          buildPopulationFacilityRequests(settings.population, {
            period: doc.context.historicalPeriod,
            port: !!doc.site.descriptor?.burg.port,
            culture: vectorTownCulture(vectorTownProfile(doc)),
            plots: isBurgageFabric(settings.plotFabric) || settings.plotFabric === "burgage-village",
            horseMills: economyHorseMills(doc.site.descriptor?.economy),
            mining: vectorMiningTown(doc, settings.population)
          })
            // The town's guildhall raised in its market place with the civic centre (plan W5c) is not placed again.
            .requests.filter(r => !(doc.placements[TOWN_GUILDHALL_ID] && r.id.endsWith(":guild:town")))
            // A hamlet keeps its smithy alone, if it has one (docs/plan/ce-meshless-burg-group-generation.md §5.2.5).
            .filter((r, _, all) => doc.context.settlementGroup !== "hamlet" || r === all.find(x => /smith/.test(x.id)))
        )
      : [];
  // programme-and-domain is reported in parts: the facility programme, the domain, and each reservation.
  timed("programme-and-domain/facility-programme");
  const domain = structuredClone(continuation?.domain ?? sourceSite.domain);
  // Expansion is a suburb within the synthetic input's known frame; source geometry is never stretched.
  // A roadside village grows along its roads, not by widening a round site (ce-meshless-roadside-burgage-village.md).
  const villageFabric = settings.plotFabric === "burgage-village";
  if (
    !continuation &&
    !villageFabric &&
    settings.allowExpansion &&
    sourceSite.kind === "synthetic" &&
    sourceSite.id === "synthetic-site" &&
    !Object.values(doc.paths).some(p => p.role === "wall" && (p.origin !== "automatic" || p.editPolicy === "fixed"))
  ) {
    const area = domain.reduce((n, p) => n + regionArea(p), 0),
      needed =
        required *
          95 *
          burgageLandFactor({ plotFabric: settings.plotFabric, buildingAppearanceProfile: vectorHousingCulture(doc) }) +
        requests.reduce(
          (n, r) => n + r.asset.minimumSite.reduce((n, p) => n + regionArea({ outer: p.outer, holes: [] }), 0) * 1.5,
          0
        ),
      scale = Math.min(
        1.4,
        Math.max(1, Math.sqrt(needed / Math.max(area, 1))),
        ...domain
          .flatMap(p => p.outer)
          .map(p =>
            Math.min(
              Math.abs(p[0] - sourceSite.center[0]) > 1e-9
                ? (doc.frame.extentMeters / 2 - 2) / Math.abs(p[0] - sourceSite.center[0])
                : Infinity,
              Math.abs(p[1] - sourceSite.center[1]) > 1e-9
                ? (doc.frame.extentMeters / 2 - 2) / Math.abs(p[1] - sourceSite.center[1])
                : Infinity
            )
          )
      );
    if (scale > 1) {
      for (const polygon of domain)
        for (const ring of [polygon.outer, ...polygon.holes])
          for (const p of ring) {
            p[0] = sourceSite.center[0] + (p[0] - sourceSite.center[0]) * scale;
            p[1] = sourceSite.center[1] + (p[1] - sourceSite.center[1]) * scale;
          }
      reasons.push("suburbs-expanded");
    }
  }
  doc.site.domain = domain;
  const protectedRegions = [
    ...featureReservations(doc),
    // The open ground before the castle: no house stands there (castle overhaul, 2026-11-27).
    ...vectorCastleGlacis(doc),
    ...Object.values(doc.regions)
      .filter(r => r.kind !== "district")
      .map(r => ({ outer: r.outer, holes: r.holes }))
  ];
  const organicMode =
    (settings.mode === "medieval" || settings.mode === "medieval-facilities") &&
    settings.maxLanes > 0 &&
    (!continuation || continuation.fabricDraw !== undefined) &&
    run?.housingAttempts === undefined;
  // A house detached from fabric records is occupancy for the CE plan; cutting it out would give its whole
  // skeleton block a hole, and a block with holes holds no CE district.
  let detachedLines = continuation?.fabricDetachedLines ?? kept?.detachedLines ?? {};
  /** The roads the user made of the plan's own lines, while the plan still draws those lines. */
  const ownLines = new Set(Object.values(detachedLines).flatMap(list => list.map(l => l.pathId)));
  const deriveLaneBlocks = () =>
    deriveVectorBlocks(
      {
        ...doc,
        // A road detached from fabric records lies inside its block: cutting the block would give it a hole.
        paths: Object.fromEntries(Object.entries(doc.paths).filter(([, p]) => !(organicMode && ownLines.has(p.id)))),
        placements: Object.fromEntries(
          Object.entries(doc.placements).filter(
            ([id, p]) => !continuation?.retainedPlacements.includes(id) && !(organicMode && isDetachedFabricHouse(p))
          )
        )
      },
      protectedRegions
    );
  const { walls, inside } = vectorTownBounds(doc, sourceSite);
  const radius = Math.max(
    ...(sourceSite.edge ?? sourceSite.domain)
      .flatMap(p => p.outer)
      .map(p => Math.hypot(p[0] - sourceSite.center[0], p[1] - sourceSite.center[1]))
  );
  // A roadside village has no round site: its core reaches part way out along its roads, first as the plan expects
  // them to run, then as they were laid (ce-meshless-roadside-burgage-village.md V5).
  let villageCore = villageFabric ? VILLAGE_CORE_SHARE * villageReachMeters(required) : 0;
  const planCore = !walls.length && doc.context.townPlan?.core?.length ? doc.context.townPlan.core : undefined,
    inPlanCore = planCore && indexedContains(planCore),
    // A town in uneven blocks lays its works beside its roads as one with a wall does: its edge stands for the wall.
    ownEdge = planCore && organicMode && settings.mode === "medieval-facilities" && !continuation,
    pastEdge = walls.length || ownEdge ? inside : undefined;
  const core = (p: Point) =>
    inPlanCore
      ? inPlanCore(p)
      : walls.length
        ? inside(p)
        : Math.hypot(p[0] - sourceSite.center[0], p[1] - sourceSite.center[1]) <
          (villageFabric ? villageCore : radius * 0.65);
  timed("programme-and-domain/domain-and-walls");
  // The tanners' row is reserved on the bank below the town before the street plan, so streets and lots keep off it.
  const tanneryRow =
    !continuation && organicMode && settings.mode === "medieval-facilities"
      ? reserveTanneryRow(
          doc,
          requests,
          core,
          anchors => joinVectorGenerationAnchors(doc, anchors),
          settings.tanneryBends ?? "continuous"
        )
      : { placed: [], unplaced: [], lanes: [], leats: [], islands: [] };
  timed("programme-and-domain/tannery-row");
  // A windmill downwind of the tanners' row would take its smell into the flour: those mills are sited again, before
  // the houses are laid round them (docs/plan/ce-windmill-siting.md W2).
  const stench = tanneryRow.placed.flatMap(id => (doc.placements[id] ? [doc.placements[id].site.outer] : []));
  if (stench.length && doc.environment?.landmarks?.windmills.length) {
    const siting = vectorWindmillSiting(doc, stench),
      had = doc.environment.landmarks.windmills.length;
    if (doc.environment.landmarks.windmills.some(m => !siting.clearsStench(m.center))) {
      const resited = raiseVectorOpenLandmarks(doc, deriveVectorBlocks(doc), { stench });
      if (!validateVectorOpenLandmarks(resited.document).length) {
        doc.environment = resited.document.environment;
        if (resited.placed < had) reasons.push("windmill-unplaced");
      }
    }
  }
  // Ropewalks beside the roads out of the gates (docs/plan/ce-outskirts-workshop-sizes.md S1), laid as the tanners'
  // row is: the street plan keeps off them.
  const ropewalks =
    !continuation &&
    organicMode &&
    settings.mode === "medieval-facilities" &&
    (ownEdge || Object.values(doc.paths).some(p => p.role === "wall"))
      ? // A coastal town's wall is open to the shore and makes no circuit: the ropewalks close it themselves.
        reserveRopewalks(doc, requests, pastEdge)
      : { placed: [], sites: [], unplaced: [] };
  for (const site of ropewalks.sites) protectedRegions.push(structuredClone(site));
  timed("programme-and-domain/ropewalks");
  // Kiln works (lime and tile yards, potters) past the houses along those roads, apart, as many as the map shows; the
  // rest lie beyond its edge (ce-outskirts-workshop-sizes.md §8.15).
  const edgeWorks =
    !continuation &&
    organicMode &&
    settings.mode === "medieval-facilities" &&
    (ownEdge || Object.values(doc.paths).some(p => p.role === "wall"))
      ? reserveEdgeWorks(doc, requests, pastEdge)
      : { placed: [], sites: [], offMap: [] };
  for (const site of edgeWorks.sites) protectedRegions.push(structuredClone(site));
  timed("programme-and-domain/edge-works");
  // A mining town's shafts, dressing floors and furnaces on ground of their own (docs/plan/ce-meshless-mining-town.md).
  const miningWorks =
    !continuation && organicMode && requests.some(isMiningWorks)
      ? reserveMiningWorks(
          doc,
          requests,
          protectedRegions,
          anchors => joinVectorGenerationAnchors(doc, anchors),
          walls.length ? inside : undefined
        )
      : { placed: [], sites: [], lanes: [], offMap: [] };
  for (const site of miningWorks.sites) protectedRegions.push(structuredClone(site));
  timed("programme-and-domain/mining-works");
  // The street plan keeps off the yards and their revetments.
  // A little wider than the yards themselves: a lane ending on the block's edge, rounded to the centimetre, must not
  // reach into a yard.
  for (const id of tanneryRow.placed)
    for (const r of doc.placements[id].building!.reserved) {
      const c = polygonCentroid(r.outer),
        size = Math.sqrt(regionArea(r)),
        k = 1 + 0.6 / Math.max(1, size);
      protectedRegions.push({
        outer: r.outer.map((q): Point => [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k]),
        holes: []
      });
    }
  protectedRegions.push(...tanneryRow.islands);
  timed("programme-and-domain/reservation-margins");
  let blocks = deriveLaneBlocks();
  timed("base-blocks");
  const ownedPaths: string[] = [...(continuation?.ownedPaths ?? [])];
  ownedPaths.push(...tanneryRow.lanes, ...tanneryRow.leats, ...miningWorks.lanes);
  run?.progress?.("lanes");
  const laneStarted = performance.now();
  // Frontage-rooted cul-de-sacs follow free land; no cells, vertex snapping or global grid.
  // Length follows the block, not two lot-depths, so a small lane budget still fronts the interior.
  const laneCandidates: {
    block: (typeof blocks)[number];
    pathId: string;
    depth: number;
    anchor: ReturnType<typeof nearestRoadAnchor>;
    origin: Point;
    normal: Point;
    tangent: Point;
    start: Point;
    end: Point;
  }[] = [];
  // The CE perimeter plan lays out its own streets; straight lanes are only for the other modes.
  if (!continuation && !organicMode)
    for (const block of blocks) {
      if (!block.reachable) continue;
      for (const f of block.frontage) {
        const tangent: Point = [(f.to[0] - f.from[0]) / f.lengthMeters, (f.to[1] - f.from[1]) / f.lengthMeters];
        for (
          let offset = settings.laneSpacingMeters / 2;
          offset + 2 < f.lengthMeters;
          offset += settings.laneSpacingMeters
        ) {
          const p: Point = [f.from[0] + tangent[0] * offset, f.from[1] + tangent[1] * offset];
          let normal: Point = [-tangent[1], tangent[0]];
          if (!containsRegion([block], [p[0] + normal[0] * 0.1, p[1] + normal[1] * 0.1]))
            normal = [-normal[0], -normal[1]];
          const insideAt = (d: number) => containsRegion([block], [p[0] + normal[0] * d, p[1] + normal[1] * d]);
          if (!insideAt(20)) continue;
          let lo = 20,
            hi = 40;
          while (hi <= 2000 && insideAt(hi)) {
            lo = hi;
            hi *= 2;
          }
          hi = Math.min(hi, 2000);
          if (insideAt(hi)) lo = hi;
          else
            while (hi - lo > 2) {
              const mid = (lo + hi) / 2;
              if (insideAt(mid)) lo = mid;
              else hi = mid;
            }
          if (lo < 20) continue;
          const anchor = nearestRoadAnchor(doc.paths[f.pathId], p);
          laneCandidates.push({
            block,
            pathId: f.pathId,
            depth: lo,
            anchor,
            origin: p,
            normal,
            tangent,
            start: evaluateAnchor(doc.paths[f.pathId], anchor),
            end: [p[0] + normal[0] * (lo - 3), p[1] + normal[1] * (lo - 3)]
          });
        }
      }
    }
  laneCandidates.sort((a, b) => b.depth - a.depth || a.pathId.localeCompare(b.pathId));
  const mouths: Point[] = [];
  let laneTrials = 0;
  const houseAsset =
    settings.population > 0
      ? bvFacilityAsset(settings.houseModelId, [{ id: "main", position: [0, 0, 4], normalXZ: [0, 1], clearWidth: 1.1 }])
      : undefined;
  timed("lane-candidates");
  const blockUse = (b: { outer: Point[]; holes: Point[][] }) => {
    const center = polygonCentroid(b.outer);
    return settings.mode === "medieval"
      ? ("residential" as const)
      : waterDistance(doc, [b]) <= 50
        ? ("river" as const)
        : !core(center)
          ? ("hazard" as const)
          : Math.hypot(center[0] - sourceSite.center[0], center[1] - sourceSite.center[1]) <
              Math.sqrt(domain.reduce((n, p) => n + regionArea(p), 0)) * 0.2
            ? ("commerce" as const)
            : ("craft" as const);
  };
  const searchStats: UrbanSearchStats = { regionMs: 0, curveMs: 0 };
  const facilityLimits = {
    totalAttempts: run?.facilityAttempts ?? FACILITY_SEARCH_LIMITS.totalAttempts,
    requestAttempts: run?.requestAttempts ?? FACILITY_SEARCH_LIMITS.requestAttempts
  };
  const ownedPlacements: string[] = [
      ...(continuation?.retainedPlacements ?? []),
      ...ropewalks.placed,
      ...edgeWorks.placed,
      ...miningWorks.placed
    ],
    unplacedFacilities: NonNullable<VectorCityDocument["urban"]>["report"]["unplacedFacilities"] = [];
  let facilityAttempts = 0;
  /** Facilities first, each on a frontage of its use, then the retries a capped search left over. */
  const placeFacilities = (packer: ReturnType<typeof createUrbanPacker>) => {
    const facilityStarted = performance.now();
    const missReason = (request: (typeof requests)[number]): "river" | "district" | "space" =>
      request.riverbankMaxDistanceMeters !== undefined && !allVectorWater(doc).length
        ? "river"
        : request.zone === "outskirts"
          ? "district"
          : "space";
    for (const [requestIndex, request] of requests.entries()) {
      run?.progress?.("facilities", requestIndex, requests.length);
      if (ownedPlacements.includes(`urban:${request.id}`)) continue;
      const room = facilityLimits.totalAttempts - facilityAttempts;
      if (ownedPlacements.length >= 1500 || room <= 0) {
        unplacedFacilities.push({ id: request.id, reason: "unsearched" });
        continue;
      }
      const result = packer.place(request, "facility", Math.min(facilityLimits.requestAttempts, room));
      facilityAttempts += result.attempts;
      if (result.placement) {
        result.placement.building!.pool = facilityUseOf(request);
        ownedPlacements.push(result.placement.id);
      } else unplacedFacilities.push({ id: request.id, reason: result.incomplete ? "budget" : missReason(request) });
    }
    const retryIds = unplacedFacilities.filter(item => item.reason === "budget").map(item => item.id);
    // A short shared reserve revisits capped requests. It does not let one request spend the rest of the budget.
    const retryCeiling = Math.min(facilityLimits.totalAttempts, facilityAttempts + 4000);
    let stalls = 0;
    while (retryIds.length && facilityAttempts < retryCeiling && ownedPlacements.length < 1500) {
      if (stalls >= retryIds.length) break;
      const id = retryIds[0];
      const request = requests.find(item => item.id === id);
      if (!request) break;
      const result = packer.place(request, "facility", Math.min(40, retryCeiling - facilityAttempts));
      facilityAttempts += result.attempts;
      if (result.placement) {
        result.placement.building!.pool = facilityUseOf(request);
        ownedPlacements.push(result.placement.id);
        const index = unplacedFacilities.findIndex(item => item.id === id);
        if (index >= 0) unplacedFacilities.splice(index, 1);
        retryIds.shift();
        stalls = 0;
      } else if (!result.incomplete) {
        const row = unplacedFacilities.find(item => item.id === id);
        if (row) row.reason = missReason(request);
        retryIds.shift();
        stalls = 0;
      } else if (result.attempts === 0) {
        retryIds.shift();
        stalls++;
      } else {
        retryIds.push(retryIds.shift()!);
        stalls = 0;
      }
    }
    if (run?.profile) run.profile.facilityMs = performance.now() - facilityStarted;
  };
  const facilityFabric = organicMode && settings.mode === "medieval-facilities";
  let organic: VectorPerimeterPlan | undefined, village: VillagePerimeter | undefined;
  if (organicMode && villageFabric) {
    village = planVillagePerimeter(doc, required, {
      lotOccupancy: settings.lotOccupancy ?? 1,
      protectedRegions,
      hamlet: doc.context.settlementGroup === "hamlet",
      // Workshops take tofts of their own: one each, two for a large hall or inn (plan §5.5). No row gives them more
      // than half its tofts, so half as many again are laid for the rows to hold them.
      facilityPlots:
        requests
          .filter(
            r =>
              !isWetTannery(r) &&
              !tanneryRow.unplaced.some(u => u.id === r.id) &&
              !ropewalks.placed.includes(`urban:${r.id}`) &&
              !edgeWorks.placed.includes(`urban:${r.id}`) &&
              !isMiningWorks(r)
          )
          .reduce((n, r) => n + (/:(guild|inn|hall)/.test(r.id) ? 2 : 1), 0) * VILLAGE_FACILITY_ROOM
    });
    ownedPaths.push(...village.lanePaths);
    villageCore = VILLAGE_CORE_SHARE * village.reach;
    // The town's land is the village's own: its workshops stand on its tofts, beyond the centre's small site.
    // Kept as separate pieces: their union may touch itself where two blocks meet at a corner.
    domain.push(...structuredClone(village.land));
    organic = { ...joinPerimeterPlan(doc, village.districts, settings), plotFabric: "burgage-village", village: true };
  } else if (organicMode) {
    for (;;) {
      const { context, jobs } = perimeterJobs(doc, blocks, settings, ownLines);
      const streets = (yield { kind: "streets", context, jobs }) as PerimeterStreetPlan[];
      const cells = (yield {
        kind: "cells",
        context,
        jobs: perimeterCellJobs(context, streets)
      }) as PerimeterCellResult[];
      const laid = assemblePerimeterDistricts(streets, cells),
        carried = carriedDetachedLines(
          doc,
          laid.map(d => d.district),
          detachedLines
        );
      detachedLines = carried.lines;
      if (!carried.lost.length) {
        organic = joinPerimeterPlan(doc, laid, settings, ownLines);
        break;
      }
      // The blocks were laid out otherwise and no longer draw a street the user made a road of: it stays as a road of
      // the town, and the blocks are laid out again round it. Each round leaves fewer of the plan's own lines.
      for (const id of carried.lost) ownLines.delete(id);
      blocks = deriveLaneBlocks();
    }
  }
  // The edge of a town in uneven blocks turns its back on the fields: no door opens onto a street along them, which is
  // kept only where it joins others.
  const outskirts =
    organic && doc.context.townPlan && !walls.length ? townOutskirts(doc, organic.districts, ownLines) : undefined;
  if (organic && outskirts) organic = { ...organic, districts: withBackStreets(organic.districts, outskirts) };
  const adoptLane = (
    points: Point[],
    anchor: (typeof laneCandidates)[number]["anchor"],
    parentId: string,
    block: (typeof laneCandidates)[number]["block"]
  ) => {
    const cleaned: Point[] = [];
    for (const point of points) {
      const previous = cleaned.at(-1);
      if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > 0.05) cleaned.push(point);
    }
    if (cleaned.length < 2) return false;
    let id = `urban-lane:${ownedPaths.length}`;
    while (doc.paths[id]) id += "x";
    try {
      const lane = {
        id,
        revision: 0,
        role: "road" as const,
        origin: "automatic" as const,
        editPolicy: "editable" as const,
        source: curveSource(cleaned, "polyline", false),
        width: { leftMeters: settings.laneWidthMeters / 2, rightMeters: settings.laneWidthMeters / 2, stations: [] }
      };
      const surface = pathSurface(lane),
        allowed = regionBoolean([block], [pathSurface(doc.paths[parentId])], "union");
      // The mouth can cover a few square meters of the next block. A lane that misses its own block is larger.
      const outside = regionBoolean([surface], allowed, "difference").reduce((n, p) => n + regionArea(p), 0);
      if (outside > 20) return false;
      if (
        Object.values(doc.paths)
          .filter(p => p.role === "road" && p.id !== parentId)
          .some(p => regionsOverlap([surface], [pathSurface(p)], 1e-5))
      )
        return false;
      doc.paths[id] = lane;
    } catch {
      return false;
    }
    joinVectorGenerationAnchors(doc, [anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
    ownedPaths.push(id);
    mouths.push(cleaned[0]);
    return true;
  };
  const tooClose = (p: Point) =>
    mouths.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < settings.laneSpacingMeters * 0.5);
  if (!organic)
    for (const candidate of laneCandidates) {
      if (ownedPaths.length >= settings.maxLanes || laneTrials >= settings.maxLanes * 8) break;
      if (tooClose(candidate.start)) continue;
      laneTrials++;
      adoptLane([candidate.start, candidate.end], candidate.anchor, candidate.pathId, candidate.block);
    }
  if (run?.profile) run.profile.lanesMs = performance.now() - laneStarted;
  timed("ce-perimeter-plan-and-native-connections");
  rebuildRoadGraph(doc);
  timed("road-graph");
  blocks = organic ? organic.blocks : deriveLaneBlocks();
  const planned = blocks.map(b => {
    const center = polygonCentroid(b.outer);
    return {
      id: b.id,
      core: core(center),
      use: blockUse(b),
      inside: inside(center),
      polygon: { outer: b.outer, holes: b.holes }
    };
  });
  const districtOfCell = new Map(organic?.districts.flatMap(d => d.cells.map(c => [c.id, d.id] as const)));
  // The economic wards of the town's districts, by the mesh editor's ward mix (P6g).
  // An open town's ward mix takes its whole land, as the mesh editor's takes every urban cell, so its slums lie at its
  // edge and its park may stand there (P9e-4); the shanty then lies beyond its land, as beyond the mesh editor's
  // town radius. A roadside village keeps its core.
  const openWards = !walls.length && !villageFabric,
    wards = assignVectorWards(doc, openWards ? planned.map(p => ({ ...p, core: p.inside })) : planned, {
      // A fort, which has no shanty, is the compound engine's (burg-group plan G2).
      shanty: wantsShanty(doc),
      cityRadiusMeters: openWards ? radius : radius * 0.65,
      ...(outskirts ? { atEdge: (id: string) => outskirts.open(districtOfCell.get(id) ?? "") } : {})
    });
  let districts = planned.map(({ core: _core, ...d }) => {
    const ward = wards.get(d.id);
    return ward ? { ...d, ...ward } : d;
  });
  timed("wards");
  const pathIds = Object.keys(doc.paths),
    checkpoints: NonNullable<VectorCityDocument["urban"]>["checkpoints"] = [];
  const checkpoint = (id: VectorStage, ids: string[], paths = pathIds) => {
    // Fabric houses are adopted and shown with the housing stage only.
    const a = allocateVectorResidents(doc, ids, required, settings.population, id === "housing");
    checkpoints.push({
      id,
      pathIds: paths,
      placementIds: [...ids],
      capacityDwellings: a.capacity,
      assignedDwellings: a.assignedDwellings,
      assignedPopulation: a.assignedPopulation,
      unplacedPopulation: a.unplacedPopulation
    });
  };
  checkpoint(
    "inputs",
    manual,
    basePaths.filter(id => !Object.hasOwn(baseGeneration.pathRevisions, id))
  );
  checkpoint("skeleton", manual, basePaths);
  checkpoint("regions", manual, basePaths);
  checkpoint("blocksAndLanes", manual);
  timed("districts-and-checkpoints");
  const housingLimits = {
    totalAttempts: run?.housingAttempts ?? HOUSING_SEARCH_LIMITS.totalAttempts,
    requestAttempts: run?.housingAttempts ?? HOUSING_SEARCH_LIMITS.requestAttempts
  };
  const packer = organic
    ? undefined
    : createUrbanPacker(
        doc,
        blocks,
        settings,
        core,
        new Map(districts.map(d => [d.id, d.use])),
        facilityLimits,
        searchStats
      );
  // Population facilities are larger than houses: each takes a run of whole CE lots of one street block, and the
  // houses then fill every other lot, so facilities close up to their neighbours lot line to lot line.
  let facilityCells = new Set<string>();
  if (facilityFabric && organic) {
    const started = performance.now();
    // Facilities kept from before an edit follow the new plan's lines, or are placed again.
    for (const id of refitRetainedFacilities(doc, organic, continuation?.retainedPlacements ?? [])) {
      const at = ownedPlacements.indexOf(id);
      if (at >= 0) ownedPlacements.splice(at, 1);
    }
    // Burgage plots take facilities on whole plots (docs/plan/ce-burgage-plot-fabric.md B3); compact lots as before.
    const facilityRequests = requests.filter(
        r =>
          !ownedPlacements.includes(`urban:${r.id}`) &&
          !tanneryRow.unplaced.some(u => u.id === r.id) &&
          !ropewalks.unplaced.some(u => u.id === r.id) &&
          !edgeWorks.offMap.some(u => u.id === r.id) &&
          !isMiningWorks(r)
      ),
      // A park ward stays a lawn (P7c); its lots never take a facility.
      barred = (id: string) => !villageFabric && wards.get(id)?.ward === "park",
      lots = organic.plotFabric
        ? placeFacilitiesOnPlots(doc, organic, facilityRequests, core, tanneryRow.placed, barred)
        : placeFacilitiesOnLots(doc, organic, facilityRequests, core, tanneryRow.placed, barred, {
            ...(isCompactV2Fabric(settings.plotFabric) || isSubdividedFabric(settings.plotFabric)
              ? { compactV2: true }
              : {}),
            ...(planCore ? { spill: inside } : {})
          });
    unplacedFacilities.push(...tanneryRow.unplaced, ...ropewalks.unplaced, ...edgeWorks.offMap, ...miningWorks.offMap);
    ownedPlacements.push(...lots.placed);
    unplacedFacilities.push(...lots.unplaced);
    facilityCells = lots.cells;
    // Facilities kept from before an edit keep the street block they stand in recorded too.
    for (const id of continuation?.retainedPlacements ?? []) {
      const p = doc.placements[id];
      if (!p?.building?.entrances.some(e => e.fabricLine !== undefined)) continue;
      for (const d of organic.districts)
        for (const c of d.cells) if (pointInPolygon(polygonCentroid(p.site.outer), c.ring)) facilityCells.add(c.id);
    }
    if (run?.profile) run.profile.facilityMs = performance.now() - started;
  } else if (packer) placeFacilities(packer);
  const facilities = ownedPlacements.filter(id => doc.placements[id].building?.kind === "facility"),
    // A shop-house's rear works is its facility's second building, reported once (docs/plan/ce-town-trade-rear-works.md).
    reported = facilities.filter(id => !isRearWorks(doc.placements[id]));
  // Trade workhomes take their street fronts once their places are known (docs/plan/bv-workhome-facade-variation.md W3).
  // One kept from before an edit keeps what it was saved with, a Codex study included.
  dressWorkhomes(
    doc,
    facilities.filter(id => !continuation?.retainedPlacements?.includes(id))
  );
  if (settings.mode === "medieval-facilities") checkpoint("facilities", [...manual, ...facilities]);
  timed("facilities");
  const facilityLand = organic ? [] : deriveVectorBlocks(doc, protectedRegions),
    housingPacker = organic
      ? undefined
      : createUrbanPacker(doc, facilityLand, settings, core, new Map(), housingLimits, searchStats);
  let remaining =
    required - [...manual, ...ownedPlacements].reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0);
  let housingAttempts = 0;
  let housingStop: VectorUrbanProfile["housingStop"] = remaining > 0 ? "frontage" : "demand-met";
  const housingStarted = performance.now();
  const suburbanLots = vectorSuburbanLots(
      doc,
      (id: string) => wards.get(id)?.ward === "shanty",
      tanneryRow.placed.flatMap(id => (doc.placements[id] ? [doc.placements[id].site.outer] : []))
    ),
    ribbon = !sourceSite.descriptor?.urbanMorphology && vectorApproachBands(doc).bands.length > 0,
    // A town whose wall holds a share of it (P9h-3) builds its residential outskirts and its roadside beyond them to
    // the demand, as the mesh editor's outskirts cells: they are its own land, not a ribbon raised whatever the demand.
    outsideBlocks = vectorWallOutskirts(doc)
      ? new Set<string>()
      : new Set(districts.filter(d => !d.inside).map(d => streetBlockOf(d.id))),
    commercePlan = organic ? vectorCommercePlan(doc) : null,
    // An FMG burg with an urban-morphology profile builds its outside budget along its growth regions (P9e-2).
    growthPlan = organic ? vectorGrowthPlan(doc) : undefined,
    growthBudget = Object.fromEntries((growthPlan?.regions ?? []).map(r => [r.id, r.budget])),
    wallLines = Object.values(doc.paths)
      .filter(p => p.role === "wall")
      .map(p => samplePath(p).map(q => q.point)),
    wallDistance = (p: Point) => Math.min(...wallLines.map(w => nearestOnPolyline(p, w).dist)),
    growth = growthPlan && {
      region: (polygon: Point[], spare?: boolean) =>
        vectorGrowthRegionOf(growthPlan, polygon, wallDistance, !spare, id => (growthBudget[id] ?? 0) > 0)?.id,
      budget: growthBudget,
      reach: (polygon: Point[]) => wallDistance(polygonCentroid(polygon))
    };
  if (organic && remaining > 0) {
    const compactV2 = isCompactV2Fabric(settings.plotFabric) || isSubdividedFabric(settings.plotFabric);
    const placed = placeVectorPerimeterHouses(
      doc,
      organic,
      remaining,
      inside,
      continuation?.fabricDraw,
      continuation?.fabricCleared ?? kept?.cleared,
      detachedLines,
      settings.lotOccupancy ?? 1,
      id => wardHeightKind(wards.get(id)?.ward),
      // The shanty, and (on legacy fabrics) the roadside ribbon beyond the wall, stand whatever the demand (P6h, P7a).
      // On compact-v2, outside ribbon houses are built only when the walled interior overflows, avoiding surplus suburbs
      // while empty land sits inside the wall.
      id => wards.get(id)?.ward === "shanty" || (!compactV2 && ribbon && outsideBlocks.has(id)),
      // A park ward holds no house while the rest of the town houses the demand; its block becomes the park's
      // lawn (P7c). A town short of room builds on it in the second pass instead.
      (id, polygon, residential, spare) =>
        // A village's tofts are all homes; its green is its open space (ce-meshless-roadside-burgage-village.md V5).
        (residential || villageFabric || wards.get(id)?.ward !== "park") &&
        // The market ground inside the main gate of a town with approach commerce stays open (P9f).
        !inMarketFunnel(commercePlan, polygon) &&
        (outskirts && !growth
          ? // Its edge thins out by its own rules; the stench of the tanners' yards keeps houses off as elsewhere.
            suburbanLots(id, polygon, true, spare) &&
            (residential || outskirts.keeps(districtOfCell.get(id) ?? "", polygon, inside(polygonCentroid(polygon))))
          : suburbanLots(id, polygon, residential, spare) &&
            (residential ||
              !outskirts ||
              !inside(polygonCentroid(polygon)) ||
              outskirts.keeps(districtOfCell.get(id) ?? "", polygon, true))),
      facilityCells,
      growth,
      outskirts && { ...outskirts, keepsCell: id => wards.get(id)?.ward === "park" }
    );
    reattachFabricEntrances(doc);
    if (outskirts) trimTownDeadEnds(doc, outskirts);
    housingAttempts = organic.houses.length;
    remaining -= placed.dwellings;
    housingStop = remaining > 0 ? "frontage" : "demand-met";
  }
  if (!organic && remaining > 0 && houseAsset) {
    const asset = houseAsset;
    for (let n = 0; remaining > 0; n++) {
      if (n % 16 === 0) run?.progress?.("housing", required - remaining, required);
      if (ownedPlacements.length >= 1500) {
        housingStop = "placement-cap";
        break;
      }
      const room = housingLimits.totalAttempts - housingAttempts;
      if (room <= 0) {
        housingStop = "budget";
        break;
      }
      const result = housingPacker!.place({ id: `housing:${n}`, asset }, "housing", room);
      housingAttempts += result.attempts;
      if (!result.placement) {
        housingStop = result.incomplete ? "budget" : "frontage";
        break;
      }
      result.placement.building!.districtId =
        districts.find(d => containsRegion([d.polygon], result.placement!.position))?.id ??
        result.placement.building!.districtId;
      ownedPlacements.push(result.placement.id);
      remaining -= result.placement.building!.dwellings;
    }
    if (remaining <= 0) housingStop = "demand-met";
  }
  if (run?.profile) run.profile.housingMs = performance.now() - housingStarted;
  timed("housing-placement");
  // The edge's street blocks left without a house go back to the fields, their parcels with them.
  if (outskirts && organic && doc.fabric) {
    const land = townEdgeLand(doc, organic.districts, outskirts, blocks, id => wards.get(id)?.ward === "park"),
      { vacant } = land,
      outlines = new Map(land.parcels.map(b => [b.id, b.outer]));
    blocks = land.parcels;
    districts = districts.flatMap(d => {
      const outer = outlines.get(d.id);
      return outer ? [{ ...d, polygon: { ...d.polygon, outer } }] : [];
    });
    if (vacant.length) doc.context.townPlan = { ...doc.context.townPlan!, vacant };
  }
  const all = [...manual, ...facilities, ...ownedPlacements.filter(id => !facilities.includes(id))].sort(
    (a, b) => Number(inside(doc.placements[b].position)) - Number(inside(doc.placements[a].position))
  );
  checkpoint("housing", all);
  const parks = organic
    ? village
      ? village.green
        ? [village.green]
        : []
      : layoutVectorParks(doc, districts, id => {
          const c = doc.fabric?.cells[id];
          return !facilityCells.has(id) && (!c || c.houses.offsets.length === c.detached.length);
        })
    : [];
  timed("parks");
  // Water points stand after the houses, the market and the parks: none takes a dwelling or a street (P7d).
  const wells = organic ? layoutVectorWells(doc, districts) : [];
  timed("wells");
  const allocation = allocateVectorResidents(doc, all, required, settings.population, true);
  if (allocation.unplacedDwellings)
    reasons.push(
      housingStop === "budget" || housingStop === "placement-cap"
        ? "housing-search-budget"
        : "housing-capacity-shortfall"
    );
  if (unplacedFacilities.some(item => item.reason === "space" || item.reason === "river" || item.reason === "district"))
    reasons.push("facility-space-shortfall");
  if (unplacedFacilities.some(item => item.reason === "budget" || item.reason === "unsearched"))
    reasons.push("facility-search-starved");
  if (manual.some(id => !doc.placements[id].building && doc.placements[id].display?.dwellings === undefined))
    reasons.push("manual-capacity-unverified");
  if (packer?.budgetExceeded() || housingPacker?.budgetExceeded() || (!organic && ownedPlacements.length >= 1500))
    reasons.push("placement-budget");
  if (run?.profile) {
    run.profile.facilityAttempts = facilityAttempts;
    run.profile.housingAttempts = housingAttempts;
    run.profile.regionMs = searchStats.regionMs;
    run.profile.curveMs = searchStats.curveMs;
    run.profile.starvedFacilities = unplacedFacilities.filter(item => item.reason === "unsearched").length;
    run.profile.cappedFacilities = unplacedFacilities.filter(item => item.reason === "budget").length;
    run.profile.housingStop = housingStop;
  }
  run?.progress?.("validation");
  timed("population-allocation");
  const fabricDwellings = (inner: boolean) =>
    Object.values(doc.fabric?.cells ?? {})
      .filter(c => !!c.inside === inner)
      .reduce((n, c) => n + c.houses.dwellings.reduce((m, d, i) => m + (c.detached.includes(i) ? 0 : d), 0), 0);
  const residualLand = organic
    ? vectorPerimeterResidual(doc, blocks)
    : deriveVectorBlocks(doc, protectedRegions).map(b => ({ outer: b.outer, holes: b.holes }));
  timed("residual-land");
  doc.site = sourceSite;
  doc.context.targetPopulation = settings.population;
  // The open land by use round the finished town and its suburbs (U5b), unless the caller adds it later.
  if (run?.landUse !== false) {
    const used = raiseVectorLandUse(doc, domain).environment?.landUse;
    if (used) doc.environment = { features: {}, hidden: [], ...doc.environment, landUse: used };
    timed("land-use");
  }
  doc.revision++;
  doc.generation = { ...doc.generation!, blocks, inputRevision: doc.revision };
  doc.urban = {
    algorithm: vectorUrbanAlgorithm(settings),
    inputRevision: doc.revision,
    settings: structuredClone(settings),
    baseGeneration,
    baseConnections,
    baseContext,
    domain,
    // Organic blocks are shared with the plan cache; the document owns its own copy.
    laneBlocks: organic ? structuredClone(blocks) : blocks,
    residualLand,
    districts,
    ...(parks.length ? { parks } : {}),
    ...(wells.length ? { wells } : {}),
    ...(growthPlan
      ? (() => {
          const absorbed = vectorAbsorbedBlocks(
            doc,
            districts.filter(d => d.id === streetBlockOf(d.id))
          );
          const record = vectorGrowthRecord(growthPlan, growthBudget, absorbed.ids);
          return { growth: absorbed.reason ? { ...record, reasons: [...record.reasons, absorbed.reason] } : record };
        })()
      : {}),
    ownedPaths,
    ownedPlacements,
    adoptedFingerprint: vectorUrbanFingerprint(doc),
    checkpoints,
    assignments: allocation.assignments,
    report: {
      targetPopulation: settings.population,
      requiredDwellings: required,
      capacityDwellings: allocation.capacity,
      assignedDwellings: allocation.assignedDwellings,
      unplacedDwellings: allocation.unplacedDwellings,
      assignedPopulation: allocation.assignedPopulation,
      unplacedPopulation: allocation.unplacedPopulation,
      mixedDwellings: facilities.reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0),
      capacityInside:
        all
          .filter(id => inside(doc.placements[id].position))
          .reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0) + fabricDwellings(true),
      capacityOutside:
        all
          .filter(id => !inside(doc.placements[id].position))
          .reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0) + fabricDwellings(false),
      // A facility kept from an edit of a town planned with an earlier request set (another staffing) still counts.
      requiredFacilities: requests.length + reported.filter(id => !requests.some(r => `urban:${r.id}` === id)).length,
      placedFacilities: reported.length,
      provisionalFacilities: reported.filter(id => doc.placements[id].building!.provenance === "provisional").length,
      unplacedFacilities,
      housingBuildings:
        ownedPlacements.length -
        facilities.length +
        Object.values(doc.fabric?.cells ?? {}).reduce((n, c) => n + c.houses.offsets.length - c.detached.length, 0),
      reasons
    }
  };
  if (checkpoints.map(c => c.id).join() !== vectorUrbanStages(settings.mode).join()) throw new Error("urban-stages");
  timed("ledger-and-fingerprint");
  assertVectorDocument(doc);
  timed("final-validation");
  // A town generated wider than its map is cut to it (docs/plan/ce-meshless-widened-frame.md §10.2).
  const result = cropVectorCityToMap(doc);
  if (result !== doc) assertVectorDocument(result);
  timed("map-crop");
  if (JSON.stringify(result).length > VECTOR_DOCUMENT_LIMITS.textLength) throw new Error("urban-document-budget");
  timed("save-budget-check");
  return result;
}
