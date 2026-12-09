import { describe, expect, it } from "vitest";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { COMPOUND_ENABLED_GROUPS, dispatchVectorGeneration, vectorGenerationEngine } from "./dispatch";
import { syntheticVectorInput } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { VECTOR_URBAN_ALGORITHM, vectorUrbanAlgorithm } from "./urbanState";

describe("generation dispatcher in phase G0 (docs/plan/ce-meshless-burg-group-generation.md §4.0)", () => {
  it("sends every group to the town and village engine while none is moved to the compound engine", () => {
    expect(COMPOUND_ENABLED_GROUPS.size).toBe(0);
    const input = syntheticVectorInput("dispatch-g0", 100, false);
    for (const settlementGroup of ["fort", "monastery", "caravanserai", "trading_post", "town"] as const) {
      const urban: VectorUrbanSettings = { ...DEFAULT_VECTOR_URBAN, settlementGroup };
      expect(vectorGenerationEngine(input, { kind: "urban", settings: urban })).toBe("urban");
      expect(vectorUrbanAlgorithm(urban)).toBe(VECTOR_URBAN_ALGORITHM);
    }
    expect(
      vectorGenerationEngine(input, {
        kind: "skeleton",
        settings: { ...DEFAULT_VECTOR_GENERATION, settlement: "fort" }
      })
    ).toBe("urban");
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
