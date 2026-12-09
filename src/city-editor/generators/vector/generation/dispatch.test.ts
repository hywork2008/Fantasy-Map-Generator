import { describe, expect, it } from "vitest";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { dispatchVectorGeneration, vectorGenerationEngine } from "./dispatch";
import { syntheticVectorInput } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { VECTOR_URBAN_ALGORITHM, vectorUrbanAlgorithm } from "./urbanState";

describe("generation dispatcher (docs/plan/ce-meshless-burg-group-generation.md §4.0)", () => {
  it("sends the four compound groups to the compound engine and every other group to the town engine (G4)", () => {
    const input = syntheticVectorInput("dispatch-g0", 100, false);
    for (const settlementGroup of ["capital", "city", "town", "village", "hamlet"] as const) {
      const urban: VectorUrbanSettings = { ...DEFAULT_VECTOR_URBAN, settlementGroup };
      expect(vectorGenerationEngine(input, { kind: "urban", settings: urban })).toBe("urban");
      expect(vectorUrbanAlgorithm(urban)).toBe(VECTOR_URBAN_ALGORITHM);
    }
    for (const settlementGroup of ["fort", "monastery", "caravanserai", "trading_post"] as const) {
      const urban: VectorUrbanSettings = { ...DEFAULT_VECTOR_URBAN, settlementGroup };
      expect(vectorGenerationEngine(input, { kind: "urban", settings: urban })).toBe("compound");
      expect(vectorUrbanAlgorithm(urban)).toBe("vector-urban-compound-v1");
    }
    // A document from before the groups that holds `settlement: "fort"` alone is a fort (D5).
    expect(
      vectorGenerationEngine(input, {
        kind: "skeleton",
        settings: { ...DEFAULT_VECTOR_GENERATION, settlement: "fort" }
      })
    ).toBe("compound");
  });

  it("generates a city exactly as the skeleton and urban passes did before it", () => {
    const input = syntheticVectorInput("dispatch-g0", 100, false);
    input.context.targetPopulation = 200;
    const skeleton = { ...DEFAULT_VECTOR_GENERATION, seed: "dispatch-g0" },
      urban = { ...DEFAULT_VECTOR_URBAN, population: 200 };
    const direct = generateVectorUrban(
      generateVectorSkeleton(input, skeleton, undefined, undefined, { urbanFollows: true }).document,
      urban
    );
    expect(dispatchVectorGeneration(input, { kind: "city", settings: skeleton, urban }).document).toEqual(direct);
    expect(dispatchVectorGeneration(input, { kind: "skeleton", settings: skeleton }).document).toEqual(
      generateVectorSkeleton(input, skeleton).document
    );
  });
});
