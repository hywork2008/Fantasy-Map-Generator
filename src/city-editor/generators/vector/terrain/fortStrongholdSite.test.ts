import { describe, expect, it } from "vitest";
import fixture from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import reliefFixture from "@/city-editor/data/fixtures/hrafjorni-shore-corner-20261130.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castle";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRelief } from "@/city-editor/types/vector/relief";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import {
  evaluateFortStrongholdSite,
  FORT_STRONGHOLD_WATER_CLEARANCE_METERS,
  hasFortStrongholdRelief,
  shiftFortRelief
} from "./fortStrongholdSite";
import { FORT_COARSE_GRID_SIZE, FORT_FINE_GRID_SIZE } from "./fortTerrain";

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

function runStandaloneFort(
  seed: string,
  population: number,
  extra: Partial<GenerationSettings> = {},
  configPatch: Partial<GenerationSettings["config"]> = {},
  frameScale?: number
) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(population),
    historicalPeriod: "highMedieval",
    ...extra
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    ...configPatch,
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = {
    seed,
    settings,
    frame: FRAME,
    lotOccupancy: 1,
    ...(frameScale !== undefined ? { frameScale } : {})
  };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed,
      targetPopulation: population,
      mode: "medieval-facilities",
      ...(frameScale !== undefined ? { frameScale } : {})
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

describe("fortStrongholdSite unit evaluation (Phase T3)", () => {
  it("selects the prominent spur/summit with defensible flanks and flat top", () => {
    const heightAt = ([x, y]: Point) => {
      const spur = 28 * Math.exp(-((x - 140) ** 2 / (95 * 95) + (y + 30) ** 2 / (70 * 70)));
      const flatPeak = 10 * Math.exp(-((x - 140) ** 2 + (y + 30) ** 2) / (160 * 160));
      const saddle = 12 * Math.exp(-((x - 60) ** 2 / (55 * 55) + (y + 20) ** 2 / (35 * 35)));
      return 4 + spur + flatPeak + saddle;
    };
    const res = evaluateFortStrongholdSite({
      heightAt,
      center: [0, 0],
      townExtentMeters: 1200,
      fortRadiusMeters: 34
    });
    expect(res.best).toBeDefined();
    expect(Math.hypot(res.best!.point[0] - 140, res.best!.point[1] + 30)).toBeLessThan(70);
    expect(res.best!.prominenceMeters).toBeGreaterThan(8);
    expect(res.best!.internalRangeMeters).toBeLessThanOrEqual(9);
  });

  it("enforces >= 6 m non-river water clearance and river bank separation", () => {
    const sea: VectorPolygon = {
      outer: [
        [20, -400],
        [400, -400],
        [400, 400],
        [20, 400]
      ],
      holes: []
    };
    const river: Point[] = [
      [-400, 45],
      [400, 45]
    ];
    const heightAt = ([x, y]: Point) => 5 + 22 * Math.exp(-((x + 90) ** 2 + (y + 90) ** 2) / (110 * 110));
    const res = evaluateFortStrongholdSite({
      heightAt,
      center: [0, -80],
      townExtentMeters: 1200,
      fortRadiusMeters: 32,
      seaPolygons: [sea],
      riverLines: [river],
      mustKeepSameBank: true
    });
    expect(res.best).toBeDefined();
    expect(res.best!.point[0]).toBeLessThan(20 - 32 - FORT_STRONGHOLD_WATER_CLEARANCE_METERS + 1e-3);
    expect(res.best!.point[1]).toBeLessThan(45 - 32);
  });

  it("prefers level low ground for lowland-moated archetype", () => {
    const heightAt = ([x, y]: Point) => 3 + 26 * Math.exp(-((x - 160) ** 2 + y ** 2) / (90 * 90));
    const res = evaluateFortStrongholdSite({
      heightAt,
      center: [0, 0],
      townExtentMeters: 1200,
      fortRadiusMeters: 32,
      archetype: "lowland-moated"
    });
    expect(res.best).toBeDefined();
    expect(res.best!.point[0]).toBeLessThan(120);
    expect(res.best!.prominenceMeters).toBeLessThan(10);
  });

  it("shifts lattice origins and preset centers cleanly without mutating the input relief", () => {
    const relief: VectorRelief = {
      version: 1,
      source: "settings",
      seed: 1,
      parts: [
        {
          kind: "lattice",
          origin: [-500, -500],
          spacingMeters: 20,
          columns: 10,
          rows: 10,
          elevationsMeters: Array(100).fill(5)
        },
        {
          kind: "preset",
          preset: "slope",
          center: [0, 0],
          azimuthRadians: 0,
          halfMeters: 400,
          amplitudeMeters: 10
        },
        { kind: "noise", amplitudeMeters: 1.5, wavelengthMeters: 48, octaves: 2, seed: 2 }
      ],
      earthworks: []
    };
    const shifted = shiftFortRelief(relief, [-80, 45]);
    expect(shifted.parts[0].kind === "lattice" && shifted.parts[0].origin).toEqual([-580, -455]);
    expect(shifted.parts[1].kind === "preset" && shifted.parts[1].center).toEqual([-80, 45]);
    expect(relief.parts[0].kind === "lattice" && relief.parts[0].origin).toEqual([-500, -500]);
  });
});

