import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { vectorInputFromEditor } from "./editorInput";
import { vectorTreesGrow } from "./forest";
import { vectorAppearanceContext, vectorSiteBiome } from "./housingCulture";

describe("the meshless appearance context (feature parity P9j-3)", () => {
  it("takes a standalone town's chosen biome and the chosen housing climate over it, never over an FMG burg's biome", () => {
    expect(vectorAppearanceContext("lateMedieval", undefined, { biomeKey: "hotDesert" }).arid).toBe(true);
    expect(
      vectorAppearanceContext("lateMedieval", undefined, { biomeKey: "hotDesert", buildingAppearanceClimate: "forest" })
    ).toMatchObject({ arid: false, forest: true, wetland: false });
    const fmg = { biome: { id: 5, key: "grassland", name: "Grassland", color: "#000" } } as BurgSiteDescriptor;
    expect(vectorSiteBiome(fmg, { biomeKey: "hotDesert" })).toMatchObject({ key: "grassland" });
    expect(vectorSiteBiome(undefined, { biomeKey: "marine" })).toBeUndefined();
  });

  it("grows no trees round a standalone town given a tundra biome", () => {
    const input = (biomeKey?: string) =>
      vectorInputFromEditor({
        settings: {
          ...defaultGenerationSettings(),
          population: defaultPopulationSettings(2000),
          ...(biomeKey ? { biomeKey } : {})
        },
        seed: "biome",
        frame: { extentMeters: 1000, cityRadiusMeters: 300, blockSizeMeters: 50 },
        lotOccupancy: 1
      });
    expect(vectorTreesGrow(input())).toBe(true);
    expect(vectorTreesGrow(input("tundra"))).toBe(false);
  });
});
