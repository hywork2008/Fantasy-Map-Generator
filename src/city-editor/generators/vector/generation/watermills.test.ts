import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { containsRegion, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorWatermills } from "@/city-editor/generators/vector/watermill";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { vectorWallChoice } from "./wallShape";

describe("watermills (feature parity P9g-4)", () => {
  it("raises the planner's mills on the river banks, wheels in the water, bridge mills first", () => {
    // Gondre: 5,048 people on a wide river with a bridge.
    const d = JSON.parse(readFileSync(resolve(__dirname, "../../../data/fixtures/gondre-20261009.json"), "utf8"))
        .descriptor as BurgSiteDescriptor,
      settings = {
        ...defaultGenerationSettings(),
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population),
        historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const)
      },
      frame = { extentMeters: d.frame.extentMeters, cityRadiusMeters: d.frame.cityRadiusMeters, blockSizeMeters: 50 },
      doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed: "p", frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "p",
        ...vectorWallChoice(settings, "p", settings.historicalPeriod, frame.extentMeters)
      }).document,
      mills = doc.environment?.watermills ?? [],
      water = allVectorWater(doc);
    expect(mills.length).toBeGreaterThan(1);
    expect(validateVectorWatermills(doc)).toEqual([]);
    for (const m of mills) {
      expect(regionsOverlap([{ outer: m.millhousePolygon, holes: [] }], water, 1e-3)).toBe(false);
      expect(containsRegion(water, m.wheel.center)).toBe(true);
    }
    expect(mills[0].isBridgeMill).toBe(true);
    // Drawn by the mesh editor's mill models in 3D.
    expect(vectorRenderData(doc).facilities?.watermills?.length).toBe(mills.length);
  });
});
