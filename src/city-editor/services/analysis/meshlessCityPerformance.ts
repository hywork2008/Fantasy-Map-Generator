import { createHash } from "node:crypto";
import {
  createGridDocument,
  descriptorFrameGridOptions,
  seaPortShoreDistanceMeters
} from "@/city-editor/generators/document";
import { dispatchVectorSkeleton, dispatchVectorUrban } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { vectorUrbanLandUse, withVectorLandUse } from "@/city-editor/generators/vector/generation/urban";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { parseIncomingPayload } from "@/city-editor/services/io/incomingCity";
import { cityEditorSettings } from "@/city-editor/services/io/shareRequest";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** One timed span reported by the meshless generators' timing observers. */
export interface MeshlessStageTiming {
  group: "skeleton" | "urban" | "validation";
  phase: string;
  ms: number;
}

/**
 * The request CE builds when an FMG city is handed over to the meshless editor (CityEditorPage `openVectorDocument`
 * with `handoff`, then the generation panel's Generate city with its default choices; the Burg Editor preview builds
 * the same one).
 */
export function meshlessHandoffRequest(
  shareJson: string,
  overrides: Partial<GenerationSettings> = {},
  /** The map's multiplier and the generation range (`frameScale`, `frameLimit`; docs/plan/ce-meshless-widened-frame.md). */
  frameOptions: { frameScale?: number; frameLimit?: number } = {}
) {
  const share = parseIncomingPayload(shareJson);
  if (!share?.descriptor) throw new Error("Invalid CE share_json");
  const descriptor = share.descriptor;
  const { frame } = createGridDocument({
    size: share.size,
    grid: share.grid,
    seed: share.gridSeed ?? share.seed,
    hexSizeMeters: share.hexSizeMeters,
    patchParams: share.patchParams,
    ...descriptorFrameGridOptions(
      descriptor.frame,
      descriptor.burg.waterAccess?.port.river === true,
      descriptor.burg.riverPlacement?.bankDistanceMeters,
      seaPortShoreDistanceMeters(descriptor)
    ),
    measureBlockSize: share.measureBlockSize === true,
    biome: descriptor.biome
  });
  const opened = { ...cityEditorSettings(share), ...overrides },
    editorInput = {
      seed: share.seed,
      frame,
      settings: { ...opened, ...vectorHandoffSettings(descriptor, opened) },
      ...frameOptions
    };
  const request = vectorCityRequest(editorInput, defaultVectorCityChoices(editorInput), () => {
    throw new Error("Missing city site");
  });
  return { share, editorInput, ...request };
}

/** `<kind>: { placed, unplaced }` of a mining town's works, or null in any other town. */
function miningWorksMetrics(doc: VectorCityDocument) {
  if (doc.context.settlementGroup !== "mining_town") return null;
  const works: Record<string, { placed: number; unplaced: number }> = {},
    count = (id: string, key: "placed" | "unplaced") => {
      const kind = /:mine:([a-z]+):/.exec(id)?.[1];
      if (!kind) return;
      works[kind] ??= { placed: 0, unplaced: 0 };
      works[kind][key]++;
    };
  for (const id of Object.keys(doc.placements)) count(id, "placed");
  for (const f of doc.urban?.report.unplacedFacilities ?? []) count(f.id, "unplaced");
  return works;
}

/** Counts that tell whether a generated meshless city is complete, kept small enough for a JSONL row. */
export function meshlessQualityMetrics(doc: VectorCityDocument) {
  const report = doc.urban?.report;
  const diagnostics = doc.generation?.diagnostics ?? [];
  const cells = Object.values(doc.fabric?.cells ?? {});
  const byCode: Record<string, number> = {},
    reasons: Record<string, number> = {};
  for (const d of diagnostics) {
    byCode[`${d.severity}:${d.code}`] = (byCode[`${d.severity}:${d.code}`] ?? 0) + 1;
    if (d.reason) reasons[`${d.code}:${d.reason}`] = (reasons[`${d.code}:${d.reason}`] ?? 0) + 1;
  }
  const unplacedFacilityReasons: Record<string, number> = {};
  for (const f of report?.unplacedFacilities ?? [])
    unplacedFacilityReasons[f.reason] = (unplacedFacilityReasons[f.reason] ?? 0) + 1;
  return {
    paths: Object.keys(doc.paths).length,
    roads: Object.values(doc.paths).filter(p => p.role === "road").length,
    walls: Object.values(doc.paths).filter(p => p.role === "wall").length,
    gates: Object.keys(doc.connections.gates).length,
    bridges: Object.keys(doc.connections.bridges).length,
    placements: Object.keys(doc.placements).length,
    streetBlocks: cells.length,
    houses: cells.reduce((sum, c) => sum + c.houses.storeys.length, 0),
    districts: doc.urban?.districts.length ?? 0,
    targetPopulation: report?.targetPopulation ?? null,
    requiredDwellings: report?.requiredDwellings ?? null,
    assignedDwellings: report?.assignedDwellings ?? null,
    unplacedDwellings: report?.unplacedDwellings ?? null,
    unplacedPopulation: report?.unplacedPopulation ?? null,
    requiredFacilities: report?.requiredFacilities ?? null,
    placedFacilities: report?.placedFacilities ?? null,
    unplacedFacilities: report?.unplacedFacilities.length ?? null,
    unplacedFacilityReasons,
    // A mining town's works by kind, asked for and standing (docs/plan/ce-meshless-mining-town.md §9).
    miningWorks: miningWorksMetrics(doc),
    urbanReasons: report?.reasons ?? [],
    diagnostics: byCode,
    // The check that refused a warned feature, where the generator records it (`code:reason`).
    diagnosticReasons: reasons,
    // Why a port has no harbour (the stage that refused it), so the query can group them.
    harborFailure: diagnostics.find(d => d.code === "harbor-unplaced")?.entityId ?? null
  };
}

