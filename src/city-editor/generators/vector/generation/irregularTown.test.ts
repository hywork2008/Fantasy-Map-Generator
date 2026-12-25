import { describe, expect, it } from "vitest";
import chechevsk from "@/city-editor/data/fixtures/chechevsk-quay-rounding-20261205.json";
import obern from "@/city-editor/data/fixtures/obern-20261027.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { detachFabricLine } from "@/city-editor/generators/vector/editing/fabricLines";
import { unpackLine } from "@/city-editor/generators/vector/fabric/pack";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { measureUnwalledTown } from "@/city-editor/generators/vector/validation/unwalledTownMetrics";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import type { Point } from "@/city-editor/types/primitives";
import { verifyCeImportFidelity } from "@/city-simulator/core/ceImportVerify";
import { vectorInputFromEditor } from "./editorInput";
import { carriedDetachedLines } from "./perimeterPlan/detachedLines";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { planTownPatches } from "./townPatches";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";

const cross: Point[][] = [
  [
    [-600, 0],
    [0, 0]
  ],
  [
    [600, 40],
    [0, 0]
  ],
  [
    [60, -600],
    [0, 0]
  ]
];
const patchInput = (seed: string) => ({
  seed,
  hub: [0, 0] as Point,
  roads: cross,
  rivers: [],
  water: [],
  reserved: [],
  areaMeters2: 130_000,
  halfExtentMeters: 600
});

function townInput(seed: string, population: number, bay = false) {
  const settings = {
    ...defaultGenerationSettings(),
    facilityLayout: "population" as const,
    plotFabric: "compact-medium-v2" as const,
    settlementGroup: "city" as const,
    population: defaultPopulationSettings(population)
  };
  settings.config = {
    ...settings.config,
    ...(bay ? { coast: "bay" as const, rivers: [] } : {}),
    features: { ...settings.config.features, walls: false, ...(bay ? { port: true } : {}) }
  };
  return vectorInputFromEditor({
    settings,
    seed,
    frame: { extentMeters: 1200, cityRadiusMeters: 250, blockSizeMeters: 50 },
    lotOccupancy: 1
  });
}

describe("planTownPatches", () => {
  it("takes whole patches up to the land the town needs, their edges on the main roads", () => {
    const { patches, streets } = planTownPatches(patchInput("patches")),
      held = patches.reduce((n, p) => n + p.areaMeters2, 0);
    expect(held).toBeGreaterThanOrEqual(130_000);
    expect(held).toBeLessThan(130_000 * 1.15);
    expect(
      regionBoolean(
        patches.flatMap(p => p.land),
        [],
        "union"
      ).reduce((n, p) => n + regionArea(p), 0)
    ).toBeCloseTo(held, -2);
    // The hub lies on the patches' corners, not inside a patch the roads would cut.
    expect(patches.filter(p => p.ring.some(q => Math.hypot(...q) < 1e-6)).length).toBeGreaterThanOrEqual(3);
    for (const [a, b] of streets)
      for (const road of cross)
        expect(nearestOnPolyline([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], road).dist).toBeGreaterThan(3);
  });

  it("turns away from steep ground", () => {
    // The hill lies east of the centre: level to 60 m out, then 1 in 4.
    const gradeAt = (p: Point) => (p[0] > 60 ? 0.25 : 0),
      east = (input: Parameters<typeof planTownPatches>[0]) =>
        planTownPatches(input)
          .patches.filter(p => p.centre[0] > 60)
          .reduce((n, p) => n + p.areaMeters2, 0);
    expect(east({ ...patchInput("hill"), gradeAt })).toBeLessThan(east(patchInput("hill")) * 0.7);
  });

  it("gives the same land for the same seed", () => {
    expect(planTownPatches(patchInput("same"))).toEqual(planTownPatches(patchInput("same")));
  });
});

