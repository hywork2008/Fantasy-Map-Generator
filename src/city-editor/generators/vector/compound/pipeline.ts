import { type GenerationTimingObserver, generationTiming } from "@/city-editor/generators/generationTiming";
import { raiseVectorLandUse } from "@/city-editor/generators/vector/generation/landUse";
import { cropVectorCityToMap } from "@/city-editor/generators/vector/generation/mapCrop";
import {
  COMPOUND_SETTLEMENT_GROUPS,
  vectorSettlementGroupOf
} from "@/city-editor/generators/vector/generation/settlementGroup";
import {
  allocateVectorResidents,
  COMPOUND_HUT_MODEL_PREFIX,
  vectorPlacementDwellings
} from "@/city-editor/generators/vector/generation/urbanCapacity";
import {
  matchesVectorUrbanFingerprint,
  VECTOR_URBAN_COMPOUND_ALGORITHM,
  vectorUrbanFingerprint
} from "@/city-editor/generators/vector/generation/urbanState";
import { assertVectorDocument, VECTOR_DOCUMENT_LIMITS } from "@/city-editor/generators/vector/validation/document";
import { vectorUrbanStages } from "@/city-editor/generators/vector/validation/urban";
import type { ResolvedSettlementGroup } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type {
  VectorStage,
  VectorUrban,
  VectorUrbanCompoundEntry,
  VectorUrbanSettings
} from "@/city-editor/types/vector/urban";
import { URBAN_DWELLING_SIZE } from "@/utils/urbanDwellings";

/**
 * The support huts of each compound group (docs/plan/ce-meshless-burg-group-generation.md §5.2): one dwelling each,
 * `share` of the people at most, never more than `max` huts. The rest of the people live in the core structures.
 */
export const COMPOUND_SUPPORT_HUTS: Readonly<
  Record<"fort" | "monastery" | "caravanserai" | "trading_post", { max: number; share: number }>
> = {
  fort: { max: 4, share: 0.08 },
  monastery: { max: 8, share: 0.08 },
  caravanserai: { max: 4, share: 0.06 },
  trading_post: { max: 6, share: 0.08 }
};

export type VectorCompoundGroup = keyof typeof COMPOUND_SUPPORT_HUTS;
export const isVectorCompoundGroup = (group: ResolvedSettlementGroup | undefined): group is VectorCompoundGroup =>
  group !== undefined && COMPOUND_SETTLEMENT_GROUPS.has(group);

/** The support huts of a compound of `population` people: monotone in the people (plan §5.2.1 (b), R2-4). */
export function compoundSupportDwellings(group: VectorCompoundGroup, population: number): number {
  const { max, share } = COMPOUND_SUPPORT_HUTS[group];
  return Math.min(max, Math.floor((Math.max(0, population) * share) / URBAN_DWELLING_SIZE));
}
/** The people the support huts are built for (`P_support`). */
export const compoundSupportPopulation = (population: number, dwellings: number) =>
  Math.min(population, Math.round(dwellings * URBAN_DWELLING_SIZE));

/** What a compound's planner is asked to lay out. */
export interface VectorCompoundContext {
  group: VectorCompoundGroup;
  settings: VectorUrbanSettings;
  targetPopulation: number;
  /** The support huts to build (`requiredDwellings`) and the people they are for. */
  supportDwellings: number;
  housingTargetPopulation: number;
  /** The people the core structures are to house (`targetPopulation - housingTargetPopulation`). */
  coreTargetPopulation: number;
}

/**
 * A planner's result (plan §4.0 (2), steps 1–4). The planner lays its structures into the document it is given: its
 * placements (facilities of no dwellings and support huts, `automatic` and `editable`) and paths, and its enclosures,
 * religious house or inns in the environment.
 */
export interface VectorCompoundPlan {
  placementIds: string[];
  pathIds: string[];
  /** The core structures and the people each houses, at most `coreTargetPopulation` together. */
  entries: VectorUrbanCompoundEntry[];
  districts: VectorUrban["districts"];
  /** The compound's land, where it reaches past the site's. */
  domain?: VectorPolygon[];
  reasons?: string[];
}
export type VectorCompoundPlanner = (doc: VectorCityDocument, context: VectorCompoundContext) => VectorCompoundPlan;

/** The planners of the groups implemented: none in phase G0 (G2 the fort, G3 the monastery, G4 the rest). */
export const VECTOR_COMPOUND_PLANNERS: Partial<Record<VectorCompoundGroup, VectorCompoundPlanner>> = {};

export interface VectorCompoundRun {
  timings?: GenerationTimingObserver;
  /** False leaves the open land by use to be added after the compound (ce-meshless-deferred-land-use.md). */
  landUse?: boolean;
  /** Planners used in place of `VECTOR_COMPOUND_PLANNERS` (tests). */
  planners?: Partial<Record<VectorCompoundGroup, VectorCompoundPlanner>>;
}

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);

