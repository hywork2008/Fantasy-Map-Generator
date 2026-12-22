import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CastleKitInput } from "@/buildings/fortresses/castleKit";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  DEFAULT_LABOR_DAILY_WAGE_SP,
  estimateCastleKitPhysicalBill,
  estimateDocumentCastlePhysicalBill,
  evaluateCastleKit,
  evaluateDocumentCastle,
  evaluateModelMaterialSpec,
  evaluatePhysicalBill,
  LEAD_ROOF_KG_PER_M2,
  MASONRY_PER_M3,
  type ModelMaterialSpec,
  physicalToFmgUnits,
  SITE_STONE_HAULAGE_SP_PER_TONNE,
  segmentCircleOverlapLength,
  segmentSquareOverlapLength,
  validateModelMaterialSpec
} from "./index";

function loadReferenceCastle(id: string): VectorCityDocument {
  const filePath = path.resolve(process.cwd(), `src/city-editor/data/references/castles/${id}.json`);
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as VectorCityDocument;
}

describe("buildings/materials Layer 1 & Layer 2 valuation", () => {
  it("keeps physical quantities separate from site-sourcing and allows instant wage recalculation", () => {
    const physical = { ...MASONRY_PER_M3 };
    const fmg = physicalToFmgUnits(physical);
    expect(fmg.stone).toBeCloseTo(2.2, 6);
    expect(fmg.lime).toBeCloseTo(1.5, 6);
    expect(fmg.wood).toBeCloseTo(0.035, 6);
    expect(fmg.ironIngot).toBeCloseTo(0.002, 6);

    const base = evaluatePhysicalBill(physical, { profile: "castle-site-sourced" });
    expect(base.laborDailyWageSp).toBe(DEFAULT_LABOR_DAILY_WAGE_SP);
    expect(base.totalFmgUnits.stone).toBeCloseTo(2.2, 6);
    expect(base.purchasedFmgUnits.stone).toBeCloseTo(0.22, 6); // 90% site-sourced
    // Quarrying, lime and felling count only as far as the site wins its own; all of it won there takes Harlech's 26 days.
    const allOnSite = evaluatePhysicalBill(physical, { siteSourcedShare: { stone: 1, lime: 1, wood: 1 } });
    expect(allOnSite.laborPersonDays).toBeCloseTo(26, 6);
    const bought = evaluatePhysicalBill(physical, { profile: "urban-market" });
    expect(bought.siteProcurementPersonDays).toBe(0);
    expect(bought.siteHaulageValueSp).toBe(0);
    expect(bought.siteOverheadValueSp).toBe(0);
    // Materials past the other 35% leave nothing to add.
    expect(evaluatePhysicalBill({ leadKg: 10_000, laborPersonDays: 10 }).siteOverheadValueSp).toBe(0);
    expect(bought.laborPersonDays).toBeCloseTo(physical.laborPersonDays ?? 0, 6);
    expect(base.siteHaulageValueSp).toBeCloseTo(1.98 * SITE_STONE_HAULAGE_SP_PER_TONNE, 6);
    expect(base.totalValueSp).toBeCloseTo(
      base.materialsValueSp + base.siteHaulageValueSp + base.laborValueSp + base.siteOverheadValueSp,
      9
    );

    // Freight is paid on what is bought only, and a good no site can win is bought whatever its share.
    const carried = evaluatePhysicalBill(physical, { freightSpPerUnit: { stone: 0.1 } });
    expect(carried.materialsValueSp - base.materialsValueSp).toBeCloseTo(0.22 * 0.1, 6);
    expect(evaluatePhysicalBill({ leadKg: 1_000 }, { siteSourcedShare: { leadIngot: 1 } }).purchasedFmgUnits).toEqual({
      leadIngot: 1
    });
    // A m3 of brickwork is 1.44 t of brick (Decision 13A).
    expect((physicalToFmgUnits({ brickM3: 1 }).brick ?? 0) * 465).toBeCloseTo(1_440, 6);

    // Re-evaluating with a different laborDailyWageSp updates only laborValueSp & totalValueSp
    const doubleWage = evaluatePhysicalBill(physical, {
      profile: "castle-site-sourced",
      laborDailyWageSp: DEFAULT_LABOR_DAILY_WAGE_SP * 2
    });
    expect(doubleWage.materialsValueSp).toBeCloseTo(base.materialsValueSp, 6);
    expect(doubleWage.laborValueSp).toBeCloseTo(base.laborValueSp * 2, 6);
    // The overhead fills the castle's cost up to labor at 65% of it (Decision 23A); a town house has none.
    expect(doubleWage.laborValueSp / doubleWage.totalValueSp).toBeCloseTo(0.65, 6);
    expect(base.laborValueSp / base.totalValueSp).toBeCloseTo(0.65, 6);
  });

  it("evaluates MV ModelMaterialSpec with strict structure/furnishings separation and validates specs", () => {
    const bakery: ModelMaterialSpec = {
      structure: {
        stoneKg: 26_400,
        brickM3: 3.0,
        limeKg: 1_450,
        woodM3: 9.7,
        timberM3: 23.5,
        roofTileM2: 60,
        nailsKg: 70,
        ironKg: 85,
        laborPersonDays: 504
      },
      furnishings: {
        timberM3: 2.2,
        ironKg: 35,
        toolsKg: 25
      },
      structureMeta: {
        storeys: 2,
        atticFloor: false,
        footprintM2: 48,
        wallMaterial: "stone-plinth-and-timber-frame",
        roofKind: "gable-tile"
      }
    };

    expect(validateModelMaterialSpec(bakery, 48)).toEqual([]);
    expect(validateModelMaterialSpec(bakery, 100).length).toBeGreaterThan(0);
    expect(
      validateModelMaterialSpec({
        ...bakery,
        structure: { ...bakery.structure, stoneKg: -5 }
      }).length
    ).toBeGreaterThan(0);

    const res = evaluateModelMaterialSpec(bakery);
    expect(res.source).toBe("declared");
    expect(res.structure.totalValueSp).toBeGreaterThan(0);
    expect(res.furnishings.totalValueSp).toBeGreaterThan(0);
    expect(res.furnishings.totalFmgUnits.tools).toBeCloseTo(25 / 500, 6);
    expect(res.combinedValueSp).toBeCloseTo(res.structure.totalValueSp + res.furnishings.totalValueSp, 6);
  });
});

