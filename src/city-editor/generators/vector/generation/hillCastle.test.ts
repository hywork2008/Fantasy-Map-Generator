import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { HistoricalPeriod } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefClass, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { vectorCastleAssembly } from "./castleKitAssembly";
import { vectorFortFacilityLayout } from "./castlePlan";
import { castleTiersFromEarthworks } from "./castleTiers";
import { restyleVectorCastle } from "./castleWorks";
import { isHillDitchId } from "./hillCastlePlan";
import { vectorUrbanFingerprint } from "./urbanState";

function japaneseFort(
  seed: string,
  historicalPeriod: HistoricalPeriod,
  more: { fortTerrain: FortTerrainSetting; fortRelief: FortReliefClass; castle?: GenerationSettings["castle"] }
) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(250),
    historicalPeriod,
    plotFabric: "jp-castle-town",
    ...more
  };
  settings.config = {
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  };
  const input = {
      seed,
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      lotOccupancy: 1,
      frameScale: 1
    },
    request = vectorCityRequest(
      input,
      {
        ...defaultVectorCityChoices(input),
        seed,
        targetPopulation: 250,
        mode: "medieval-facilities" as const,
        frameScale: 1
      },
      () => {
        throw new Error("editor input expected");
      }
    );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

const MOUNTAIN = { fortTerrain: "ridge-crest", fortRelief: "mountain" } as const;

describe("a Japanese hill castle (docs/plan/ce-meshless-japanese-hill-castles.md)", () => {
  it.each(["lateMedieval", "maritimeEra"] as const)(
    "%s: strings level wards along a ridge",
    period => {
      const doc = japaneseFort("m6", period, MOUNTAIN),
        works = doc.environment!.relief!.earthworks,
        tiers = castleTiersFromEarthworks(works),
        ground = vectorTerrain(doc).heightAt,
        assembly = vectorCastleAssembly(doc)!,
        stone = period === "maritimeEra";
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.generation!.settings.castle!.footing).toBe("ridge");
      expect(tiers.length).toBeGreaterThanOrEqual(3);
      expect(works.some(w => isHillDitchId(w.id))).toBe(true);
      // The main ward looks down on the others along the crest.
      for (const tier of tiers.slice(1)) expect(tier.levelMeters).toBeLessThanOrEqual(tiers[0].levelMeters);
      // Every building stands on a ward's floor, which is the ground there.
      const facilities = vectorFortFacilityLayout(doc)!.facilities;
      expect(facilities.length).toBeGreaterThan(5);
      for (const f of facilities) {
        const ward = tiers.find(t => pointInPolygon(f.center, t.outline))!;
        expect(f.footprint.every(p => pointInPolygon(p, ward.outline))).toBe(true);
        expect(assembly.baseMeters + f.elevationMeters).toBeCloseTo(ward.levelMeters, 1);
        expect(ground(f.center)).toBeCloseTo(ward.levelMeters, 1);
      }
      // A gate for the way up, and one for the way between each ward and the next.
      expect(assembly.hill!.gates.filter(g => g.outer)).toHaveLength(1);
      expect(assembly.hill!.paths).toHaveLength(tiers.length - 1);
      // Timber on earth before 1600; after it a keep, and floors faced with dry stone.
      expect(assembly.input.walls.every(w => !!w.bank === !stone)).toBe(true);
      expect(facilities.some(f => f.fortFacilityId === "fort.keep-tower.small")).toBe(stone);
      // The plan shows the wards' fences in place of the line round them all.
      const surfaces = vectorRenderData(doc).surfaces;
      expect(surfaces.some(s => s.id === `${CASTLE_FEATURE_ID}:curtain`)).toBe(false);
      expect(surfaces.filter(s => s.pieceRole === "hill-ward")).toHaveLength(tiers.length);
    },
    60_000
  );

  it("keeps to a castle of the plain on low land, and to the style chosen", () => {
    const low = japaneseFort("m6", "lateMedieval", { fortTerrain: "lowland-moated", fortRelief: "hill" }),
      european = japaneseFort("m6", "lateMedieval", {
        ...MOUNTAIN,
        castle: { position: "auto", relationship: "auto", form: "auto", size: "auto", style: "concentric" }
      });
    for (const doc of [low, european]) expect(doc.generation!.settings.castle!.footing).toBe("ground");
  }, 60_000);

  it("stands on its wards when its style is changed and changed back", () => {
    const doc = japaneseFort("m6", "lateMedieval", MOUNTAIN),
      restyled = restyleVectorCastle(doc, "concentric")!,
      back = restyleVectorCastle(restyled, "japanese-shiro")!;
    // The page adopts the restyled city's fingerprint; nothing else is amiss.
    for (const next of [restyled, back]) {
      next.urban!.adoptedFingerprint = vectorUrbanFingerprint(next);
      expect(validateVectorDocument(next)).toEqual([]);
    }
    expect(vectorCastleAssembly(back)!.hill!.wards).toHaveLength(vectorCastleAssembly(doc)!.hill!.wards.length);
  }, 60_000);
});
