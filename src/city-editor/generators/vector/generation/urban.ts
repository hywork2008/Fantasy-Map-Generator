import { generationTiming } from "@/city-editor/generators/generationTiming";
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { assertVectorDocument, VECTOR_DOCUMENT_LIMITS } from "@/city-editor/generators/vector/validation/document";
import { vectorUrbanStages } from "@/city-editor/generators/vector/validation/urban";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandUse } from "@/city-editor/types/vector/landUse";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { deriveVectorBlocks } from "./landBlocks";
import { raiseVectorLandUse } from "./landUse";
import { cropVectorCityToMap } from "./mapCrop";
import { layoutVectorParks } from "./parks";
import { planPerimeterRequest } from "./perimeter";
import { rememberPerimeterResults } from "./perimeterPlan/planCache";
import { vectorPerimeterResidual } from "./perimeterPlan/residual";
import type { PerimeterCellResult, PerimeterStreetPlan } from "./perimeterPlan/types";
import { townEdgeLand } from "./townOutskirts";
import { allocateVectorResidents, vectorPlacementDwellings } from "./urbanCapacity";
import { createUrbanPacker, type UrbanSearchStats } from "./urbanPacking";
import { openCheckpoints } from "./urbanSteps/checkpoints";
import { type TownDistricts, townDistricts } from "./urbanSteps/districts";
import { facilitySearchLimits, packFacilities, placeFabricFacilities, type UrbanPacker } from "./urbanSteps/facilities";
import { buildFabricHouses, housingSearchLimits, packHouses, townGrowth } from "./urbanSteps/housing";
import { urbanProgramme } from "./urbanSteps/programme";
import { fillProfile, noteShortfalls, recordTown } from "./urbanSteps/record";
import { reserveTownWorks } from "./urbanSteps/reservedWorks";
import type {
  UrbanSteps,
  UrbanTimer,
  VectorUrbanContinuation,
  VectorUrbanDistrictRequest,
  VectorUrbanRun
} from "./urbanSteps/run";
import { assertUrbanInput, openUrbanSource } from "./urbanSteps/source";
import { layStraightLanes, straightLaneCandidates } from "./urbanSteps/straightLanes";
import { planTownStreets, type TownStreetPlan } from "./urbanSteps/streetPlan";
import { createUrbanTown, townLaneBlocks, type UrbanTown } from "./urbanSteps/town";
import { layoutVectorWells } from "./wells";
import { dressWorkhomes } from "./workhomeExteriors";

export type {
  VectorUrbanContinuation,
  VectorUrbanDistrictRequest,
  VectorUrbanProfile,
  VectorUrbanRun
} from "./urbanSteps/run";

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

/** The land of a town in uneven blocks once its houses stand: the street blocks at its edge left without a house go
 * back to the fields, their parcels with them. */
function returnEdgeLand(
  { doc }: UrbanTown,
  { perimeter, outskirts }: TownStreetPlan,
  blocks: TownStreetPlan["perimeter"]["blocks"],
  { districts, wards }: TownDistricts
) {
  if (!outskirts || !doc.fabric) return { blocks, districts };
  const { parcels, vacant } = townEdgeLand(
      doc,
      perimeter.districts,
      outskirts,
      blocks,
      id => wards.get(id)?.ward === "park"
    ),
    outlines = new Map(parcels.map(b => [b.id, b.outer]));
  if (vacant.length) doc.context.townPlan = { ...doc.context.townPlan!, vacant };
  return {
    blocks: parcels,
    districts: districts.flatMap(d => {
      const outer = outlines.get(d.id);
      return outer ? [{ ...d, polygon: { ...d.polygon, outer } }] : [];
    })
  };
}

/** The parks of the finished town: a village's green, or the park wards left without a building. */
function townParks(
  { doc }: UrbanTown,
  plan: TownStreetPlan | undefined,
  districts: TownDistricts["districts"],
  facilityCells: ReadonlySet<string>
) {
  if (!plan) return [];
  if (plan.village) return plan.village.green ? [plan.village.green] : [];
  return layoutVectorParks(doc, districts, id => {
    const c = doc.fabric?.cells[id];
    return !facilityCells.has(id) && (!c || c.houses.offsets.length === c.detached.length);
  });
}

/** The order a town is laid in. A town of CE street blocks has a `plan`; one of straight lanes packs its buildings
 * along them (`packer`, `housingPacker`) instead. Each part is in `urbanSteps/`. */
