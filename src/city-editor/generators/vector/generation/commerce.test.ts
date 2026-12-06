import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import { inMarketFunnel, vectorCommercePlan } from "./commerce";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "./urban";
import { vectorWallChoice } from "./wallShape";

/** Erente with measured gate profiles: its road (28) brings luxury goods, its trails grain. */
const erente = () => {
  const d = JSON.parse(readFileSync(resolve(__dirname, "../../../data/fixtures/erente-20261009.json"), "utf8"))
    .descriptor as BurgSiteDescriptor;
  d.roads.forEach((road, i) => {
    if (road.group === "searoutes") return;
    const main = road.group === "roads";
    road.approachId = `gate:${i}`;
    road.approachProfile = {
      share: main ? 0.6 : 0.2,
      throughShare: 0,
      inboundShare: 0.5,
      cargo: main ? { manufactured: 0.6, grain: 0.4 } : { grain: 1 },
      cargoValue: main ? { luxury: 0.7, manufactured: 0.3 } : { grain: 1 },
      wagonsPerYear: main ? 120 : 40,
      source: "ledger"
    };
  });
  return d;
};

const town = (approachCommerce: "on" | undefined) => {
  const d = erente(),
    settings = {
      ...defaultGenerationSettings(),
      descriptor: d,
      population: defaultPopulationSettings(d.burg.population),
      historicalPeriod: d.historicalPeriod ?? ("ageOfExploration" as const),
      ...(approachCommerce ? { approachCommerce } : {})
    },
    frame = { extentMeters: d.frame.extentMeters, cityRadiusMeters: d.frame.cityRadiusMeters, blockSizeMeters: 50 },
    input = vectorInputFromEditor({ settings, seed: "p", frame, lotOccupancy: 1 }),
    wall = vectorWallChoice(settings, "p", settings.historicalPeriod, frame.extentMeters),
    skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed: "p", ...wall }).document;
  return generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, population: d.burg.population, lotOccupancy: 1 });
};

describe("quarters by gate traffic (approach commerce, feature parity P9f)", () => {
  it("lays the merchants along the market street from the main gate, keeps its market ground open and names gate wards", () => {
    const on = town("on"),
      off = town(undefined),
      plan = vectorCommercePlan(on)!;
    expect(vectorCommercePlan(off)).toBeNull();
    expect(plan).not.toBeNull();
    const blocks = (city: typeof on) => [
        ...new Map(city.urban!.districts.map(d => [d.id.replace(/:parcel:\d+$/, ""), d])).values()
      ],
      merchants = (city: typeof on) => blocks(city).filter(d => d.ward === "merchant" || d.ward === "market"),
      distance = (city: typeof on) => {
        const list = merchants(city);
        return (
          list.reduce((n, d) => n + nearestOnPolyline(polygonCentroid(d.polygon.outer), plan.marketStreet).dist, 0) /
          list.length
        );
      };
    expect(merchants(on).length).toBeGreaterThan(0);
    expect(distance(on)).toBeLessThan(distance(off));
    expect(blocks(on).some(d => d.ward === "gate")).toBe(true);
    for (const cell of Object.values(on.fabric!.cells))
      for (let i = 0; i < cellHouseCount(cell); i++) expect(inMarketFunnel(plan, cellHouseRing(cell, i))).toBe(false);
    expect(on.urban!.report.unplacedPopulation).toBe(0);
  });

  it("widens the market street inside its gate and lays the cargo gate works and the commerce inn (P9f-2)", () => {
    const on = town("on"),
      off = town(undefined),
      widened = Object.values(on.paths).filter(p => p.role === "road" && p.width.stations.length);
    expect(widened.length).toBeGreaterThan(0);
    for (const p of widened) {
      const narrow = Math.min(p.width.leftMeters, ...p.width.stations.map(s => s.leftMeters)),
        wide = Math.max(p.width.leftMeters, ...p.width.stations.map(s => s.leftMeters));
      expect(wide / narrow).toBeGreaterThan(1.25);
    }
    // Grain comes in by the trails: its market and granary inside their gate; luxury by the road: a caravanserai.
    expect(on.environment!.commerce!.yards.map(y => y.name).sort()).toEqual(["Grain Market", "Granary"]);
    const inns = on.environment!.inns!;
    expect(inns.some(i => i.kind === "caravanserai")).toBe(true);
    // One wayside inn outside the main gate, its court sized by the gate's 120 wagons a year.
    expect(inns.find(i => i.kind === "inn")?.stableSpaces).toBe(120);
    expect(off.environment?.commerce).toBeUndefined();
    expect(Object.values(off.paths).some(p => p.role === "road" && p.width.stations.length)).toBe(false);
    expect(on.urban!.report.unplacedPopulation).toBe(0);
  });
});