describe("castleKit geometry & overlap rules", () => {
  it("subtracts exact wall-tower chord overlap (2r mid-wall, r at wall end)", () => {
    expect(segmentCircleOverlapLength([0, 0], [40, 0], [20, 0], 5)).toBeCloseTo(10, 6);
    expect(segmentCircleOverlapLength([0, 0], [40, 0], [0, 0], 5)).toBeCloseTo(5, 6);
    expect(segmentSquareOverlapLength([0, 0], [40, 0], [20, 0], 4)).toBeCloseTo(8, 6);
    expect(segmentSquareOverlapLength([0, 0], [40, 0], [40, 0], 4)).toBeCloseTo(4, 6);

    const baseWallOnly: CastleKitInput = {
      id: "wall-only",
      inside: [20, 10],
      walls: [
        {
          line: [
            [0, 0],
            [40, 0]
          ],
          closed: false,
          thicknessMeters: 3,
          heightMeters: 10,
          material: "stone"
        }
      ],
      towers: [],
      bastions: [],
      buildings: [],
      gates: [],
      outworks: []
    };
    const withMidTower: CastleKitInput = {
      ...baseWallOnly,
      id: "wall-with-tower",
      towers: [{ kind: "drum", at: [20, 0], radiusMeters: 5, heightMeters: 14 }]
    };

    const wallOnlyEst = estimateCastleKitPhysicalBill(baseWallOnly);
    const withTowerEst = estimateCastleKitPhysicalBill(withMidTower);
    const wallPartOnly = wallOnlyEst.parts.find(p => p.category === "wall")!;
    const wallPartWithTower = withTowerEst.parts.find(p => p.category === "wall")!;

    // Wall volume without tower = 40 * 3 * 10 = 1200 m3; mid-wall tower removes 10 * 3 * 10 = 300 m3.
    expect(wallPartOnly.volumes.masonryM3).toBeCloseTo(1200, 6);
    expect(wallPartWithTower.volumes.masonryM3).toBeCloseTo(900, 6);

    // Brick lacing courses (Decision 12A): the share of stone masonry goes to brick masonry; brick walls ignore it.
    const laced = estimateCastleKitPhysicalBill(baseWallOnly, { brickVolumeShare: 0.04 });
    const lacedWall = laced.parts.find(p => p.category === "wall")!;
    expect(lacedWall.volumes.masonryM3).toBeCloseTo(1152, 6);
    expect(lacedWall.volumes.brickM3).toBeCloseTo(48, 6);
    expect(lacedWall.physical.stoneKg).toBeCloseTo(1152 * 2_200, 6);
    const brickWall = estimateCastleKitPhysicalBill(baseWallOnly, { masonryKind: "brick", brickVolumeShare: 0.04 });
    expect(brickWall.parts.find(p => p.category === "wall")!.volumes.brickM3).toBeCloseTo(1200, 6);

    // Drum tower includes 35 kg/m2 cast lead roof over 60% of tower footprint area.
    const towerPart = withTowerEst.parts.find(p => p.category === "tower")!;
    expect(towerPart.physical.leadKg).toBeCloseTo(Math.PI * 25 * 0.6 * LEAD_ROOF_KG_PER_M2, 6);
  });

  it("uses castleKit OUTWORK constants and treats widthMeters as passage opening width", () => {
    const kit: CastleKitInput = {
      id: "outwork-test",
      inside: [0, 0],
      walls: [],
      towers: [],
      bastions: [],
      buildings: [],
      gates: [],
      outworks: [
        {
          kind: "barbican",
          outline: [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10]
          ], // perimeter 40 m
          passages: [
            [5, 0],
            [5, 10]
          ], // 2 passages × 4 m = 8 m -> effective length 32 m
          widthMeters: 4
        },
        {
          kind: "ravelin",
          outline: [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10]
          ], // perimeter 40 m
          passages: [[5, 0]], // 1 passage × 4 m = 4 m -> effective length 36 m
          widthMeters: 4
        }
      ]
    };

    const est = estimateCastleKitPhysicalBill(kit);
    const barbican = est.parts[0];
    const ravelin = est.parts[1];
    // Barbican: 32 * 1.4 * 6.0 = 268.8 m3 stone masonry
    expect(barbican.volumes.masonryM3).toBeCloseTo(32 * 1.4 * 6.0, 6);
    // Ravelin: 36 * 3.0 * 3.5 = 378 m3 gross (35% stone, 65% earthwork)
    expect(ravelin.volumes.masonryM3).toBeCloseTo(36 * 3.0 * 3.5 * 0.35, 6);
    expect(ravelin.volumes.earthworkM3).toBeCloseTo(36 * 3.0 * 3.5 * 0.65, 6);
  });

  it("prefers declared ModelMaterialSpec over geometric fallback when resolveDeclaredSpec matches", () => {
    const declaredSpec: ModelMaterialSpec = {
      structure: { stoneKg: 50_000, timberM3: 10, laborPersonDays: 400 },
      furnishings: { timberM3: 5 },
      structureMeta: { storeys: 2, footprintM2: 100 }
    };
    const kit: CastleKitInput = {
      id: "declared-facility",
      inside: [0, 0],
      walls: [],
      towers: [],
      bastions: [],
      buildings: [
        {
          kind: "barracks",
          fortFacilityId: "fort.barracks.small",
          outline: [
            [0, 0],
            [14, 0],
            [14, 7],
            [0, 7]
          ],
          heightMeters: 7.5,
          roof: "gable"
        }
      ],
      gates: [],
      outworks: []
    };

    const evaluated = evaluateCastleKit(kit, {
      resolveDeclaredSpec: id => (id === "fort.barracks.small" ? declaredSpec : undefined)
    });
    expect(evaluated.physical.stoneKg).toBe(50_000);
    expect(evaluated.physical.timberM3).toBe(10); // furnishings excluded from structure valuation
    expect(evaluated.constructionPersonDays).toBe(400);
  });
});

