import { describe, expect, it, vi } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { vectorRenderData } from "./renderData";
import { createVectorScene, VectorSceneLayers } from "./scene3d";

describe("meshless 3D layers kept between redraws, as the mesh editor's view keeps them", () => {
  it("rebuilds nothing for the same city and only the changed layers after an edit", () => {
    const settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        historicalPeriod: "lateMedieval" as const
      },
      city = generateVectorUrban(
        generateVectorSkeleton(
          vectorInputFromEditor({
            settings,
            seed: "layers",
            frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
            lotOccupancy: 1
          }),
          { ...DEFAULT_VECTOR_GENERATION, seed: "layers", wall: "ellipse" }
        ).document,
        { ...DEFAULT_VECTOR_URBAN, population: 3000, lotOccupancy: 1 }
      ),
      layers = new VectorSceneLayers();
    let scene = createVectorScene(vectorRenderData(city, "housing"), { layers });
    try {
      expect(layers.built).toContain("houses");
      // Nor is any authored model built again only to measure its height.
      const offered = vi.spyOn(layers.cache, "offer");
      const next = createVectorScene(vectorRenderData(structuredClone(city), "housing"), { layers });
      scene.dispose();
      scene = next;
      expect(layers.built).toEqual([]);
      expect(offered).not.toHaveBeenCalled();
      // A look-only edit: the houses (and the stone walls' towers and the roadside crosses, which follow the culture) are rebuilt, the rest kept.
      const restyled = structuredClone(city);
      restyled.context.requestedSettings = {
        ...restyled.context.requestedSettings!,
        buildingAppearanceProfile: "mediterranean"
      } as typeof restyled.context.requestedSettings;
      const third = createVectorScene(vectorRenderData(restyled, "housing"), { layers });
      scene.dispose();
      scene = third;
      expect(layers.built).toContain("houses");
      expect(
        layers.built.every(key => ["houses", "roadside-crosses"].includes(key) || key.startsWith("structure:"))
      ).toBe(true);
      expect(scene.group.children.length).toBeGreaterThan(0);
      // Turning the town's simplification off (the mesh editor's preference) rebuilds the houses without the LOD budget.
      const full = createVectorScene(vectorRenderData(restyled, "housing"), {
        layers,
        simplification: { urban: "off", outskirts: "auto" }
      });
      scene.dispose();
      scene = full;
      expect(layers.built).toEqual(["houses"]);
      // Another period grows wheat of another height; one with the same wheat keeps the field.
      const wheat = [
        {
          id: "f",
          angle: 0,
          strips: [
            {
              outer: [
                [500, 0],
                [580, 0],
                [580, 8],
                [500, 8]
              ] as [number, number][],
              holes: []
            }
          ]
        }
      ];
      const sown = (period: HistoricalPeriod) => {
        const next = createVectorScene(
          { ...vectorRenderData(restyled, "housing"), wheat, wallPeriod: period },
          { layers }
        );
        scene.dispose();
        scene = next;
        return layers.built.includes("wheat");
      };
      expect(
        ["lateMedieval", "highMedieval", "steamEra", "steamEra", "rocketryEra"].map(p => sown(p as HistoricalPeriod))
      ).toEqual([true, false, true, false, true]);
    } finally {
      scene.dispose();
      layers.dispose();
    }
  });

  it("leaves the catalogue models for later frames, then draws the same scene, and frees what it held", () => {
    const settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(1500),
        historicalPeriod: "lateMedieval" as const
      },
      city = generateVectorUrban(
        generateVectorSkeleton(
          vectorInputFromEditor({
            settings,
            seed: "later",
            frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
            lotOccupancy: 1
          }),
          { ...DEFAULT_VECTOR_GENERATION, seed: "later", wall: "ellipse" }
        ).document,
        { ...DEFAULT_VECTOR_URBAN, mode: "medieval-facilities", population: 1500, lotOccupancy: 1 }
      ),
      data = vectorRenderData(city, "housing"),
      drawn = (scene: ReturnType<typeof createVectorScene>) => {
        const models: string[] = [];
        scene.group.traverse(o => {
          if (o.userData.representation === "bv-instances") models.push(`${o.userData.modelId}:${o.name}`);
        });
        return models.sort();
      },
      heights = (scene: ReturnType<typeof createVectorScene>) =>
        scene.group.children.flatMap(o => (o.userData.representation === "bv" ? [o.children[0].scale.y] : [])),
      whole = createVectorScene(data),
      layers = new VectorSceneLayers(),
      later = createVectorScene(data, { layers, modelsLater: true });
    expect(drawn(whole).length).toBeGreaterThan(0);
    expect(drawn(later)).toEqual([]);
    expect(later.finishModels().length).toBeGreaterThan(0);
    expect(drawn(later)).toEqual(drawn(whole));
    heights(later).forEach((height, i) => {
      expect(height).toBeCloseTo(heights(whole)[i], 3);
    });
    expect(later.finishModels()).toEqual([]);
    whole.dispose();
    later.dispose();
    layers.dispose();
    expect(layers.cache.size).toBe(0);
    // A town replaced before its models were laid holds none of them either.
    const dropped = new VectorSceneLayers(),
      unfinished = createVectorScene(data, { layers: dropped, modelsLater: true });
    unfinished.dispose();
    dropped.dispose();
    expect(dropped.cache.size).toBe(0);
  }, 60000);
});
