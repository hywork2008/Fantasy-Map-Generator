import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castle";
import { castleTiersFromEarthworks } from "@/city-editor/generators/vector/generation/castleTiers";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefSetting, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { evaluateFortSiteRedesignMetrics } from "./fortTerrainMetrics";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

function generateStandaloneFort(options: {
  seed: string;
  fortTerrain: FortTerrainSetting;
  fortRelief: FortReliefSetting;
  population: number;
  elevationRelief?: number;
  route?: "plain" | "river" | "coast";
}): VectorCityDocument {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(options.population),
    historicalPeriod: "highMedieval",
    fortTerrain: options.fortTerrain,
    fortRelief: options.fortRelief,
    elevationRelief: options.elevationRelief ?? 1,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" }
  };
  const waterPatch =
    options.route === "river"
      ? { rivers: ["meander"] }
      : options.route === "coast"
        ? { coast: "bay", rivers: [] }
        : { rivers: [] };
  settings.config = withPortTargets({
    ...settings.config,
    ...(waterPatch as Partial<GenerationSettings["config"]>),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed: options.seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed: options.seed,
      targetPopulation: options.population,
      mode: "medieval-facilities",
      frameScale: 1
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("fort site & terrain redesign (docs/plan/ce-meshless-fort-site-and-terrain-redesign.md)", () => {
  it("reproduces the 7o2luz spur-fort case and measures all five redesign metrics", () => {
    const doc = generateStandaloneFort({
      seed: "7o2luz",
      fortTerrain: "spur-fort",
      fortRelief: "upland",
      population: 5000
    });
    const metrics = evaluateFortSiteRedesignMetrics(doc);
    const rock = strongholdRock(doc);
    const castle = doc.environment?.features[CASTLE_FEATURE_ID];
    const relief = doc.environment?.relief;
    if (process.env.CE_REDESIGN_LOG) {
      console.log("R0/R1 7o2luz metrics:", JSON.stringify(metrics));
    }
    expect(castle).toBeDefined();
    expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
    expect(rock).toBeDefined();
    expect(rock?.access ?? []).toEqual([]);
    expect(rock?.accessBearing).toBeTypeOf("number");
    // R1: confirmed approach gets a road-grade earthwork, leaving zero orphan access cuts.
    expect(
      relief?.earthworks.some(w => w.kind === "road-grade" && w.id === `${CASTLE_FEATURE_ID}:approach-grade`)
    ).toBe(true);
    expect(metrics.orphanAccessLegs).toBe(0);
    // R1: castle stays anchored on the stronghold rock brow (`castleOffRock === 0`).
    const tiers = castleTiersFromEarthworks(relief?.earthworks ?? []);
    const summitPoly = tiers.length > 1 ? { outer: tiers[0].outline, holes: [] } : castle!.boundary;
    const onRock = regionBoolean([summitPoly], [{ outer: rock!.brow, holes: [] }], "intersection");
    const onRockShare = onRock.reduce((sum, p) => sum + Math.abs(regionArea(p)), 0) / Math.abs(regionArea(summitPoly));
    expect(onRockShare).toBeGreaterThanOrEqual(0.9);
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);
    // R2: castle sits near the map centre (`<= 80 m`) when unobstructed by water.
    expect(metrics.castleCenterOffsetMeters).toBeLessThanOrEqual(80);
    expect(metrics.steepNonApproachRoads).toBeGreaterThanOrEqual(0);
    expect(metrics.steepCampBuildings).toBeGreaterThanOrEqual(0);
    expect(typeof metrics.hasCircularTownDraft).toBe("boolean");
  });

  it("measures redesign metrics across representative fort archetypes", () => {
    const cases = [
      { seed: "h6-standalone-spur-fort-0", fortTerrain: "spur-fort" as const, fortRelief: "upland" as const },
      { seed: "h6-standalone-summit-crag-0", fortTerrain: "summit-crag" as const, fortRelief: "mountain" as const },
      { seed: "h6-standalone-crag-and-tail-0", fortTerrain: "crag-and-tail" as const, fortRelief: "upland" as const }
    ];
    for (const c of cases) {
      const doc = generateStandaloneFort({ ...c, population: 250 });
      const metrics = evaluateFortSiteRedesignMetrics(doc);
      const rock = strongholdRock(doc);
      if (process.env.CE_REDESIGN_LOG) {
        console.log(`R0/R1 ${c.seed} metrics:`, JSON.stringify(metrics));
      }
      expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
      expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
      expect(rock?.access ?? []).toEqual([]);
      expect(metrics.orphanAccessLegs).toBe(0);
      expect(metrics.castleCenterOffsetMeters).toBeLessThanOrEqual(80);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);
    }
  });

  it("avoids water cleanly on river-bend and coastal-headland forts while keeping wall-water violations at zero (R2)", () => {
    for (const c of [
      {
        seed: "r2-river-bend-0",
        fortTerrain: "river-bend" as const,
        fortRelief: "upland" as const,
        route: "river" as const
      },
      {
        seed: "r2-coastal-headland-0",
        fortTerrain: "coastal-headland" as const,
        fortRelief: "upland" as const,
        route: "coast" as const
      }
    ]) {
      const doc = generateStandaloneFort({ ...c, population: 250 });
      const metrics = evaluateFortSiteRedesignMetrics(doc);
      expect(doc.environment?.features[CASTLE_FEATURE_ID]).toBeDefined();
      expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
      expect(metrics.orphanAccessLegs).toBe(0);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);
    }
  });
});
