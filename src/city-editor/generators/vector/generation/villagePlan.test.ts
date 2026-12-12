import { describe, expect, it } from "vitest";
import ablos from "@/city-editor/data/fixtures/ablos-road-gap-20261012.json";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { vectorInputFromEditor } from "./editorInput";
import { vectorCountryside } from "./forest";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

/** A standalone village; the walls asked for are ignored (plan §4.3). */
function village(
  population: number,
  river: boolean,
  options: { seed?: string; facilities?: boolean } = {}
): VectorCityDocument {
  const seed = options.seed ?? "roadside-village",
    settings = {
      ...defaultGenerationSettings(),
      plotFabric: "burgage-village" as const,
      ...(options.facilities ? { facilityLayout: "population" as const } : {})
    };
  settings.config = {
    ...settings.config,
    ...(river ? {} : { rivers: [] }),
    features: { ...settings.config.features, walls: true, port: false, shanty: false }
  };
  settings.population = defaultPopulationSettings(population);
  const input = vectorInputFromEditor({
      settings,
      seed,
      frame: { extentMeters: 800, cityRadiusMeters: 200, blockSizeMeters: 50 },
      lotOccupancy: 1
    }),
    wall = vectorWallChoice(settings, seed, input.context.historicalPeriod ?? "ageOfExploration"),
    skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document;
  return generateVectorUrban(skeleton, {
    ...DEFAULT_VECTOR_URBAN,
    mode: options.facilities ? "medieval-facilities" : "medieval",
    population,
    plotFabric: "burgage-village"
  });
}

const rings = (coords: number[], offsets: number[], origin: Point) =>
  offsets.map((start, i) => unpackPoints(coords, origin, start, offsets[i + 1] ?? coords.length / 2));
const corner = (a: Point, b: Point, c: Point) => {
  const u = [a[0] - b[0], a[1] - b[1]],
    v = [c[0] - b[0], c[1] - b[1]];
  return (Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))) * 180) / Math.PI;
};
/** Within 1° of square: the fabric keeps corners to the centimetre. */
const rectangular = (ring: Point[]) =>
  ring.length === 4 && ring.every((p, i) => Math.abs(corner(ring[(i + 3) % 4], p, ring[(i + 1) % 4]) - 90) < 1);

