import {
  createGridDocument,
  descriptorFrameGridOptions,
  seaPortShoreDistanceMeters
} from "@/city-editor/generators/document";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { preparePopulationGeneration } from "@/city-editor/generators/populationGeneration";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { CityEditorShare } from "./incomingCity";

/** Settings object City Editor builds in `applyShare` before generating. */
export function cityEditorSettings(share: CityEditorShare): GenerationSettings {
  return {
    ...defaultGenerationSettings(),
    buildingPattern: "legacy",
    ...structuredClone(share.settings),
    buildingHeightPolicy: share.settings.buildingHeightPolicy,
    descriptor: share.descriptor
  };
}

/** Grid document City Editor builds from an incoming share, including a fitted hamlet window. */
export function cityEditorDocument(share: CityEditorShare): CityDocument {
  if (share.input) return structuredClone(share.input);
  if ((share.settings.mode ?? "city") === "city" && share.settings.population && !share.descriptor) {
    // Plan before a large mesh: an auto-sized share must not allocate thousands of 50 m cells first.
    const initial = createGridDocument({
      size: share.size,
      grid: share.grid,
      seed: share.gridSeed ?? share.seed,
      meshExtentMeters: 300,
      hexSizeMeters: share.hexSizeMeters,
      patchParams: share.patchParams
    });
    try {
      return preparePopulationGeneration(initial, cityEditorSettings(share), share.seed).document;
    } catch {
      return initial;
    } // The generator reports unsupported inputs without adopting a result.
  }
  return {
    ...createGridDocument({
      size: share.size,
      grid: share.grid,
      seed: share.gridSeed ?? share.seed,
      hexSizeMeters: share.hexSizeMeters,
      patchParams: share.patchParams,
      ...(share.descriptor
        ? descriptorFrameGridOptions(
            share.descriptor.frame,
            share.descriptor.burg.waterAccess?.port.river === true,
            share.descriptor.burg.riverPlacement?.bankDistanceMeters,
            seaPortShoreDistanceMeters(share.descriptor)
          )
        : {}),
      measureBlockSize: share.measureBlockSize === true,
      biome: share.descriptor?.biome
    }),
    ...(share.descriptor ? { showElevationTint: false } : {})
  };
}
