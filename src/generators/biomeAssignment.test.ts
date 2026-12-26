import { describe, expect, it } from "vitest";
import {
  applyRegionalForestMask,
  classifySpecialBiome,
  isAboveTreeline,
  isPerennialSnowIce,
  smoothRegionMask,
  treelineHeight
} from "./biomeAssignment";

const base = {
  moisture: 20,
  temperature: 12,
  height: 30,
  hasRiver: false,
  flux: 0,
  coastDistance: 3,
  neighborOcean: false,
  x: 100,
  y: 100,
  volcanic: 0,
  volcanicActive: false,
  lavaFlow: false
};

describe("biomeAssignment", () => {
  it("does not classify mild lowland cold as glacier", () => {
    expect(isPerennialSnowIce(-3, 30)).toBe(false);
    expect(isPerennialSnowIce(-9, 25)).toBe(true);
    expect(isPerennialSnowIce(0, 90)).toBe(true);
    expect(isPerennialSnowIce(-2, 80)).toBe(true);
  });

  it("separates alpine tundra above treeline from montane below", () => {
    const temp = 8;
    const line = treelineHeight(temp);
    expect(isAboveTreeline(temp, line + 2)).toBe(true);
    expect(isAboveTreeline(temp, line - 5)).toBe(false);

    const alpine = classifySpecialBiome(
      { ...base, temperature: temp, height: line + 5, moisture: 12 },
      { profile: "global", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(alpine).toBe("alpineTundra");

    const montane = classifySpecialBiome(
      { ...base, temperature: temp, height: Math.max(50, line - 8), moisture: 16 },
      { profile: "mountainRealm", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(montane).toBe("montaneForest");
  });

  it("assigns mangrove on warm wet ocean coasts", () => {
    const key = classifySpecialBiome(
      {
        ...base,
        temperature: 26,
        moisture: 30,
        height: 22,
        coastDistance: 1,
        neighborOcean: true
      },
      { profile: "tropicalRiverBasin", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(key).toBe("mangrove");
  });

  it("assigns flooded forest on high-flux rivers", () => {
    const key = classifySpecialBiome(
      {
        ...base,
        temperature: 18,
        moisture: 26,
        hasRiver: true,
        flux: 80,
        height: 28
      },
      { profile: "global", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(key).toBe("floodedForest");
  });

  it("can reclassify temperate deciduous into centralEuropeanGreatForest under mask", () => {
    // Find coordinates with high mask under medievalEurope threshold
    let found = false;
    for (let x = 0; x < 500; x += 20) {
      for (let y = 0; y < 500; y += 20) {
        const mask = smoothRegionMask(x, y, 42 + 3);
        if (mask >= 0.38) {
          const key = applyRegionalForestMask(
            "temperateDeciduousForest",
            {
              ...base,
              temperature: 10,
              moisture: 18,
              height: 35,
              x,
              y
            },
            { profile: "medievalEurope", seed: 42, volcanicSoilStrength: 50 }
          );
          expect(key).toBe("centralEuropeanGreatForest");
          found = true;
          break;
        }
      }
      if (found) break;
    }
    expect(found).toBe(true);
  });

  it("classifies mediterranean woodland in dry warm band when mask allows", () => {
    let hit: string | null = null;
    for (let x = 0; x < 400; x += 15) {
      for (let y = 0; y < 400; y += 15) {
        const key = classifySpecialBiome(
          {
            ...base,
            temperature: 18,
            moisture: 12,
            height: 32,
            x,
            y
          },
          { profile: "mediterranean", seed: 7, volcanicSoilStrength: 50 }
        );
        if (key === "mediterraneanWoodlandScrub") {
          hit = key;
          break;
        }
      }
      if (hit) break;
    }
    expect(hit).toBe("mediterraneanWoodlandScrub");
  });

  it("can assign cold steppe on cool dry continental flats", () => {
    let hit: string | null = null;
    for (let x = 0; x < 500; x += 20) {
      for (let y = 0; y < 500; y += 20) {
        const key = classifySpecialBiome(
          {
            ...base,
            temperature: 6,
            moisture: 8,
            height: 35,
            x,
            y
          },
          { profile: "medievalEurope", seed: 11, volcanicSoilStrength: 50 }
        );
        if (key === "coldSteppe") {
          hit = key;
          break;
        }
      }
      if (hit) break;
    }
    expect(hit).toBe("coldSteppe");
  });

  it("judges dryness by rain and temperature together", () => {
    const dryBiomes = (temperature: number, moisture: number) => {
      const found = new Set<string | null>();
      for (let x = 0; x < 500; x += 20) {
        for (let y = 0; y < 500; y += 20) {
          const cell = { ...base, temperature, moisture, height: 25, x, y };
          const options = { profile: "global", seed: 11, volcanicSoilStrength: 50 } as const;
          found.add(classifySpecialBiome(cell, options));
          found.add(applyRegionalForestMask("grassland", cell, options));
        }
      }
      return ["xericShrubland", "coldSteppe"].filter(key => found.has(key));
    };
    // 600 mm: humid at eastern England's 10 °C, semi-arid at 25 °C.
    expect(dryBiomes(10, 10)).toEqual([]);
    expect(dryBiomes(25, 10)).toEqual(["xericShrubland"]);
  });

  it("can assign tropical dry forest between savanna and seasonal forest moisture", () => {
    let hit: string | null = null;
    for (let x = 0; x < 500; x += 20) {
      for (let y = 0; y < 500; y += 20) {
        const key = classifySpecialBiome(
          {
            ...base,
            temperature: 24,
            moisture: 16,
            height: 30,
            x,
            y
          },
          { profile: "tropicalRiverBasin", seed: 3, volcanicSoilStrength: 50 }
        );
        if (key === "tropicalDryForest") {
          hit = key;
          break;
        }
      }
      if (hit) break;
    }
    expect(hit).toBe("tropicalDryForest");
  });

  it("can assign boreal peatland on cold wet low flats", () => {
    let hit: string | null = null;
    for (let x = 0; x < 500; x += 20) {
      for (let y = 0; y < 500; y += 20) {
        const key = classifySpecialBiome(
          {
            ...base,
            temperature: 2,
            moisture: 26,
            height: 28,
            x,
            y
          },
          { profile: "global", seed: 5, volcanicSoilStrength: 50 }
        );
        if (key === "borealPeatland") {
          hit = key;
          break;
        }
      }
      if (hit) break;
    }
    // Very cold + very wet forces peat even without mask
    if (!hit) {
      hit = classifySpecialBiome(
        { ...base, temperature: 1, moisture: 28, height: 26, x: 0, y: 0 },
        { profile: "global", seed: 1, volcanicSoilStrength: 50 }
      );
    }
    expect(hit).toBe("borealPeatland");
  });

  it("does not place tropical dry forest under medievalEurope", () => {
    const key = classifySpecialBiome(
      { ...base, temperature: 24, moisture: 16, height: 30, x: 100, y: 100 },
      { profile: "medievalEurope", seed: 3, volcanicSoilStrength: 50 }
    );
    expect(key).not.toBe("tropicalDryForest");
  });

  it("classifies a tagged volcano's cone as barren rock, and lava-flow cells as cooled lava field", () => {
    const dormant = classifySpecialBiome(
      { ...base, volcanic: 0.9, volcanicActive: false },
      { profile: "global", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(dormant).toBe("volcanicBarrens");

    const active = classifySpecialBiome(
      { ...base, volcanic: 0.9, volcanicActive: true },
      { profile: "global", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(active).toBe("volcanicBarrens");

    const flow = classifySpecialBiome(
      { ...base, volcanic: 0.4, volcanicActive: true, lavaFlow: true },
      { profile: "global", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(flow).toBe("lavaField");
  });

  it("keeps a snow-capped volcano as glacier rather than the barren/lava override", () => {
    const key = classifySpecialBiome(
      { ...base, temperature: -10, height: 90, volcanic: 0.95, volcanicActive: true },
      { profile: "global", seed: 1, volcanicSoilStrength: 50 }
    );
    expect(key).toBe("glacier");
  });

  it("widens the volcanicSoil ring as volcanicSoilStrength increases", () => {
    const midIntensity = { ...base, volcanic: 0.4 };
    const weak = classifySpecialBiome(midIntensity, { profile: "global", seed: 1, volcanicSoilStrength: 0 });
    const strong = classifySpecialBiome(midIntensity, { profile: "global", seed: 1, volcanicSoilStrength: 100 });
    expect(weak).not.toBe("volcanicSoil");
    expect(strong).toBe("volcanicSoil");
  });
});
