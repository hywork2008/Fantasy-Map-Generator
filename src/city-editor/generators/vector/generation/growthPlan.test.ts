import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import brapino from "@/city-editor/data/fixtures/brapino-growth-regions-on-one-road-20261205.json";
import subea from "@/city-editor/data/fixtures/subea-growth-rows-left-open-20261205.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { meshlessHandoffRequest } from "@/city-editor/services/analysis/meshlessCityPerformance";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { vectorInputFromEditor } from "./editorInput";
import { FAIR_FEATURE_ID, vectorGrowthBudget } from "./growthPlan";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

const obern = () =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../data/fixtures/obern-20261027.json"), "utf8"))
    .descriptor as BurgSiteDescriptor;

describe("an FMG burg's growth plan beyond its town (feature parity P9e-2)", () => {
  it("counts a walled town's outside budget from its growth since the last wall, an open town's from its cap", () => {
    const profile = obern().urbanMorphology!,
      walled = vectorGrowthBudget(profile, 1321, true),
      open = vectorGrowthBudget(profile, 1321, false);
    expect(walled.budget).toBeLessThanOrEqual(walled.cap);
    expect(open.budget).toBe(open.cap);
    expect(open.cap).toBeGreaterThanOrEqual(Math.floor(1321 * 0.05));
    expect(open.cap).toBeLessThanOrEqual(Math.ceil(1321 * 0.25));
  });

  it("builds the outside budget along the growth regions and houses the rest in the town, beside a fairground", () => {
    const d = obern(),
      settings = {
        ...defaultGenerationSettings(),
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population),
        historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const)
      },
      frame = { extentMeters: d.frame.extentMeters, cityRadiusMeters: d.frame.cityRadiusMeters, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed: "p", frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, "p", settings.historicalPeriod, frame.extentMeters),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "p", ...wall }).document,
      city = generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: d.burg.population, lotOccupancy: 1 }),
      growth = city.urban!.growth!,
      report = city.urban!.report;
    expect(growth.outsideBudget).toBeGreaterThan(0);
    expect(growth.regions.reduce((n, r) => n + r.budget, 0)).toBe(growth.outsideBudget);
    for (const r of growth.regions) expect(r.placed).toBeLessThanOrEqual(r.budget);
    const placed = growth.regions.reduce((n, r) => n + r.placed, 0);
    expect(placed).toBeGreaterThan(0);
    // The town's lots house the rest: no surplus beyond the demand, no one left out.
    expect(report.capacityOutside).toBeLessThanOrEqual(growth.outsideBudget);
    expect(report.unplacedPopulation).toBe(0);
    expect(report.capacityInside + report.capacityOutside).toBeLessThanOrEqual(report.requiredDwellings + 5);
    // The fair holds a market day (P9f-3).
    const fair = city.environment!.features[FAIR_FEATURE_ID];
    expect(fair.settings.activity).toBe("market-day");
    expect(fair.placementIds.length).toBeGreaterThan(0);
  });
});

describe("FMG walled towns spending their outside budget (ce:perf, docs/analytics/ce-meshless-fmg-20261205.md, L)", () => {
  const town = (share: unknown) => {
    const { source, task } = meshlessHandoffRequest(JSON.stringify(share));
    const skeleton = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true });
    return generateVectorUrban(skeleton.document, task.urban, undefined, { landUse: false });
  };

  it("builds the whole budget of a region whose rows its plan left open at first", () => {
    // Subea: every row of its eastern approach drew open, and the land laid out for its 27 dwellings stood empty.
    // A region falls short of its budget only once the town has housed everyone: since the capital's civic centre
    // (c9204698d) the walls hold more of Subea and its harbour road is not needed.
    const city = town(subea),
      growth = city.urban!.growth!,
      report = city.urban!.report;
    expect(report.unplacedPopulation).toBe(0);
    const placed = growth.regions.reduce((n, r) => n + r.placed, 0);
    expect(placed).toBe(report.capacityOutside);
    let demandLeft = report.capacityOutside;
    for (const r of growth.regions) {
      expect(r.placed).toBe(Math.min(r.budget, demandLeft));
      demandLeft -= r.placed;
    }
    expect(growth.regions[0].placed).toBeGreaterThan(0);
  });

  it("builds the budget of each of two regions laid along the same road", () => {
    // Brapino: every lot of its eastern road joined the first of the two regions there; the second built nothing.
    const { growth, report } = town(brapino).urban!;
    expect(growth!.regions.every(r => r.placed > 0)).toBe(true);
    // The footway from the castle's postern may cross one lot of theirs; its people live inside the wall then.
    expect(growth!.regions.reduce((n, r) => n + r.placed, 0)).toBeGreaterThanOrEqual(growth!.outsideBudget - 1);
    expect(report.unplacedPopulation).toBe(0);
  });
});

describe("growth pressure on the town's houses (feature parity P9e-3)", () => {
  it("raises the walled town's houses to the burg's inside storeys before it builds beyond its budget", () => {
    const d = obern();
    d.burg.walls = true;
    const settings = {
        ...defaultGenerationSettings(),
        descriptor: d,
        population: defaultPopulationSettings(d.burg.population),
        historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const)
      },
      frame = { extentMeters: d.frame.extentMeters, cityRadiusMeters: d.frame.cityRadiusMeters, blockSizeMeters: 50 },
      input = vectorInputFromEditor({ settings, seed: "p", frame, lotOccupancy: 1 }),
      wall = vectorWallChoice(settings, "p", settings.historicalPeriod, frame.extentMeters),
      skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "p", ...wall }).document,
      // The town as planned, and with 30% more people than its land was sized for.
      storeys = (population: number) => {
        const city = generateVectorUrban(structuredClone(skeleton), {
            ...DEFAULT_VECTOR_URBAN,
            population,
            lotOccupancy: 1
          }),
          inside = Object.values(city.fabric!.cells).filter(c => c.inside);
        return {
          low: inside.reduce((n, c) => n + c.houses.storeys.filter(s => s < 3).length, 0),
          high: inside.reduce((n, c) => n + c.houses.storeys.filter(s => s >= 3).length, 0),
          unplaced: city.urban!.report.unplacedPopulation
        };
      },
      planned = storeys(d.burg.population),
      pressed = storeys(Math.round(d.burg.population * 1.3));
    // The burg's period (age of exploration) stands its houses three storeys high inside the town.
    expect(pressed.high / (pressed.low + pressed.high)).toBeGreaterThan(planned.high / (planned.low + planned.high));
    expect(pressed.unplaced).toBe(0);
  });
});