function validCompoundSettings(settings: VectorUrbanSettings) {
  return (
    ["medieval", "medieval-facilities"].includes(settings.mode) &&
    Number.isSafeInteger(settings.population) &&
    settings.population >= 0 &&
    settings.population <= 220000 &&
    settings.houseModelId === "house:mediterranean"
  );
}

/**
 * Restores a compound generated before to the skeleton it was generated on (plan §4.0 (3), D7): its paths and
 * placements, connections, context and environment as they were. Throws `edited-urban` when the output was edited.
 */
function rollBackCompound(doc: VectorCityDocument) {
  const previous = doc.urban!;
  if (
    previous.ownedPaths.some(id => doc.paths[id]?.origin !== "automatic" || doc.paths[id]?.editPolicy !== "editable") ||
    previous.ownedPlacements.some(
      id => doc.placements[id]?.origin !== "automatic" || doc.placements[id]?.editPolicy !== "editable"
    ) ||
    !matchesVectorUrbanFingerprint(doc, previous.adoptedFingerprint)
  )
    throw new Error("edited-urban");
  for (const id of previous.ownedPaths) delete doc.paths[id];
  for (const id of previous.ownedPlacements) delete doc.placements[id];
  delete doc.fabric;
  doc.connections = previous.baseConnections;
  doc.generation = previous.baseGeneration;
  doc.context = previous.baseContext;
  if (previous.baseEnvironment) doc.environment = previous.baseEnvironment;
  else if (previous.compound) delete doc.environment;
  delete doc.urban;
  doc.generation.inputRevision = doc.revision;
}

/**
 * Generates a fort, monastery, caravanserai or trading post on its skeleton (docs/plan/ce-meshless-burg-group-generation.md
 * §4.0, the compound engine): the group's planner lays its core structures and support huts, and the result is
 * recorded in `doc.urban` as the strict urban validation reads it — `vector-urban-compound-v1`, the stages of the
 * mode, the support huts as the only dwellings, the core's people in `compound` and `report.coreHousedPopulation`,
 * and the environment before the compound in `baseEnvironment`. A document already generated is generated again on
 * its skeleton. Street blocks, population facilities, the civic centre, the shanty and the roadside ribbons are never
 * run.
 */
