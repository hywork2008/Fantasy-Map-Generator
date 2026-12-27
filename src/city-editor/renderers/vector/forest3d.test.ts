import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { vectorRenderData } from "./renderData";
import { createVectorScene } from "./scene3d";

describe("meshless woodland as the mesh editor's forest (feature parity P2d-6)", () => {
  it("draws the forest floor, crowns and near trees instead of the flat woodland surface", () => {
    const settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        historicalPeriod: "lateMedieval" as const,
        buildingPattern: "medieval" as const,
        forestSettings: { version: 1 as const, mode: "surroundings" as const, density: "standard" as const }
      },
      seed = "p7b-forest",
      doc = generateVectorSkeleton(
        vectorInputFromEditor({
          settings,
          seed,
          frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
          lotOccupancy: 1
        }),
        { ...DEFAULT_VECTOR_GENERATION, seed, wall: "ellipse" }
      ).document,
      data = vectorRenderData(doc, "regions");
    expect(data.forest?.regions.length).toBeGreaterThan(0);
    const scene = createVectorScene(data);
    try {
      const all: THREE.Object3D[] = [];
      scene.group.traverse(o => all.push(o));
      const forest = all.find(o => o.name === "ce-forest")!;
      expect(forest).toBeDefined();
      expect(all.some(o => o.userData.id === "environment:forest" && o.userData.representation === "footprint")).toBe(
        false
      );
      // A camera at the forest edge brings in the near trees.
      const r = data.forest!.regions[0].outer[0],
        camera = new THREE.PerspectiveCamera(40, 1.5, 1, 20000);
      camera.position.set(r[0] + 30, 25, -r[1] + 30);
      camera.lookAt(r[0], 0, -r[1]);
      camera.updateMatrixWorld(true);
      scene.updateCamera(camera, 900);
      let meshes = 0;
      forest.traverse(o => {
        if (o instanceof THREE.Mesh) meshes++;
      });
      expect(meshes).toBeGreaterThan(0);
      scene.group.updateMatrixWorld(true);
      expect(new THREE.Box3().setFromObject(forest).max.y).toBeGreaterThan(2);
    } finally {
      scene.dispose();
    }
  });

  it("paints the forest floor on the relief ground as the mesh editor's ground cover (P9j-4)", () => {
    const settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        historicalPeriod: "lateMedieval" as const,
        elevationPreset: "slope" as const,
        forestSettings: { version: 1 as const, mode: "surroundings" as const, density: "standard" as const }
      },
      seed = "p9j4-forest",
      doc = generateVectorSkeleton(
        vectorInputFromEditor({
          settings,
          seed,
          frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
          lotOccupancy: 1
        }),
        { ...DEFAULT_VECTOR_GENERATION, seed, wall: "ellipse" }
      ).document,
      data = vectorRenderData(doc, "regions");
    expect(data.terrain).toBeDefined();
    expect(data.forest?.regions.length).toBeGreaterThan(0);
    const scene = createVectorScene(data);
    try {
      const all: THREE.Object3D[] = [];
      scene.group.traverse(o => all.push(o));
      expect(all.some(o => o.name.startsWith("forest-floor-"))).toBe(false);
      const ground = scene.ground.material as THREE.Material & { setupDiffuseColor?: unknown };
      expect(ground.setupDiffuseColor).toBeTypeOf("function");
    } finally {
      scene.dispose();
    }
  });

  it("paints wild land on the relief instead of laying a surface that its ridges cut through", () => {
    const settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(3000),
        historicalPeriod: "lateMedieval" as const,
        elevationPreset: "slope" as const
      },
      seed = "p9j4-wild",
      { document } = generateVectorSkeleton(
        vectorInputFromEditor({
          settings,
          seed,
          frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
          lotOccupancy: 1
        }),
        { ...DEFAULT_VECTOR_GENERATION, seed, wall: "ellipse" }
      ),
      square = (low: number, high: number): [number, number][] => [
        [low, low],
        [high, low],
        [high, high],
        [low, high]
      ],
      doc = {
        ...document,
        environment: {
          ...document.environment!,
          landUse: {
            version: 1 as const,
            landClass: "temperate" as const,
            zones: [
              { kind: "wild" as const, regions: [{ outer: square(200, 500), holes: [square(300, 400)] }], areaM2: 8e4 }
            ]
          }
        }
      },
      data = vectorRenderData(doc, "regions"),
      id = "environment:land-use:wild",
      drawn = (scene: ReturnType<typeof createVectorScene>) => scene.group.children.some(o => o.userData.id === id),
      hit = (scene: ReturnType<typeof createVectorScene>, x: number, y: number) =>
        scene.pickLand({ object: scene.ground, point: new THREE.Vector3(x, 0, -y) } as unknown as THREE.Intersection);
    const view = createVectorScene(data),
      file = createVectorScene(data, { unpainted: true });
    try {
      expect(drawn(view)).toBe(false);
      expect((view.ground.material as THREE.Material & { setupDiffuseColor?: unknown }).setupDiffuseColor).toBeTypeOf(
        "function"
      );
      expect(hit(view, 250, 250)).toBe(id);
      expect(hit(view, 350, 350)).toBeUndefined();
      // A glTF file cannot hold the paint, so it keeps the surface.
      expect(drawn(file)).toBe(true);
    } finally {
      view.dispose();
      file.dispose();
    }
  });
});
