import { describe, expect, it } from "vitest";
import { planEnclosedTownCell } from "@/city-editor/generators/burgage/enclosedTownCell";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { offsetSimpleRing, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import {
  bandBeside,
  SOGAMAE_DITCH_PREFIX,
  SOGAMAE_PREFIX,
  sogamaeStretches
} from "@/city-editor/generators/vector/sogamaeGround";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { planGridTown, TEMPLE_TOWN_GRID } from "./gridTown";
import { hasSogamae } from "./sogamae";
import { ditchBand } from "./townMoat";
import { vectorUrbanLandUse } from "./urban";

function town(
  plotFabric: PlotFabric,
  population: number,
  seed: string,
  { river = false, citadel = false, sogamae }: { river?: boolean; citadel?: boolean; sogamae?: "none" | "ring" } = {}
) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric,
    ...(sogamae ? { sogamae } : {}),
    historicalPeriod: "lateMedieval" as const,
    settlementGroup: "auto" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(population)
  };
  settings.config = {
    ...settings.config,
    features: { ...settings.config.features, citadel },
    rivers: river ? [{ placement: "through", form: "gentle" }] : []
  };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}
const moats = (doc: VectorCityDocument) => Object.values(doc.paths).filter(p => p.id.startsWith(SOGAMAE_PREFIX)),
  ditches = (doc: VectorCityDocument) =>
    (doc.environment?.relief?.earthworks ?? []).filter(w => w.id.startsWith(SOGAMAE_DITCH_PREFIX)),
  roads = (doc: VectorCityDocument) => Object.values(doc.paths).filter(p => p.role === "road");

function sound(doc: VectorCityDocument, algorithm: string) {
  expect(validateVectorDocument(doc)).toEqual([]);
  expect(doc.urban!.algorithm).toBe(algorithm);
  expect(doc.urban!.report.unplacedPopulation).toBe(0);
  expect(doc.generation!.settings.wall).toBe("none");
  expect(JSON.stringify(parseVectorDocument(serializeVectorDocument(doc)))).toBe(JSON.stringify(doc));
}

