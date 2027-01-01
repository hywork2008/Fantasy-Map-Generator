import { describe, expect, it } from "vitest";
import { automaticHousingProfile } from "@/buildings/appearance/automaticHousing";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { segmentsIntersect } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { Point } from "@/city-editor/types/primitives";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

/** `plain`: on the river and roads of the editor's own plain site. */
function village(population: number, seed: string, plain = false) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric: "jp-clustered-village" as const,
    historicalPeriod: "lateMedieval" as const,
    settlementGroup: "village" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(population)
  };
  if (!plain) settings.config = { ...settings.config, rivers: [{ placement: "through", form: "gentle" }] };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, request.task).document;
}

const crossesLine = (a: Point, b: Point, line: readonly Point[]) =>
  line.slice(1).some((p, i) => segmentsIntersect(a, b, line[i], p));

describe("Japanese village of ditched homesteads (docs/plan/ce-meshless-japanese-plot-patterns.md §5.1)", () => {
  it.each([
    [100, "a"],
    [400, "b"],
    [1000, "c"]
  ] as const)(
    "houses %i people among paddies and dry fields, its ditches off the roads",
    (population, seed) => {
      const doc = village(population, seed);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.algorithm).toBe("vector-urban-v78");
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(doc.generation!.settings.wall).toBe("none");
      const area = Object.fromEntries(doc.environment!.landUse!.zones.map(z => [z.kind, z.areaM2]));
      expect(area.pasture).toBeUndefined();
      expect(area.meadow).toBeUndefined();
      expect(area.paddy / (area.paddy + area.arable)).toBeGreaterThan(0.55);
      expect(area.paddy / (area.paddy + area.arable)).toBeLessThan(0.7);

      const data = vectorRenderData(doc),
        ditches = data.surfaces.filter(s => s.pieceRole === "plot-ditch").flatMap(s => s.polygons),
        roads = Object.values(doc.paths)
          .filter(p => p.role === "road")
          .map(pathSurface),
        lanes = data.surfaces.filter(s => s.kind === "road").flatMap(s => s.polygons);
      expect(ditches.length).toBeGreaterThan(0);
      expect(data.surfaces.some(s => s.pieceRole === "plot-wall")).toBe(false);
      expect(regionsOverlap(ditches, [...roads, ...lanes], 0.5)).toBe(false);
      const houses = data.surfaces.flatMap(s => s.houses ?? []);
      expect(houses.every(h => !h.village && h.appearance!.every(a => a?.profileId === "japanese"))).toBe(true);
      expect(houses.every(h => h.massing!.every(m => m.roof.material === "thatch"))).toBe(true);
      expect(JSON.stringify(parseVectorDocument(serializeVectorDocument(doc)))).toBe(JSON.stringify(doc));
    },
    60000
  );

  it.each(["s3", "s7", "s11", "s13"])(
    "lays its roads to the centre and across the river (seed %s)",
    seed => {
      const doc = village(800, seed, true),
        river = samplePath(doc.paths["input-river"]).map(s => s.point),
        far = Object.values(doc.paths).filter(
          p => p.id.startsWith("input-road:") && crossesLine([0, 0], samplePath(p)[0].point, river)
        );
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      // The bridge leads on to a road of the far bank.
      expect(Object.values(doc.connections.bridges).length).toBeGreaterThan(0);
      expect(far.length).toBeGreaterThan(0);
    },
    60000
  );

  it("refuses more than its most people", () => {
    expect(() => village(1200, "a")).toThrow("urban-village-population");
  });

  it("never draws the Japanese style for a standalone European town", () => {
    for (let i = 0; i < 60; i++) expect(automaticHousingProfile(undefined, false, `s${i}`)).not.toBe("japanese");
  });
});
