import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorInputFromEditor } from "./editorInput";
import { vectorPlacedFacilityCount } from "./facilityCounts";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

describe("facility counts set in the meshless city settings (feature parity P9i-2)", () => {
  it("replaces the automatic religious houses, gallows and guild works kind by kind", () => {
    const seed = "a1",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(8000),
        historicalPeriod: "lateMedieval" as const,
        facilityCounts: { abbey: 0, friary: 2, gallows: 0, masonry: 1, limeKiln: 1 }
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
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 8000, lotOccupancy: 1 });
    // Without the counts this town founds an abbey and a friary and raises the gallows, and a standalone town has no
    // guilds.
    expect(vectorPlacedFacilityCount(city, "abbey")).toBe(0);
    expect(vectorPlacedFacilityCount(city, "friary")).toBe(2);
    expect(vectorPlacedFacilityCount(city, "gallows")).toBe(0);
    expect(vectorPlacedFacilityCount(city, "masonry")).toBe(1);
    expect(vectorPlacedFacilityCount(city, "limeKiln")).toBe(1);
    expect(validateVectorDocument(city)).toEqual([]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });
});
