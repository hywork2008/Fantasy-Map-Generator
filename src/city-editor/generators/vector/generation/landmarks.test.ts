import { describe, expect, it } from "vitest";
import goth from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { windmillFacingRadians } from "@/city-editor/generators/aerialLandmarks";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorOpenLandmarks, windmillSweep } from "@/city-editor/generators/vector/landmark";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";

describe("windmills and the gallows beyond the town (feature parity P6f)", () => {
  it("raises the economy's windmills into the prevailing wind and the gallows beside an approach, clear of the town", () => {
    const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
    d.economy = { ...d.economy!, mills: { wind: 3, water: 0 } };
    d.climate = { ...d.climate, prevailingWindDeg: 90 };
    d.burg.population = Math.max(d.burg.population, 6000);
    const input = vectorInputFromDescriptor(d),
      town = input.site!.domain,
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "w1" }).document,
      marks = skeleton.environment!.landmarks!;
    expect(validateVectorOpenLandmarks(skeleton)).toEqual([]);
    expect(marks.windmills).toHaveLength(3);
    expect(marks.gallows).toHaveLength(1);
    for (const mill of marks.windmills) expect(mill.facing).toBeCloseTo(windmillFacingRadians(90));
    const roads = Object.values(skeleton.paths)
      .filter(p => p.role === "road")
      .map(pathSurface);
    for (const mill of marks.windmills) {
      const ring = [{ outer: windmillSweep(mill), holes: [] }];
      // Summed piece by piece: the clipping kernel can report a ring enclosed by touching pieces as covered.
      const overlap = (pieces: typeof town) =>
        pieces.reduce((n, q) => n + regionBoolean(ring, [q], "intersection").reduce((m, r) => m + regionArea(r), 0), 0);
      expect(overlap(town)).toBeLessThan(1e-3);
      expect(overlap(roads)).toBeLessThan(1e-3);
      // Its yard opens on a road, on a river, or on the plots along a road.
      const middle: Point = [(mill.yard![0][0] + mill.yard![1][0]) / 2, (mill.yard![0][1] + mill.yard![1][1]) / 2],
        spot = [-1, 1].flatMap(x => [-1, 1].map((y): Point => [middle[0] + x * 4.5, middle[1] + x * y * 4.5]));
      expect(
        regionsOverlap(
          [{ outer: spot, holes: [] }],
          [...roads, ...allVectorWater(skeleton), ...skeleton.site!.domain],
          1e-3
        )
      ).toBe(true);
    }
    const city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: d.burg.population });
    expect(city.environment?.landmarks).toEqual(marks);
    // No workshop laid afterwards stands in a mill's yard.
    const yards = marks.windmills.map(m => ({ outer: m.yard!, holes: [] }));
    expect(
      regionsOverlap(
        yards,
        Object.values(city.placements).map(p => p.site),
        1e-3
      )
    ).toBe(false);
  });

  it("leaves the gallows beyond a map that ends before their distance, without a warning", () => {
    const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
    d.economy = { ...d.economy!, mills: { wind: 0, water: 0 } };
    d.burg.population = Math.max(d.burg.population, 6000);
    const input = vectorInputFromDescriptor(d),
      center = input.site!.center,
      reach = Math.max(
        ...input.site!.domain.flatMap(q => q.outer.map(p => Math.hypot(p[0] - center[0], p[1] - center[1])))
      );
    // The map ends some 60 m beyond the town, as an FMG town's handed-over frame does (390 m round a 140 m town).
    input.frame = { ...input.frame, extentMeters: Math.ceil(2 * (reach + 60)) };
    const skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "w1" }).document;
    expect(skeleton.environment?.landmarks?.gallows ?? []).toHaveLength(0);
    expect(skeleton.generation!.diagnostics.map(x => x.code)).not.toContain("landmark-unplaced");
  });
});
