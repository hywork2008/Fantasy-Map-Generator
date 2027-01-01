import { describe, expect, it } from "vitest";
import goth from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import mauvaa from "@/city-editor/data/fixtures/mauvaa-river-beyond-frame-20261205.json";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorLandUse } from "@/city-editor/generators/vector/landUse";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { VectorLandUseKind } from "@/city-editor/types/vector/landUse";
import { dispatchVectorGeneration } from "./dispatch";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";

const town = (biome: string) => {
  const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
  d.biome = { ...(d.biome ?? { id: 0, name: biome, color: "#000" }), key: biome };
  return generateVectorSkeleton(vectorInputFromDescriptor(d), {
    ...DEFAULT_VECTOR_GENERATION,
    seed: "w1",
    wall: "ellipse"
  }).document;
};
const area = (doc: ReturnType<typeof town>, kind: VectorLandUseKind) =>
  doc.environment?.landUse?.zones.find(z => z.kind === kind)?.areaM2 ?? 0;

describe("open land by use beyond the town (pre-acceptance U5b)", () => {
  it("ploughs round a temperate town and along its roads, grazes beyond, apart from roads and water", () => {
    const doc = town("temperateDeciduousForest"),
      zones = doc.environment!.landUse!.zones;
    expect(validateVectorLandUse(doc)).toEqual([]);
    expect(area(doc, "arable")).toBeGreaterThan(area(doc, "pasture"));
    expect(area(doc, "pasture")).toBeGreaterThan(0);
    const all = zones.flatMap(z => z.regions),
      sum = zones.reduce((n, z) => n + z.areaM2, 0),
      union = regionBoolean(all, [], "union").reduce((n, r) => n + regionArea(r), 0);
    // The zones do not overlap.
    expect(sum - union).toBeLessThan(1);
    const obstacles = [
      ...allVectorWater(doc),
      ...Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface)
    ];
    expect(regionBoolean(all, obstacles, "intersection").reduce((n, r) => n + regionArea(r), 0)).toBeLessThan(1);
  });

  it("leaves groves among the fields by the town, apart from them, its roads and its water", () => {
    const doc = town("temperateDeciduousForest"),
      use = doc.environment!.landUse!,
      groves = use.zones.find(z => z.kind === "grove")!,
      total = (regions: typeof groves.regions) => regions.reduce((n, r) => n + regionArea(r), 0);
    expect(groves.regions.length).toBeGreaterThan(5);
    expect(groves.areaM2).toBeLessThan(area(doc, "arable"));
    const taken = [
      ...allVectorWater(doc),
      ...Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface),
      ...use.furlongs!.flatMap(f => f.strips)
    ];
    expect(total(regionBoolean(groves.regions, taken, "intersection"))).toBeLessThan(1);
    expect(town("temperateDeciduousForest").environment!.landUse).toEqual(use);
    for (const bare of ["hotDesert", "tundra"]) expect(area(town(bare), "grove")).toBe(0);
  });

  it("farms a desert only round the town and leaves the rest barren", () => {
    const desert = town("hotDesert");
    expect(desert.environment!.landUse!.landClass).toBe("desert");
    expect(area(desert, "pasture")).toBe(0);
    expect(area(desert, "arable")).toBeLessThan(area(town("temperateDeciduousForest"), "arable") / 4);
    expect(area(desert, "wild")).toBeGreaterThan(area(desert, "arable"));
  });
});

