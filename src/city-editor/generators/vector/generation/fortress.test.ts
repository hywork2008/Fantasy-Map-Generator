import { describe, expect, it } from "vitest";
import archiagu from "@/city-editor/data/fixtures/archiagu-20261010.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { vectorInputFromEditor } from "./editorInput";
import { FORTRESS_WALL_ID } from "./fortress";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function settingsFor(fort: Partial<NonNullable<GenerationSettings["townFortification"]>>, rivers = false) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(5000),
    historicalPeriod: "ageOfExploration",
    townFortification: {
      kind: "bastioned",
      outworks: "ravelins",
      ditch: "dry",
      streetPlan: "radial",
      dimensionPolicy: "artillery-v1",
      ...fort
    }
  };
  if (!rivers) settings.config = { ...settings.config, rivers: [] };
  return settings;
}

describe("meshless bastioned town from the mesh editor's fortress planner (feature parity P4c)", () => {
  it("adopts the trace, gates, routes and works as fixed input and houses the town inside", () => {
    const seed = "g0",
      settings = settingsFor({}),
      input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
      plan = Object.values(input.environment!.defenses!)[0];
    expect(vectorWallChoice(settings, seed, "ageOfExploration")).toEqual({ wall: "none" });
    expect(input.paths[FORTRESS_WALL_ID]).toMatchObject({ role: "wall", editPolicy: "fixed" });
    expect(plan.bastions.length).toBeGreaterThanOrEqual(5);
    expect(plan.outworks.length).toBeGreaterThan(0);
    expect(plan.ditches[0].kind).toBe("dry");
    const civic = plan.accesses.filter(a => a.role === "civic");
    expect(civic.length).toBeGreaterThan(0);
    for (const access of civic) {
      expect(input.connections.gates[access.portal.id]?.wallPathId).toBe(FORTRESS_WALL_ID);
      expect(input.paths[access.roadPathIds[0]].role).toBe("road");
    }
    const skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, wall: "none" }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    expect(
      Object.values(city.paths)
        .filter(p => p.role === "wall")
        .map(p => p.id)
    ).toEqual([FORTRESS_WALL_ID]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
    expect(vectorRenderData(city).surfaces.length).toBeGreaterThan(0);
  });

  it("builds wet ditches and the organic plan, and stops on water it cannot close", () => {
    const wet = vectorInputFromEditor({ settings: settingsFor({ ditch: "wet", outworks: "none" }), seed: "g2", frame });
    expect(Object.values(wet.environment!.defenses!)[0].ditches.every(d => d.kind === "wet")).toBe(true);
    expect(() =>
      vectorInputFromEditor({ settings: settingsFor({ streetPlan: "organic" }), seed: "g3", frame, lotOccupancy: 1 })
    ).not.toThrow();
    // A wet ditch cannot be held where a river runs through the works, as in the mesh editor.
    expect(() =>
      vectorInputFromEditor({ settings: settingsFor({ ditch: "wet", outworks: "none" }, true), seed: "g4", frame })
    ).toThrow("fortress-water-conflict");
  });

  // A river through the works passes it at sluices (P9h-4), on the plain site and on a synthesized meander.
  for (const rivers of [undefined, ["meander"]] as const)
    it(`closes the works at sluices where ${rivers ? "a meander" : "the river"} runs through and bridges the routes`, () => {
      const seed = "g4",
        settings = settingsFor({}, true);
      if (rivers) settings.config = { ...settings.config, rivers: [...rivers] };
      const input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
        plan = Object.values(input.environment!.defenses!)[0];
      expect(plan.sluices!.length).toBeGreaterThan(0);
      for (const sluice of plan.sluices!)
        expect(plan.curtains.find(c => c.id === sluice.curtainId)?.closure).toBe("sluice");
      expect(validateVectorDocument(input)).toEqual([]);
      const skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, wall: "none" }).document,
        city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
      // Every road over the river stands on a bridge.
      expect(Object.keys(city.connections.bridges).length).toBeGreaterThan(0);
      expect(city.urban!.report.unplacedPopulation).toBe(0);
      expect(validateVectorDocument(city)).toEqual([]);
    });

  it("fortifies an FMG city on its own roads, keeping their courses beyond the glacis (P9h-4)", () => {
    const d = structuredClone((archiagu as { descriptor: BurgSiteDescriptor }).descriptor);
    d.burg.walls = true;
    const settings: GenerationSettings = {
        ...settingsFor({}),
        config: defaultGenerationSettings().config,
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population)
      },
      seed = d.burg.seed ?? String(d.burg.id),
      fmgFrame = {
        extentMeters: d.frame.extentMeters,
        cityRadiusMeters: d.frame.cityRadiusMeters,
        blockSizeMeters: 50
      },
      plain = vectorInputFromEditor({ settings: { ...settings, townFortification: undefined }, seed, frame: fmgFrame }),
      input = vectorInputFromEditor({ settings, seed, frame: fmgFrame, lotOccupancy: 1 }),
      plan = Object.values(input.environment!.defenses!)[0];
    // The river crosses the trace at a sluice. Since 849a7147e the trace has 11 fronts instead of 12 and meets the river
    // at a curtain alone, which makes it an inland-closed trace rather than a waterfront.
    expect(plan.sluices!.length).toBeGreaterThan(0);
    const roads = Object.values(input.paths).filter(p => p.role === "road" && p.id.startsWith("fmg-road:"));
    expect(roads.length).toBeGreaterThan(1);
    for (const road of roads) {
      // The road's far end is still where FMG's road leaves the map.
      const end = samplePath(road).at(-1)!.point,
        source = samplePath(plain.paths[road.id]).map(s => s.point);
      expect(Math.min(...[source[0], source.at(-1)!].map(p => Math.hypot(p[0] - end[0], p[1] - end[1])))).toBeLessThan(
        0.5
      );
    }
    const skeleton = generateVectorSkeleton(input, {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "ageOfExploration", fmgFrame.extentMeters)
      }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: d.burg.population, lotOccupancy: 1 });
    expect(city.urban!.report.unplacedPopulation).toBe(0);
    expect(validateVectorDocument(city)).toEqual([]);
  });
});