describe("reference castles document estimation", () => {
  it("measures a placement without a site by its display footprint", () => {
    const doc = loadReferenceCastle("harlech");
    const tower = Object.values(doc.placements).find(
      p => p.display?.provenance === "massing" && !p.id.startsWith("reference:house:") && p.site.outer.length >= 3
    )!;
    const estimate = (placement: typeof tower) =>
      estimateDocumentCastlePhysicalBill({ ...doc, placements: { [placement.id]: placement } }).parts.find(
        part => part.id === tower.id
      );
    const bySite = estimate(tower);
    expect(bySite).toBeDefined();
    const byFootprint = estimate({
      ...tower,
      site: { outer: [], holes: [] },
      display: { ...tower.display!, footprint: [{ outer: tower.site.outer, holes: [] }] }
    });
    expect(byFootprint).toEqual(bySite);
  });

  it("estimates Harlech, Conwy, and Gaillard reference documents with non-house filtering and finite results", () => {
    const harlech = evaluateDocumentCastle(loadReferenceCastle("harlech"));
    const conwy = evaluateDocumentCastle(loadReferenceCastle("conwy"));
    const gaillard = evaluateDocumentCastle(loadReferenceCastle("gaillard"));

    // Reference houses must be excluded from castle parts
    expect(harlech.parts.some(p => p.id?.startsWith("reference:house:"))).toBe(false);
    expect(conwy.parts.some(p => p.id?.startsWith("reference:house:"))).toBe(false);

    // Physical masonry volumes match expected benchmark orders of magnitude
    expect(harlech.volumes.masonryM3).toBeGreaterThan(15_000);
    expect(harlech.volumes.masonryM3).toBeLessThan(21_000);
    expect(conwy.volumes.masonryM3).toBeGreaterThan(35_000);
    expect(conwy.volumes.masonryM3).toBeLessThan(45_000);
    expect(gaillard.volumes.masonryM3).toBeGreaterThan(16_000);
    expect(gaillard.volumes.masonryM3).toBeLessThan(23_000);

    // Physical estimate matches valuation physical totals
    const harlechPhys = estimateDocumentCastlePhysicalBill(loadReferenceCastle("harlech"));
    expect(harlech.physical.stoneKg).toBeCloseTo(harlechPhys.physical.stoneKg ?? 0, 6);
    expect(Number.isFinite(harlech.totalValueSp) && harlech.totalValueSp > 0).toBe(true);
    // The parts share the whole site's overhead and add up to the castle.
    expect(harlech.siteOverheadValueSp).toBeGreaterThan(0);
    expect(harlech.parts.reduce((sum, part) => sum + part.valuation.totalValueSp, 0)).toBeCloseTo(
      harlech.totalValueSp,
      3
    );
    expect(Number.isFinite(conwy.totalValueSp) && conwy.totalValueSp > 0).toBe(true);
    expect(Number.isFinite(gaillard.totalValueSp) && gaillard.totalValueSp > 0).toBe(true);
  });
});
