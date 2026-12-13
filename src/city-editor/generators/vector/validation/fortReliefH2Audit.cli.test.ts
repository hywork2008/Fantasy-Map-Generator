/**
 * Steep-stronghold H2 audit (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §3.2, §15): builds the stronghold
 * ground of `buildStrongholdRelief` for every `FortTerrainArchetype` x relief class x seeds on a synthetic site and
 * measures the castle's rise, its cliffs, the steep area around it, the defensible arcs, the tail's grade, the relief
 * JSON and document validity. Runs only when `CE_FORT_RELIEF_H2_OUT` is set; `CE_FORT_RELIEF_H2_SEEDS` sets the seeds
 * per pair (default 3).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { buildStrongholdRelief } from "@/city-editor/generators/vector/terrain/strongholdRelief";
import {
  FORT_RELIEF_CLASSES,
  FORT_TERRAIN_ARCHETYPES,
  type FortReliefClass,
  type FortTerrainArchetype
} from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { validateVectorDocument } from "./document";
import { sampleStrongholdReliefMetrics, sampleTerrainFieldMetrics } from "./fortTerrainMetrics";

const OUT = process.env.CE_FORT_RELIEF_H2_OUT;
const SEEDS = Number(process.env.CE_FORT_RELIEF_H2_SEEDS ?? 3);
const TOWN = 800;
const RANGE = 4000;

/** §3.2 targets at relief ×1: rise span, the least cliff (60°), the steep (45°) share span within 300 m. */
const TARGETS: Record<
  FortReliefClass,
  { rise: [number, number]; cliff: number; steep45: [number, number]; arc: [number, number] }
> = {
  hill: { rise: [25, 70], cliff: 8, steep45: [0.01, 0.06], arc: [0.3, 0.7] },
  upland: { rise: [70, 160], cliff: 30, steep45: [0.04, 0.15], arc: [0.4, 0.85] },
  mountain: { rise: [150, 320], cliff: 80, steep45: [0.08, 0.25], arc: [0.5, 0.9] }
};

const RIVER: Point[] = [
  [-1800, 320],
  [-600, 260],
  [-200, -260],
  [300, -300],
  [1800, 280]
];
const SEA: VectorPolygon[] = [
  {
    outer: [
      [420, -2000],
      [2000, -2000],
      [2000, 2000],
      [420, 2000]
    ],
    holes: []
  }
];

const r2 = (v: number) => Number(v.toFixed(2));
const r3 = (v: number) => Number(v.toFixed(3));
const mean = (vs: number[]) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);

interface H2Case {
  archetype: FortTerrainArchetype;
  reliefClass: FortReliefClass;
  seed: string;
  ms: number;
  jsonChars: number;
  validationErrors: number;
  feasible: boolean;
  plannedRise: number;
  plannedCliff: number;
  castleRiseMeters: number;
  castleHubDistanceMeters: number;
  maxCliffMeters: number;
  maxSteepDropMeters: number;
  cliffArcShare: number;
  steepShare45: number;
  steepShare60: number;
  defensibleArcShare: number;
  guardedArcShare: number;
  tailMaxGrade: number;
  meetsRise: boolean;
  meetsCliff: boolean;
  meetsSteep: boolean;
  meetsArc: boolean;
}

/**
 * Share of 32 bearings out of the brow that fall at 45° or more over their first 20 m: the sides no one walks up.
 * `defensibleArcShare` saturates on a tall stronghold (a 10 m drop within 90 m holds even on the way up), so this
 * reads the guarded sides where it cannot.
 */
function guardedArcShare(brow: Point[], center: Point, heightAt: (p: Point) => number): number {
  const RAYS = 32;
  let guarded = 0;
  for (let k = 0; k < RAYS; k++) {
    const a = (k * Math.PI * 2) / RAYS,
      dir: Point = [Math.cos(a), Math.sin(a)];
    let edge = 0;
    while (
      edge < 400 &&
      containsRegion([{ outer: brow, holes: [] }], [center[0] + dir[0] * edge, center[1] + dir[1] * edge])
    )
      edge++;
    const at = (d: number) => heightAt([center[0] + dir[0] * d, center[1] + dir[1] * d]);
    if (at(edge) - at(edge + 20) >= 20) guarded++;
  }
  return guarded / RAYS;
}

