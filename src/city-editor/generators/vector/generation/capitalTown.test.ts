import { describe, expect, it } from "vitest";
import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { planCapitalTownCell } from "@/city-editor/generators/burgage/capitalTownCell";
import { JP_CAPITAL_TOWN_PROFILE } from "@/city-editor/generators/burgage/profiles";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonArea } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { Point } from "@/city-editor/types/primitives";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

function capital(population: number, seed: string) {
  const settings = {
      ...defaultGenerationSettings(),
      plotFabric: "jp-capital-town" as const,
      historicalPeriod: "lateMedieval" as const,
      settlementGroup: "auto" as const,
      facilityLayout: "population" as const,
      population: defaultPopulationSettings(population)
    },
    input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("Japanese capital (docs/plan/ce-meshless-japanese-capital-town.md)", () => {
  it("divides a square block into mansions, or into mansions and rows of town houses, leaving no ground out", () => {
    const block: Point[] = [
        [0, 0],
        [123, 0],
        [123, 123],
        [0, 123]
      ],
      fronts = [0, 1, 2, 3],
      laid = Array.from({ length: 30 }, (_, i) =>
        planCapitalTownCell(block, { seed: `cell-${i}`, fronts, mansionShare: 0.5, draw: i / 30 })
      );
    for (const cell of laid) {
      const ground = [...cell.plots.map(p => p.ring), ...cell.open].reduce((n, r) => n + Math.abs(polygonArea(r)), 0);
      expect(ground).toBeCloseTo(123 * 123, 0);
      for (const p of cell.plots)
        expect(p.frontageMeters > JP_CAPITAL_TOWN_PROFILE.mansionFrontageMeters).toBe(cell.compounds.includes(p));
    }
    const counts = new Set(laid.map(c => c.compounds.length));
    expect(counts.has(0) && counts.size > 3).toBe(true);
    expect(planCapitalTownCell(block, { seed: "cell", fronts, mansionShare: 0, draw: 0 }).compounds).toEqual([]);
  });

  it("walls its mansions along the streets, clear of the streets and the houses", () => {
    const doc = capital(2500, "d");
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.algorithm).toBe("vector-urban-v84");
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    expect(JSON.stringify(parseVectorDocument(serializeVectorDocument(doc)))).toBe(JSON.stringify(doc));

    const data = vectorRenderData(doc),
      plans = (role: string) => data.surfaces.filter(s => s.pieceRole === role).flatMap(s => s.polygons),
      walls = [...plans("street-wall"), ...plans("street-gate")],
      houses = Object.values(doc.fabric!.cells).flatMap(c =>
        Array.from({ length: cellHouseCount(c) }, (_, i) => ({ outer: cellHouseRing(c, i), holes: [] }))
      ),
      streets = Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface);
    expect(walls.length).toBeGreaterThan(10);
    expect(regionsOverlap(walls, streets, 0.01)).toBe(false);
    expect(regionsOverlap(walls, houses, 0.01)).toBe(false);
    // The fences end against the houses' walls: over the whole town they enter them by a hand's breadth at most.
    expect(regionsOverlap(plans("plot-fence"), houses, 0.25)).toBe(false);

    const pieces = data.streetWalls!.map(w => w.model);
    for (const { part, scale } of pieces) {
      expect(japaneseTownPart(part), part).toBeDefined();
      expect(scale[0]).toBeLessThan(1.5);
    }
    const count = (kind: string) => pieces.filter(p => p.part.startsWith(`jp.${kind}.`)).length;
    expect(count("street-wall")).toBeGreaterThan(200);
    expect(count("street-wall-corner")).toBeGreaterThan(10);
    expect(count("mansion-gate")).toBeGreaterThan(5);
    expect(count("plot-fence")).toBeGreaterThan(50);
  }, 60000);
});
