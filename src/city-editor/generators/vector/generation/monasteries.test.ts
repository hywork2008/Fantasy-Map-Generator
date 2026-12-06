import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { validateVectorMonasteries } from "@/city-editor/generators/vector/monastery";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };

describe("religious houses by the mesh editor's precinct rules (feature parity P6c)", () => {
  it("founds an abbey and a friary in a Latin town of 8,000 and keeps the houses off their precincts", () => {
    const seed = "k1",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(8000),
        historicalPeriod: "lateMedieval" as const
      };
    settings.config = {
      ...settings.config,
      coast: "none",
      rivers: [],
      features: { ...settings.config.features, walls: false }
    };
    const skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "lateMedieval")
      }).document,
      houses = Object.values(skeleton.environment?.monasteries ?? {});
    expect(houses.map(h => h.kind).sort()).toEqual(["abbey", "friary"]);
    expect(validateVectorMonasteries(skeleton)).toEqual([]);
    const roads = Object.values(skeleton.paths)
      .filter(p => p.role === "road")
      .map(pathSurface);
    for (const h of houses) {
      expect(h.buildings.some(b => b.role === "church")).toBe(true);
      expect(
        regionBoolean([{ outer: h.precinct, holes: [] }], roads, "intersection").reduce((n, r) => n + regionArea(r), 0)
      ).toBeLessThan(1e-3);
    }
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 8000, lotOccupancy: 1 });
    expect(city.environment?.monasteries).toEqual(skeleton.environment?.monasteries);
    expect(featureReservations(city).length).toBeGreaterThan(0);
    const houseLots = Object.values(city.placements).filter(p => p.display?.kind === "housing");
    for (const h of houses)
      for (const lot of houseLots)
        expect(
          regionBoolean([{ outer: h.precinct, holes: [] }], [lot.site], "intersection").reduce(
            (n, r) => n + regionArea(r),
            0
          )
        ).toBeLessThan(0.5);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });

  it("lays a walled town's abbey outside the walls beside an approach road, the site taking its precinct (P9i-1)", () => {
    const seed = "a1",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(8000),
        historicalPeriod: "lateMedieval" as const
      };
    settings.config = { ...settings.config, coast: "none", features: { ...settings.config.features, walls: true } };
    const skeleton = generateVectorSkeleton(
        vectorInputFromEditor({
          settings,
          seed,
          frame: { extentMeters: 1600, cityRadiusMeters: 400, blockSizeMeters: 50 },
          lotOccupancy: 1
        }),
        { ...DEFAULT_VECTOR_GENERATION, seed, ...vectorWallChoice(settings, seed, "lateMedieval") }
      ).document,
      wall = samplePath(Object.values(skeleton.paths).find(p => p.role === "wall")!).map(s => s.point),
      houses = Object.values(skeleton.environment?.monasteries ?? {}),
      abbey = houses.find(h => h.kind === "abbey")!;
    expect(houses.map(h => h.kind).sort()).toEqual(["abbey", "friary"]);
    expect(skeleton.generation?.diagnostics.map(d => d.code)).not.toContain("monastery-unplaced");
    const centre = polygonCentroid(abbey.precinct),
      edge = nearestOnPolyline(centre, wall).dist;
    expect(pointInPolygon(centre, wall)).toBe(false);
    expect(edge).toBeGreaterThan(40);
    expect(edge).toBeLessThan(280);
    expect(validateVectorMonasteries(skeleton)).toEqual([]);
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 8000, lotOccupancy: 1 });
    expect(validateVectorDocument(city)).toEqual([]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });
});
