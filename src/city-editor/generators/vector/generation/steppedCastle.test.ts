import { describe, expect, it } from "vitest";
import gothengsfeld from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import hrafjorni from "@/city-editor/data/fixtures/hrafjorni-shore-corner-20261130.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { checkFortApproach, fortApproachGeometry } from "@/city-editor/generators/vector/validation/fortApproach";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { CASTLE_FEATURE_ID, vectorCastleAssembly, vectorFortFacilityLayout } from "./castle";
import { castleTierLevelAt, castleTierParent, isMultiBranchCastleTiers } from "./castleTierPlan";
import { castleTiersFromEarthworks } from "./castleTiers";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { vectorHandoffSettings } from "./handoffSettings";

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
    expect(
      tiers.every(t => {
        if (t.n === 0) return true;
        const parent = castleTierParent(tiers, t);
        return parent !== undefined && t.levelMeters < parent.levelMeters;
      })
    ).toBe(true);
    expect(isMultiBranchCastleTiers(tiers)).toBe(true);

    // The gate opens from the main spine's lowest gate tier; its approach keeps every rule, and no wall stands in water.
    const assembly = vectorCastleAssembly(doc)!;
    const gateTiers = tiers.filter(t => t.role === "gate-ward");
    const gateLevel = Math.min(...(gateTiers.length ? gateTiers : tiers).map(t => t.levelMeters));
    expect(assembly.baseMeters).toBeCloseTo(gateLevel, 6);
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
    for (const b of assembly.input.buildings) {
      const centre = polygonCentroid(b.outline.map(([x, y]): Point => [x, -y]));
      expect(tiers.some(t => pointInPolygon(centre, t.outline))).toBe(true);
      expect(b.baseMeters ?? 0).toBeCloseTo(castleTierLevelAt(tiers, centre) - assembly.baseMeters, 6);
    }
    expect(doc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
  }, 240000);

  it("keeps stronghold castles on their rock across steep standalone and FMG sites (P4a §8)", () => {
    const onRockShare = (doc: ReturnType<typeof mountainFort>) => {
      const rock = strongholdRock(doc)!,
        castle = doc.environment!.features[CASTLE_FEATURE_ID]!,
        tiers = castleTiersFromEarthworks(doc.environment!.relief!.earthworks),
        held = tiers.length > 1 ? { outer: tiers[0].outline, holes: [] } : castle.boundary,
        onRock = regionBoolean([held], [{ outer: rock.brow, holes: [] }], "intersection");
      return onRock.reduce((s, p) => s + Math.abs(regionArea(p)), 0) / Math.abs(regionArea(held));
    };

    // Standalone cuesta-crest at relief x3
    const cuestaSettings: GenerationSettings = {
      ...defaultGenerationSettings(),
      settlementGroup: "fort",
      population: defaultPopulationSettings(250),
      historicalPeriod: "highMedieval",
      fortTerrain: "cuesta-crest",
      fortRelief: "auto",
      elevationRelief: 3
    };
    cuestaSettings.config = withPortTargets({
      ...cuestaSettings.config,
      rivers: [],
      features: { ...cuestaSettings.config.features, citadel: true, walls: false, plaza: false }
    });
    const cuestaIn = {
      seed: "h6-standalone-cuesta-crest-1",
      settings: cuestaSettings,
      frame: FRAME,
      lotOccupancy: 1,
      frameScale: 1
    };
    const cuestaReq = vectorCityRequest(
      cuestaIn,
      {
        ...defaultVectorCityChoices(cuestaIn),
        seed: cuestaIn.seed,
        targetPopulation: 250,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const cuestaDoc = dispatchVectorGeneration(cuestaReq.source, { ...cuestaReq.task, landUse: false }).document;
    expect(onRockShare(cuestaDoc)).toBeGreaterThanOrEqual(0.9);

    // FMG flat & relief fort sites (upland and mountain)
    for (const [source, seed, fortRelief, pop] of [
      [gothengsfeld, "h6-fmg-flat-auto-0", "upland", 600],
      [gothengsfeld, "h6-fmg-flat-auto-1", "mountain", 600],
      [hrafjorni, "h6-fmg-relief-auto-1", "mountain", 500]
    ] as const) {
      const descriptor = structuredClone(source.descriptor) as unknown as BurgSiteDescriptor;
      Object.assign(descriptor.burg, {
        group: "fort",
        population: pop,
        walls: false,
        citadel: true,
        plaza: false,
        temple: false,
        port: false
      });
      descriptor.burg.dwellings = Math.ceil(pop / 4.5);
      descriptor.historicalPeriod = "highMedieval";
      const settings: GenerationSettings = {
        ...defaultGenerationSettings(),
        ...vectorHandoffSettings(descriptor),
        population: defaultPopulationSettings(pop),
        historicalPeriod: "highMedieval",
        fortTerrain: "auto",
        fortRelief,
        elevationRelief: 1,
        descriptor
      };
      const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 };
      const req = vectorCityRequest(
        editorInput,
        {
          ...defaultVectorCityChoices(editorInput),
          seed,
          targetPopulation: pop,
          mode: "medieval-facilities"
        },
        () => {
          throw new Error("editor input expected");
        }
      );
      const doc = dispatchVectorGeneration(req.source, { ...req.task, landUse: false }).document;
      expect(onRockShare(doc), `${seed} (${fortRelief})`).toBeGreaterThanOrEqual(0.9);
    }
  }, 240000);
});