describe("fort stronghold terrain Phase T3 end-to-end pipeline", () => {
  it("generates default standalone inland fort on broad 2-tier stronghold terrain with summit detour and crag crown", () => {
    const doc = runStandaloneFort("t3-inland-spur", 250, { fortTerrain: "spur-fort" });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    expect(hasFortStrongholdRelief(doc)).toBe(true);

    const parts = doc.environment?.relief?.parts ?? [];
    expect(parts.some(p => p.kind === "lattice" && p.columns === FORT_COARSE_GRID_SIZE)).toBe(true);
    expect(parts.some(p => p.kind === "lattice" && p.columns === FORT_FINE_GRID_SIZE)).toBe(true);
    const crown = parts.find(p => p.kind === "castle-landform");
    expect(crown?.kind).toBe("castle-landform");
    if (crown?.kind === "castle-landform") {
      expect(["cliff-crag", "steep-hill"]).toContain(crown.variant);
    }

    const castle = doc.environment!.features[CASTLE_FEATURE_ID];
    expect(castle).toBeDefined();
    const ground = vectorTerrain(doc).heightAt;
    const centroid = polygonCentroid(castle.boundary.outer);
    expect(ground(centroid)).toBeGreaterThan(ground(doc.site!.center) + 2);

    // Arterial imported roads detour off the summit castle precinct; castle approach road reaches the fort.
    expect(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).toBeDefined();
    const roadSurfaces = Object.values(doc.paths)
      .filter(p => p.role === "road" && p.origin === "imported")
      .map(pathSurface);
    if (roadSurfaces.length) {
      const innerCut = regionBoolean([castle.boundary], roadSurfaces, "intersection");
      expect(innerCut).toEqual([]);
    }
  });

  it("keeps river and coastal stronghold forts valid without shifting over water or violating CS wall-water checks", () => {
    const riverDoc = runStandaloneFort("t3-river", 250, { fortTerrain: "river-bend" }, { rivers: ["meander"] });
    expect(validateVectorDocument(riverDoc)).toEqual([]);
    expect(hasFortStrongholdRelief(riverDoc)).toBe(true);
    expect(riverDoc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
    expect(detectWallWaterViolations(riverDoc, 2.0)).toEqual([]);

    const coastDoc = runStandaloneFort(
      "t3-coast",
      250,
      { fortTerrain: "coastal-headland" },
      { coast: "bay", rivers: [] }
    );
    expect(validateVectorDocument(coastDoc)).toEqual([]);
    expect(hasFortStrongholdRelief(coastDoc)).toBe(true);
    expect(coastDoc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
    expect(
      regionsOverlap(
        [coastDoc.environment!.features[CASTLE_FEATURE_ID].boundary],
        (coastDoc.site?.water ?? []).flatMap(w => w.polygons),
        1e-5
      )
    ).toBe(false);
    expect(detectWallWaterViolations(coastDoc, 2.0)).toEqual([]);
  });

  it("overlays zero-mean 65x65 residual onto FMG 17x17 relief without breaking FMG fort validation", () => {
    // Non-flat FMG cell (`hrafjorni` 3..42 m) keeps its base 17x17 lattice and appends the 65x65 fine residual.
    const nonFlat = structuredClone(reliefFixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(nonFlat.burg, {
      group: "fort",
      population: 500,
      walls: false,
      citadel: true,
      plaza: false,
      temple: false,
      port: false
    });
    nonFlat.burg.dwellings = Math.ceil(500 / 4.5);
    const nonFlatSettings: GenerationSettings = {
      ...defaultGenerationSettings(),
      ...vectorHandoffSettings(nonFlat),
      population: defaultPopulationSettings(500),
      descriptor: nonFlat
    };
    const nonFlatInput = { seed: "t3-fmg-fort-relief", settings: nonFlatSettings, frame: FRAME, lotOccupancy: 1 };
    const nonFlatReq = vectorCityRequest(
      nonFlatInput,
      {
        ...defaultVectorCityChoices(nonFlatInput),
        seed: "t3-fmg-fort-relief",
        targetPopulation: 500,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const nonFlatDoc = dispatchVectorGeneration(nonFlatReq.source, { ...nonFlatReq.task, landUse: false }).document;
    expect(validateVectorDocument(nonFlatDoc)).toEqual([]);
    expect(nonFlatDoc.environment?.relief?.source).toBe("fmg");
    const nonFlatLattices = (nonFlatDoc.environment?.relief?.parts ?? []).filter(p => p.kind === "lattice");
    expect(nonFlatLattices.some(l => l.kind === "lattice" && l.columns === 17 && l.rows === 17)).toBe(true);
    expect(nonFlatLattices.some(l => l.kind === "lattice" && l.columns === FORT_FINE_GRID_SIZE)).toBe(true);
    expect(nonFlatDoc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();

    // Flat FMG cell (`gothengsfeld` uniform 7 m) receives full 33x33 + 65x65 stronghold relief with `source: "fmg"`.
    const flat = structuredClone(fixture.descriptor) as unknown as BurgSiteDescriptor;
    Object.assign(flat.burg, {
      group: "fort",
      population: 500,
      walls: false,
      citadel: true,
      plaza: false,
      temple: false,
      port: false
    });
    flat.burg.dwellings = Math.ceil(500 / 4.5);
    const flatSettings: GenerationSettings = {
      ...defaultGenerationSettings(),
      ...vectorHandoffSettings(flat),
      population: defaultPopulationSettings(500),
      descriptor: flat
    };
    const flatInput = { seed: "t3-fmg-fort-flat", settings: flatSettings, frame: FRAME, lotOccupancy: 1 };
    const flatReq = vectorCityRequest(
      flatInput,
      {
        ...defaultVectorCityChoices(flatInput),
        seed: "t3-fmg-fort-flat",
        targetPopulation: 500,
        mode: "medieval-facilities"
      },
      () => {
        throw new Error("editor input expected");
      }
    );
    const flatDoc = dispatchVectorGeneration(flatReq.source, { ...flatReq.task, landUse: false }).document;
    expect(validateVectorDocument(flatDoc)).toEqual([]);
    expect(flatDoc.environment?.relief?.source).toBe("fmg");
    const flatLattices = (flatDoc.environment?.relief?.parts ?? []).filter(p => p.kind === "lattice");
    expect(flatLattices.some(l => l.kind === "lattice" && l.columns === FORT_COARSE_GRID_SIZE)).toBe(true);
    expect(flatLattices.some(l => l.kind === "lattice" && l.columns === FORT_FINE_GRID_SIZE)).toBe(true);
    expect(flatDoc.environment!.features[CASTLE_FEATURE_ID]).toBeDefined();
  });

  it("honors explicit castle.siteTerrain cliff-crag on stronghold relief and omits crown for lowland-moated or natural", () => {
    const cragDoc = runStandaloneFort("t3-explicit-crag", 250, {
      fortTerrain: "summit-crag",
      castle: { siteTerrain: "cliff-crag" }
    });
    expect(validateVectorDocument(cragDoc)).toEqual([]);
    const cragPart = cragDoc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
    expect(cragPart?.kind).toBe("castle-landform");
    if (cragPart?.kind === "castle-landform") {
      expect(cragPart.variant).toBe("cliff-crag");
      expect(cragPart.riseMeters).toBeGreaterThanOrEqual(10);
    }

    const naturalDoc = runStandaloneFort("t3-explicit-natural", 250, {
      fortTerrain: "summit-crag",
      castle: { siteTerrain: "natural" }
    });
    expect(validateVectorDocument(naturalDoc)).toEqual([]);
    expect(naturalDoc.environment?.relief?.parts.some(p => p.kind === "castle-landform")).toBe(false);

    const lowlandDoc = runStandaloneFort("t3-lowland", 250, { fortTerrain: "lowland-moated" });
    expect(validateVectorDocument(lowlandDoc)).toEqual([]);
    expect(lowlandDoc.environment?.relief?.parts.some(p => p.kind === "castle-landform")).toBe(false);
  });

  it("keeps terrain lattices and stronghold castle placement invariant under frameScale changes", () => {
    const d1 = runStandaloneFort("t3-scale", 220, { fortTerrain: "summit-crag" }, {}, 1);
    const d2 = runStandaloneFort("t3-scale", 220, { fortTerrain: "summit-crag" }, {}, 2);
    expect(validateVectorDocument(d1)).toEqual([]);
    expect(validateVectorDocument(d2)).toEqual([]);

    expect(d2.environment!.relief!.parts).toEqual(d1.environment!.relief!.parts);
    const c1 = polygonCentroid(d1.environment!.features[CASTLE_FEATURE_ID].boundary.outer);
    const c2 = polygonCentroid(d2.environment!.features[CASTLE_FEATURE_ID].boundary.outer);
    expect(Math.hypot(c1[0] - c2[0], c1[1] - c2[1])).toBeLessThan(0.1);
  });

  it("disables broad stronghold terrain cleanly when fortTerrain is off", () => {
    const doc = runStandaloneFort("t3-off", 220, { fortTerrain: "off" });
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(hasFortStrongholdRelief(doc)).toBe(false);
    const lattices = (doc.environment?.relief?.parts ?? []).filter(p => p.kind === "lattice");
    expect(lattices).toHaveLength(0);
  });
});
