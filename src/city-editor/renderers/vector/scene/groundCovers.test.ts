import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { groundWinter } from "@/city3d/three/groundWinter";
import { treeSeason } from "@/city3d/treeSeason";
import { vectorRenderData } from "../renderData";
import { createVectorScene } from "../scene3d";
import { groundLookOf, seasonedTones } from "./groundLooks";

const at = (latitude: number, month: number) => groundWinter(treeSeason(undefined, "descriptor", { latitude, month }));

describe("the seasons of the ground", () => {
  it("withers with the leaves, half a year later south of the equator and never in the tropics", () => {
    expect([1, 4, 7, 11].map(month => at(45, month))).toEqual([1, 0, 0, 0.4]);
    expect([1, 7].map(month => at(-45, month))).toEqual([0, 1]);
    expect([1, 7].map(month => at(5, month))).toEqual([0, 0]);
    expect(groundWinter(undefined)).toBe(0);
  });

  it("turns the grass from green to straw", () => {
    const [summer, winter] = [0, 1].map(share => new THREE.Color(seasonedTones("temperate", share).grass));
    expect(summer.g).toBeGreaterThanOrEqual(summer.r);
    expect(winter.r).toBeGreaterThan(winter.g);
  });

  it("clears the gardens' beds", () => {
    const yard = { kind: "feature", id: "a", featureKind: "burgage", pieceRole: "yard", color: "" } as const,
      crop = (winter: number) => groundLookOf(yard, "temperate", winter)!.look.crop!;
    expect(crop(1)).toBeLessThan(crop(0) / 2);
  });
});

describe("the ground of a town in 3D", () => {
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
    data = vectorRenderData(
      generateVectorUrban(
        generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, wall: "ellipse" }).document,
        { ...DEFAULT_VECTOR_URBAN, population: 3000, lotOccupancy: 1 }
      ),
      "housing"
    ),
    flatOf = (scene: ReturnType<typeof createVectorScene>) =>
      scene.group.children.filter(
        o => ["block", "junction"].includes(o.userData.kind) || o.userData.pieceRole === "lawn"
      );

  it("draws it as a few meshes and keeps every surface's own as a pick target", () => {
    const scene = createVectorScene(data);
    try {
      const own = flatOf(scene),
        drawn = scene.group.children.filter(o => o.name.startsWith("ce-ground-"));
      expect(own.length).toBeGreaterThan(50);
      expect(own.filter(o => o.visible).map(o => o.userData.pieceRole)).toEqual([]);
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn.length).toBeLessThan(20);
      const [x, , z] = new THREE.Box3().setFromObject(own[0]).getCenter(new THREE.Vector3()).toArray(),
        ray = new THREE.Raycaster(new THREE.Vector3(x, 500, z), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObjects(drawn)).toEqual([]);
    } finally {
      scene.dispose();
    }
  });

  it("leaves a file its plain surfaces", () => {
    const scene = createVectorScene(data, { unpainted: true });
    try {
      expect(scene.group.children.some(o => o.name.startsWith("ce-ground-"))).toBe(false);
      expect(flatOf(scene).every(o => o.visible)).toBe(true);
    } finally {
      scene.dispose();
    }
  });
});