/** Steepest grade every 4 m along the blueprint's ways up. */
function tailMaxGrade(lines: Point[][], heightAt: (p: Point) => number): number {
  let worst = 0;
  for (const line of lines) {
    const [a, b] = line,
      length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      steps = Math.max(1, Math.ceil(length / 4));
    let prev = heightAt(a);
    for (let s = 1; s <= steps; s++) {
      const h = heightAt([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
      worst = Math.max(worst, Math.abs(h - prev) / (length / steps));
      prev = h;
    }
  }
  return worst;
}

it.skipIf(!OUT)(
  "measures the steep-stronghold H2 ground for every archetype x relief class",
  () => {
    const cases: H2Case[] = [];
    const started = performance.now();
    for (const archetype of FORT_TERRAIN_ARCHETYPES) {
      const classes: readonly FortReliefClass[] = archetype === "lowland-moated" ? ["hill"] : FORT_RELIEF_CLASSES;
      for (const reliefClass of classes)
        for (let i = 0; i < SEEDS; i++) {
          const seed = `h2-${archetype}-${reliefClass}-${i}`;
          const sea = archetype === "coastal-headland" ? SEA : [],
            rivers = archetype === "river-bend" ? [RIVER] : [];
          const res = buildStrongholdRelief({
            seed,
            archetype,
            reliefClass,
            hub: [0, 0],
            townExtentMeters: TOWN,
            rangeExtentMeters: RANGE,
            castleRadiusMeters: 28,
            multiWard: i === 1,
            seaPolygons: sea,
            riverLines: rivers
          });
          const doc = createVectorDocument(seed, 2400);
          doc.frame.townExtentMeters = TOWN;
          doc.frame.rangeExtentMeters = RANGE;
          doc.environment = { ...(doc.environment ?? { features: {}, hidden: [] }), relief: res.relief };
          const heightAt = naturalHeightFunction(res.relief),
            b = res.blueprint;
          const m = sampleStrongholdReliefMetrics(heightAt, b.castlePoint, b.hub, { castleRing: b.brow });
          const field = sampleTerrainFieldMetrics(heightAt, b.castlePoint, 600, {
            castleCenter: b.castlePoint,
            castleRing: b.brow,
            nonRiverWater: sea
          });
          const t = TARGETS[reliefClass],
            guarded = guardedArcShare(b.brow, b.castlePoint, heightAt);
          const lowland = archetype === "lowland-moated";
          cases.push({
            archetype,
            reliefClass,
            seed,
            ms: r2(res.computeMs),
            jsonChars: res.totalJsonChars,
            validationErrors: validateVectorDocument(doc).length,
            feasible: b.feasible,
            plannedRise: r2(b.summitRise),
            plannedCliff: r2(b.cliffMeters),
            castleRiseMeters: r2(m.castleRiseMeters),
            castleHubDistanceMeters: r2(m.castleHubDistanceMeters),
            maxCliffMeters: r2(m.maxCliffMeters),
            maxSteepDropMeters: r2(m.maxSteepDropMeters),
            cliffArcShare: r3(m.cliffArcShare),
            steepShare45: r3(m.steepShare45),
            steepShare60: r3(m.steepShare60),
            defensibleArcShare: r3(field.defensibleArcShare),
            guardedArcShare: r3(guarded),
            tailMaxGrade: r3(
              tailMaxGrade(
                b.access.map(a => a.line),
                heightAt
              )
            ),
            meetsRise: lowland || (m.castleRiseMeters >= t.rise[0] * 0.9 && m.castleRiseMeters <= t.rise[1] * 1.1),
            meetsCliff: lowland || m.maxCliffMeters >= t.cliff,
            meetsSteep: lowland || (m.steepShare45 >= t.steep45[0] && m.steepShare45 <= t.steep45[1]),
            meetsArc: lowland || (guarded >= t.arc[0] && guarded <= t.arc[1])
          });
        }
    }

    const groups = [...new Set(cases.map(c => `${c.archetype}/${c.reliefClass}`))];
    const summary = groups.map(key => {
      const g = cases.filter(c => `${c.archetype}/${c.reliefClass}` === key);
      return {
        key,
        runs: g.length,
        validationErrors: g.reduce((s, c) => s + c.validationErrors, 0),
        infeasible: g.filter(c => !c.feasible).length,
        meanRise: r2(mean(g.map(c => c.castleRiseMeters))),
        meanCliff: r2(mean(g.map(c => c.maxCliffMeters))),
        meanSteep45: r3(mean(g.map(c => c.steepShare45))),
        meanCliffArc: r3(mean(g.map(c => c.cliffArcShare))),
        meanDefensibleArc: r3(mean(g.map(c => c.defensibleArcShare))),
        meanGuardedArc: r3(mean(g.map(c => c.guardedArcShare))),
        maxTailGrade: r3(Math.max(...g.map(c => c.tailMaxGrade))),
        meets: g.filter(c => c.meetsRise && c.meetsCliff && c.meetsSteep && c.meetsArc).length
      };
    });
    const byClass = (["hill", "upland", "mountain"] as const).map(cls => {
      const g = cases.filter(c => c.reliefClass === cls && c.archetype !== "lowland-moated");
      return {
        reliefClass: cls,
        runs: g.length,
        meetsRise: g.filter(c => c.meetsRise).length,
        meetsCliff: g.filter(c => c.meetsCliff).length,
        meetsSteep: g.filter(c => c.meetsSteep).length,
        meetsArc: g.filter(c => c.meetsArc).length,
        meetsAll: g.filter(c => c.meetsRise && c.meetsCliff && c.meetsSteep && c.meetsArc).length,
        meanRise: r2(mean(g.map(c => c.castleRiseMeters))),
        meanCliff: r2(mean(g.map(c => c.maxCliffMeters))),
        meanSteep45: r3(mean(g.map(c => c.steepShare45))),
        meanDefensibleArc: r3(mean(g.map(c => c.defensibleArcShare))),
        meanGuardedArc: r3(mean(g.map(c => c.guardedArcShare))),
        meanCliffArc: r3(mean(g.map(c => c.cliffArcShare)))
      };
    });
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify(
        {
          seedsPerPair: SEEDS,
          totalRuns: cases.length,
          validationErrors: cases.reduce((s, c) => s + c.validationErrors, 0),
          maxJsonChars: Math.max(...cases.map(c => c.jsonChars)),
          meanMs: r2(mean(cases.map(c => c.ms))),
          maxMs: r2(Math.max(...cases.map(c => c.ms))),
          ms: Math.round(performance.now() - started),
          byClass,
          summary,
          cases
        },
        null,
        2
      )}\n`
    );
  },
  600_000
);
