import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { renderVectorDocument } from "@/city-editor/renderers/vector/documentSvg";
import type { Point } from "@/city-editor/types/primitives";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

const GUARDIAN = "urban:population-facility:hall:shrine:main";

function town(seed: string, { river = false, relief = false, people = 1500 }) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric: "jp-strip-town" as const,
    historicalPeriod: "lateMedieval" as const,
    settlementGroup: "auto" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(people),
    ...(relief ? { terrainField: { template: "noise" as const }, elevationPreset: "dome" as const } : {})
  };
  settings.config = { ...settings.config, rivers: river ? [{ placement: "through", form: "gentle" }] : [] };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("The guardian shrine of a Japanese town (docs/plan/ce-meshless-japanese-shrines.md)", () => {
  it("stands by the water, and the plan draws its halls and grove", () => {
    const doc = town("b", { river: true });
    expect(validateVectorDocument(doc)).toEqual([]);
    const at = doc.placements[GUARDIAN].position,
      shore = Math.min(
        // Not the moat the town dug round itself.
        ...[...vectorWaterSurfaces(doc)]
          .filter(([id]) => !id.includes("moat"))
          .map(([, w]) => nearestOnPolyline(at, [...w.outer, w.outer[0]]).dist)
      );
    expect(shore).toBeLessThan(80);
    const marked = renderVectorDocument(doc).querySelector(`[data-vector-shrine="${GUARDIAN}"]`);
    expect(marked?.querySelectorAll("path").length).toBeGreaterThan(10);
  }, 60000);

  it("leaves room for a temple with a pagoda away from it, whose roofs the plan draws", () => {
    const doc = town("d", { people: 3000 }),
      temple = doc.placements["urban:population-facility:hall:temple:three-storied"];
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(temple.building!.footprint).toHaveLength(2);
    const [x, y] = doc.placements[GUARDIAN].position;
    expect(Math.hypot(temple.position[0] - x, temple.position[1] - y)).toBeGreaterThan(100);
    const mark = renderVectorDocument(doc).querySelector(`[data-vector-pagoda="${temple.id}"]`);
    expect(mark?.getAttribute("data-storeys")).toBe("3");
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
