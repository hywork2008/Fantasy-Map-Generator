import { supportsBuildingHeightVariation } from "@/city-editor/generators/buildingHeightPolicy";
import { townExtentMeters } from "@/city-editor/generators/settlementExtent";
import { resolveWallPlan, siteToGeography, siteToProgram } from "@/city-editor/generators/site/siteInput";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { CityParams, CityProgram } from "@/city-editor/types/geometry";
import { DEFAULT_WALL_PLAN } from "@/city-editor/types/geometry";
import { NOMINAL_PRESET } from "./constants";
import { cellsFromMesh } from "./meshGeometry";

// --- main ---------------------------------------------------------------------

/** Everything `runPlan` needs, derived once from the document + the deliberate
 * inputs. Shared by `generateStageOnDocument` and `generateUrbanPatchStep` so
 * both read the exact same geography for a given `(document, settings, seed)`. */
export function prepareRun(document: CityDocument, settings: GenerationSettings, seed: string, readMesh = true) {
  const frame = document.frame;
  const half = settings.descriptor?.regionalContext
    ? Math.max(...Object.values(document.mesh.vertices).map(v => Math.max(Math.abs(v.point[0]), Math.abs(v.point[1]))))
    : frame.extentMeters / 2;
  const cellSize = Math.max(1, frame.blockSizeMeters);
  const descriptor =
    settings.descriptor ??
    synthSite(NOMINAL_PRESET, settings.config, seed, {
      extentMeters: frame.extentMeters,
      cityRadiusMeters: frame.cityRadiusMeters
    });
  const geo = siteToGeography(descriptor, !!settings.descriptor);
  const baseProgram = siteToProgram(descriptor);
  const program: CityProgram = {
    ...baseProgram,
    wallPlan: resolveWallPlan(baseProgram.wallPlan ?? DEFAULT_WALL_PLAN, settings.config.wall)
  };
  const params: CityParams = {
    seed,
    extentMeters: townExtentMeters(frame),
    cityRadiusMeters: document.populationPlan
      ? document.populationPlan.cityRadiusMeters
      : settings.descriptor &&
          (settings.facilityLayout === "population" ||
            (settings.buildingHeightPolicy &&
              supportsBuildingHeightVariation(
                settings.historicalPeriod ?? settings.descriptor.historicalPeriod ?? "ageOfExploration",
                settings.descriptor.civilization?.tradition
              )))
        ? settings.descriptor.frame.cityRadiusMeters * Math.sqrt(settings.housingAreaScale ?? 1)
        : (settings.descriptor?.frame.cityRadiusMeters ?? frame.cityRadiusMeters),
    dwellings: document.populationPlan?.requiredDwellings ?? descriptor.burg.dwellings,
    cellSizeMeters: cellSize,
    lloydPasses: 1,
    urbanNPatches: settings.urbanNPatches
  };
  const { cells, faceIdOf } = readMesh
    ? cellsFromMesh(document.mesh, settings.descriptor?.regionalContext ? townExtentMeters(frame) / 2 : half)
    : { cells: [], faceIdOf: [] };
  return { cells, faceIdOf, geo, program, params, half, cellSize };
}
