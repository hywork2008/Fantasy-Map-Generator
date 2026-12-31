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

  it("stands them clear of the water at the bends of a standalone town's river", () => {
    // A meander's bank lies off half its course's width: a millhouse corner in the water cost the town every mill.
    const base = defaultGenerationSettings(),
      settings = {
        ...base,
        historicalPeriod: "highMedieval" as const,
        population: defaultPopulationSettings(6000),
        config: {
          ...base.config,
          coast: "none" as const,
          rivers: ["through" as const],
          riverForms: ["greatBend" as const],
          features: { ...base.config.features, walls: true, citadel: false, port: false }
        }
      },
      frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
    for (const seed of ["bend-1", "bend-2", "bend-3"]) {
      const doc = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
          ...DEFAULT_VECTOR_GENERATION,
          seed,
          ...vectorWallChoice(settings, seed, "highMedieval")
        }).document,
        mills = doc.environment?.watermills ?? [],
        water = allVectorWater(doc);
      expect(mills.length, seed).toBeGreaterThan(2);
      for (const m of mills)
        expect(regionsOverlap([{ outer: m.millhousePolygon, holes: [] }], water, 1e-3), seed).toBe(false);
    }
  });
});
