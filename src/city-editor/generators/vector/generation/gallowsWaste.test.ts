import { describe, expect, it } from "vitest";
import buchefenb from "@/city-editor/data/fixtures/buchefenb-river-fork-wall-20261205.json";
import eshervilleaux from "@/city-editor/data/fixtures/eshervilleaux-citadel-esplanade-20261205.json";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorOpenLandmarks } from "@/city-editor/generators/vector/landmark";
import { validateVectorLandUse } from "@/city-editor/generators/vector/landUse";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandUseKind } from "@/city-editor/types/vector/landUse";
import { gallowsCommon, gallowsYard } from "./gallowsWaste";
import { generateVectorSkeleton } from "./pipeline";

const area = (regions: VectorPolygon[]) => regions.reduce((n, r) => n + regionArea(r), 0);

describe("the waste round the gallows (docs/plan/ce-gallows-waste.md)", () => {
  // Eshervilleaux: fields on both sides of the common, whose cut along the road's edge once lost the whole of it.
  it.each([
    ["buchefenb", buchefenb],
    ["eshervilleaux", eshervilleaux]
  ])("keeps the fields, the woods and the trees of %s off a yard of 20 m and a common out to the road", (_, share) => {
    const { source, task } = meshlessHandoffRequest(JSON.stringify(share)),
      doc = generateVectorSkeleton(source, task.settings).document,
      [gallows] = doc.environment!.landmarks!.gallows,
      use = doc.environment!.landUse!,
      zone = (kind: VectorLandUseKind) => use.zones.find(z => z.kind === kind)?.regions ?? [],
      away = (p: Point) => Math.hypot(p[0] - gallows.center[0], p[1] - gallows.center[1]),
      yard = [{ outer: gallows.yard!, holes: [] }],
      common = [{ outer: gallows.common!, holes: [] }],
      roads = Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface);
    expect(validateVectorOpenLandmarks(doc)).toEqual([]);
    expect(validateVectorLandUse(doc)).toEqual([]);
    expect(area(yard)).toBeCloseTo(400);
    expect(regionsOverlap(yard, [...roads, ...allVectorWater(doc)], 1e-3)).toBe(false);
    // The common reaches the road, and nothing is tilled or wooded on it.
    expect(regionsOverlap(common, roads, 1)).toBe(true);
    const worked = [...zone("arable"), ...zone("grove"), ...use.furlongs!.flatMap(f => f.strips)];
    expect(area(regionBoolean(worked, common, "intersection"))).toBeLessThan(1);
    expect(area(regionBoolean(zone("pasture"), common, "intersection"))).toBeGreaterThan(area(common) * 0.6);
    // One piece of grass with the yard, which has no ground of its own.
    expect(area(regionBoolean(yard, zone("pasture"), "difference"))).toBeLessThan(0.1);
    expect(area(regionBoolean(zone("clearance"), yard, "intersection"))).toBe(0);
    // No mill close to them, across the road or not.
    for (const { center } of doc.environment!.landmarks!.windmills) expect(away(center)).toBeGreaterThan(80);
    const trees = vectorRenderData(doc).landscapeTrees ?? [];
    expect(trees.length).toBeGreaterThan(0);
    for (const { point } of trees) expect(away(point)).toBeGreaterThan(44);
    for (const { outer } of zone("grove")) for (const p of outer) expect(away(p)).toBeGreaterThan(44);
  });

  it("follows a bending road, and its yard stands square to it", () => {
    const road: Point[] = [
        [-200, 40],
        [0, 0],
        [200, 40]
      ],
      draws = Object.assign(() => 0.5, { range: (a: number, b: number) => (a + b) / 2, int: (a: number) => a }),
      center: Point = [0, 20],
      yard = gallowsYard(center, [0, 0]),
      common = gallowsCommon(center, [0, 0], [road], draws as Parameters<typeof gallowsCommon>[3]);
    expect(yard.map(p => p.map(Math.round))).toEqual([
      [10, 10],
      [-10, 10],
      [-10, 30],
      [10, 30]
    ]);
    // Out to the road's line, and some 20-28 m behind them.
    expect(Math.min(...common.map(p => p[1]))).toBeCloseTo(0);
    expect(nearestOnPolyline([0, 100], [...common, common[0]]).dist).toBeCloseTo(56);
  });
});