export function generateVectorCompound(
  input: VectorCityDocument,
  settings: VectorUrbanSettings,
  run: VectorCompoundRun = {}
): VectorCityDocument {
  const timed = generationTiming(run.timings);
  assertVectorDocument(input);
  if (!validCompoundSettings(settings)) throw new Error("invalid-urban-settings");
  const group =
    settings.settlementGroup ??
    input.urban?.compound?.group ??
    vectorSettlementGroupOf(input.urban?.baseGeneration.settings ?? input.generation?.settings);
  if (!isVectorCompoundGroup(group)) throw new Error("compound-group");
  const planner = run.planners?.[group] ?? VECTOR_COMPOUND_PLANNERS[group];
  if (!planner) throw new Error("compound-planner-missing");
  const doc = structuredClone(input);
  if (doc.urban) rollBackCompound(doc);
  // The open land by use is split again round the finished compound.
  if (doc.environment?.landUse) delete doc.environment.landUse;
  if (!doc.site || !doc.generation || doc.generation.inputRevision !== doc.revision)
    throw new Error("urban-skeleton-required");
  const baseGeneration = structuredClone(doc.generation),
    baseConnections = structuredClone(doc.connections),
    baseContext = structuredClone(doc.context),
    baseEnvironment = doc.environment && structuredClone(doc.environment),
    basePaths = Object.keys(doc.paths),
    manual = Object.keys(doc.placements),
    target = settings.population,
    // A fort's huts are built for the support share alone: the FMG burg's dwellings are a town's (plan §4.2 (C) 1).
    required = compoundSupportDwellings(group, target),
    housingTarget = compoundSupportPopulation(target, required);
  timed("source-validation-and-clone");

  const plan = planner(doc, {
    group,
    settings,
    targetPopulation: target,
    supportDwellings: required,
    housingTargetPopulation: housingTarget,
    coreTargetPopulation: target - housingTarget
  });
  timed("compound-planner");
  const placements = plan.placementIds.map(id => doc.placements[id]);
  if (
    new Set(plan.placementIds).size !== plan.placementIds.length ||
    new Set(plan.pathIds).size !== plan.pathIds.length ||
    plan.placementIds.some(id => manual.includes(id)) ||
    plan.pathIds.some(id => basePaths.includes(id) || !doc.paths[id]) ||
    placements.some(
      p =>
        !p?.building ||
        p.origin !== "automatic" ||
        p.editPolicy !== "editable" ||
        (p.building.kind === "facility" && p.building.dwellings !== 0) ||
        (p.building.kind === "housing" && !p.modelId.startsWith(COMPOUND_HUT_MODEL_PREFIX))
    )
  )
    throw new Error("compound-plan");
  const coreHoused = sum(plan.entries.map(e => e.housed)),
    coreUnplaced = target - housingTarget - coreHoused;
  if (coreUnplaced < 0) throw new Error("compound-plan");
  const facilities = plan.placementIds.filter(id => doc.placements[id].building!.kind === "facility"),
    huts = plan.placementIds.filter(id => doc.placements[id].building!.kind === "housing"),
    domain = structuredClone(plan.domain ?? doc.site.domain),
    reasons = [...(plan.reasons ?? [])];
  if (coreUnplaced > 0) reasons.push("compound-capacity");

  // The stages of the mode (plan §4.0 (2) 6): the facilities shown with their stage and again with the housing.
  const pathIds = Object.keys(doc.paths),
    checkpoints: VectorUrban["checkpoints"] = [];
  const checkpoint = (id: VectorStage, ids: string[], paths = pathIds) => {
    const a = allocateVectorResidents(doc, ids, required, housingTarget, id === "housing");
    checkpoints.push({
      id,
      pathIds: paths,
      placementIds: [...ids],
      capacityDwellings: a.capacity,
      assignedDwellings: a.assignedDwellings,
      assignedPopulation: a.assignedPopulation,
      unplacedPopulation: a.unplacedPopulation + coreUnplaced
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
  if (settings.mode === "medieval-facilities") checkpoint("facilities", [...manual, ...facilities]);
  const all = [...manual, ...facilities, ...huts];
  checkpoint("housing", all);
  const allocation = allocateVectorResidents(doc, all, required, housingTarget, true);
  if (allocation.unplacedDwellings) reasons.push("housing-capacity-shortfall");
  timed("population-allocation");

  doc.context.targetPopulation = target;
  doc.context.settlementGroup = group;
  if (run.landUse !== false) {
    const used = raiseVectorLandUse(doc, domain).environment?.landUse;
    if (used) doc.environment = { features: {}, hidden: [], ...doc.environment, landUse: used };
    timed("land-use");
  }
  doc.revision++;
  doc.generation = { ...doc.generation, inputRevision: doc.revision };
  const capacity = sum(Object.values(doc.placements).map(vectorPlacementDwellings)),
    { plotFabric: _blocks, compactBlockScale: _scale, ...kept } = settings;
  doc.urban = {
    algorithm: VECTOR_URBAN_COMPOUND_ALGORITHM,
    inputRevision: doc.revision,
    settings: { ...structuredClone(kept), settlementGroup: group },
    baseGeneration,
    baseConnections,
    baseContext,
    ...(baseEnvironment ? { baseEnvironment } : {}),
    domain,
    laneBlocks: [],
    residualLand: [],
    districts: plan.districts,
    compound: { group, housingTargetPopulation: housingTarget, entries: structuredClone(plan.entries) },
    ownedPaths: [...plan.pathIds],
    ownedPlacements: [...plan.placementIds],
    adoptedFingerprint: vectorUrbanFingerprint(doc),
    checkpoints,
    assignments: allocation.assignments,
    report: {
      targetPopulation: target,
      requiredDwellings: required,
      capacityDwellings: capacity,
      assignedDwellings: allocation.assignedDwellings,
      unplacedDwellings: allocation.unplacedDwellings,
      assignedPopulation: allocation.assignedPopulation,
      unplacedPopulation: allocation.unplacedPopulation + coreUnplaced,
      coreHousedPopulation: coreHoused,
      mixedDwellings: 0,
      // A compound has no town wall: all of it is inside.
      capacityInside: capacity,
      capacityOutside: 0,
      requiredFacilities: facilities.filter(id => !doc.placements[id].building!.annexOf).length,
      placedFacilities: facilities.filter(id => !doc.placements[id].building!.annexOf).length,
      provisionalFacilities: facilities.filter(
        id => !doc.placements[id].building!.annexOf && doc.placements[id].building!.provenance === "provisional"
      ).length,
      unplacedFacilities: [],
      housingBuildings: huts.length,
      reasons
    }
  };
  if (checkpoints.map(c => c.id).join() !== vectorUrbanStages(settings.mode).join()) throw new Error("urban-stages");
  timed("ledger-and-fingerprint");
  assertVectorDocument(doc);
  timed("final-validation");
  // A compound generated wider than its map is cut to it, as a town (docs/plan/ce-meshless-widened-frame.md §10.2).
  const result = cropVectorCityToMap(doc);
  if (result !== doc) assertVectorDocument(result);
  timed("map-crop");
  if (JSON.stringify(result).length > VECTOR_DOCUMENT_LIMITS.textLength) throw new Error("urban-document-budget");
  return result;
}
