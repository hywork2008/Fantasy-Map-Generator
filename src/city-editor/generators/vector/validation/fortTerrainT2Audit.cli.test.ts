/**
 * Phase T2 40-run Go/No-Go evaluation (docs/plan/ce-meshless-fort-stronghold-terrain.md §7.1, §9): evaluates all
 * 8 `FortTerrainArchetype` variants x 5 seeds (40 runs) via `fortStrongholdRelief` and `sampleTerrainFieldMetrics`.
 * Runs only when `CE_FORT_TERRAIN_T2_OUT` is set.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { applyFortStrongholdRelief, reliefHeightFunction } from "@/city-editor/generators/vector/relief";
import { FORT_TERRAIN_ARCHETYPES, type FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import { validateVectorDocument } from "./document";
import { sampleTerrainFieldMetrics } from "./fortTerrainMetrics";

const OUT = process.env.CE_FORT_TERRAIN_T2_OUT;
const SEEDS = Number(process.env.CE_FORT_TERRAIN_T2_SEEDS ?? 5);

const r3 = (v: number) => Number(v.toFixed(3));
const mean = (vs: number[]) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);

function bestStrongholdSiteProbe(
  heightAt: (p: Point) => number,
  nonRiverWater: { outer: Point[]; holes: Point[][] }[]
): { center: Point; prominenceMeters: number; defensibleArcShare: number; summitReliefMeters: number } {
  let bestScore = -Infinity;
  let bestMetrics = {
    center: [0, 0] as Point,
    prominenceMeters: 0,
    defensibleArcShare: 0,
    summitReliefMeters: 0
  };
  for (let x = -240; x <= 240; x += 60) {
    for (let y = -240; y <= 240; y += 60) {
      const m = sampleTerrainFieldMetrics(heightAt, [0, 0], 1100, {
        castleCenter: [x, y],
        nonRiverWater,
        gridSize: 21
      });
      // Quick proxy for §5.2 site quality: prominence + defensible arcs - summit steepness penalty.
      const flatPenalty = Math.max(0, m.summitReliefMeters - 12) * 3;
      const score = m.prominenceMeters + m.defensibleArcShare * 18 - flatPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestMetrics = {
          center: [x, y],
          prominenceMeters: m.prominenceMeters,
          defensibleArcShare: m.defensibleArcShare,
          summitReliefMeters: m.summitReliefMeters
        };
      }
    }
  }
  return bestMetrics;
}

interface T2CaseRecord {
  archetype: FortTerrainArchetype;
  seed: string;
  computeMs: number;
  totalJsonChars: number;
  validationErrors: number;
  totalReliefMeters: number;
  aspectEntropy: number;
  valleyDensity: number;
  ridgeCellShare: number;
  localPeakCount: number;
  bestSiteProminenceMeters: number;
  bestSiteDefensibleArcShare: number;
  bestSiteSummitReliefMeters: number;
}

it.skipIf(!OUT)(
  "evaluates 40 stronghold terrain runs (8 archetypes x 5 seeds) for Phase T2 Go/No-Go gate (§7.1)",
  () => {
    const cases: T2CaseRecord[] = [];
    const started = performance.now();

    for (const archetype of FORT_TERRAIN_ARCHETYPES) {
      for (let i = 0; i < SEEDS; i++) {
        const seed = `t2-${archetype}-${i}`;
        const doc = createVectorDocument(seed, 2400);
        doc.frame.townExtentMeters = 800;
        doc.frame.rangeExtentMeters = 3600;
        if (archetype === "river-bend") {
          doc.paths.r0 = {
            id: "r0",
            revision: 0,
            role: "river",
            origin: "manual",
            editPolicy: "fixed",
            source: curveSource(
              [
                [-1200, 320],
                [-320, 190],
                [0, -140],
                [340, 200],
                [1200, 280]
              ],
              "polyline",
              false
            ),
            width: { leftMeters: 14, rightMeters: 14, stations: [] }
          };
        }
        if (archetype === "coastal-headland") {
          doc.site = {
            kind: "synthetic",
            id: seed,
            revision: 0,
            transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
            center: [0, 0],
            domain: [
              {
                outer: [
                  [-600, -600],
                  [600, -600],
                  [600, 600],
                  [-600, 600]
                ],
                holes: []
              }
            ],
            water: [
              {
                id: "fmg-coast:sea",
                polygons: [
                  {
                    outer: [
                      [260, -600],
                      [600, -600],
                      [600, 600],
                      [260, 600]
                    ],
                    holes: []
                  }
                ]
              }
            ],
            fixedPaths: [],
            crossings: []
          };
        }

        const res = applyFortStrongholdRelief(doc, { fortTerrain: archetype }, seed)!;
        const heightAt = reliefHeightFunction(res.relief);
        const nonRiverWater = (doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);
        const field = sampleTerrainFieldMetrics(heightAt, [0, 0], 1150, { nonRiverWater });
        const bestSite = bestStrongholdSiteProbe(heightAt, nonRiverWater);

        cases.push({
          archetype,
          seed,
          computeMs: r3(res.computeMs),
          totalJsonChars: res.totalJsonChars,
          validationErrors: validateVectorDocument(doc).length,
          totalReliefMeters: r3(field.totalReliefMeters),
          aspectEntropy: r3(field.aspectEntropy),
          valleyDensity: r3(field.valleyDensity),
          ridgeCellShare: r3(field.ridgeCellShare),
          localPeakCount: field.localPeakCount,
          bestSiteProminenceMeters: r3(bestSite.prominenceMeters),
          bestSiteDefensibleArcShare: r3(bestSite.defensibleArcShare),
          bestSiteSummitReliefMeters: r3(bestSite.summitReliefMeters)
        });
      }
    }

    const summaryByArchetype = FORT_TERRAIN_ARCHETYPES.map(a => {
      const g = cases.filter(c => c.archetype === a);
      return {
        archetype: a,
        runs: g.length,
        validationErrors: g.reduce((s, c) => s + c.validationErrors, 0),
        meanComputeMs: r3(mean(g.map(c => c.computeMs))),
        maxTotalJsonChars: Math.max(...g.map(c => c.totalJsonChars)),
        meanTotalReliefMeters: r3(mean(g.map(c => c.totalReliefMeters))),
        meanAspectEntropy: r3(mean(g.map(c => c.aspectEntropy))),
        meanValleyDensity: r3(mean(g.map(c => c.valleyDensity))),
        meanRidgeCellShare: r3(mean(g.map(c => c.ridgeCellShare))),
        meanLocalPeaks: r3(mean(g.map(c => c.localPeakCount))),
        meanBestProminenceMeters: r3(mean(g.map(c => c.bestSiteProminenceMeters))),
        meanBestDefensibleArcShare: r3(mean(g.map(c => c.bestSiteDefensibleArcShare)))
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
          summaryByArchetype,
          cases
        },
        null,
        2
      )}\n`
    );
  },
  120_000
);
