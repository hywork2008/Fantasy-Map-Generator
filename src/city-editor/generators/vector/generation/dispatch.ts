import type { GenerationTimingObserver } from "@/city-editor/generators/generationTiming";
import { generateVectorCompound } from "@/city-editor/generators/vector/compound/pipeline";
import type { ResolvedSettlementGroup } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorTerrainTaskSettings } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import type { PerimeterCellResult, PerimeterStreetPlan } from "./perimeterPlan/types";
import { generateVectorSkeleton, type VectorGenerationResult } from "./pipeline";
import { usesCompoundEngine, vectorSettlementGroupOf } from "./settlementGroup";
import { generateVectorTerrain } from "./terrainGeneration";
import {
  generateVectorUrban,
  generateVectorUrbanAsync,
  type VectorUrbanDistrictRequest,
  type VectorUrbanRun
} from "./urban";

/** A generation asked of the meshless editor: the skeleton, the town on a skeleton, both at once, or pure terrain. */
export type VectorDispatchTask =
  | { kind: "skeleton"; settings: VectorGenerationSettings }
  | { kind: "urban"; settings: VectorUrbanSettings; landUse?: boolean }
  | {
      kind: "city";
      settings: VectorGenerationSettings;
      urban: VectorUrbanSettings;
      landUse?: boolean;
      /** A fort's natural ground: its land is laid first, and the castle found its place on it. */
      ground?: VectorTerrainTaskSettings;
    }
  | { kind: "terrain"; settings: VectorTerrainTaskSettings };

export type VectorGenerationEngine = "urban" | "compound";

/**
 * The settlement group a task generates: the urban settings' own, else the skeleton's (a fort by `settlement`
 * alone too), else that of the city it generates again.
 */
export function vectorTaskSettlementGroup(
  source: VectorCityDocument,
  task: VectorDispatchTask
): ResolvedSettlementGroup | undefined {
  if (task.kind === "terrain") return undefined;
  const urban = task.kind === "city" ? task.urban : task.kind === "urban" ? task.settings : undefined;
  return (
    urban?.settlementGroup ??
    vectorSettlementGroupOf(task.kind === "urban" ? undefined : task.settings) ??
    source.urban?.compound?.group ??
    vectorSettlementGroupOf(source.urban?.baseGeneration.settings ?? source.generation?.settings)
  );
}

/**
 * The engine that generates a task (docs/plan/ce-meshless-burg-group-generation.md §4.0, D8): the compound engine
 * for a fort, monastery, caravanserai or trading post, else
 * the town and village engine.
 */
export const vectorGenerationEngine = (source: VectorCityDocument, task: VectorDispatchTask): VectorGenerationEngine =>
  usesCompoundEngine(vectorTaskSettlementGroup(source, task)) ? "compound" : "urban";

/** Timings and observers of a dispatched generation. */
export interface VectorDispatchRun extends Omit<VectorUrbanRun, "landUse"> {
  skeletonTimings?: GenerationTimingObserver;
}

const urbanRun = ({ skeletonTimings: _skeleton, ...run }: VectorDispatchRun, landUse?: boolean): VectorUrbanRun => ({
  ...run,
  landUse
});
const compoundSettings = (source: VectorCityDocument, task: VectorDispatchTask, settings: VectorUrbanSettings) => ({
  ...settings,
  settlementGroup: vectorTaskSettlementGroup(source, task)
});

/**
 * A task's skeleton: a fort on natural ground is laid with its land (docs/plan/ce-meshless-natural-fort-terrain.md §3),
 * as the city's request asks or as the fort generated again stands; every other city by the skeleton engine.
 */
export function dispatchVectorSkeleton(
  source: VectorCityDocument,
  task: Extract<VectorDispatchTask, { kind: "skeleton" | "city" }>,
  run: VectorDispatchRun = {}
): VectorGenerationResult {
  const again = source.generation?.ground,
    ground = task.kind === "city" ? task.ground : task.settings.settlement === "fort" ? again : undefined;
  if (!ground?.fort)
    return generateVectorSkeleton(
      source,
      task.settings,
      run.skeletonTimings,
      undefined,
      task.kind === "city" ? { urbanFollows: true, lotOccupancy: task.urban.lotOccupancy } : undefined
    );
  const population = task.kind === "city" ? task.urban.population : source.context.targetPopulation;
  return generateVectorTerrain(
    source,
    {
      ...ground,
      seed: task.settings.seed,
      ...(ground.descriptor || !source.site?.descriptor ? {} : { descriptor: source.site.descriptor }),
      fort: { ...ground.fort, castle: task.settings, population }
    },
    run.skeletonTimings
  );
}

/** The town or compound on a skeleton generated just before, by the task's engine. */
export function dispatchVectorUrban(
  skeleton: VectorCityDocument,
  task: Extract<VectorDispatchTask, { kind: "urban" | "city" }>,
  run: VectorDispatchRun = {}
): VectorCityDocument {
  const settings = task.kind === "city" ? task.urban : task.settings;
  return vectorGenerationEngine(skeleton, task) === "compound"
    ? generateVectorCompound(skeleton, compoundSettings(skeleton, task, settings), {
        timings: run.timings,
        landUse: task.landUse
      })
    : generateVectorUrban(skeleton, settings, undefined, urbanRun(run, task.landUse));
}

/**
 * Runs a generation by its settlement group's engine (plan §4.0 (1)): the entry of the generation worker, the recipe
 * worker and the CLI measurements. The town and village engine runs exactly as it did before the dispatcher.
 */
export function dispatchVectorGeneration(
  source: VectorCityDocument,
  task: VectorDispatchTask,
  run: VectorDispatchRun = {}
): VectorGenerationResult {
  if (task.kind === "terrain") return generateVectorTerrain(source, task.settings, run.skeletonTimings);
  if (task.kind === "skeleton") return dispatchVectorSkeleton(source, task, run);
  if (task.kind === "urban") return { document: dispatchVectorUrban(source, task, run), stages: [] };
  const skeleton = dispatchVectorSkeleton(source, task, run).document;
  return { document: dispatchVectorUrban(skeleton, task, run), stages: [] };
}

/** Same result as `dispatchVectorGeneration`; the town and village engine plans its districts with `plan`. */
export async function dispatchVectorGenerationAsync(
  source: VectorCityDocument,
  task: VectorDispatchTask,
  plan: (request: VectorUrbanDistrictRequest) => Promise<PerimeterStreetPlan[] | PerimeterCellResult[]>,
  run: VectorDispatchRun = {}
): Promise<VectorGenerationResult> {
  if (task.kind === "terrain") return generateVectorTerrain(source, task.settings, run.skeletonTimings);
  if (task.kind === "skeleton") return dispatchVectorSkeleton(source, task, run);
  const skeleton = task.kind === "city" ? dispatchVectorSkeleton(source, task, run).document : source;
  const settings = task.kind === "city" ? task.urban : task.settings;
  let document: VectorCityDocument;
  if (vectorGenerationEngine(skeleton, task) === "compound") {
    run.progress?.("facilities");
    document = generateVectorCompound(skeleton, compoundSettings(skeleton, task, settings), {
      timings: run.timings,
      landUse: task.landUse
    });
  } else {
    document = await generateVectorUrbanAsync(skeleton, settings, plan, undefined, urbanRun(run, task.landUse));
  }
  return { document, stages: [] };
}