describe("an unwalled town", () => {
  it("keeps its main roads straight past a square in a block beside them", () => {
    const input = townInput("a", 3000);
    expect(input.context.townPlan?.kind).toBe("patches");
    expect(Object.keys(input.environment?.features ?? {})).toEqual([]);
    const skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "a" }).document,
      features = skeleton.environment!.features;
    expect(features["feature:civic-plaza"]).toBeDefined();
    expect(features["feature:civic-church"]).toBeDefined();
    expect(features["feature:civic-cemetery"]).toBeDefined();
    expect(pointInPolygon(skeleton.site!.center, features["feature:civic-plaza"].boundary.outer)).toBe(false);
    const city = generateVectorUrban(skeleton, {
      ...DEFAULT_VECTOR_URBAN,
      mode: "medieval-facilities",
      population: 3000,
      plotFabric: "compact-medium-v2"
    });
    expect(validateVectorDocument(city)).toEqual([]);
    const metrics = measureUnwalledTown(city);
    expect(Math.max(...metrics.roadBends)).toBeLessThan(1.1);
    expect(metrics.localOrder).toBeLessThan(0.75);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  }, 60_000);

  it("lays the same town when its skeleton is generated again", () => {
    const settings = { ...DEFAULT_VECTOR_GENERATION, seed: "b" },
      once = generateVectorSkeleton(townInput("b", 2000), settings).document,
      twice = generateVectorSkeleton(once, settings).document;
    expect(twice.site!.domain).toEqual(once.site!.domain);
    expect(Object.keys(twice.paths).sort()).toEqual(Object.keys(once.paths).sort());
    expect(twice.environment!.features["feature:civic-plaza"].boundary).toEqual(
      once.environment!.features["feature:civic-plaza"].boundary
    );
  }, 60_000);

  it("thins out at its edge and gives the ground its houses leave back to the fields", () => {
    const skeleton = generateVectorSkeleton(townInput("b", 2000), { ...DEFAULT_VECTOR_GENERATION, seed: "b" }).document,
      settings = {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities" as const,
        population: 2000,
        plotFabric: "compact-medium-v2" as const
      },
      city = generateVectorUrban(skeleton, settings),
      vacant = city.context.townPlan!.vacant ?? [],
      houses = vectorOccupiedSites({ ...city, placements: {} }, "reserved");
    expect(validateVectorDocument(city)).toEqual([]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
    expect(vacant.reduce((n, p) => n + regionArea(p), 0)).toBeGreaterThan(1000);
    expect(regionsOverlap(vacant, houses, 1e-3)).toBe(false);
    // The fields come up to the houses.
    expect(
      regionsOverlap(
        vacant,
        (city.environment!.landUse?.zones ?? []).flatMap(z => z.regions),
        100
      )
    ).toBe(true);
    // A row of houses beyond the town, on the main roads only.
    const outside = houses.filter(h => !regionsOverlap([h], city.site!.edge!, 1e-3)),
      main = Object.values(city.paths)
        .filter(p => p.role === "road" && !p.id.startsWith("auto-street:"))
        .map(p => samplePath(p).map(q => q.point));
    expect(outside.length).toBeGreaterThan(0);
    for (const h of outside)
      expect(Math.min(...main.map(l => Math.min(...h.outer.map(q => nearestOnPolyline(q, l).dist))))).toBeLessThan(16);
    // Generated again on its own document, the land given back is worked out afresh.
    const again = generateVectorUrban(city, settings);
    expect(validateVectorDocument(again)).toEqual([]);
    expect(again.urban!.baseContext.townPlan!.vacant).toBeUndefined();
    expect(again.context.townPlan!.vacant!.length).toBeGreaterThan(0);
  }, 60_000);

  it("keeps its crafts in its core, its works beyond its edge and its parks among its houses", () => {
    const skeleton = generateVectorSkeleton(townInput("a", 5000), { ...DEFAULT_VECTOR_GENERATION, seed: "a" }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 5000,
        plotFabric: "compact-medium-v2"
      }),
      core = city.context.townPlan!.core!,
      edge = city.site!.edge!,
      sitesOf = (trade: string) =>
        Object.values(city.placements)
          .filter(p => p.id.includes(`:workshop:${trade}:`))
          .map(p => p.position);
    expect(validateVectorDocument(city)).toEqual([]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
    // The round town of the same people found room for 115 of its 232 (plan §13.2).
    expect(city.urban!.report.placedFacilities).toBeGreaterThanOrEqual(220);
    expect(sitesOf("tailoring").every(p => containsRegion(core, p))).toBe(true);
    for (const trade of ["ropemaking", "limeAndTile", "tanning"])
      expect(sitesOf(trade).some(p => containsRegion(core, p))).toBe(false);
    expect(sitesOf("ropemaking").every(p => !containsRegion(edge, p))).toBe(true);
    // A park has houses of the town on every side: its lawn never meets the land given back to the fields.
    const parks = city.urban!.parks!.flatMap(p => p.lawns.map(outer => ({ outer, holes: [] })));
    expect(parks.length).toBeGreaterThan(0);
    expect(regionsOverlap(parks, city.context.townPlan!.vacant!, 1e-3)).toBe(false);
    expect(verifyCeImportFidelity(city).ok).toBe(true);
  }, 60_000);

  it("runs no street out into the fields past the last house on it", () => {
    const skeleton = generateVectorSkeleton(townInput("b", 2000), { ...DEFAULT_VECTOR_GENERATION, seed: "b" }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 2000,
        plotFabric: "compact-medium-v2"
      }),
      fabric = city.fabric!,
      vacant = city.context.townPlan!.vacant!.map(v => [...v.outer, v.outer[0]]),
      buildings = vectorOccupiedSites(city, "reserved").map(b => [...b.outer, b.outer[0]]),
      lines = [
        ...Object.values(fabric.districts).flatMap(d =>
          d.streets.widths.map((_, i) => unpackLine(d.streets, i, d.origin))
        ),
        ...Object.values(fabric.cells).flatMap(c => c.lanes.widths.map((_, i) => unpackLine(c.lanes, i, c.origin)))
      ],
      roads = Object.values(city.paths)
        .filter(p => p.role === "road")
        .map(p => samplePath(p).map(q => q.point)),
      gap = (p: Point, of: Point[][]) => Math.min(...of.map(l => nearestOnPolyline(p, l).dist)),
      // The ends in the open: by the land given back, on no other line.
      open = lines.flatMap(l =>
        [l[0], l.at(-1)!].filter(p => gap(p, vacant) < 5 && gap(p, [...lines.filter(o => o !== l), ...roads]) > 2.5)
      );
    expect(validateVectorDocument(city)).toEqual([]);
    expect(open.length).toBeGreaterThan(0);
    // A door may stand a little back from the end of its lane.
    for (const p of open) expect(gap(p, buildings)).toBeLessThan(15);
  }, 60_000);

  it("keeps a street of its edge the user made a road of when the town is laid out again", () => {
    const skeleton = generateVectorSkeleton(townInput("b", 2000), { ...DEFAULT_VECTOR_GENERATION, seed: "b" }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 2000,
        plotFabric: "compact-medium-v2"
      }),
      vacant = city.context.townPlan!.vacant!.map(v => [...v.outer, v.outer[0]]),
      edge = Object.values(city.fabric!.districts).filter(d =>
        d.streets.widths.some((_, i) =>
          unpackLine(d.streets, i, d.origin).some(p => vacant.some(v => nearestOnPolyline(p, v).dist < 5))
        )
      );
    expect(edge.length).toBeGreaterThan(3);
    for (const d of edge.slice(0, 4)) {
      const { document, pathId } = detachFabricLine(city, `${d.id}~s0`),
        again = generateVectorUrban(document, document.urban!.settings),
        road = pathSurface(again.paths[pathId]);
      expect(validateVectorDocument(again)).toEqual([]);
      expect(again.paths[pathId].source).toEqual(document.paths[pathId].source);
      expect(again.urban!.report.unplacedPopulation).toBe(0);
      expect(regionsOverlap(vectorOccupiedSites(again, "reserved"), [road], 0.05)).toBe(false);
    }
  }, 60_000);

  it("lays its blocks round a road of the user's own once the plan no longer draws that street", () => {
    const skeleton = generateVectorSkeleton(townInput("b", 2000), { ...DEFAULT_VECTOR_GENERATION, seed: "b" }).document,
      settings = { ...DEFAULT_VECTOR_URBAN, population: 2000, plotFabric: "compact-medium-v2" as const },
      city = generateVectorUrban(skeleton, settings),
      district = Object.values(city.fabric!.districts).find(d => d.streets.widths.length)!,
      { document, pathId } = detachFabricLine(city, `${district.id}~s0`),
      record = document.fabric!.districts[district.id].detachedLines!;
    expect(carriedDetachedLines(document, [], { [district.id]: record })).toEqual({ lines: {}, lost: [pathId] });
    // Another plot pattern draws other streets.
    const other = generateVectorUrban(document, { ...settings, plotFabric: "burgage" });
    expect(validateVectorDocument(other)).toEqual([]);
    expect(other.paths[pathId].source).toEqual(document.paths[pathId].source);
    expect(regionsOverlap(vectorOccupiedSites(other, "reserved"), [pathSurface(other.paths[pathId])], 0.05)).toBe(
      false
    );
  }, 60_000);

  it("leaves FMG's roads and bridges where they are", () => {
    for (const burg of [obern, chechevsk]) {
      const { source, task } = meshlessHandoffRequest(JSON.stringify(burg)),
        town = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true }).document;
      expect(town.context.townPlan?.core?.length).toBeGreaterThan(0);
      expect(Object.keys(source.connections.bridges).length).toBeGreaterThan(0);
      for (const [id, path] of Object.entries(source.paths)) expect(town.paths[id]?.source).toEqual(path.source);
      for (const [id, bridge] of Object.entries(source.connections.bridges))
        expect(town.connections.bridges[id]).toEqual(bridge);
    }
  }, 60_000);

  it("finds room for the crafts of a sea port but the tanners, who need a river", () => {
    const skeleton = generateVectorSkeleton(townInput("a", 5000, true), {
        ...DEFAULT_VECTOR_GENERATION,
        seed: "a",
        port: true
      }).document,
      city = generateVectorUrban(skeleton, {
        ...DEFAULT_VECTOR_URBAN,
        mode: "medieval-facilities",
        population: 5000,
        plotFabric: "compact-medium-v2"
      }),
      report = city.urban!.report;
    expect(validateVectorDocument(city)).toEqual([]);
    expect(city.environment?.harbor?.quays.length).toBeGreaterThan(0);
    expect(report.unplacedPopulation).toBe(0);
    // Its core, full of 230 shops and workshops, sends the rest to its edge: 48 found no room before it did.
    expect(report.unplacedFacilities.filter(f => !f.id.includes(":tanning:")).length).toBeLessThanOrEqual(2);
  }, 60_000);

  it("takes the round town when a wall is picked after all", () => {
    const { document } = generateVectorSkeleton(townInput("a", 2000), {
      ...DEFAULT_VECTOR_GENERATION,
      seed: "a",
      wall: "ellipse"
    });
    expect(document.context.townPlan).toBeUndefined();
    expect(document.environment!.features["feature:civic-plaza"]).toBeDefined();
    expect(Object.keys(document.paths).some(id => id.startsWith("auto-street:"))).toBe(false);
  }, 60_000);
});
