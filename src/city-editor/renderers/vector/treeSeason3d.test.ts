import * as THREE from "three";
import { describe, expect, it } from "vitest";
import goth from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { vectorInputFromDescriptor } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { treeSeason } from "@/city3d/treeSeason";
import { vectorRenderData } from "./renderData";
import { createVectorScene, VectorSceneLayers } from "./scene3d";

describe("meshless trees with the mesh editor's tree LOD and seasons (feature parity P2d-8)", () => {
  it("passes the FMG burg's month and climate to the trees' seasonal look", () => {
    const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
    // Midwinter: deciduous park trees are bare, unlike the default model.
    d.date = { year: 1, month: 1 } as BurgSiteDescriptor["date"];
    d.climate = { ...d.climate, monthlyMeanTemperatureC: [-2, 0, 4, 9, 14, 17, 19, 18, 14, 9, 4, 0] };
    const doc = generateVectorSkeleton(vectorInputFromDescriptor(d), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p"
      }).document,
      data = vectorRenderData(doc, "regions"),
      season = treeSeason(data.seasonDescriptor, "descriptor", { latitude: 45, month: 7 });
    expect(season?.month).toBe(1);
    expect(season?.look("garden_parkland")).toBeDefined();
  });

  it("switches park trees by the camera with the open spaces' tree LOD", () => {
    const seed = "p7c-b",
      input = vectorInputFromEditor({
        settings: {
          ...defaultGenerationSettings(),
          population: defaultPopulationSettings(3000),
          historicalPeriod: "lateMedieval" as const,
          buildingPattern: "medieval" as const
        },
        seed,
        frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
        lotOccupancy: 1
      }),
      doc = generateVectorUrban(
        generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, wall: "ellipse" }).document,
        { ...DEFAULT_VECTOR_URBAN, population: 3000, lotOccupancy: 1 }
      ),
      data = vectorRenderData(doc, "housing"),
      scene = createVectorScene(data);
    try {
      const tree = (data.openSpaces?.sites ?? []).find(s => s.radius !== undefined)!,
        camera = new THREE.PerspectiveCamera(40, 1.5, 1, 20000);
      camera.position.set(tree.point[0] + 15, 12, -tree.point[1] + 15);
      camera.lookAt(tree.point[0], 0, -tree.point[1]);
      camera.updateMatrixWorld(true);
      scene.updateCamera(camera, 900);
      const lod: THREE.Object3D[] = [];
      scene.group.traverse(o => {
        if (o.name.startsWith("open-space-lod-")) lod.push(o);
      });
      expect(lod.length).toBeGreaterThan(0);
    } finally {
      scene.dispose();
    }
  });

  it("rebuilds only the tree layers when the viewer picks another month for a standalone town (P9j-1)", () => {
    const seed = "p7c-b",
      input = vectorInputFromEditor({
        settings: {
          ...defaultGenerationSettings(),
          population: defaultPopulationSettings(3000),
          historicalPeriod: "lateMedieval" as const,
          buildingPattern: "medieval" as const
        },
        seed,
        frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
        lotOccupancy: 1
      }),
      doc = generateVectorUrban(
        generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, wall: "ellipse" }).document,
        { ...DEFAULT_VECTOR_URBAN, population: 3000, lotOccupancy: 1 }
      ),
      data = vectorRenderData(doc, "housing"),
      layers = new VectorSceneLayers(),
      july = createVectorScene(data, { layers });
    july.dispose();
    const january = createVectorScene(data, {
      layers,
      season: { month: "descriptor", latitude: 45, standaloneMonth: 1 }
    });
    try {
      expect(layers.built).toContain("open-spaces");
      expect(layers.built).not.toContain("houses");
    } finally {
      january.dispose();
      layers.dispose();
    }
  });
});
