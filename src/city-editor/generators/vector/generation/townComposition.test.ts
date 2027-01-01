import { describe, expect, it } from "vitest";
import { planCastleTownCell } from "@/city-editor/generators/burgage/castleTownCell";
import { tenantShare, tenementsBehind } from "@/city-editor/generators/burgage/tenements";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { makeRng } from "@/city-editor/generators/prng";
import { detachFabricHouse } from "@/city-editor/generators/vector/editing/fabricHouses";
import {
  cellHouseCount,
  cellHouseRing,
  fabricHouseId,
  unpackPoints
} from "@/city-editor/generators/vector/fabric/pack";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { tenementDoorOf } from "@/city-editor/renderers/vector/plotSurfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

function town(plotFabric: "jp-castle-town" | "jp-strip-town", population: number, historicalPeriod: HistoricalPeriod) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric,
    historicalPeriod,
    settlementGroup: "auto" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(population)
  };
  settings.config = {
    ...settings.config,
    features: { ...settings.config.features, citadel: plotFabric === "jp-castle-town" }
  };
  const input = { seed: "a", settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

/** The compounds' share of the plots' land, and the long houses' of the households. */
function composition(doc: ReturnType<typeof town>) {
  let compounds = 0,
    land = 0,
    tenants = 0,
    households = 0;
  for (const { plots, origin, houses } of Object.values(doc.fabric!.cells)) {
    for (const n of houses.dwellings) {
      households += n;
      if (n > 1) tenants += n;
    }
    plots?.offsets.forEach((start, i) => {
      const area = Math.abs(
          polygonArea(unpackPoints(plots.coords, origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2))
        ),
        [a, b] = unpackPoints(plots.fronts, origin, i * 2, i * 2 + 2);
      land += area;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 18) compounds += area;
    });
  }
  return { compounds: compounds / land, tenants: tenants / households };
}

describe("who lives in a Japanese town (docs/plan/ce-meshless-japanese-town-composition.md)", () => {
  it("gives the lord's men more than half the plots' land and the tenants long houses from 1600", () => {
    const early = town("jp-castle-town", 3000, "lateMedieval"),
      late = town("jp-castle-town", 3000, "maritimeEra");
    for (const doc of [early, late]) {
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(doc.urban!.report.unplacedFacilities).toEqual([]);
    }
    expect(composition(late).compounds).toBeGreaterThan(0.55);
    expect(composition(late).tenants).toBeGreaterThan(0.25);
    expect(composition(early).compounds).toBeGreaterThan(0.4);
    expect(composition(early).tenants).toBeLessThan(0.2);
  }, 60000);

  it("turns a long house to its passage, and keeps it valid as a building of its own", () => {
    const doc = town("jp-strip-town", 1100, "maritimeEra"),
      cell = Object.values(doc.fabric!.cells).find(c => c.houses.dwellings.some(n => n > 1))!,
      i = cell.houses.dwellings.findIndex(n => n > 1),
      ring = cellHouseRing(cell, i),
      [middle, out] = tenementDoorOf(cell)(ring)!,
      plot = cell
        .plots!.offsets.map((start, k, all) =>
          unpackPoints(cell.plots!.coords, cell.origin, start, all[k + 1] ?? cell.plots!.coords.length / 2)
        )
        .find(r => pointInPolygon(middle, r))!;
    expect(cellHouseCount(cell)).toBeGreaterThan(i);
    // A metre out from its doors is still its own plot's ground.
    expect(pointInPolygon([middle[0] + (out[0] - middle[0]) / 3, middle[1] + (out[1] - middle[1]) / 3], plot)).toBe(
      true
    );
    const { document } = detachFabricHouse(doc, fabricHouseId(cell.id, i));
    expect(validateVectorDocument(document)).toEqual([]);
  }, 60000);

  it("stands long houses behind a street house within its plot, and none on a narrow one", () => {
    const plotOf = (width: number): Point[] => [
        [0, 0],
        [width, 0],
        [width, 60],
        [0, 60]
      ],
      front = (width: number): [Point, Point] => [
        [0, 0],
        [width, 0]
      ],
      house = (width: number): Point[] => [
        [0, 0],
        [width, 0],
        [width, 10],
        [0, 10]
      ];
    for (let n = 0; n < 20; n++) {
      const long = tenementsBehind(plotOf(7), front(7), house(7), makeRng(`t${n}`));
      expect(long.length).toBeGreaterThan(0);
      for (const { ring, households } of long) {
        expect(households).toBeGreaterThanOrEqual(3);
        for (const [x, y] of ring) expect(x > 0 && x < 7 && y > 10 && y < 60).toBe(true);
      }
      expect(tenementsBehind(plotOf(4), front(4), house(4), makeRng(`t${n}`))).toEqual([]);
    }
    expect(tenantShare("lateMedieval")).toBeLessThan(tenantShare("ageOfExploration"));
    expect(tenantShare("ageOfExploration")).toBeLessThan(tenantShare("preIndustrialEra"));
  });

  it("sets square compounds on a lane, and long houses on the alleys", () => {
    const block: Point[] = [
        [0, 0],
        [180, 0],
        [180, 120],
        [0, 120]
      ],
      cell = (seed: string, compoundShare: number, tenants: number) =>
        planCastleTownCell(block, { seed, fronts: [0, 1, 2, 3], compoundShare, tenants }),
      seeds = ["a", "b", "c", "d"];
    expect(seeds.flatMap(s => cell(s, 0, 0.5).tenements).length).toBeGreaterThan(8);
    expect(seeds.flatMap(s => cell(s, 0, 0).tenements)).toEqual([]);
    const square = seeds
      .flatMap(s => cell(s, 0.97, 0).compounds)
      .filter(p => p.depthMeters < 1.4 * p.frontageMeters && p.frontageMeters < 1.4 * p.depthMeters);
    expect(square.length).toBeGreaterThan(8);
  });
});
