import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorInputFromEditor } from "./editorInput";
import { CIVIC_PLAZA_ID, HARBOR_MARKET_ID } from "./market";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };

describe("market day on the civic plaza (feature parity P6b)", () => {
  it("lays the mesh editor's six stalls along the plaza's long sides, clear of the streets, in a walled river town", () => {
    // Seeds m1 and m2 drew six stalls until the ring branch roads were dropped (§8.25); they draw five now.
    const seed = "m0",
      settings = { ...defaultGenerationSettings(), population: defaultPopulationSettings(5000) };
    settings.config = {
      ...settings.config,
      coast: "none",
      rivers: ["through"],
      features: { ...settings.config.features, plaza: true, temple: true, walls: true }
    };
    const skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "lateMedieval")
      }).document,
      plaza = skeleton.environment!.features[CIVIC_PLAZA_ID],
      // The square's furniture (B6b) is listed with the plaza too; the stalls are the rest.
      stalls = plaza.placementIds.filter(id => id !== "civic:plaza-furniture").map(id => skeleton.placements[id]);
    expect(skeleton.placements["civic:plaza-furniture"]?.modelId).toMatch(/^(pillory-and-stocks|market-cross-)/);
    expect(plaza.settings.activity).toBe("market-day");
    expect(stalls.map(s => s.modelId)).toEqual([
      "market-produce-stall",
      "market-bread-stall",
      "market-grain-table",
      "market-produce-stall",
      "market-goods-booth",
      "market-bread-stall"
    ]);
    const roads = Object.values(skeleton.paths)
      .filter(p => p.role === "road")
      .map(pathSurface);
    for (const stall of stalls) {
      expect(stall.site.outer.every(p => pointInPolygon(p, plaza.boundary.outer))).toBe(true);
      expect(regionBoolean([stall.site], roads, "intersection").reduce((n, r) => n + regionArea(r), 0)).toBeLessThan(
        1e-3
      );
    }
    expect(plaza.pieces.some(p => p.id.includes(":aisle:"))).toBe(true);
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    expect(city.placements[stalls[0].id]).toEqual(stalls[0]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });
});

describe("harbour market (feature parity P9f-3)", () => {
  it("lays a fish market behind a port's quays, clear of the water, the roads and the harbour", () => {
    const d = JSON.parse(
        readFileSync(resolve(__dirname, "../../../data/fixtures/shroutumn-20261003.json"), "utf8")
      ).descriptor,
      settings = {
        ...defaultGenerationSettings(),
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population),
        historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const)
      },
      cityFrame = {
        extentMeters: d.frame.extentMeters,
        cityRadiusMeters: d.frame.cityRadiusMeters,
        blockSizeMeters: 50
      },
      input = vectorInputFromEditor({ settings, seed: "p", frame: cityFrame, lotOccupancy: 1 }),
      skeleton = generateVectorSkeleton(input, {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p",
        ...vectorWallChoice(settings, "p", settings.historicalPeriod, cityFrame.extentMeters)
      }).document,
      market = skeleton.environment!.features[HARBOR_MARKET_ID];
    expect(skeleton.environment!.harbor).toBeDefined();
    expect(market.settings.activity).toBe("market-day");
    const stalls = market.placementIds.map(id => skeleton.placements[id]);
    expect(stalls.length).toBeGreaterThan(0);
    expect(stalls.every(s => /^market-(fish|produce|goods)/.test(s.modelId))).toBe(true);
    expect(regionsOverlap([market.boundary], allVectorWater(skeleton), 1e-3)).toBe(false);
    for (const road of Object.values(skeleton.paths).filter(p => p.role === "road"))
      expect(regionsOverlap([market.boundary], [pathSurface(road)], 1e-3)).toBe(false);
  });
});
