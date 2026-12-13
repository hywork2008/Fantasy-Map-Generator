/**
 * Steep-stronghold H0 baseline (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §12, §15): generates a fort for
 * every `FortTerrainArchetype` x seeds and measures the castle's rise over its foot hub, its cliffs, the steep area
 * around it, the approach by grade class, the relief JSON, the 3D ground floats and the existing checks. Runs only when
 * `CE_FORT_RELIEF_H0_OUT` is set; `CE_FORT_RELIEF_H0_SEEDS` sets the seeds per archetype (default 3).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { FORT_TERRAIN_ARCHETYPES, type FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";
import { evaluateFortTerrainMetrics, evaluateStrongholdReliefMetrics } from "./fortTerrainMetrics";

const OUT = process.env.CE_FORT_RELIEF_H0_OUT;
const SEEDS = Number(process.env.CE_FORT_RELIEF_H0_SEEDS ?? 3);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
const POPULATIONS = [80, 350, 800];

/** The water each archetype is generated with: a river for the river bend, a bay for the headland, else none. */
function siteFor(archetype: FortTerrainArchetype, settings: GenerationSettings): void {
  settings.config = withPortTargets({
    ...settings.config,
    coast: archetype === "coastal-headland" ? "bay" : "none",
    rivers: archetype === "river-bend" ? ["meander"] : [],
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
}

const r2 = (v: number) => Number(v.toFixed(2));
const r3 = (v: number) => Number(v.toFixed(3));
const mean = (vs: number[]) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);
const median = (vs: number[]) => {
  if (!vs.length) return 0;
  const s = [...vs].sort((a, b) => a - b),
    m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

interface H0Case {
  archetype: FortTerrainArchetype;
  seed: string;
  population: number;
  ms: number;
  error?: string;
  resolvedTerrain?: string;
  resolvedApproachMode?: string;
  validationErrors: number;
  approachViolations: number;
  wallWaterViolations: number;
  reliefJsonChars?: number;
  terrainRenderFloats?: number;
  totalReliefMeters?: number;
  prominenceMeters?: number;
  defensibleArcShare?: number;
  castleRiseMeters?: number;
  castleHubDistanceMeters?: number;
  maxCliffMeters?: number;
  maxCliffWithEarthworksMeters?: number;
  maxSteepDropMeters?: number;
  cliffArcShare?: number;
  steepShare45?: number;
  steepShare60?: number;
  accessRouteLengthMeters?: number;
  cartMeters?: number;
  muleMeters?: number;
  stairMeters?: number;
}

it.skipIf(!OUT)(
  "measures the steep-stronghold H0 baseline for every fort terrain archetype",
  () => {
    const cases: H0Case[] = [];
    const started = performance.now();
    for (const archetype of FORT_TERRAIN_ARCHETYPES)
      for (let i = 0; i < SEEDS; i++) {
        const seed = `fh0-${archetype}-${i}`;
        const population = POPULATIONS[i % POPULATIONS.length];
        const settings: GenerationSettings = {
          ...defaultGenerationSettings(),
          settlementGroup: "fort",
          fortTerrain: archetype,
          population: defaultPopulationSettings(population)
        };
        siteFor(archetype, settings);
        const t0 = performance.now();
        try {
          const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1 };
          const request = vectorCityRequest(
            editorInput,
            {
              ...defaultVectorCityChoices(editorInput),
              seed,
              targetPopulation: population,
              mode: "medieval-facilities"
            },
            () => {
              throw new Error("editor input expected");
            }
          );
          const doc = dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
          const ms = Math.round(performance.now() - t0);
          const render = vectorRenderData(doc, "housing");
          const drawn = render.surfaces
            .filter(
              s =>
                s.kind === "bridge" ||
                (s.id.startsWith(CASTLE_FEATURE_ID) && s.kind !== "road" && s.pieceRole !== "ground")
            )
            .flatMap(s => s.polygons);
          const geometry = fortApproachGeometry(doc, drawn);
          const field = evaluateFortTerrainMetrics(doc);
          const steep = evaluateStrongholdReliefMetrics(doc);
          cases.push({
            archetype,
            seed,
            population,
            ms,
            resolvedTerrain: geometry?.terrain,
            resolvedApproachMode: geometry?.mode,
            validationErrors: validateVectorDocument(doc).length,
            approachViolations: geometry ? checkFortApproach(geometry).length : 0,
            wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
            reliefJsonChars: field.reliefJsonChars,
            terrainRenderFloats: (render.terrain?.points.length ?? 0) * 3,
            totalReliefMeters: r2(field.totalReliefMeters),
            prominenceMeters: r2(field.prominenceMeters),
            defensibleArcShare: r3(field.defensibleArcShare),
            castleRiseMeters: r2(steep.castleRiseMeters),
            castleHubDistanceMeters: r2(steep.castleHubDistanceMeters),
            maxCliffMeters: r2(steep.maxCliffMeters),
            maxCliffWithEarthworksMeters: r2(steep.maxCliffWithEarthworksMeters),
            maxSteepDropMeters: r2(steep.maxSteepDropMeters),
            cliffArcShare: r3(steep.cliffArcShare),
            steepShare45: r3(steep.steepShare45),
            steepShare60: r3(steep.steepShare60),
            accessRouteLengthMeters: r2(steep.accessRouteLengthMeters),
            cartMeters: r2(steep.cartMeters),
            muleMeters: r2(steep.muleMeters),
            stairMeters: r2(steep.stairMeters)
          });
        } catch (err) {
          cases.push({
            archetype,
            seed,
            population,
            ms: Math.round(performance.now() - t0),
            error: err instanceof Error ? err.message : String(err),
            validationErrors: 0,
            approachViolations: 0,
            wallWaterViolations: 0
          });
        }
      }

    const summary = FORT_TERRAIN_ARCHETYPES.map(archetype => {
      const group = cases.filter(c => c.archetype === archetype),
        ok = group.filter(c => !c.error),
        pick = (fn: (c: H0Case) => number | undefined) => ok.map(c => fn(c) ?? 0);
      return {
        archetype,
        runs: group.length,
        errors: group.length - ok.length,
        meanCastleRiseMeters: r2(mean(pick(c => c.castleRiseMeters))),
        maxCastleRiseMeters: r2(Math.max(0, ...pick(c => c.castleRiseMeters))),
        meanMaxCliffMeters: r2(mean(pick(c => c.maxCliffMeters))),
        meanMaxCliffWithEarthworksMeters: r2(mean(pick(c => c.maxCliffWithEarthworksMeters))),
        meanMaxSteepDropMeters: r2(mean(pick(c => c.maxSteepDropMeters))),
        meanCliffArcShare: r3(mean(pick(c => c.cliffArcShare))),
        meanSteepShare45: r3(mean(pick(c => c.steepShare45))),
        meanSteepShare60: r3(mean(pick(c => c.steepShare60))),
        meanDefensibleArcShare: r3(mean(pick(c => c.defensibleArcShare))),
        meanCastleHubDistanceMeters: r2(mean(pick(c => c.castleHubDistanceMeters))),
        meanAccessRouteLengthMeters: r2(mean(pick(c => c.accessRouteLengthMeters))),
        medianMs: Math.round(median(group.map(c => c.ms))),
        maxReliefJsonChars: Math.max(0, ...pick(c => c.reliefJsonChars)),
        maxTerrainRenderFloats: Math.max(0, ...pick(c => c.terrainRenderFloats)),
        validationErrors: group.reduce((s, c) => s + c.validationErrors, 0),
        approachViolations: group.reduce((s, c) => s + c.approachViolations, 0),
        wallWaterViolations: group.reduce((s, c) => s + c.wallWaterViolations, 0)
      };
    });

    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify(
        {
          seedsPerArchetype: SEEDS,
          totalRuns: cases.length,
          ms: Math.round(performance.now() - started),
          summary,
          cases
        },
        null,
        2
      )}\n`
    );
  },
  1_200_000
);
