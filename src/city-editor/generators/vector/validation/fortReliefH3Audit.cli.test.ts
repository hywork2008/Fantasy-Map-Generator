/**
 * Steep-stronghold H3 audit (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §15): generates whole forts on the
 * standalone, river, coast and FMG routes and measures where the castle stands against the blueprint's rock (the
 * distance between their centroids, the share of the castle's precinct on the rock's top), the rock's rise over the hub, document
 * validity, walls in water and the `frameScale` 1/2 invariance of the relief and the castle. Runs only when
 * `CE_FORT_RELIEF_H3_OUT` is set; `CE_FORT_RELIEF_H3_SEEDS` sets the seeds per case (default 3).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import gothengsfeld from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import hrafjorni from "@/city-editor/data/fixtures/hrafjorni-shore-corner-20261130.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castle";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";

const OUT = process.env.CE_FORT_RELIEF_H3_OUT;
const SEEDS = Number(process.env.CE_FORT_RELIEF_H3_SEEDS ?? 3);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

type Route = "standalone" | "river" | "coast" | "fmg-flat" | "fmg-relief";

interface H3Spec {
  route: Route;
  fortTerrain: FortTerrainSetting;
  population: number;
}

const SPECS: H3Spec[] = [
  { route: "standalone", fortTerrain: "auto", population: 250 },
  { route: "standalone", fortTerrain: "spur-fort", population: 250 },
  { route: "standalone", fortTerrain: "summit-crag", population: 250 },
  { route: "standalone", fortTerrain: "ridge-crest", population: 250 },
  { route: "standalone", fortTerrain: "mountain-pass", population: 250 },
  { route: "standalone", fortTerrain: "escarpment-edge", population: 250 },
  { route: "standalone", fortTerrain: "crag-and-tail", population: 250 },
  { route: "standalone", fortTerrain: "cuesta-crest", population: 250 },
  { route: "standalone", fortTerrain: "mesa", population: 250 },
  { route: "standalone", fortTerrain: "pinnacle", population: 250 },
  { route: "standalone", fortTerrain: "spur-fort", population: 800 },
  { route: "river", fortTerrain: "river-bend", population: 250 },
  { route: "coast", fortTerrain: "coastal-headland", population: 250 },
  { route: "fmg-flat", fortTerrain: "auto", population: 600 },
  { route: "fmg-relief", fortTerrain: "auto", population: 500 }
];

function standaloneSettings(spec: H3Spec): GenerationSettings {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(spec.population),
    historicalPeriod: "highMedieval",
    fortTerrain: spec.fortTerrain
  };
  const patch =
    spec.route === "river"
      ? { rivers: ["meander"] }
      : spec.route === "coast"
        ? { coast: "bay", rivers: [] }
        : { rivers: [] };
  settings.config = withPortTargets({
    ...settings.config,
    ...(patch as Partial<GenerationSettings["config"]>),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  return settings;
}

function fmgSettings(spec: H3Spec): GenerationSettings {
  const source = spec.route === "fmg-flat" ? gothengsfeld : hrafjorni;
  const descriptor = structuredClone(source.descriptor) as unknown as BurgSiteDescriptor;
  Object.assign(descriptor.burg, {
    group: "fort",
    population: spec.population,
    walls: false,
    citadel: true,
    plaza: false,
    temple: false,
    port: false
  });
  descriptor.burg.dwellings = Math.ceil(spec.population / 4.5);
  descriptor.historicalPeriod = "highMedieval";
  return {
    ...defaultGenerationSettings(),
    ...vectorHandoffSettings(descriptor),
    population: defaultPopulationSettings(spec.population),
    historicalPeriod: "highMedieval",
    fortTerrain: spec.fortTerrain,
    descriptor
  };
}

function generateH3(spec: H3Spec, seed: string, frameScale: number): { doc: VectorCityDocument; ms: number } {
  const settings = spec.route.startsWith("fmg") ? fmgSettings(spec) : standaloneSettings(spec);
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed,
      targetPopulation: spec.population,
      mode: "medieval-facilities",
      frameScale
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  const t0 = performance.now();
  const doc = dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
  return { doc, ms: performance.now() - t0 };
}

const r1 = (v: number) => Number(v.toFixed(1));
const r3 = (v: number) => Number(v.toFixed(3));

interface H3Case {
  route: Route;
  fortTerrain: FortTerrainSetting;
  population: number;
  seed: string;
  ms: number;
  rock: boolean;
  reliefClass?: string;
  castle: boolean;
  castleRockDistanceMeters?: number;
  castleOnRockShare?: number;
  riseMeters?: number;
  validationErrors: number;
  wallWaterViolations: number;
  scale2ReliefEqual: boolean;
  scale2CastleShiftMeters?: number;
}

function measureCase(spec: H3Spec, seed: string): H3Case {
  const { doc, ms } = generateH3(spec, seed, 1);
  const { doc: doc2 } = generateH3(spec, seed, 2);
  const rock = strongholdRock(doc);
  const castle = doc.environment?.features[CASTLE_FEATURE_ID];
  const castle2 = doc2.environment?.features[CASTLE_FEATURE_ID];
  const row: H3Case = {
    route: spec.route,
    fortTerrain: spec.fortTerrain,
    population: spec.population,
    seed,
    ms: Math.round(ms),
    rock: !!rock,
    castle: !!castle,
    validationErrors: validateVectorDocument(doc).length,
    wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
    scale2ReliefEqual:
      JSON.stringify(doc.environment?.relief?.parts) === JSON.stringify(doc2.environment?.relief?.parts)
  };
  if (castle && castle2) {
    const c1 = polygonCentroid(castle.boundary.outer),
      c2 = polygonCentroid(castle2.boundary.outer);
    row.scale2CastleShiftMeters = r3(Math.hypot(c1[0] - c2[0], c1[1] - c2[1]));
  }
  if (rock) {
    const height = vectorTerrain(doc).heightAt;
    row.riseMeters = r1(rock.summitMeters - height(doc.site!.center));
    if (castle) {
      const rc = polygonCentroid(rock.brow),
        cc = polygonCentroid(castle.boundary.outer);
      row.castleRockDistanceMeters = r1(Math.hypot(rc[0] - cc[0], rc[1] - cc[1]));
      const area = Math.abs(regionArea(castle.boundary)),
        onRock = regionBoolean([castle.boundary], [{ outer: rock.brow, holes: [] }], "intersection");
      row.castleOnRockShare = r3(onRock.reduce((sum, p) => sum + Math.abs(regionArea(p)), 0) / area);
    }
  }
  return row;
}

it.skipIf(!OUT)(
  "audits where the castle stands against the stronghold blueprint on every route (steep-stronghold H3)",
  () => {
    const cases: H3Case[] = [];
    const failures: { route: Route; fortTerrain: FortTerrainSetting; seed: string; error: string }[] = [];
    for (const spec of SPECS) {
      for (let i = 0; i < SEEDS; i++) {
        const seed = `h3-${spec.route}-${spec.fortTerrain}-${spec.population}-${i}`;
        try {
          cases.push(measureCase(spec, seed));
        } catch (error) {
          failures.push({ route: spec.route, fortTerrain: spec.fortTerrain, seed, error: String(error) });
        }
      }
    }
    const groups = new Map<string, H3Case[]>();
    for (const c of cases) {
      const key = `${c.route}/${c.fortTerrain}/${c.population}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const summary = [...groups].map(([key, rows]) => {
      const onRock = rows.filter(r => r.rock);
      const mean = (vs: number[]) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);
      return {
        key,
        cases: rows.length,
        rock: onRock.length,
        castleOnRock: onRock.filter(r => (r.castleOnRockShare ?? 0) >= 0.9).length,
        maxCastleRockDistanceMeters: r1(Math.max(0, ...onRock.map(r => r.castleRockDistanceMeters ?? 0))),
        minCastleOnRockShare: r3(Math.min(1, ...onRock.map(r => r.castleOnRockShare ?? 0))),
        meanRiseMeters: r1(mean(onRock.map(r => r.riseMeters ?? 0))),
        meanMs: Math.round(mean(rows.map(r => r.ms))),
        invalid: rows.filter(r => r.validationErrors > 0).length,
        wallWater: rows.filter(r => r.wallWaterViolations > 0).length,
        scale2Mismatch: rows.filter(r => !r.scale2ReliefEqual || (r.scale2CastleShiftMeters ?? 0) >= 0.1).length
      };
    });
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ seeds: SEEDS, summary, failures, cases }, null, 2)}\n`);
  },
  3_600_000
);