describe("Japanese towns of the second stage (docs/plan/ce-meshless-japanese-plot-patterns.md §5.5-5.8)", () => {
  it("lines the one road through a post town with strips", () => {
    const doc = town("jp-road-town", 500, "d", { river: true });
    sound(doc, "vector-urban-v81");
    const fronts = Object.values(doc.fabric!.cells).flatMap(({ plots, origin }) =>
      (plots?.offsets ?? []).map((_, i) => unpackPoints(plots!.fronts, origin, i * 2, i * 2 + 2))
    );
    for (const [a, b] of fronts) {
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(width).toBeGreaterThan(5.4);
      expect(width).toBeLessThan(11.1);
    }
    const faced = roads(doc).filter(r => {
      const line = samplePath(r).map(s => s.point);
      return fronts.some(([a, b]) => nearestOnPolyline([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], line).dist < 6);
    });
    // The two approaches the road runs out by, or their pieces: never all of the site's five.
    expect(faced.length).toBeLessThan(roads(doc).length);
    expect(Object.values(doc.placements).some(p => p.modelId === "jp-facility:inn")).toBe(true);
  }, 60000);

  it.each([
    ["jp-temple-town", "vector-urban-v82", false],
    ["jp-enclosed-town", "vector-urban-v83", true]
  ] as const)(
    "rings a %s with a bank and moat no road or house lies in",
    (fabric, algorithm, river) => {
      const doc = town(fabric, 2500, "e", { river });
      sound(doc, algorithm);
      const water = moats(doc).map(pathSurface);
      expect(water.length).toBeGreaterThan(0);
      expect(regionsOverlap(roads(doc).map(pathSurface), water, 0.01)).toBe(false);
      const plots = Object.values(doc.fabric!.cells).flatMap(({ plots: p, origin }) =>
        (p?.offsets ?? []).map((from, i) => ({
          outer: unpackPoints(p!.coords, origin, from, p!.offsets[i + 1]),
          holes: []
        }))
      );
      expect(regionsOverlap(plots, water, 0.05)).toBe(false);
      const surfaces = vectorRenderData(doc).surfaces;
      expect(surfaces.some(s => s.pieceRole === "moat-bank" && s.polygons.length)).toBe(true);
      expect(surfaces.some(s => s.id.startsWith("sogamae-kido:"))).toBe(true);
      const temple = doc.placements["civic:church"];
      expect(temple && japaneseFacilityKind(temple.modelId)).toBe(
        fabric === "jp-temple-town" ? "head-temple" : undefined
      );
    },
    60000
  );

  it("stands a castle town's castle in a block of its streets, within its own water and the town's bank", () => {
    const doc = town("jp-castle-town", 3000, "d", { citadel: true, sogamae: "ring" });
    sound(doc, "vector-urban-v80");
    const castle = doc.environment!.features["feature:castle"],
      streets = roads(doc)
        .filter(r => r.id.startsWith("auto-street:"))
        .map(r => samplePath(r).map(s => s.point));
    expect(doc.generation!.settings.castle!.placement).toBe("interior");
    expect(doc.paths["feature:castle:moat"]).toBeDefined();
    // Streets run along two of its sides at least: a block at the edge, its castle in one half, has no more.
    const sides = castle.boundary.outer.map((a, i, ring): [number, number] => {
      const b = ring[(i + 1) % ring.length];
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    });
    expect(sides.filter(m => streets.some(line => nearestOnPolyline(m, line).dist < 9)).length).toBeGreaterThanOrEqual(
      2
    );
    // The bank lies on the town's side of its moat.
    const [cx, cy] = doc.site!.center,
      far = ([x, y]: readonly number[]) => Math.hypot(x - cx, y - cy);
    expect(sogamaeStretches(doc).length).toBeGreaterThan(0);
    for (const { line, halfWidth } of sogamaeStretches(doc)) {
      const band = bandBeside(line, halfWidth, halfWidth + 3);
      expect(band.reduce((n, p) => n + far(p), 0) / band.length).toBeLessThan(
        line.reduce((n, p) => n + far(p), 0) / line.length
      );
    }
  }, 60000);

  it("leaves a path between the fields and the moats and rivers", () => {
    const doc = town("jp-castle-town", 1500, "d", { citadel: true, river: true, sogamae: "ring" }),
      fields = vectorUrbanLandUse(doc)!.furlongs!.flatMap(f => f.strips),
      stretches = sogamaeStretches(doc),
      waters = [
        ...[...vectorWaterSurfaces(doc).values()].map(({ outer }) => outer),
        ...stretches.map(({ line, halfWidth }) => bandBeside(line, -halfWidth, halfWidth))
      ].flatMap(outer => {
        const bank = offsetSimpleRing(outer, 2);
        return bank ? [{ outer: bank, holes: [] }] : [];
      });
    expect(stretches.length).toBeGreaterThan(0);
    expect(fields.length).toBeGreaterThan(100);
    expect(regionsOverlap(fields, waters, 0.05)).toBe(false);
  }, 60000);

  it("digs a dry one on the raised ground of a castle's hill, and none where it is turned off", () => {
    const ringed = town("jp-castle-town", 1500, "d", { citadel: true, sogamae: "ring" });
    sound(ringed, "vector-urban-v80");
    expect(moats(ringed).length + ditches(ringed).length).toBeGreaterThan(0);
    const beds = ditches(ringed).flatMap(w => (w.kind === "ditch" ? [ditchBand(w)] : []));
    const houses = Object.values(ringed.fabric!.cells).flatMap(c =>
      Array.from({ length: cellHouseCount(c) }, (_, i) => ({ outer: cellHouseRing(c, i), holes: [] }))
    );
    expect(regionsOverlap(houses, beds, 0.1)).toBe(false);
    expect(!!ringed.environment?.relief?.parts.length).toBe(ditches(ringed).length > 0);
    const open = town("jp-temple-town", 800, "d", { sogamae: "none" });
    sound(open, "vector-urban-v82");
    expect(moats(open)).toEqual([]);
  }, 60000);

  it("is dug of itself round a town of its kind, or one FMG walls", () => {
    const burg = (walls: boolean) => ({ descriptor: { burg: { walls } } as unknown as BurgSiteDescriptor });
    expect(hasSogamae({ plotFabric: "jp-temple-town" })).toBe(true);
    expect(hasSogamae({ plotFabric: "jp-castle-town" })).toBe(false);
    expect(hasSogamae({ plotFabric: "jp-castle-town", ...burg(true) })).toBe(true);
    expect(hasSogamae({ plotFabric: "jp-castle-town", ...burg(true), sogamae: "none" })).toBe(false);
    expect(hasSogamae({ plotFabric: "jp-road-town", sogamae: "ring" })).toBe(false);
    expect(hasSogamae({ plotFabric: "compact-medium", sogamae: "ring" })).toBe(false);
  });

  it("lays a row on every side of a square block, with open ground within", () => {
    const block: Point[] = [
        [0, 0],
        [120, 0],
        [120, 120],
        [0, 120]
      ],
      cell = planEnclosedTownCell(block, { seed: "cell", fronts: [0, 1, 2, 3] });
    expect(cell.open).toHaveLength(1);
    expect(Math.abs(polygonArea(cell.open[0]))).toBeGreaterThan(60 * 60);
    for (const [axis, at] of [
      [0, 0],
      [0, 120],
      [1, 0],
      [1, 120]
    ] as const)
      expect(cell.plots.filter(p => p.front.every(q => Math.abs(q[axis] - at) < 1e-6)).length).toBeGreaterThan(4);
    const laid =
      cell.plots.reduce((n, p) => n + Math.abs(polygonArea(p.ring)), 0) + Math.abs(polygonArea(cell.open[0]));
    expect(laid).toBeCloseTo(120 * 120, 0);
  });

  it("sets a temple town's cross streets off from those of the next column", () => {
    const { patches, streets } = planGridTown({
      seed: "ate-mage",
      hub: [0, 0],
      roads: [],
      rivers: [],
      water: [],
      reserved: [],
      areaMeters2: 60000,
      halfExtentMeters: 900,
      grid: TEMPLE_TOWN_GRID
    });
    // The blocks' streets run along x, so a column is a band of y.
    const across = streets.filter(([a, b]) => Math.abs(a[0] - b[0]) < 1e-3);
    expect(patches.length).toBeGreaterThan(8);
    for (const [a, b] of across)
      expect(
        across.some(([c, d]) =>
          [a, b].some(p =>
            [c, d].some(
              q => q !== p && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3 && Math.abs(c[0] - a[0]) < 1e-3 && c !== a
            )
          )
        )
      ).toBe(false);
  });
});
