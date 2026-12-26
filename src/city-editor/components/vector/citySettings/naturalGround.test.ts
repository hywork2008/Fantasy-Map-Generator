import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import {
  defaultVectorCityChoices,
  vectorCityRequest,
  vectorTerrainRequest
} from "@/city-editor/generators/vector/generation/editorCity";
import type { VectorEditorGenerationInput } from "@/city-editor/generators/vector/generation/editorInput";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { defaultForestMode } from "./naturalGround";

const input = (changes: Partial<GenerationSettings>): VectorEditorGenerationInput => ({
  seed: "forest-default",
  settings: { ...defaultGenerationSettings(), population: defaultPopulationSettings(800), ...changes },
  frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 }
});
const request = (changes: Partial<GenerationSettings>) => {
  const editorInput = input(changes);
  return vectorCityRequest(editorInput, defaultVectorCityChoices(editorInput), () => {
    throw new Error("unused");
  });
};
const groundOf = ({ task }: ReturnType<typeof request>) => (task.kind === "city" ? task.ground : undefined);

describe("the forest mode of a city whose mode was not chosen", () => {
  it.each<[string, Partial<GenerationSettings>]>([
    ["a fort", { settlementGroup: "fort" }],
    ["a fort of a chosen landform", { settlementGroup: "fort", fortTerrain: "mesa" }],
    ["a fort without natural ground", { settlementGroup: "fort", fortTerrain: "off" }],
    ["a fort on a terrain template", { settlementGroup: "fort", terrainField: { template: "crag" } }],
    ["a fort on the cells' heights", { settlementGroup: "fort", terrainField: { template: "cells" } }],
    ["a town", { settlementGroup: "town" }],
    ["a village", { settlementGroup: "village" }]
  ])("matches the ground %s is generated on", (_name, settings) => {
    expect(defaultForestMode(input(settings).settings)).toBe(groundOf(request(settings)) ? "surroundings" : "legacy");
  });

  it("is the woodland of the surroundings in Terrain mode", () => {
    expect(defaultForestMode(input({ mode: "terrain" }).settings)).toBe("surroundings");
  });

  it("hands the generator a density alone, and a chosen mode over it", () => {
    expect(groundOf(request({ settlementGroup: "fort" }))).not.toHaveProperty("forestSettings");
    expect(groundOf(request({ settlementGroup: "fort", forestDensity: "dense" }))?.forestSettings).toEqual({
      density: "dense"
    });
    expect(
      vectorTerrainRequest(input({ mode: "terrain", forestDensity: "sparse" }), { seed: "a" }).task.settings
        .forestSettings
    ).toEqual({ density: "sparse" });
    const legacy = { version: 1, mode: "legacy", density: "dense" } as const;
    expect(groundOf(request({ settlementGroup: "fort", forestSettings: legacy }))?.forestSettings).toEqual(legacy);
    // A town reads only a chosen mode.
    expect(
      request({ settlementGroup: "town", forestDensity: "dense" }).source.context.requestedSettings
    ).not.toHaveProperty("forestSettings");
  });
});