/**
 * Times one FMG city through CE's meshless handoff, as the editor generates it on open. A thrown error is a failed
 * generation: the editor shows it and keeps no city (there is no retry).
 */
export async function measureMeshlessCityPerformance(
  row: Record<string, string>,
  render = false,
  progress?: (sample: { phase: string; elapsedMs: number; attempt: number }) => void,
  svgSink?: (svg: string) => void,
  /** Settings the city is opened with in place of the share's (`--setting`). */
  overrides: Partial<GenerationSettings> = {}
) {
  const started = performance.now();
  const timings: Record<string, number> = {};
  const stages: MeshlessStageTiming[] = [];
  const measure = <T>(phase: string, action: () => T): T => {
    const start = performance.now();
    try {
      return action();
    } finally {
      timings[phase] = performance.now() - start;
    }
  };
  const observe = (group: MeshlessStageTiming["group"]) => (phase: string, ms: number) => {
    stages.push({ group, phase, ms });
  };
  const base = { burgId: Number(row.burg_id), name: row.name, engine: "meshless" as const };
  let stage = "input";
  let context: Record<string, unknown> = {};
  try {
    if (row.schema_version !== "1") throw new Error("Unsupported CSV schema_version");
    if (row.export_error) throw new Error(`Descriptor export: ${row.export_error}`);
    // What the city is, kept with a failure too: the request itself can fail on FMG's input.
    const burg = parseIncomingPayload(row.share_json)?.descriptor?.burg;
    if (!burg || String(burg.id) !== row.burg_id) throw new Error("Invalid CE share_json or mismatched burg_id");
    context = {
      group: burg.group,
      population: burg.population,
      walls: !!burg.walls,
      port: !!burg.port,
      riverPort: burg.waterAccess?.port.river === true
    };
    const { share, source, task, editorInput } = measure("inputMs", () =>
      meshlessHandoffRequest(row.share_json, overrides)
    );
    context = {
      ...context,
      seed: share.seed,
      plotFabric: editorInput.settings.plotFabric,
      wall: task.settings.wall,
      settlement: (task.settings as { settlement?: string }).settlement ?? null,
      urbanPopulation: task.urban.population,
      extentMeters: editorInput.frame.extentMeters
    };
    stage = "skeleton";
    const skeletonStart = performance.now();
    const skeleton = measure("skeletonMs", () =>
      dispatchVectorSkeleton(source, task, { skeletonTimings: observe("skeleton") })
    );
    progress?.({ phase: "skeleton", elapsedMs: performance.now() - skeletonStart, attempt: 1 });
    stage = "urban";
    const urbanStart = performance.now();
    // The town without its open land, then the land as the editor adds it after the town (ce-meshless-deferred-land-use
    // §4.1): still timed as `urban/land-use`, so runs compare with those before.
    const doc = measure("urbanMs", () => {
      // The settlement group's engine (docs/plan/ce-meshless-burg-group-generation.md §4.0).
      const town = dispatchVectorUrban(
          skeleton.document,
          { kind: "city", settings: task.settings, urban: task.urban, landUse: false },
          { timings: observe("urban") }
        ),
        landUseStart = performance.now(),
        land = vectorUrbanLandUse(town);
      observe("urban")("land-use", performance.now() - landUseStart);
      return withVectorLandUse(town, land);
    });
    progress?.({ phase: "urban", elapsedMs: performance.now() - urbanStart, attempt: 1 });
    timings.generationMs = timings.skeletonMs + timings.urbanMs;
    stage = "validation";
    const issues = measure("validationMs", () => validateVectorDocument(doc, false, observe("validation")));
    const quality = measure("qualityMs", () => meshlessQualityMetrics(doc));
    let svgBytes: number | null = null;
    if (render) {
      stage = "render";
      const importStart = performance.now();
      const { serializeVectorSvg } = await import("@/city-editor/services/io/vector/exports");
      timings.rendererImportMs = performance.now() - importStart;
      const svg = measure("svgBuildMs", () => serializeVectorSvg(doc));
      svgBytes = svg.length;
      svgSink?.(svg);
    }
    return {
      ...base,
      ...context,
      status: issues.length ? "invalid" : "generated",
      generated: true,
      validationIssues: issues.slice(0, 20),
      quality,
      fingerprint: createHash("sha256").update(JSON.stringify(doc)).digest("hex").slice(0, 16),
      timings,
      stages,
      totalMs: performance.now() - started,
      svgBytes,
      attempts: 1,
      generationBreakdown: null,
      phases: []
    };
  } catch (error) {
    return {
      ...base,
      ...context,
      status: stage === "render" ? "render-error" : "error",
      generated: stage === "render",
      failedStage: stage,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack?.split("\n").slice(0, 8).join("\n") : undefined,
      timings,
      stages,
      totalMs: performance.now() - started,
      generationBreakdown: null,
      phases: []
    };
  }
}
