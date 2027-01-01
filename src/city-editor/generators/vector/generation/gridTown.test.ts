import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { Point } from "@/city-editor/types/primitives";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { CASTLE_TOWN_GRID, gridTownCells, planGridTown } from "./gridTown";

const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const plan = (extra: Partial<Parameters<typeof planGridTown>[0]> = {}) =>
  planGridTown({
    seed: "grid",
    hub: [0, 0],
    roads: [
      [
        [900, 240],
        [300, 80]
      ]
    ],
    rivers: [],
    water: [],
    reserved: [],
    areaMeters2: 250000,
    halfExtentMeters: 900,
    ...extra
  });

function town(population: number, seed: string, river: boolean) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric: "jp-strip-town" as const,
    historicalPeriod: "ageOfExploration" as const,
    settlementGroup: "town" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(population)
  };
  settings.config = {
    ...settings.config,
    features: { ...settings.config.features, walls: true, citadel: true, plaza: true, temple: true },
    rivers: river ? [{ placement: "through", form: "gentle" }] : []
  };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("Japanese town of strip plots (docs/plan/ce-meshless-japanese-plot-patterns.md §5.4)", () => {
  it("breaks a castle town's long streets at every cross street", () => {
    const { streets, widths, patches } = plan({ grid: CASTLE_TOWN_GRID }),
      { angle, cell } = gridTownCells(
        {
          hub: [0, 0],
          seed: "grid",
          roads: [
            [
              [900, 240],
              [300, 80]
            ]
          ]
        },
        CASTLE_TOWN_GRID
      ),
      long = streets.filter((_, i) => widths[i] === CASTLE_TOWN_GRID.frontStreet),
      aside = ([x, y]: Point) => -x * Math.sin(angle) + y * Math.cos(angle);
    // No long street carries straight on into the next: they stand aside by more than their width.
    for (const [a, b] of long)
      for (const [c, d] of long)
        if (a !== c && [a, b].some(p => [c, d].some(q => length(p, q) < 12)))
          expect(Math.abs(aside(a) - aside(c))).toBeGreaterThan(CASTLE_TOWN_GRID.frontStreet);
    // A castle is given the same ground as the block it takes the place of.
    const whole = patches.find(p => p.areaMeters2 > 20000)!;
    expect(
      [-3, -2, -1, 0, 1, 2].some(i => [-3, -2, -1, 0, 1, 2].some(k => length(cell(i, k)[0], whole.ring[0]) < 0.01))
    ).toBe(true);
  });

  it("lays whole blocks of two rows along the main road, with streets round them", () => {
    const { patches, streets, cutOff } = plan();
    expect(cutOff).toBe(false);
    expect(patches.reduce((n, p) => n + p.areaMeters2, 0)).toBeGreaterThanOrEqual(250000);
    // A block of 120 x 180 m with half the street on each side of it.
    for (const { ring } of patches) {
      expect(length(ring[0], ring[1])).toBeCloseTo(125.5, 2);
      expect(length(ring[1], ring[2])).toBeCloseTo(183.6, 2);
    }
    const along = Math.atan2(240, 900);
    expect(streets.some(([a, b]) => Math.abs(Math.sin(Math.atan2(b[1] - a[1], b[0] - a[0]) - along)) < 1e-6)).toBe(
      true
    );
    // No street is laid over the main road, which runs in a street's place.
    for (const [a, b] of streets)
      expect([a, b].every(p => Math.abs(p[0] * 80 - p[1] * 300) < 1 && p[0] > 301)).toBe(false);
  });

  it("keeps clear of water and of the edge of the map shown", () => {
    const water = [
        {
          outer: [
            [-900, 60],
            [900, 60],
            [900, 90],
            [-900, 90]
          ] as Point[],
          holes: []
        }
      ],
      { patches } = plan({ water, roads: [], shownHalfMeters: 450 });
    expect(patches.length).toBeGreaterThan(2);
    for (const { ring } of patches) {
      expect(regionsOverlap([{ outer: ring, holes: [] }], water, 1e-6)).toBe(false);
      expect(Math.max(...ring.flat().map(Math.abs))).toBeLessThanOrEqual(450);
    }
  });

  it.each([
    [1000, "a", false],
    [2500, "b", true]
  ] as const)(
    "houses %i people on strip plots, without wall, plaza, church or abbey",
    (population, seed, river) => {
      const doc = town(population, seed, river);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.algorithm).toBe("vector-urban-v77");
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(doc.generation!.settings.wall).toBe("none");
      expect(Object.keys(doc.environment?.features ?? {}).filter(id => id.startsWith("feature:civic-"))).toEqual([]);
      expect(Object.keys(doc.environment?.monasteries ?? {})).toEqual([]);
      const houses = Object.values(doc.fabric!.cells).map(c => c.houses);
      // One household to a house, or three or four to a long house behind it.
      expect(
        houses.every(h => h.storeys.every(s => s === 1) && h.dwellings.every(d => d === 1 || d === 3 || d === 4))
      ).toBe(true);
      // No street crosses the water.
      const water = allVectorWater(doc);
      for (const road of Object.values(doc.paths).filter(p => p.id.startsWith("auto-street:")))
        expect(regionsOverlap([pathSurface(road)], water, 0.5)).toBe(false);
      // As text: a saved -0 is read back as 0.
      expect(JSON.stringify(parseVectorDocument(serializeVectorDocument(doc)))).toBe(JSON.stringify(doc));
    },
    60000
  );
});