describe("roadside village (docs/plan/ce-meshless-roadside-burgage-village.md V2, V3)", () => {
  it("houses a village of 1,000 on square tofts along its roads, unwalled, and keeps it through a save", () => {
    const doc = village(1000, true);
    expect(doc.urban!.algorithm).toBe("vector-urban-v66");
    expect(Object.values(doc.paths).some(p => p.role === "wall")).toBe(false);
    expect(doc.urban!.report.unplacedDwellings).toBe(0);
    // No round site: the village reaches well beyond the centre's own small site.
    const site = Math.max(...doc.site!.domain[0].outer.map(p => Math.hypot(p[0], p[1])));
    const cells = Object.values(doc.fabric!.cells);
    const reach = Math.max(...cells.flatMap(c => unpackPoints(c.ring, c.origin).map(p => Math.hypot(p[0], p[1]))));
    expect(reach).toBeGreaterThan(site * 2);
    for (const cell of cells) {
      const plots = rings(cell.plots!.coords, cell.plots!.offsets, cell.origin);
      expect(rectangular(unpackPoints(cell.ring, cell.origin))).toBe(true);
      expect(plots.every(rectangular)).toBe(true);
      for (const house of rings(cell.houses.coords, cell.houses.offsets, cell.origin))
        expect(plots.some(plot => pointInPolygon(polygonCentroid(house), plot))).toBe(true);
      // Single-storey homes of one household each, and barns that house no one (plan §14.2).
      expect(cell.houses.storeys.every(n => n === 1)).toBe(true);
      expect(cell.houses.dwellings.every(n => n === 0 || n === 1)).toBe(true);
    }
    const dwellings = cells.flatMap(c => c.houses.dwellings);
    expect(dwellings.filter(n => n === 1).length).toBe(doc.urban!.report.requiredDwellings);
    expect(dwellings.some(n => n === 0)).toBe(true);
    // A barn stands in its toft's yard behind the house's line, not on the street front with its blank gable.
    for (const cell of cells) {
      const plots = rings(cell.plots!.coords, cell.plots!.offsets, cell.origin),
        fronts = plots.map((_, k) => unpackPoints(cell.plots!.fronts, cell.origin, 2 * k, 2 * k + 2)),
        houses = rings(cell.houses.coords, cell.houses.offsets, cell.origin);
      const reach = (ring: Point[], k: number) => ring.map(p => nearestOnPolyline(p, fronts[k]).dist);
      cell.houses.dwellings.forEach((d, i) => {
        if (d !== 0) return;
        const k = plots.findIndex(plot => pointInPolygon(polygonCentroid(houses[i]), plot)),
          home = houses.findIndex(
            (h, j) => cell.houses.dwellings[j] === 1 && pointInPolygon(polygonCentroid(h), plots[k])
          );
        expect(Math.min(...reach(houses[i], k))).toBeGreaterThan(Math.max(...reach(houses[home], k)));
      });
    }
    // Every district that keeps lanes joins them to a road; districts whose tofts all front the
    // road lose their unused lanes and mouths (b217bb23f).
    for (const district of Object.values(doc.fabric!.districts))
      if (district.streets.widths.length) expect(district.mouths.length).toBeGreaterThan(0);
    expect(parseVectorDocument(serializeVectorDocument(doc))?.fabric).toEqual(doc.fabric);
  });

  it("keeps a hamlet of 200 to a single row along the first reach of its roads", () => {
    const doc = village(200, false);
    expect(doc.urban!.report.unplacedDwellings).toBe(0);
    const cells = Object.values(doc.fabric!.cells);
    expect(cells.some(c => c.id.includes(":t2:"))).toBe(false);
    const half = doc.frame.extentMeters / 2;
    for (const cell of cells)
      expect(unpackPoints(cell.ring, cell.origin).every(p => Math.abs(p[0]) < half && Math.abs(p[1]) < half)).toBe(
        true
      );
  });

  // Plan V5: the village's workshops stand on its tofts, its smiths at its ends, its tanners by the river.
  it("puts a village's workshops on its tofts", () => {
    const doc = village(1000, true, { facilities: true }),
      report = doc.urban!.report;
    expect(report.unplacedDwellings).toBe(0);
    expect(report.placedFacilities).toBeGreaterThanOrEqual(0.8 * report.requiredFacilities);
    const facilities = doc
      .urban!.ownedPlacements.map(id => doc.placements[id])
      .filter(p => p?.building?.kind === "facility");
    expect(facilities.some(p => p.modelId.includes("tannery"))).toBe(true);
    // Each workshop stands on the tofts of one roadside block.
    const plots = Object.values(doc.fabric!.cells).flatMap(c => rings(c.plots!.coords, c.plots!.offsets, c.origin));
    for (const p of facilities.filter(p => !p.modelId.includes("tannery")))
      expect(plots.some(plot => pointInPolygon(p.position, plot))).toBe(true);
  });

  it("lays a street green on one road of some villages, its lawns before the tofts", () => {
    const doc = village(500, false, { seed: "green-village" }),
      green = doc.urban!.parks?.find(p => p.id === "village-green");
    expect(green?.lawns.length).toBeGreaterThan(0);
    const plots = Object.values(doc.fabric!.cells).flatMap(c => rings(c.plots!.coords, c.plots!.offsets, c.origin));
    for (const lawn of green!.lawns)
      expect(plots.some(plot => pointInPolygon(polygonCentroid(lawn as Point[]), plot))).toBe(false);
    expect(doc.urban!.report.unplacedDwellings).toBe(0);
  });

  // Plan V6: the countryside round the village is all farmed; no piece pinched between its blocks is lost.
  it("farms all the countryside round a village", () => {
    const doc = village(1000, true, { seed: "e", facilities: true }),
      zones = doc.environment!.landUse!.zones.reduce((n, z) => n + z.areaM2, 0),
      countryside = vectorCountryside(doc, doc.urban!.domain).reduce((n, r) => n + regionArea(r), 0);
    // Slivers under the zones' 400 m² floor go to no use; nothing larger is lost (V6 lost 5% of it).
    expect(zones).toBeGreaterThan(countryside * 0.999);
  });

  it("houses a village of up to 2,000, as FMG's villages are, and refuses a larger one: it is a town (P9k-1)", () => {
    for (const [population, river] of [
      [1500, false],
      [2000, true]
    ] as const) {
      const doc = village(population, river);
      expect(doc.urban!.report.unplacedDwellings).toBe(0);
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(Object.values(doc.paths).some(p => p.role === "wall")).toBe(false);
    }
    expect(() => village(2001, false)).toThrow("urban-village-population");
  });
});

/** An FMG village opened in CE as the handoff opens it (P9k-1), on FMG's population window of 400 m. */
function fmgVillage(population: number, roads: BurgSiteDescriptor["roads"]) {
  const descriptor = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
  delete descriptor.fixedCrossings;
  descriptor.rivers = [];
  descriptor.roads = roads;
  descriptor.frame.extentMeters = 400;
  descriptor.burg.population = population;
  const editorInput = {
    seed: "fmg-village",
    frame: { extentMeters: 400, cityRadiusMeters: descriptor.frame.cityRadiusMeters, blockSizeMeters: 50 },
    settings: {
      ...defaultGenerationSettings(),
      descriptor,
      plotFabric: "burgage-village" as const,
      wallShape: "round" as const,
      population: defaultPopulationSettings(population)
    }
  };
  const { source, task } = vectorCityRequest(editorInput, defaultVectorCityChoices(editorInput), () => {
    throw new Error("no source");
  });
  return {
    source,
    city: generateVectorUrban(generateVectorSkeleton(source, task.settings).document, task.urban)
  };
}

