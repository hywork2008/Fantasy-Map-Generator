import { removeVectorPath } from "@/city-editor/generators/vector/editing/paths";
import { BASTION_REGION_PREFIX } from "@/city-editor/generators/vector/generation/bastions";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { generationFingerprint } from "@/city-editor/generators/vector/generation/generationFingerprint";
import { FAIR_FEATURE_ID } from "@/city-editor/generators/vector/generation/growthPlan";
import { resetTownPlan, seedPlannedCivicCentre } from "@/city-editor/generators/vector/generation/irregularTown";
import { CIVIC_PLAZA_ID, HARBOR_MARKET_ID } from "@/city-editor/generators/vector/generation/market";
import { PARISH_CHURCH_PREFIX } from "@/city-editor/generators/vector/generation/parishChurches";
import { GENERATED_HARBOR_ID } from "@/city-editor/generators/vector/generation/seaHarbor";
import { isCompoundSkeleton } from "@/city-editor/generators/vector/generation/settlementGroup";
import { vectorWallSettings } from "@/city-editor/generators/vector/generation/wallShape";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import type { SkeletonPass, SkeletonTown, VectorGenerationResult } from "./run";

/** Refuses an input that holds a town already, and settings out of range. */
function assertSkeletonInput(input: VectorCityDocument, settings: VectorGenerationSettings) {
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
}
/** A copy of the input without anything an earlier generation laid. */
function withoutGenerated(input: VectorCityDocument): VectorCityDocument {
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
  return doc;
}
/** The input's copy the skeleton is laid in. */
export function openSkeletonTown(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  options: SkeletonPass,
  timed: SkeletonTown["timed"]
): SkeletonTown {
  assertSkeletonInput(input, settings);
  const doc = withoutGenerated(input),
    compound = isCompoundSkeleton(settings);
  const patches =
    !!doc.context.townPlan &&
    settings.wall === "none" &&
    !compound &&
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
  timed("source-validation-and-clone");
  return { doc, settings, options, patches, compound, center, before, stages, diagnostics, timed };
}
