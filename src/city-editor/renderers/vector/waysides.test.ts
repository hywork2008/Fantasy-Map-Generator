import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { vectorRenderData } from "./renderData";
import { WAYSIDE_ROLE } from "./waysides";

function drawn(plotFabric: PlotFabric, population: number, historicalPeriod: HistoricalPeriod) {
  const settings = {
      ...defaultGenerationSettings(),
      plotFabric,
      historicalPeriod,
      settlementGroup: "auto" as const,
      facilityLayout: "population" as const,
      population: defaultPopulationSettings(population)
    },
    input = { seed: "d", settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    }),
    data = vectorRenderData(dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document);
  return {
    data,
    street: (data.streetWalls ?? []).map(wall => wall.model.part),
    precincts: [...(data.japaneseWorkshops?.values() ?? [])].flatMap(w => (w.precinct ?? []).map(p => p.model.part))
  };
}

describe("Jizo and Inari by the streets (docs/plan/ce-meshless-japanese-waysides.md)", () => {
  it("stands them in a town clear of its houses, streets and walls, and in its temples and quarters' shrine", () => {
    const { data, street, precincts } = drawn("jp-castle-town", 2500, "lateMedieval"),
      count = (parts: string[], pattern: RegExp) => parts.filter(part => pattern.test(part)).length,
      grounds = data.surfaces.find(s => s.pieceRole === WAYSIDE_ROLE)!.polygons.map(p => p.outer);
    expect(count(street, /^jp\.jizo/)).toBeGreaterThan(1);
    expect(count(street, /^jp\.inari/)).toBeGreaterThan(1);
    expect(grounds).toHaveLength(count(street, /^jp\.(jizo|inari)/));
    expect(count(precincts, /^jp\.jizo\.six$/)).toBeGreaterThan(0);
    // The guardian shrine has one torii, the Inari of the quarters more.
    expect(count(precincts, /^jp\.torii$/)).toBeGreaterThan(2);
    // Neither bibs nor foxes are attested before the Edo period.
    expect(count([...street, ...precincts], /bib|foxes/)).toBe(0);
    for (const { kind, polygons } of data.surfaces)
      if (["building", "road", "river", "wall"].includes(kind))
        for (const { outer, holes } of polygons)
          for (const ring of grounds)
            expect(ring.some(p => pointInPolygon(p, outer) && !holes.some(h => pointInPolygon(p, h)))).toBe(false);
  }, 60000);

  it("gives a village a Jizo and no Inari, and the Edo period its bibs", () => {
    const village = drawn("jp-clustered-village", 400, "lateMedieval").street;
    expect(village.some(part => part.startsWith("jp.jizo"))).toBe(true);
    expect(village.includes("jp.inari")).toBe(false);
    const jizo = drawn("jp-strip-town", 1500, "maritimeEra").street.filter(part => part.startsWith("jp.jizo"));
    expect(jizo.length).toBeGreaterThan(0);
    expect(jizo.every(part => part.endsWith("-bib"))).toBe(true);
  }, 60000);
});
