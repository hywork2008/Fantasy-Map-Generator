import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { leperHospitalYard, validateVectorOpenLandmarks } from "@/city-editor/generators/vector/landmark";
import type { Point } from "@/city-editor/types/primitives";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { leperHospitalsWanted } from "./leperHospital";

function town(facilityCounts?: { leperHospital: number }, extentMeters = 1600) {
  const settings = {
      ...defaultGenerationSettings(),
      buildingAppearanceProfile: "northern-urban" as const,
      historicalPeriod: "lateMedieval" as const,
      settlementGroup: "auto" as const,
      facilityLayout: "population" as const,
      population: defaultPopulationSettings(4000),
      ...(facilityCounts ? { facilityCounts } : {})
    },
    input = { seed: "d", settings, frame: { extentMeters, cityRadiusMeters: 350, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("the leper hospital by a road out of a northern town (docs/plan/ce-meshless-european-waysides.md §5)", () => {
  it("stands 150-300 m from a gate, its gate to the road, clear of houses, roads and water", () => {
    const doc = town({ leperHospital: 1 }),
      [hospital] = doc.environment!.landmarks!.leperHospitals!,
      yard = leperHospitalYard(hospital),
      gates = Object.values(doc.connections.gates)
        .filter(g => g.kind === "passage" && doc.paths[g.wallPathId])
        .map(g => evaluateAnchor(doc.paths[g.wallPathId], g.anchor)),
      away = (p: Point) => Math.min(...gates.map(g => Math.hypot(p[0] - g[0], p[1] - g[1]))),
      land = [{ outer: yard, holes: [] }],
      roads = Object.values(doc.paths).filter(p => p.role === "road"),
      houses = Object.values(doc.placements).map(p => p.site);
    expect(validateVectorOpenLandmarks(doc)).toEqual([]);
    expect(away(hospital.center)).toBeGreaterThan(140);
    expect(away(hospital.center)).toBeLessThan(310);
    expect(regionsOverlap(land, roads.map(pathSurface), 1e-3)).toBe(false);
    expect(regionsOverlap(land, allVectorWater(doc), 1e-3)).toBe(false);
    expect(regionsOverlap(land, houses, 1e-3)).toBe(false);
    for (const cell of Object.values(doc.fabric?.cells ?? {}))
      for (let i = 0; i < cellHouseCount(cell); i++)
        expect(regionsOverlap(land, [{ outer: cellHouseRing(cell, i), holes: [] }], 1e-3)).toBe(false);
    // Nine metres before the gate is the road.
    const front: Point = [
        hospital.center[0] + Math.sin(hospital.angle) * 19,
        hospital.center[1] - Math.cos(hospital.angle) * 19
      ],
      spot: Point[] = [
        [front[0] - 1, front[1] - 1],
        [front[0] + 1, front[1] - 1],
        [front[0] + 1, front[1] + 1],
        [front[0] - 1, front[1] + 1]
      ];
    expect(regionsOverlap([{ outer: spot, holes: [] }], roads.map(pathSurface), 1e-3)).toBe(true);
  }, 60000);

  it("stands by some northern towns only, of their centuries and size, or as the settings say", () => {
    const doc = town({ leperHospital: 0 });
    expect(doc.environment?.landmarks?.leperHospitals).toBeUndefined();
    const wanted = (
      seed: number,
      change: { period?: HistoricalPeriod; profile?: string; people?: number; count?: number } = {}
    ) =>
      leperHospitalsWanted({
        ...doc,
        recipe: { ...doc.recipe, seed: `s${seed}` },
        context: {
          ...doc.context,
          historicalPeriod: change.period ?? "lateMedieval",
          targetPopulation: change.people ?? 4000,
          requestedSettings: {
            ...doc.context.requestedSettings!,
            buildingAppearanceProfile: change.profile ?? "northern-urban",
            facilityCounts: change.count === undefined ? undefined : { leperHospital: change.count }
          } as typeof doc.context.requestedSettings
        }
      });
    const count = (change?: Parameters<typeof wanted>[1]) =>
      Array.from({ length: 300 }, (_, i) => wanted(i, change)).reduce((a, b) => a + b, 0);
    expect(count()).toBeGreaterThan(90);
    expect(count()).toBeLessThan(150);
    expect(count({ profile: "mediterranean" })).toBe(0);
    expect(count({ profile: "atlantic" })).toBe(0);
    expect(count({ period: "earlyMedieval" })).toBe(0);
    expect(count({ period: "steamEra" })).toBe(0);
    expect(count({ people: 600 })).toBe(0);
    expect(count({ profile: "mediterranean", count: 1 })).toBe(300);
  }, 60000);
});
