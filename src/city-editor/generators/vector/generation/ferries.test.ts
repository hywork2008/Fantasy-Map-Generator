import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_CONFIG } from "@/city-editor/generators/site/siteConfig";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import { ferryJetties, validateVectorFerries } from "@/city-editor/generators/vector/ferry";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { ferriesWhereUnbridged } from "./ferries";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";

describe("ferries on rivers no bridge of the period spans (feature parity P5b-4)", () => {
  it("ends each road on the town bank and crosses square to the river from a jetty", () => {
    const seed = "ferry",
      d = synthSite("smallTown", { ...DEFAULT_SITE_CONFIG, coast: "none", rivers: ["through"] }, seed);
    // FMG's decision for the river: a ferry, as for a channel wider than the period's bridges.
    d.rivers[0].crossing = {
      kind: "ferry",
      widthMeters: d.rivers[0].widthMeters,
      depthMeters: 3,
      clearanceMeters: 4,
      openingMeters: 0,
      navigationRequired: true,
      reason: "tooWide"
    };
    const skeleton = generateVectorSkeleton(vectorInputFromDescriptor(d), {
        ...DEFAULT_VECTOR_GENERATION,
        seed
      }).document,
      ferries = Object.values(skeleton.environment?.ferries ?? {}),
      water = allVectorWater(skeleton);
    expect(ferries.length).toBeGreaterThan(0);
    expect(validateVectorFerries(skeleton)).toEqual([]);
    // No bridge on a ferry river, and no road runs into its water.
    expect(Object.keys(skeleton.connections.bridges)).toEqual([]);
    for (const road of Object.values(skeleton.paths).filter(p => p.role === "road"))
      expect(
        regionBoolean([pathSurface(road)], water, "intersection").reduce((n, r) => n + regionArea(r), 0)
      ).toBeLessThan(1e-3);
    for (const f of ferries) {
      // Each jetty runs from the bank out into the river.
      expect(regionBoolean(ferryJetties(f), water, "intersection").length).toBeGreaterThan(0);
    }
    // The road goes on beyond the river from the far bank (P9g-3), dry as the others (checked above).
    expect(Object.keys(skeleton.paths).some(id => id.endsWith(":far"))).toBe(true);
    // Each jetty is drawn as a timber pier, each ferry keeps its boat at its town jetty.
    const data = vectorRenderData(skeleton);
    expect(data.piers!.filter(p => p.id.startsWith("ferry:")).length).toBeGreaterThanOrEqual(ferries.length);
    expect(data.ferryBoats!.map(b => b.id)).toEqual(ferries.map(f => `${f.id}:boat`));
    for (const boat of data.ferryBoats!) expect(containsRegion(water, boat.point)).toBe(true);
    const city = generateVectorUrban(skeleton, {
      ...DEFAULT_VECTOR_URBAN,
      population: d.burg.population,
      lotOccupancy: 1
    });
    expect(city.environment?.ferries).toEqual(skeleton.environment?.ferries);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });
});

describe("an FMG river meant for a bridge (docs/plan/river-city-crossings-and-navigation.md)", () => {
  it("keeps a ferry where a road crosses it and FMG certified no bridge for the town", () => {
    const d = synthSite("smallTown", { ...DEFAULT_SITE_CONFIG, coast: "none", rivers: ["through"] }, "ferry"),
      river = d.rivers[0];
    river.crossing = {
      kind: "fixedBridge",
      widthMeters: river.widthMeters,
      depthMeters: 3,
      clearanceMeters: 4,
      openingMeters: 20,
      navigationRequired: true,
      reason: "fixedClearance"
    };
    expect(ferriesWhereUnbridged(d).rivers[0].crossing?.kind).toBe("ferry");
    // A river no road crosses keeps FMG's word.
    expect(ferriesWhereUnbridged({ ...d, roads: [] }).rivers[0].crossing?.kind).toBe("fixedBridge");
  });
});
