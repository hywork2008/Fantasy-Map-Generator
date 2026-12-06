import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { vectorWallChoice } from "./wallShape";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
const BEARINGS = [10, 100, 200, 300];

function generate(seed: string, coast: "none" | "straight", rivers: "through"[]) {
  const settings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(3000),
    historicalPeriod: "lateMedieval" as const
  };
  settings.config = { ...settings.config, coast, rivers, riverForms: rivers.map(() => "straight" as const) };
  settings.streets = { farNode: "manualBearings", manualBearings: BEARINGS, avoidSea: true, foldSmoothing: true };
  const input = vectorInputFromEditor({ settings, seed, frame: FRAME, lotOccupancy: 1 }),
    wall = vectorWallChoice(settings, seed, input.context.historicalPeriod, FRAME.extentMeters);
  return generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document;
}

/** Compass bearings of the road ends at the map's edge. */
function edgeBearings(doc: ReturnType<typeof generate>): number[] {
  const half = doc.frame.extentMeters / 2;
  return Object.values(doc.paths)
    .filter(p => p.role === "road")
    .flatMap(p => samplePath(p).map(s => s.point))
    .filter(q => Math.max(Math.abs(q[0]), Math.abs(q[1])) > half * 0.9)
    .map(q => ((Math.atan2(q[0], q[1]) * 180) / Math.PI + 360) % 360);
}

const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) <= 15;

describe("requested approach bearings (streets.manualBearings, P9a)", () => {
  it("brings a standalone town's approaches in from the requested bearings, the one beyond the river turned to a square bridge", () => {
    // Before P9a this seed's approach from 10° crossed the straight river askew and failed as an unbridged road.
    const doc = generate("c0-2", "none", ["through"]),
      ends = edgeBearings(doc);
    for (const bearing of BEARINGS) expect(ends.some(e => near(e, bearing))).toBe(true);
    expect(Object.keys(doc.connections.bridges).length).toBeGreaterThan(0);
    expect(doc.generation!.diagnostics.filter(d => d.code === "approach-bearing-unavailable")).toEqual([]);
  });

  it("reports the bearings that would run into the sea", () => {
    const doc = generate("c0-1", "straight", []),
      missing = BEARINGS.filter(b => !edgeBearings(doc).some(e => near(e, b)));
    expect(missing.length).toBeGreaterThan(0);
    expect(
      doc
        .generation!.diagnostics.filter(d => d.code === "approach-bearing-unavailable")
        .map(d => d.entityId)
        .sort()
    ).toEqual(missing.map(b => `bearing:${b}`).sort());
  });
});
