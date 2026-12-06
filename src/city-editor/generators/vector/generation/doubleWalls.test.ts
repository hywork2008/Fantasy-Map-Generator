import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const frame = { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 };
function city(extra: Record<string, unknown>, seed = "d0", branches = DEFAULT_VECTOR_GENERATION.branches) {
  const settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(5000),
      townWallRings: "double" as const,
      ...extra
    },
    wall = vectorWallChoice(settings, seed, "ageOfExploration"),
    input = vectorInputFromEditor({ settings, seed, frame, lotOccupancy: 1 }),
    skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall, branches });
  return {
    wall,
    skeleton,
    urban: generateVectorUrban(skeleton.document, { ...DEFAULT_VECTOR_URBAN, population: 5000, lotOccupancy: 1 })
  };
}
const area = (doc: ReturnType<typeof city>["urban"], id: string) =>
  regionArea({ outer: samplePath(doc.paths[id]).map(s => s.point), holes: [] });

describe("meshless double walls from the mesh editor's settings (feature parity P4b)", () => {
  it("walls an old town of the walled share inside the outer wall, with gates on its streets", () => {
    const { wall, urban } = city({});
    expect(wall.innerWall).toEqual({ share: 0.45, state: "standing" });
    const inner =
      urban.connections.circuits[
        Object.values(urban.connections.circuits).find(c => c.pathId === "auto-inner-wall")!.id
      ];
    expect(urban.connections.circuits[inner.parentCircuitId!].pathId).toBe("auto-wall");
    // Eased to meet the streets cleanly, and grown until the old town takes in the civic centre: in a town sized
    // to be built out (pre-acceptance U3) the civic centre is a larger part of it, and the line grows up to its
    // cap of 0.9 of the outer wall's size (0.81 of its area).
    expect(area(urban, "auto-inner-wall") / area(urban, "auto-wall")).toBeGreaterThan(0.3);
    expect(area(urban, "auto-inner-wall") / area(urban, "auto-wall")).toBeLessThan(0.82);
    expect(
      Object.values(urban.connections.gates).filter(g => g.wallPathId === "auto-inner-wall" && g.kind === "passage")
        .length
    ).toBeGreaterThan(2);
    expect(urban.urban!.report.unplacedPopulation).toBe(0);
  });

  it("builds the old town first through the approaches, and razes its wall to a boulevard", () => {
    const first = city({ townWallBuildOrder: "inner-first" }).urban;
    expect(first.paths["auto-inner-wall"]?.role).toBe("wall");
    expect(first.urban!.report.unplacedPopulation).toBe(0);
    const razed = city({ innerWallState: "razed" }).urban,
      boulevards = Object.values(razed.paths).filter(p => p.id.startsWith("auto-boulevard:"));
    expect(razed.paths["auto-inner-wall"]).toBeUndefined();
    expect(Object.values(razed.paths).filter(p => p.role === "wall")).toHaveLength(1);
    expect(boulevards.length).toBeGreaterThan(0);
    for (const b of boulevards) expect(b.role).toBe("road");
    expect(razed.urban!.report.unplacedPopulation).toBe(0);
  });

  it("keeps the outer wall alone and says so when no old-town line takes gates cleanly", () => {
    // Seed d3 draws a bastioned outline; with eight ring branch roads its old-town line meets the streets at its
    // corners at every size tried. Since the town lays no branch roads (§8.25) seeds d0–d15 all take an old town.
    const { skeleton } = city({}, "d3", 8);
    expect(skeleton.document.paths["auto-inner-wall"]).toBeUndefined();
    expect(skeleton.document.generation!.diagnostics.map(d => d.code)).toContain("inner-wall-unplaced");
  });
});

describe("meshless single wall of the walled share (feature parity P9h-3)", () => {
  it("insets the wall to the share, takes in the civic centre and houses the rest on the outskirts", () => {
    const { wall, urban } = city({ townWallRings: "single", walledAreaShare: 0.45 }, "w1"),
      ring = samplePath(urban.paths["auto-wall"]).map(s => s.point),
      town = urban.site!.edge!;
    expect(wall.wallShare).toBe(0.45);
    expect(wall.innerWall).toBeUndefined();
    const share = regionArea({ outer: ring, holes: [] }) / town.reduce((n, r) => n + regionArea(r), 0);
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.6);
    for (const [id, f] of Object.entries(urban.environment!.features))
      if (id.startsWith("feature:civic-")) expect(f.boundary.outer.every(p => pointInPolygon(p, ring))).toBe(true);
    // The outskirts are the town's own land: their houses are built to the demand, not beyond it.
    const report = urban.urban!.report;
    expect(report.capacityOutside).toBeGreaterThan(report.capacityInside * 0.5);
    expect(report.capacityInside + report.capacityOutside).toBe(report.requiredDwellings);
    expect(report.unplacedPopulation).toBe(0);
    expect(validateVectorDocument(urban)).toEqual([]);
  });

  it("keeps a double wall's share for the old town, and a bastioned wall at the town's edge", () => {
    expect(city({ walledAreaShare: 0.45 }).wall.wallShare).toBeUndefined();
    const settings = { ...defaultGenerationSettings(), walledAreaShare: 0.45 };
    expect(
      vectorWallChoice({ ...settings, wallShape: "bastioned" }, "s", "ageOfExploration").wallShare
    ).toBeUndefined();
    expect(vectorWallChoice({ ...settings, walledAreaShare: 1 }, "s", "lateMedieval").wallShare).toBeUndefined();
    expect(vectorWallChoice({ ...settings, walledAreaShare: 0.02 }, "s", "lateMedieval").wallShare).toBe(0.1);
  });
});