function* vectorUrbanSteps(
  input: VectorCityDocument,
  settings: VectorUrbanSettings,
  continuation?: VectorUrbanContinuation,
  run?: VectorUrbanRun
): UrbanSteps<VectorCityDocument> {
  const timing = generationTiming(run?.timings);
  assertUrbanInput(input, settings);
  const source = openUrbanSource(input, continuation),
    { doc, manual } = source;
  const timed: UrbanTimer = phase => {
    timing(phase);
    run?.inspect?.(phase, doc);
  };
  timed("source-validation-and-clone");

  // programme-and-domain is reported in parts: the facility programme, the domain, and each reservation.
  const programme = urbanProgramme(source, settings),
    { required } = programme;
  timed("programme-and-domain/facility-programme");
  const town = createUrbanTown(source, programme, settings, continuation, run),
    { ground, ownedPlacements, protectedRegions } = town;
  timed("programme-and-domain/domain-and-walls");
  const works = reserveTownWorks(town, timed);

  const baseBlocks = townLaneBlocks(town);
  timed("base-blocks");
  run?.progress?.("lanes");
  const laneStarted = performance.now();
  const laneCandidates = straightLaneCandidates(town, baseBlocks);
  timed("lane-candidates");
  const plan = yield* planTownStreets(town, works, baseBlocks);
  if (!plan) layStraightLanes(town, laneCandidates);
  if (run?.profile) run.profile.lanesMs = performance.now() - laneStarted;
  timed("ce-perimeter-plan-and-native-connections");
  rebuildRoadGraph(doc);
  timed("road-graph");

  const planBlocks = plan ? plan.perimeter.blocks : townLaneBlocks(town),
    areas = townDistricts(town, planBlocks, plan);
  timed("wards");
  const { checkpoints, checkpoint } = openCheckpoints(town);
  timed("districts-and-checkpoints");

  const searchStats: UrbanSearchStats = { regionMs: 0, curveMs: 0 };
  const packers: UrbanPacker[] = [];
  let facilityCells: ReadonlySet<string> = new Set(),
    facilityAttempts = 0;
  if (!plan) {
    const uses = new Map(areas.districts.map(d => [d.id, d.use])),
      packer = createUrbanPacker(doc, planBlocks, settings, ground.core, uses, facilitySearchLimits(run), searchStats);
    packers.push(packer);
    facilityAttempts = packFacilities(town, packer);
  } else if (settings.mode === "medieval-facilities")
    facilityCells = placeFabricFacilities(town, works, plan.perimeter, areas.wards);
  const facilities = ownedPlacements.filter(id => doc.placements[id].building?.kind === "facility");
  // Trade workhomes take their street fronts once their places are known (docs/plan/bv-workhome-facade-variation.md W3).
  // One kept from before an edit keeps what it was saved with, a Codex study included.
  dressWorkhomes(
    doc,
    facilities.filter(id => !continuation?.retainedPlacements?.includes(id))
  );
  if (settings.mode === "medieval-facilities") checkpoint("facilities", [...manual, ...facilities]);
  timed("facilities");

  const remaining =
      required - [...manual, ...ownedPlacements].reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0),
    growth = plan && townGrowth(doc);
  let housingPacker: UrbanPacker | undefined;
  if (!plan) {
    const land = deriveVectorBlocks(doc, protectedRegions);
    housingPacker = createUrbanPacker(
      doc,
      land,
      settings,
      ground.core,
      new Map(),
      housingSearchLimits(run),
      searchStats
    );
    packers.push(housingPacker);
  }
  const housingStarted = performance.now();
  const housing = plan
    ? buildFabricHouses(town, works, plan, areas, facilityCells, growth, remaining)
    : packHouses(town, housingPacker!, areas.districts, remaining);
  if (run?.profile) run.profile.housingMs = performance.now() - housingStarted;
  timed("housing-placement");

  const { blocks, districts } = plan
    ? returnEdgeLand(town, plan, planBlocks, areas)
    : { blocks: planBlocks, districts: areas.districts };
  const all = [...manual, ...facilities, ...ownedPlacements.filter(id => !facilities.includes(id))].sort(
    (a, b) => Number(ground.inside(doc.placements[b].position)) - Number(ground.inside(doc.placements[a].position))
  );
  checkpoint("housing", all);
  const parks = townParks(town, plan, districts, facilityCells);
  timed("parks");
  // Water points stand after the houses, the market and the parks: none takes a dwelling or a street (P7d).
  const wells = plan ? layoutVectorWells(doc, districts) : [];
  timed("wells");
  const allocation = allocateVectorResidents(doc, all, required, settings.population, true);
  noteShortfalls(town, allocation, housing.stop, packers);
  if (run?.profile) fillProfile(run.profile, town, facilityAttempts, housing, searchStats);
  run?.progress?.("validation");
  timed("population-allocation");
  const residualLand = plan
    ? vectorPerimeterResidual(doc, blocks)
    : deriveVectorBlocks(doc, protectedRegions).map(b => ({ outer: b.outer, holes: b.holes }));
  timed("residual-land");

  doc.site = source.site;
  doc.context.targetPopulation = settings.population;
  // The open land by use round the finished town and its suburbs (U5b), unless the caller adds it later.
  if (run?.landUse !== false) {
    const used = raiseVectorLandUse(doc, town.domain).environment?.landUse;
    if (used) doc.environment = { features: {}, hidden: [], ...doc.environment, landUse: used };
    timed("land-use");
  }
  recordTown(town, {
    blocks,
    sharedBlocks: !!plan,
    districts,
    residualLand,
    parks,
    wells,
    growth,
    checkpoints,
    allocation,
    all,
    facilities
  });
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
