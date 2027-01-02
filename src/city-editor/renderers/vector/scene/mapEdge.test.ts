import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createGridDocument, DEFAULT_CITY_SIZE, DEFAULT_GRID_KIND } from "@/city-editor/generators/document";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { dispatchVectorSkeleton, dispatchVectorUrban } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorStandaloneSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorRenderData } from "../renderData";
import { createVectorScene } from "../scene3d";

describe("the edge of the map in 3D (docs/plan/ce-meshless-map-base-ground.md §3.1)", () => {
  // A river town whose watermills stand up and down the river beyond its map, as the editor generates it.
  const seed = "ms-3",
    base = {
      ...defaultGenerationSettings(),
      buildingPattern: "medieval",
      facilityLayout: "population",
      townWallRings: "single"
    } as GenerationSettings,
    settings = {
      ...base,
      ...vectorStandaloneSettings(base, undefined, {
        plotFabric: "burgage",
        historicalPeriod: "lateMedieval",
        wallShape: "organic",
        settlementGroup: "town",
        targetPopulation: 2500,
        citadel: true
      } as Parameters<typeof vectorStandaloneSettings>[2])
    },
    { frame } = createGridDocument({ size: DEFAULT_CITY_SIZE, grid: DEFAULT_GRID_KIND, seed }),
    editorInput = { seed, settings, frame } as Parameters<typeof vectorCityRequest>[0],
    { source, task } = vectorCityRequest(editorInput, defaultVectorCityChoices(editorInput), () => {
      throw new Error("unreachable");
    }),
    skeleton = dispatchVectorSkeleton(source, task).document,
    city = dispatchVectorUrban(skeleton, { ...task, landUse: false }),
    half = city.frame.extentMeters / 2,
    reach = (points: readonly (readonly [number, number])[]) => Math.max(...points.flat().map(Math.abs));

  /** How far the town's earth and the roads reach from the middle of the scene. */
  const drawn = (doc: VectorCityDocument) => {
    const data = vectorRenderData(doc, "housing"),
      scene = createVectorScene(data);
    try {
      const { min, max } = new THREE.Box3().setFromObject(scene.group.getObjectByName("ce-town-earth")!);
      return {
        earth: reach([
          [min.x, min.z],
          [max.x, max.z]
        ]),
        roads: reach(data.roads!.ribbons.flatMap(r => r.centerline.map((p): Point => [p[0], p[1]])))
      };
    } finally {
      scene.dispose();
    }
  };

  it("lays no ground of the plots along the roads and no lane beyond it", () => {
    // The town's land runs on past this map: there is something to cut.
    expect(reach(skeleton.site!.domain.flatMap(d => d.outer))).toBeGreaterThan(half + 20);
    expect(reach(city.urban!.domain.flatMap(d => d.outer))).toBeLessThanOrEqual(half + 1e-3);
    const { earth, roads } = drawn(city);
    expect(earth).toBeLessThanOrEqual(half + 1e-2);
    expect(roads).toBeLessThanOrEqual(half + 1e-2);
  });

  it("leaves out the land beyond it that a town saved before still holds", () => {
    const far = half + 200,
      saved: VectorCityDocument = {
        ...city,
        urban: {
          ...city.urban!,
          domain: [
            ...city.urban!.domain,
            {
              outer: [
                [far, 0],
                [far + 9, 0],
                [far + 9, 8],
                [far, 8]
              ],
              holes: []
            }
          ]
        }
      };
    expect(drawn(saved).earth).toBeLessThanOrEqual(half + 1e-2);
  });
});
