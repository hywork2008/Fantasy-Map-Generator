/**
 * Phase T0 baseline terrain audit (docs/plan/ce-meshless-fort-stronghold-terrain.md §9): measures terrain relief,
 * stronghold defensibility, aspect entropy, valley density, approach violations, wall-water violations, and generation
 * timings across baseline fort configurations. Runs only when `CE_FORT_TERRAIN_OUT` is set; `CE_FORT_TERRAIN_SEEDS`
 * controls seeds per profile (default 3).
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
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";
import { evaluateFortTerrainMetrics } from "./fortTerrainMetrics";

const OUT = process.env.CE_FORT_TERRAIN_OUT;
const SEEDS = Number(process.env.CE_FORT_TERRAIN_SEEDS ?? 3);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
const POPULATIONS = [80, 350, 800];

interface BaselineProfile {
  id: string;
  apply: (settings: GenerationSettings) => void;
}

const PROFILES: BaselineProfile[] = [
  {
    id: "default-flat-inland",
    apply: s => {
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "default-flat-river",
    apply: s => {
      s.config = withPortTargets({
        ...s.config,
        rivers: ["meander"],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "default-flat-coast",
    apply: s => {
      s.config = withPortTargets({
        ...s.config,
        coast: "bay",
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "preset-slope",
    apply: s => {
      s.elevationPreset = "slope";
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "preset-dome",
    apply: s => {
      s.elevationPreset = "dome";
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "preset-valley",
    apply: s => {
      s.elevationPreset = "valley";
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "preset-basin",
    apply: s => {
      s.elevationPreset = "basin";
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "explicit-steep-hill",
    apply: s => {
      s.castle = { position: "auto", size: "auto", siteTerrain: "steep-hill", approachMode: "auto" };
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "explicit-cliff-crag",
    apply: s => {
      s.castle = { position: "auto", size: "auto", siteTerrain: "cliff-crag", approachMode: "auto" };
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "template-spur",
    apply: s => {
      s.terrainField = { template: "spur" };
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  },
  {
    id: "template-crag",
    apply: s => {
      s.terrainField = { template: "crag" };
      s.config = withPortTargets({
        ...s.config,
        rivers: [],
        features: { ...s.config.features, citadel: true, walls: false, plaza: false }
      });
    }
  }
];

const r3 = (v: number) => Number(v.toFixed(3));

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mean(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
}

interface CaseRecord {
  profile: string;
  seed: string;
  population: number;
  ms: number;
  error?: string;
  resolvedTerrain?: string;
  resolvedApproachMode?: string;
  validationErrors: number;
  approachViolations: number;
  wallWaterViolations: number;
  wallWaterMaxDepthMeters: number;
  hasRelief?: boolean;
  partKinds?: string[];
  reliefJsonChars?: number;
  totalReliefMeters?: number;
  summitReliefMeters?: number;
  prominenceMeters?: number;
  defensibleArcShare?: number;
  steepArcShare?: number;
  aspectEntropy?: number;
  valleyDensity?: number;
  ridgeCellShare?: number;
  localPeakCount?: number;
  approachMaxGrade?: number;
  withinCartGrade?: boolean;
}

it.skipIf(!OUT)(
  "measures Phase T0 baseline fort terrain metrics across configurations",
  () => {
    const cases: CaseRecord[] = [];
    const started = performance.now();

    for (const profile of PROFILES) {
      for (let i = 0; i < SEEDS; i++) {
        const seed = `ft0-${profile.id}-${i}`;
        const population = POPULATIONS[i % POPULATIONS.length];
        const settings: GenerationSettings = {
          ...defaultGenerationSettings(),
          settlementGroup: "fort",
          population: defaultPopulationSettings(population)
        };
        profile.apply(settings);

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

          const validationErrors = validateVectorDocument(doc).length;
          const drawn = vectorRenderData(doc, "housing")
            .surfaces.filter(
              s =>
                s.kind === "bridge" ||
                (s.id.startsWith(CASTLE_FEATURE_ID) && s.kind !== "road" && s.pieceRole !== "ground")
            )
            .flatMap(s => s.polygons);
          const geometry = fortApproachGeometry(doc, drawn);
          const approachViolations = geometry ? checkFortApproach(geometry) : [];
          const waterViolations = detectWallWaterViolations(doc, 2.0);
          const waterMaxDepth = waterViolations.reduce((m, w) => Math.max(m, w.maxDepthMeters), 0);
          const metrics = evaluateFortTerrainMetrics(doc);

          cases.push({
            profile: profile.id,
            seed,
            population,
            ms,
            resolvedTerrain: geometry?.terrain,
            resolvedApproachMode: geometry?.mode,
            validationErrors,
            approachViolations: approachViolations.length,
            wallWaterViolations: waterViolations.length,
            wallWaterMaxDepthMeters: r3(waterMaxDepth),
            hasRelief: metrics.hasRelief,
            partKinds: metrics.partKinds,
            reliefJsonChars: metrics.reliefJsonChars,
            totalReliefMeters: r3(metrics.totalReliefMeters),
            summitReliefMeters: r3(metrics.summitReliefMeters),
            prominenceMeters: r3(metrics.prominenceMeters),
            defensibleArcShare: r3(metrics.defensibleArcShare),
            steepArcShare: r3(metrics.steepArcShare),
            aspectEntropy: r3(metrics.aspectEntropy),
            valleyDensity: r3(metrics.valleyDensity),
            ridgeCellShare: r3(metrics.ridgeCellShare),
            localPeakCount: metrics.localPeakCount,
            approachMaxGrade: r3(metrics.approachMaxGrade),
            withinCartGrade: metrics.withinCartGrade
          });
        } catch (err) {
          cases.push({
            profile: profile.id,
            seed,
            population,
            ms: Math.round(performance.now() - t0),
            error: err instanceof Error ? err.message : String(err),
            validationErrors: 0,
            approachViolations: 0,
            wallWaterViolations: 0,
            wallWaterMaxDepthMeters: 0
          });
        }
      }
    }

    const summaryByProfile = PROFILES.map(p => {
      const group = cases.filter(c => c.profile === p.id);
      const ok = group.filter(c => !c.error);
      const pick = (fn: (c: CaseRecord) => number) => ok.map(fn);
      return {
        profile: p.id,
        runs: group.length,
        errors: group.length - ok.length,
        meanTotalReliefMeters: r3(mean(pick(c => c.totalReliefMeters ?? 0))),
        meanProminenceMeters: r3(mean(pick(c => c.prominenceMeters ?? 0))),
        meanDefensibleArcShare: r3(mean(pick(c => c.defensibleArcShare ?? 0))),
        meanAspectEntropy: r3(mean(pick(c => c.aspectEntropy ?? 0))),
        meanValleyDensity: r3(mean(pick(c => c.valleyDensity ?? 0))),
        meanLocalPeaks: r3(mean(pick(c => c.localPeakCount ?? 0))),
        medianMs: Math.round(median(group.map(c => c.ms))),
        validationErrors: group.reduce((s, c) => s + c.validationErrors, 0),
        approachViolations: group.reduce((s, c) => s + c.approachViolations, 0),
        wallWaterViolations: group.reduce((s, c) => s + c.wallWaterViolations, 0),
        withinCartGradeCount: ok.filter(c => c.withinCartGrade).length
      };
    });

    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify(
        {
          seedsPerProfile: SEEDS,
          totalRuns: cases.length,
          ms: Math.round(performance.now() - started),
          summaryByProfile,
          cases
        },
        null,
        2
      )}\n`
    );
  },
  600_000
);