describe("open-field furlongs on the arable (pre-acceptance U5c)", () => {
  it("cuts the arable into bundles of long narrow strips that keep headlands between them", () => {
    const doc = town("temperateDeciduousForest"),
      use = doc.environment!.landUse!,
      arable = use.zones.find(z => z.kind === "arable")!.regions,
      furlongs = use.furlongs!;
    expect(validateVectorLandUse(doc)).toEqual([]);
    expect(furlongs.length).toBeGreaterThan(5);
    const outlines = furlongs.flatMap(f => f.outline),
      covered = outlines.reduce((n, r) => n + regionArea(r), 0);
    // Bundles lie on the arable and do not overlap; headlands and gores are left between them.
    expect(regionBoolean(outlines, arable, "difference").reduce((n, r) => n + regionArea(r), 0)).toBeLessThan(1);
    expect(covered - regionBoolean(outlines, [], "union").reduce((n, r) => n + regionArea(r), 0)).toBeLessThan(1);
    expect(covered / area(doc, "arable")).toBeGreaterThan(0.4);
    expect(covered / area(doc, "arable")).toBeLessThan(0.97);
    // Strips are long and narrow.
    const strips = furlongs.flatMap(f => f.strips);
    const narrow = strips.filter(r => {
      const xs = r.outer;
      let d = 0;
      for (const a of xs) for (const b of xs) d = Math.max(d, Math.hypot(a[0] - b[0], a[1] - b[1]));
      return d * d > regionArea(r) * 4;
    });
    expect(narrow.length / strips.length).toBeGreaterThan(0.8);
    // Three great fields, each in its own course of the rotation.
    expect(new Set(furlongs.map(f => f.course))).toEqual(new Set(["winter", "spring", "fallow"]));
    for (const field of new Set(furlongs.map(f => f.field)))
      expect(new Set(furlongs.filter(f => f.field === field).map(f => f.course)).size).toBe(1);
  });

  // docs/plan/ce-meshless-crop-fields.md: the 3D view's wheat is this data as it stands; the plan's surfaces are kept.
  it("hands only the field in winter corn to the 3D view as wheat, off roads and water", () => {
    const doc = town("temperateDeciduousForest"),
      winter = doc.environment!.landUse!.furlongs!.filter(f => f.course === "winter"),
      data = vectorRenderData(doc),
      strips = data.wheat!.flatMap(f => f.strips);
    expect(data.wheat!.map(f => f.id)).toEqual(winter.map(f => f.id));
    expect(strips).toEqual(winter.flatMap(f => f.strips));
    // The height of the wheat is the period's.
    expect(data.wallPeriod).toBe(doc.context.historicalPeriod);
    for (const course of ["winter", "spring", "fallow"])
      expect(data.surfaces.some(s => s.pieceRole === `land-use-furlong-${course}`)).toBe(true);
    const wet = [
      ...allVectorWater(doc),
      ...Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface)
    ];
    expect(regionBoolean(strips, wet, "intersection").reduce((n, r) => n + regionArea(r), 0)).toBeLessThan(1);
    const { landUse: _hidden, ...environment } = doc.environment!;
    expect(vectorRenderData({ ...doc, environment }).wheat).toBeUndefined();
    expect(vectorRenderData({ ...doc, environment }).openFields).toBeUndefined();
  });

  it("sows every spring strip with one crop, the same each time, and hands on the fallow and the arable as they are", () => {
    const doc = town("temperateDeciduousForest"),
      { furlongs, zones } = doc.environment!.landUse!,
      { spring, fallow, arable } = vectorRenderData(doc).openFields!,
      stripsOf = (course: string) => furlongs!.filter(f => f.course === course).flatMap(f => f.strips);
    expect(Object.keys(spring)).toEqual(["barley", "oats", "beans"]);
    const sown = Object.values(spring).flatMap(crop => crop.flatMap(f => f.strips));
    expect(sown).toHaveLength(stripsOf("spring").length);
    expect(new Set(sown)).toEqual(new Set(stripsOf("spring")));
    expect(fallow.flatMap(f => f.strips)).toEqual(stripsOf("fallow"));
    expect(arable).toEqual(zones.find(zone => zone.kind === "arable")!.regions);
    expect(vectorRenderData(structuredClone(doc)).openFields).toEqual({ spring, fallow, arable });
  });

  // ce-meshless-fmg-20261205.md A: FMG's river runs on for kilometres past the frame; the meadow along it was drawn as
  // discs all the way and overran the polygon kernel's budget (`region-budget`).
  it("farms along an FMG river that runs far past the frame", () => {
    const { source, task } = meshlessHandoffRequest(JSON.stringify(mauvaa));
    // As the generation panel does: a fort goes to the compound engine (839d2fa0f).
    const doc = dispatchVectorGeneration(source, task).document;
    expect(area(doc, "meadow")).toBeGreaterThan(0);
  });
});
