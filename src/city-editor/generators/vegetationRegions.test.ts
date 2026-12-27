import { describe, expect, it } from "vitest";
import type { LandscapeClimate } from "@/city-editor/types/contracts/landscape";
import type { Point } from "@/city-editor/types/primitives";
import { VEGETATION_REGIONS, type VegetationRegion } from "@/data/vegetationRegions";
import { treeSpeciesForClimate } from "./landscapeTreeSpecies";
import { cherryGroves } from "./vegetationRegions";

const points = Array.from({ length: 4000 }, (_, i): Point => [(i % 80) * 8.3, Math.floor(i / 80) * 8.7]);
const biome = (key: string) => ({ id: 1, key, name: key, color: "green" });
const wood = (climate: LandscapeClimate) =>
  points.map(point => treeSpeciesForClimate("garden_parkland", { ...climate, seed: "flora" }, point, "woodland"));
const share = (trees: unknown[], species: string) => trees.filter(tree => tree === species).length / trees.length;

describe("regional floras", () => {
  it("mixes blossom and autumn trees into every wood of Japan, in the shares of the place", () => {
    const woods = Object.fromEntries(
      VEGETATION_REGIONS.map(vegetation => [vegetation, wood({ vegetation, temperatureC: 14 })])
    ) as Record<VegetationRegion, ReturnType<typeof wood>>;
    for (const trees of Object.values(woods)) {
      expect(share(trees, "edo_higan_cherry")).toBeGreaterThan(0.03);
      expect(share(trees, "japanese_maple")).toBeGreaterThan(0.08);
    }
    for (const conifer of ["silver_fir", "norway_spruce", "western_red_cedar", "scots_pine"])
      for (const trees of Object.values(woods)) expect(trees).not.toContain(conifer);
  });

  it("gathers the cherries in groves apart from the green wood", () => {
    const climate = { vegetation: "japanScenic", temperatureC: 14, seed: "flora" } as const,
      trees = wood(climate),
      { at } = cherryGroves(climate)!,
      within = trees.filter((_, i) => at(...points[i])),
      between = trees.filter((_, i) => !at(...points[i]));
    expect(within.length).toBeGreaterThan(400);
    expect(between.length).toBeGreaterThan(400);
    expect(share(within, "edo_higan_cherry")).toBeGreaterThan(0.93);
    expect(share(between, "edo_higan_cherry")).toBeLessThan(0.07);
    expect(cherryGroves({ temperatureC: 14, seed: "flora" })).toBeUndefined();
  });

  it("leaves climates the flora does not grow in, and cities without one, to their biome", () => {
    for (const climate of [
      { biome: biome("hotDesert"), temperatureC: 26 },
      { biome: biome("tropicalRainforest"), temperatureC: 26 },
      { biome: biome("temperateDeciduousForest"), temperatureC: 1 },
      { biome: biome("tundra"), temperatureC: -6 }
    ])
      expect(wood({ ...climate, vegetation: "japanScenic" })).toEqual(wood(climate));
    expect(new Set(wood({ temperatureC: 14 }))).toEqual(new Set(["garden_parkland"]));
  });

  it("plants temple trees for a churchyard's yew and keeps a tradition's own tree", () => {
    const climate = { vegetation: "japanSatoyama", temperatureC: 14, seed: "flora" } as const;
    expect(["oriental_evergreen", "ginkgo"]).toContain(treeSpeciesForClimate("sacred_yew", climate, [3, 4]));
    expect(treeSpeciesForClimate("oriental_evergreen", climate, [3, 4])).toBe("oriental_evergreen");
  });
});
