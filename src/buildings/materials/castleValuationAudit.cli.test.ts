import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CastleKitInput } from "@/buildings/fortresses/castleKit";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import { restyleVectorCastle } from "@/city-editor/generators/vector/generation/castleWorks";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { FORT_FACILITY_CATALOG } from "@/city-editor/generators/vector/generation/fortFacilities";
import type { GenerationSettings } from "@/city-editor/types/generationSettings";
import type { HistoricalPeriod } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  BRICK_MASONRY_PER_M3,
  DEFAULT_FMG_BUILDING_PRICES,
  DEFAULT_LABOR_DAILY_WAGE_SP,
  evaluateCastleKit,
  evaluateDocumentCastle,
  evaluateModelMaterialSpec,
  evaluatePhysicalBill,
  MASONRY_PER_M3,
  type ModelMaterialSpec,
  REFERENCE_CASTLE_SOURCING
} from "./index";

const RUN_AUDIT = Boolean(process.env.CE_CASTLE_VALUATION_AUDIT);

describe.skipIf(!RUN_AUDIT)("castle valuation V2-2 calibration audit", () => {
  it("measures reference castles, single facilities, and generated forts", () => {
    const lines: string[] = [];
    lines.push("=== 0. Active FMG default prices ===");
    lines.push(JSON.stringify({ ...DEFAULT_FMG_BUILDING_PRICES, laborDailyWageSp: DEFAULT_LABOR_DAILY_WAGE_SP }));

    lines.push("\n=== 1. Reference Castles ===");
    const refDir = path.resolve(process.cwd(), "src/city-editor/data/references/castles");
    const refFiles = fs
      .readdirSync(refDir)
      .filter(f => f.endsWith(".json") && !f.endsWith(".parts.json") && f !== "index.json")
      .sort();

    for (const file of refFiles) {
      const id = file.replace(/\.json$/, "");
      const doc = JSON.parse(fs.readFileSync(path.join(refDir, file), "utf8")) as VectorCityDocument;
      const res = evaluateDocumentCastle(doc, REFERENCE_CASTLE_SOURCING[id] ?? {});
      const laborShare = res.totalValueSp > 0 ? (res.laborValueSp / res.totalValueSp) * 100 : 0;
      lines.push(
        `${id.padEnd(18)} masonry=${Math.round(res.volumes.masonryM3).toString().padStart(6)}m3  ` +
          `labor=${Math.round(res.laborPersonDays).toString().padStart(7)}d (${laborShare.toFixed(0)}%)  ` +
          `mat=${Math.round(res.materialsValueSp).toString().padStart(6)}SP  ` +
          `haul=${Math.round(res.siteHaulageValueSp).toString().padStart(5)}SP  ` +
          `over=${Math.round(res.siteOverheadValueSp).toString().padStart(5)}SP  ` +
          `lab=${Math.round(res.laborValueSp).toString().padStart(6)}SP  ` +
          `total=${Math.round(res.totalValueSp).toString().padStart(6)}SP`
      );
    }

    lines.push("\n=== 2. Single Facilities (FORT_FACILITY_CATALOG) & Bakery Example ===");
    for (const entry of Object.values(FORT_FACILITY_CATALOG)) {
      const hw = entry.widthMeters / 2;
      const hd = entry.depthMeters / 2;
      const kit: CastleKitInput = {
        id: entry.id,
        inside: [0, 0],
        walls: [],
        towers: [],
        bastions: [],
        buildings: [
          {
            kind:
              entry.legacyKind === "main_keep"
                ? "keep"
                : entry.legacyKind === "great_hall"
                  ? "hall"
                  : entry.legacyKind === "chapel"
                    ? "chapel"
                    : entry.legacyKind === "barracks"
                      ? "barracks"
                      : "service",
            fortFacilityId: entry.id,
            outline: [
              [-hw, -hd],
              [hw, -hd],
              [hw, hd],
              [-hw, hd]
            ],
            heightMeters: entry.heightMeters,
            roof: entry.roof === "chapel" ? "gable" : entry.roof,
            skirtMeters: entry.foundationSkirtMeters
          }
        ],
        gates: [],
        outworks: []
      };
      const r = evaluateCastleKit(kit);
      lines.push(
        `${entry.id.padEnd(28)} m3=${Math.round(r.volumes.masonryM3).toString().padStart(4)} ` +
          `tim=${Math.round(r.volumes.timberM3).toString().padStart(3)} ` +
          `mat=${r.materialsValueSp.toFixed(0).padStart(5)}SP ` +
          `lab=${r.laborValueSp.toFixed(0).padStart(5)}SP ` +
          `total=${r.totalValueSp.toFixed(0).padStart(5)}SP`
      );
    }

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
      structureMeta: { storeys: 2, atticFloor: false, footprintM2: 48 }
    };
    const bakeryUrban = evaluateModelMaterialSpec(bakery, { profile: "urban-market" });
    const bakerySite = evaluateModelMaterialSpec(bakery, { profile: "castle-site-sourced" });
    lines.push(
      `Bakery (urban-market): structMat=${bakeryUrban.structure.materialsValueSp.toFixed(1)}SP, ` +
        `structLab=${bakeryUrban.structure.laborValueSp.toFixed(1)}SP, ` +
        `structTotal=${bakeryUrban.structure.totalValueSp.toFixed(1)}SP, ` +
        `furn=${bakeryUrban.furnishings.totalValueSp.toFixed(1)}SP`
    );
    lines.push(`Bakery (castle-site-sourced): structTotal=${bakerySite.structure.totalValueSp.toFixed(1)}SP`);

    lines.push("\n=== 3. Generated Forts (Population x HistoricalPeriod) ===");
    const frame = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
    const periods: HistoricalPeriod[] = ["earlyMedieval", "highMedieval", "lateMedieval"];
    const pops = [50, 150, 300, 600, 1000];

    for (const period of periods) {
      for (const pop of pops) {
        const totals: number[] = [];
        const masonries: number[] = [];
        const timbers: number[] = [];
        const earths: number[] = [];
        const labors: number[] = [];
        for (const seed of ["cal-1", "cal-2"]) {
          const settings: GenerationSettings = {
            ...defaultGenerationSettings(),
            settlementGroup: "fort",
            population: defaultPopulationSettings(pop),
            historicalPeriod: period
          };
          settings.config = withPortTargets({ ...settings.config, rivers: [] });
          const editorInput = { seed, settings, frame, lotOccupancy: 1 };
          const req = vectorCityRequest(
            editorInput,
            { ...defaultVectorCityChoices(editorInput), seed, targetPopulation: pop, mode: "medieval-facilities" },
            () => {
              throw new Error("editor input expected");
            }
          );
          const doc = dispatchVectorGeneration(req.source, req.task).document;
          const asm = vectorCastleAssembly(doc);
          if (!asm) continue;
          const ev = evaluateCastleKit(asm.input);
          totals.push(ev.totalValueSp);
          masonries.push(ev.volumes.masonryM3);
          timbers.push(ev.volumes.timberM3);
          earths.push(ev.volumes.earthworkM3);
          labors.push(ev.laborPersonDays);
        }
        const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
        lines.push(
          `${period.padEnd(14)} pop=${pop.toString().padStart(4)}  ` +
            `masonry=${Math.round(avg(masonries)).toString().padStart(6)}m3  ` +
            `timber=${Math.round(avg(timbers)).toString().padStart(4)}m3  ` +
            `earth=${Math.round(avg(earths)).toString().padStart(5)}m3  ` +
            `labor=${Math.round(avg(labors)).toString().padStart(7)}d  ` +
            `total=${Math.round(avg(totals)).toString().padStart(6)}SP`
        );
      }
    }

    lines.push("\n=== 4. Style Comparison (pop=300, highMedieval base restyled) ===");
    {
      const settings: GenerationSettings = {
        ...defaultGenerationSettings(),
        settlementGroup: "fort",
        population: defaultPopulationSettings(300),
        historicalPeriod: "highMedieval"
      };
      settings.config = withPortTargets({ ...settings.config, rivers: [] });
      const editorInput = { seed: "cal-1", settings, frame, lotOccupancy: 1 };
      const req = vectorCityRequest(
        editorInput,
        { ...defaultVectorCityChoices(editorInput), seed: "cal-1", targetPopulation: 300, mode: "medieval-facilities" },
        () => {
          throw new Error("editor input expected");
        }
      );
      const baseDoc = dispatchVectorGeneration(req.source, req.task).document;
      for (const style of ["motte-bailey", "norman-keep", "concentric", "bastion-citadel"]) {
        const styled = restyleVectorCastle(baseDoc, style) ?? baseDoc;
        const asm = vectorCastleAssembly(styled);
        if (!asm) continue;
        const ev = evaluateCastleKit(asm.input);
        lines.push(
          `${style.padEnd(18)} masonry=${Math.round(ev.volumes.masonryM3).toString().padStart(6)}m3  ` +
            `timber=${Math.round(ev.volumes.timberM3).toString().padStart(4)}m3  ` +
            `earth=${Math.round(ev.volumes.earthworkM3).toString().padStart(5)}m3  ` +
            `labor=${Math.round(ev.laborPersonDays).toString().padStart(7)}d  ` +
            `total=${Math.round(ev.totalValueSp).toString().padStart(6)}SP`
        );
      }
    }

    lines.push("\n=== 5. A m3 of masonry and brickwork by sourcing ===");
    for (const [name, bill] of [
      ["stone", MASONRY_PER_M3],
      ["brick", BRICK_MASONRY_PER_M3]
    ] as const) {
      for (const share of [1, 0.9, 0]) {
        const r = evaluatePhysicalBill(bill, { siteSourcedShare: { stone: share, lime: share, wood: share } });
        lines.push(
          `${name} share=${share}: building=${(r.constructionPersonDays * r.laborDailyWageSp).toFixed(3)} ` +
            `winning=${(r.siteProcurementPersonDays * r.laborDailyWageSp).toFixed(3)} ` +
            `haul=${r.siteHaulageValueSp.toFixed(3)} overhead=${r.siteOverheadValueSp.toFixed(3)} bought=${r.materialsValueSp.toFixed(3)} total=${r.totalValueSp.toFixed(3)}`
        );
      }
    }

    fs.writeSync(1, `${lines.join("\n")}\n`);
    expect(refFiles.length).toBeGreaterThan(0);
  }, 120_000);
});
