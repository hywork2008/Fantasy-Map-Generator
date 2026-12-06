import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

describe("a river harbour on natural relief (P8i-3)", () => {
  it("lays its quays level a shore's height over the river's water", () => {
    const seed = "c0-0",
      settings: ReturnType<typeof defaultGenerationSettings> = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(5000),
        historicalPeriod: "lateMedieval",
        elevationPreset: "valley",
        elevationRelief: 3
      };
    settings.config = withPortTargets(
      { ...settings.config, coast: "none", rivers: ["through"] },
      { coast: false, rivers: [true, false] }
    );
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 });
    input.context.targetPopulation = 5000;
    const skeleton = generateVectorSkeleton(input, {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...vectorWallChoice(settings, seed, "lateMedieval", frame.extentMeters)
      }).document,
      doc = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 }),
      terrain = vectorTerrain(doc),
      harbor = doc.environment!.harbor!;
    expect(terrain.quays.length).toBe(harbor.spaces.length + harbor.piers.length);
    for (const quay of terrain.quays) {
      // The river's water beside the quay.
      const wet = quay.polygon.outer.flatMap(([x, y]) =>
        Array.from({ length: 30 * 8 }, (_, k) => {
          const r = 1 + Math.floor(k / 8),
            a = ((k % 8) * Math.PI) / 4;
          return terrain.waterAt([x + r * Math.cos(a), y + r * Math.sin(a)]);
        }).filter((l): l is number => l !== null)
      );
      expect(wet.length).toBeGreaterThan(0);
      const water = Math.max(...wet);
      expect(quay.level).toBeGreaterThan(water + 0.5);
      expect(quay.level).toBeLessThan(water + 2);
      // Level ground inside each quay and yard.
      if (quay.ground) {
        const inside = quay.polygon.outer.reduce<[number, number]>(
          (c, p) => [c[0] + p[0] / quay.polygon.outer.length, c[1] + p[1] / quay.polygon.outer.length],
          [0, 0]
        );
        expect(terrain.heightAt(inside)).toBeCloseTo(quay.level, 6);
      }
    }
  });
});