describe("an FMG village (ce:perf on FMG maps, docs/analytics/ce-meshless-fmg-20261130.md)", () => {
  it("is laid along its one road on a map as wide as the road runs, and stays a dead end", () => {
    // One road out, ending at the village: before, the tofts stopped 185 m out and housed under half its people.
    const { source, city } = fmgVillage(1200, [
      {
        ...fixture.descriptor.roads[1],
        path: [
          [0, 0],
          [-750, 459.1]
        ]
      } as BurgSiteDescriptor["roads"][number]
    ]);
    expect(source.frame.extentMeters).toBeGreaterThan(1000);
    // FMG's road alone: no street is added that would carry it on through the village.
    expect(
      Object.values(source.paths)
        .filter(p => p.role === "road")
        .map(p => p.id)
    ).toEqual(["fmg-road:10:0"]);
    const report = city.urban!.report;
    expect(report.unplacedPopulation).toBeLessThanOrEqual(report.targetPopulation * 0.1);
  });
  it("too large for its one road, takes lanes of its own square to it, as far as its last toft", () => {
    // ce-meshless-fmg-20261204 (the user's decision 2026-12-05): burgs 100, 275, 434 and 482 of 11-30, where FMG's
    // road ends, held about 1,500 people on it and left the rest (up to a third) unhoused.
    const road = [
        [0, 0],
        [-750, 459.1]
      ] as Point[],
      { source, city } = fmgVillage(1900, [
        { ...fixture.descriptor.roads[1], path: road } as BurgSiteDescriptor["roads"][number]
      ]);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
    const lanes = Object.values(city.paths).filter(p => p.id.startsWith("village-lane:"));
    expect(lanes.length).toBeGreaterThan(0);
    expect(city.urban!.ownedPaths).toEqual(expect.arrayContaining(lanes.map(p => p.id)));
    const along: Point = [road[1][0] / Math.hypot(...road[1]), road[1][1] / Math.hypot(...road[1])],
      edge = source.frame.extentMeters / 2;
    for (const lane of lanes) {
      const [a, b] = [samplePath(lane)[0].point, samplePath(lane).at(-1)!.point],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Off FMG's road, square to it, short of the map's edge: no way through the village.
      expect(nearestOnPolyline(a, road).dist).toBeLessThan(0.5);
      expect(Math.abs(((b[0] - a[0]) * along[0] + (b[1] - a[1]) * along[1]) / length)).toBeLessThan(0.2);
      expect(Math.max(Math.abs(b[0]), Math.abs(b[1]))).toBeLessThan(edge - 100);
      // It ends at its last toft.
      const last = Math.max(
        ...Object.values(city.fabric!.cells)
          .filter(c => c.id.includes(`arm:${lane.id}:`))
          .flatMap(c =>
            unpackPoints(c.ring, c.origin).map(
              p => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / length
            )
          )
      );
      expect(last).toBeLessThan(length + 0.01);
      expect(last).toBeGreaterThan(length - 30);
    }
  });
  it("takes a street of its own where FMG reaches it only by sea", () => {
    const { source, city } = fmgVillage(400, []);
    expect(Object.keys(source.paths).filter(id => id.startsWith("village-street:"))).toHaveLength(2);
    expect(city.urban!.report.assignedDwellings).toBeGreaterThan(0);
  });
  it("with no land road, runs its street as far as it needs, not to the window's edge", () => {
    // ce-meshless-fmg-20261204: burg 92 of 11-30 (a lake monastery of 478, no road) kept its 390 m map; its street
    // stopped 85 m each way, 100 m short of the edge, and half its people found no toft.
    const { source, city } = fmgVillage(480, []);
    expect(source.frame.extentMeters).toBeGreaterThan(800);
    const street = samplePath(source.paths["village-street:0"]).map(s => s.point);
    expect(Math.hypot(street.at(-1)![0] - street[0][0], street.at(-1)![1] - street[0][1])).toBeGreaterThan(200);
    expect(city.urban!.report.unplacedPopulation).toBe(0);
  });
  it("as a port, has its quays on the shore", () => {
    // Ablos (a trading post) stood short of the sea as a roadside village, its land its centre alone, and its harbour
    // found no shore until a road was laid to it. Since the compound engine took the trading post
    // (docs/plan/ce-meshless-burg-group-generation.md G4) its land reaches the shore itself.
    const { source, task } = meshlessHandoffRequest(JSON.stringify(ablos));
    expect(task.settings.settlementGroup).toBe("trading_post");
    const doc = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true }).document;
    expect(doc.environment?.harbor).toBeDefined();
    expect(doc.generation?.diagnostics.map(d => d.code)).not.toContain("harbor-unplaced");
  });
});
