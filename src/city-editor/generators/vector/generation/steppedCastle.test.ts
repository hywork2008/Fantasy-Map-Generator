import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { checkFortApproach, fortApproachGeometry } from "@/city-editor/generators/vector/validation/fortApproach";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { CASTLE_FEATURE_ID, vectorCastleAssembly, vectorFortFacilityLayout } from "./castle";
import { castleTierLevelAt } from "./castleTierPlan";
import { castleTiersFromEarthworks } from "./castleTiers";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

/** A standalone fort on a mountain stronghold, as Generate city builds it. */
function mountainFort(seed: string) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(250),
    historicalPeriod: "highMedieval",
    fortTerrain: "summit-crag",
    fortRelief: "mountain",
    elevationRelief: 1
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 },
    request = vectorCityRequest(
      editorInput,
      { ...defaultVectorCityChoices(editorInput), seed, targetPopulation: 250, mode: "medieval-facilities" },
      () => {
        throw new Error("editor input expected");
      }
    );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("stepped castle on a mountain stronghold (docs/plan/ce-meshless-fort-stepped-castle.md P3)", () => {
  it("builds the castle on tiers down its way up, each part on its own tier", () => {
    const doc = mountainFort("h6-standalone-summit-crag-0");
    expect(validateVectorDocument(doc)).toEqual([]);
    const tiers = castleTiersFromEarthworks(doc.environment!.relief!.earthworks);
    expect(tiers.length).toBeGreaterThanOrEqual(2);
    expect(tiers[0].role).toBe("summit");
    expect(tiers.every((t, i) => i === 0 || t.levelMeters < tiers[i - 1].levelMeters)).toBe(true);

    // The gate opens from the lowest tier; its approach keeps every rule, and no wall stands in water.
    const assembly = vectorCastleAssembly(doc)!;
    expect(assembly.baseMeters).toBeCloseTo(Math.min(...tiers.map(t => t.levelMeters)), 6);
    const geometry = fortApproachGeometry(doc);
    if (geometry) expect(checkFortApproach(geometry)).toEqual([]);
    expect(detectWallWaterViolations(doc, 2.0)).toEqual([]);

    // The curtain steps from tier to tier; flights of steps climb between them.
    const bases = new Set(assembly.input.walls.map(w => Math.round((w.baseMeters ?? 0) * 10)));
    expect(bases.size).toBeGreaterThan(1);
    const stairs = (assembly.input.bridges ?? []).filter(b => b.kind === "stair");
    expect(stairs.length).toBeGreaterThanOrEqual(tiers.length - 1);
    for (const s of stairs) expect(s.toMeters).toBeGreaterThan(s.fromMeters);

    // Every building stands on the tier under it, at that tier's level, and the garrison is housed.
    const layout = vectorFortFacilityLayout(doc)!;
    expect(layout.unplacedOnTiers ?? []).toEqual([]);
    expect(layout.overflowPopulation).toBe(0);
    for (const b of assembly.input.buildings) {
      const centre = polygonCentroid(b.outline.map(([x, y]): Point => [x, -y]));
      expect(tiers.some(t => pointInPolygon(centre, t.outline))).toBe(true);
      expect(b.baseMeters ?? 0).toBeCloseTo(castleTierLevelAt(tiers, centre) - assembly.baseMeters, 6);
    }
    expect(doc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
  }, 240000);
});
