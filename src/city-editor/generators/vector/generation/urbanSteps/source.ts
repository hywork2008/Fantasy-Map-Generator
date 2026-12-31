import { matchesVectorUrbanFingerprint } from "@/city-editor/generators/vector/generation/urbanState";
import { villageMaxPopulation } from "@/city-editor/generators/vector/generation/villagePlan";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabricDetachedLine } from "@/city-editor/types/vector/fabric";
import type { VectorSite } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import type { VectorUrbanContinuation } from "./run";

/** Refuses a broken document and settings out of range. */
export function assertUrbanInput(input: VectorCityDocument, settings: VectorUrbanSettings): void {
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
  if (isVillageFabric(settings.plotFabric) && settings.population > villageMaxPopulation(settings.plotFabric))
    throw new Error("urban-village-population");
}

/** What the user did to the fabric records of the town generated before: a fresh run of its districts keeps it. */
export interface KeptFabricEdits {
  cleared: Record<string, number[]>;
  detachedLines: Record<string, VectorFabricDetachedLine[]>;
}

/** Takes the town generated before out of `doc`, leaving the skeleton it stood on, and gives the user's edits of it. */
function removePreviousTown(
  doc: VectorCityDocument,
  continuation: VectorUrbanContinuation | undefined
): KeptFabricEdits | undefined {
  const previous = doc.urban;
  if (!previous) return undefined;
  let kept: KeptFabricEdits | undefined;
  if (
    previous.ownedPaths.some(id => doc.paths[id]?.origin !== "automatic" || doc.paths[id]?.editPolicy !== "editable") ||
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
      detachedLines: Object.fromEntries(records.filter(r => r.detachedLines?.length).map(r => [r.id, r.detachedLines!]))
    };
  }
  delete doc.fabric;
  doc.connections = previous.baseConnections;
  doc.generation = previous.baseGeneration;
  doc.context = previous.baseContext;
  delete doc.urban;
  doc.generation.inputRevision = doc.revision;
  return kept;
}

/** The skeleton a run builds its town on, with what the record of the town keeps of it. */
export interface UrbanSource {
  /** A copy of the input, without the town generated before: the run builds on it. */
  doc: VectorCityDocument;
  /** The site as given: `doc.site` holds the widened domain while the town is laid. */
  site: VectorSite;
  kept?: KeptFabricEdits;
  baseGeneration: NonNullable<VectorCityDocument["generation"]>;
  baseConnections: VectorCityDocument["connections"];
  baseContext: VectorCityDocument["context"];
  basePaths: string[];
  /** Placements that are not the run's own. */
  manual: string[];
}

export function openUrbanSource(input: VectorCityDocument, continuation?: VectorUrbanContinuation): UrbanSource {
  const doc = structuredClone(input);
  // The open land by use is split again round the finished town (U5b): suburbs and leats change it.
  if (doc.environment?.landUse) delete doc.environment.landUse;
  const kept = removePreviousTown(doc, continuation);
  if (!doc.site || !doc.generation || doc.generation.inputRevision !== doc.revision)
    throw new Error("urban-skeleton-required");
  if (doc.context.townPlan) delete doc.context.townPlan.vacant;
  const baseContext = structuredClone(continuation?.baseContext ?? doc.context);
  if (baseContext.townPlan) delete baseContext.townPlan.vacant;
  return {
    doc,
    site: structuredClone(doc.site),
    kept,
    baseGeneration: structuredClone(continuation?.baseGeneration ?? doc.generation),
    baseConnections: structuredClone(continuation?.baseConnections ?? doc.connections),
    baseContext,
    basePaths: Object.keys(doc.paths).filter(id => !continuation?.ownedPaths.includes(id)),
    manual: Object.keys(doc.placements).filter(id => !continuation?.retainedPlacements.includes(id))
  };
}
