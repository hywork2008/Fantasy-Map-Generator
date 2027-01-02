import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { vectorRenderData } from "./renderData";
import { roadsideCrosses } from "./roadsideCrosses";
import { createVectorScene } from "./scene3d";
import { WAYSIDE_ROLE } from "./waysides";

function town(historicalPeriod: HistoricalPeriod, buildingAppearanceProfile: string, population = 4000) {
  const settings = {
      ...defaultGenerationSettings(),
      buildingAppearanceProfile,
      historicalPeriod,
      settlementGroup: "auto" as const,
      facilityLayout: "population" as const,
      population: defaultPopulationSettings(population)
    },
    input = { seed: "d", settings, frame: { extentMeters: 1600, cityRadiusMeters: 350, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("crosses by the roads of a Christian town (docs/plan/ce-meshless-european-waysides.md)", () => {
  it("stands them by the roads, facing them, clear of what is built, and draws their models", () => {
    const doc = town("lateMedieval", "northern-urban"),
      data = vectorRenderData(doc),
      crosses = data.roadsideCrosses ?? [],
      grounds = data.surfaces.find(s => s.pieceRole === WAYSIDE_ROLE)!.polygons.map(p => p.outer);
    expect(crosses.length).toBeGreaterThan(1);
    expect(grounds).toHaveLength(crosses.length);
    expect(crosses.some(c => c.modelId === "wayside-shrine")).toBe(true);
    const roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => samplePath(p).map(s => s.point));
    for (const { center, angle } of crosses) {
      const near = (p: readonly [number, number]) =>
        Math.min(...roads.map(road => nearestOnPolyline([p[0], p[1]], road).dist));
      expect(near(center)).toBeLessThan(12);
      // The model's front, +z, is south on the plan.
      expect(near([center[0] + Math.sin(angle), center[1] - Math.cos(angle)])).toBeLessThan(near(center) - 0.9);
    }
    for (const { kind, polygons } of data.surfaces)
      if (["building", "road", "river", "wall"].includes(kind))
        for (const { outer, holes } of polygons)
          for (const ring of grounds)
            expect(ring.some(p => pointInPolygon(p, outer) && !holes.some(h => pointInPolygon(p, h)))).toBe(false);
    const scene = createVectorScene(data);
    let layer = 0;
    scene.group.traverse(object => {
      if (object.userData.representation === "bv-roadside-cross") layer++;
      expect(object.userData.pieceRole).not.toBe(WAYSIDE_ROLE);
    });
    expect(layer).toBe(1);
    scene.dispose();
  }, 60000);

  it("raises plain crosses alone before the 14th century, fewer after the Reformation, and none in antiquity", () => {
    const early = vectorRenderData(town("highMedieval", "mediterranean", 1500)).roadsideCrosses ?? [];
    expect(early.length).toBeGreaterThan(0);
    expect(new Set(early.map(c => c.modelId))).toEqual(new Set(["wayside-cross"]));
    const late = town("maritimeEra", "northern-urban", 1500),
      data = vectorRenderData(late),
      surfaces = data.surfaces.filter(surface => surface.pieceRole !== WAYSIDE_ROLE),
      count = (faith: "latinCatholic" | "protestant") => {
        const site = late.site!,
          descriptor = { ...site.descriptor, civilization: { faith } } as typeof site.descriptor;
        return roadsideCrosses({ ...late, site: { ...site, descriptor } }, surfaces, {
          center: data.center,
          extent: data.extentMeters
        }).length;
      };
    expect(count("protestant")).toBeLessThan(count("latinCatholic"));
    expect(vectorRenderData(town("classicalAntiquity", "mediterranean", 1500)).roadsideCrosses).toBeUndefined();
  }, 60000);
});
