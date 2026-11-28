import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { BurgSiteDescriptor } from "../../../types/contracts/burgSiteDescriptor";
import { defaultGenerationSettings } from "../../generation/settings";
import { defaultPopulationSettings } from "../../populationPlan";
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
    expect(city.environment!.features[FAIR_FEATURE_ID]).toBeDefined();
  });
});
