import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import type { Point } from "@/city-editor/types/primitives";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function city(layout: "circulade" | "bram", seed = "c4") {
  const settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(5000),
      layout,
      townWallRings: "double" as const
    },
    wall = vectorWallChoice(settings, seed, "ageOfExploration", frame.extentMeters),
    skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
      ...DEFAULT_VECTOR_GENERATION,
      seed,
      ...wall
    }).document;
  return { wall, urban: generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 }) };
}

describe("meshless classic plan from the mesh editor's classic block infill (feature parity P4d)", () => {
  it("fills each district by classic rows and lanes without organic streets, and houses everyone", () => {
    const seed = "q0",
      settings = {
        ...defaultGenerationSettings(),
        population: defaultPopulationSettings(5000),
        layout: "classic" as const
      },
      wall = vectorWallChoice(settings, seed, "lateMedieval", frame.extentMeters);
    expect(wall.layout).toBe("classic");
    const skeleton = generateVectorSkeleton(vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }), {
        ...DEFAULT_VECTOR_GENERATION,
        seed,
        ...wall
      }).document,
      urban = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 });
    // One street block per district: the classic plan lays no district streets.
    for (const district of Object.values(urban.fabric!.districts)) expect(district.cellIds).toHaveLength(1);
    expect(Object.values(urban.paths).some(p => p.id.startsWith("auto-ring:"))).toBe(false);
    expect(urban.urban!.report.unplacedPopulation).toBe(0);
  });
});

describe("meshless concentric town plans from the mesh editor's planners (feature parity P4d)", () => {
  it("resolves the layout as the mesh editor does and keeps one wall", () => {
    const settings = { ...defaultGenerationSettings(), layout: "auto" as const };
    expect(vectorWallChoice(settings, "s", "lateMedieval", 1200).layout).toBeUndefined();
    const small = Array.from({ length: 12 }, (_, i) => vectorWallChoice(settings, `s${i}`, "lateMedieval", 600).layout);
    expect(new Set(small)).toEqual(new Set([undefined, "circulade", "bram"]));
    expect(city("circulade").wall.innerWall).toBeUndefined();
  });

  for (const layout of ["circulade", "bram"] as const)
    it(`lays ${layout} rings, spokes and a through street inside the town and houses everyone`, () => {
      const { urban } = city(layout),
        lines = (prefix: string) => Object.values(urban.paths).filter(p => p.id.startsWith(prefix));
      expect(lines("auto-ring:").length).toBeGreaterThan(2);
      expect(lines("auto-spoke:").length).toBeGreaterThan(1);
      expect(lines("auto-through:").length).toBeGreaterThan(0);
      for (const p of [...lines("auto-ring:"), ...lines("auto-spoke:")])
        expect(samplePath(p).every(s => containsRegion(urban.site!.domain, s.point))).toBe(true);
      expect(urban.urban!.report.unplacedPopulation).toBe(0);
    });

  // The meshless civic centre is larger than the planners' small plaza and church: the rings wrap it instead of
  // breaking at it (P9h-3).
  for (const [layout, seed] of [
    ["circulade", "c5"],
    ["bram", "c7"]
  ] as const)
    it(`carries the ${layout} rings round the civic centre (${seed})`, () => {
      const { urban } = city(layout, seed),
        rings = Object.values(urban.paths).filter(p => p.id.startsWith("auto-ring:")),
        civic = Object.entries(urban.environment!.features)
          .filter(([id]) => id.startsWith("feature:civic-"))
          .map(([, f]) => f.boundary.outer);
      expect(civic.length).toBeGreaterThan(0);
      expect(rings.some(r => pathIsClosed(r))).toBe(true);
      const gap = (p: Point) => Math.min(...civic.map(c => nearestOnPolyline(p, [...c, c[0]]).dist));
      for (const ring of rings) {
        const points = samplePath(ring).map(s => s.point);
        expect(points.every(p => !civic.some(c => pointInPolygon(p, c)) && gap(p) > 3)).toBe(true);
        // A broken ring ends at water or the edge, never at the civic precinct.
        if (!pathIsClosed(ring)) for (const end of [points[0], points.at(-1)!]) expect(gap(end)).toBeGreaterThan(12);
      }
      expect(urban.urban!.report.unplacedPopulation).toBe(0);
    });
});
