import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { vectorWallChoice } from "./wallShape";
import { inStench, vectorWindmillSiting } from "./windmillSiting";

describe("windmill siting (docs/plan/ce-windmill-siting.md, feature parity P9i-3)", () => {
  it("keeps the mills of a walled town out of the wind shadow of its walls and roofs (W1)", () => {
    const seed = "a1",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(8000),
        historicalPeriod: "lateMedieval" as const
      };
    settings.config = {
      ...settings.config,
      coast: "none",
      rivers: [],
      features: { ...settings.config.features, walls: true }
    };
    const skeleton = generateVectorSkeleton(
        vectorInputFromEditor({
          settings,
          seed,
          frame: { extentMeters: 1600, cityRadiusMeters: 400, blockSizeMeters: 50 },
          lotOccupancy: 1
        }),
        { ...DEFAULT_VECTOR_GENERATION, seed, ...vectorWallChoice(settings, seed, "lateMedieval") }
      ).document,
      siting = vectorWindmillSiting(skeleton),
      mills = skeleton.environment!.landmarks!.windmills,
      wall = samplePath(Object.values(skeleton.paths).find(p => p.role === "wall")!).map(s => s.point),
      centre = skeleton.site!.center,
      upwind = [Math.cos(siting.facing), Math.sin(siting.facing)];
    // The mesh editor's rule put both mills within 33 m of the wall, behind it.
    expect(mills.length).toBe(2);
    for (const m of mills) {
      expect(siting.accepts(m.center, m.kind)).toBe(true);
      expect(m.facing).toBeCloseTo(siting.facing);
    }
    // Just outside the wall, a mill on the windward side has its wind; on the leeward side the wall and roofs take it.
    const outside = (sign: 1 | -1) => {
      const ray = (t: number): [number, number] => [centre[0] + upwind[0] * sign * t, centre[1] + upwind[1] * sign * t];
      let t = 0;
      while (nearestOnPolyline(ray(t), wall).dist > 1 || t < 10) t += 1;
      return ray(t + 40);
    };
    expect(siting.clearsWind(outside(1), "post")).toBe(true);
    expect(siting.clearsWind(outside(-1), "post")).toBe(false);
  });

  it("finds a mill in a tannery's stench only downwind of it and near (W2)", () => {
    // Facing east: the wind blows from the east, so the stench drifts west.
    expect(inStench([0, 0], [-200, 0], 0)).toBe(true);
    expect(inStench([0, 0], [-200, 150], 0)).toBe(true);
    expect(inStench([0, 0], [-200, 250], 0)).toBe(false);
    expect(inStench([0, 0], [200, 0], 0)).toBe(false);
    expect(inStench([0, 0], [-400, 0], 0)).toBe(false);
  });
});
