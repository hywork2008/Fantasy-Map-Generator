import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { renderVectorDocument } from "@/city-editor/renderers/vector/documentSvg";
import type { Point } from "@/city-editor/types/primitives";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

const GUARDIAN = "urban:population-facility:hall:shrine:main";

function town(seed: string, { river = false, relief = false }) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric: "jp-strip-town" as const,
    historicalPeriod: "lateMedieval" as const,
    settlementGroup: "auto" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(1500),
    ...(relief ? { terrainField: { template: "noise" as const } } : {})
  };
  settings.config = { ...settings.config, rivers: river ? [{ placement: "through", form: "gentle" }] : [] };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("The guardian shrine of a Japanese town (docs/plan/ce-meshless-japanese-shrines.md)", () => {
  it("stands by the water, and the plan marks it with a torii", () => {
    const doc = town("d", { river: true });
    expect(validateVectorDocument(doc)).toEqual([]);
    const at = doc.placements[GUARDIAN].position,
      shore = Math.min(...allVectorWater(doc).map(w => nearestOnPolyline(at, [...w.outer, w.outer[0]]).dist));
    expect(shore).toBeLessThan(80);
    const marked = renderVectorDocument(doc).querySelector(`[data-vector-shrine="${GUARDIAN}"]`);
    expect(marked?.querySelectorAll("path").length).toBeGreaterThan(10);
  }, 60000);

  it("stands on the higher ground of a town with relief", () => {
    const doc = town("d", { relief: true }),
      terrain = vectorTerrain(doc),
      heights = Object.values(doc.fabric!.cells)
        .map(c => terrain.heightAt(c.origin as Point))
        .sort((a, b) => a - b);
    expect(terrain.hasRelief).toBe(true);
    expect(terrain.heightAt(doc.placements[GUARDIAN].position)).toBeGreaterThan(heights[heights.length >> 1]);
  }, 60000);
});
