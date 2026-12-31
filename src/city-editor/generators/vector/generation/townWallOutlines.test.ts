import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import type { Point } from "@/city-editor/types/primitives";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION } from "./pipeline";
import { townWallFrame } from "./townWallOutlines";

describe("a town wall left open on its waterfront", () => {
  // Fremignerain, a river port of 5,112: another river's water 500 m off counted as its sea. Its wall was no longer
  // opened on its own river, and lay across FMG's bridge at every turn and size (`bridge-wall`).
  it("is opened on the sea only where an outline of it can reach the water", () => {
    const settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(5000),
        historicalPeriod: "highMedieval" as const
      },
      frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 },
      doc = vectorInputFromEditor({ settings, seed: "open-coast", frame, lotOccupancy: 1 }),
      { half } = townWallFrame(doc, DEFAULT_VECTOR_GENERATION),
      open = (from: number) => {
        const ring: Point[] = [
          [from, -2000],
          [from + 200, -2000],
          [from + 200, 2000],
          [from, 2000]
        ];
        doc.site!.water = [{ id: "fmg-water:1", polygons: [{ outer: ring, holes: [] }] }];
        return townWallFrame(doc, { ...DEFAULT_VECTOR_GENERATION, wall: "round", wallCoast: "open" }).openCoast;
      };
    expect(open(half * 0.9)).toBe(true);
    expect(open(half * 2.5)).toBe(false);
  });
});
