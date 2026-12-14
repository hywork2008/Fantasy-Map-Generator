/**
 * Steep-stronghold H6 audit (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §3.2, §15): the whole check of the
 * steep stronghold through Generate city. Every route (standalone landforms, river, coast, FMG flat and FMG relief)
 * with each relief class asked for (`fortRelief`) at `Relief scale` 1, and the drawn class at `Relief scale` 3; each
 * fort is measured against §3.2 (rise, cliff, steep share, guarded arc), its ascent, its gate approach, the document
 * check, the wall over water (`wallWaterViolations`), the cap diagnostic (`fort-relief-capped`), the budgets (time,
 * relief JSON, 3D ground floats) and, at `Relief scale` 1, the same ground and castle at `frameScale` 2.
 * Runs only when `CE_FORT_RELIEF_H6_OUT` is set; `CE_FORT_RELIEF_H6_SEEDS` sets the seeds per case (default 2).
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
import { CASTLE_FEATURE_ID, vectorFortApproachPlan } from "@/city-editor/generators/vector/generation/castle";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefClass, FortReliefSetting, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";
import { evaluateStrongholdReliefMetrics, guardedArcShare } from "./fortTerrainMetrics";

const OUT = process.env.CE_FORT_RELIEF_H6_OUT;
const SEEDS = Number(process.env.CE_FORT_RELIEF_H6_SEEDS ?? 2);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
/** Floats the 3D ground may hold (`RENDER_BUDGET` in terrainGeometry.ts). */
const RENDER_BUDGET = 1_800_000;
/** `VectorRelief` JSON budget (§3.2). */
const RELIEF_JSON_BUDGET = 60 * 1024;

/** §3.2 targets of each class at `Relief scale` 1. */
const TARGETS: Record<
  FortReliefClass,
  { rise: [number, number]; cliff: number; steep: [number, number]; arc: [number, number] }
> = {
  hill: { rise: [25, 70], cliff: 8, steep: [0.01, 0.06], arc: [0.3, 0.7] },
  upland: { rise: [70, 160], cliff: 30, steep: [0.04, 0.15], arc: [0.4, 0.85] },
  mountain: { rise: [150, 320], cliff: 80, steep: [0.08, 0.25], arc: [0.5, 0.9] }
};

type Route = "standalone" | "river" | "coast" | "fmg-flat" | "fmg-relief";

interface Spec {
  route: Route;
  fortTerrain: FortTerrainSetting;
  fortRelief: FortReliefSetting;
  relief: number;
  population: number;
}

const LANDFORMS: { route: Route; fortTerrain: FortTerrainSetting; population: number }[] = [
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
  { route: "river", fortTerrain: "river-bend", population: 250 },
  { route: "coast", fortTerrain: "coastal-headland", population: 250 },
  { route: "fmg-flat", fortTerrain: "auto", population: 600 },
  { route: "fmg-relief", fortTerrain: "auto", population: 500 }
];

const SPECS: Spec[] = [
  ...LANDFORMS.flatMap(l =>
    (["hill", "upland", "mountain"] as const).map(fortRelief => ({ ...l, fortRelief, relief: 1 }))
  ),
  { route: "standalone", fortTerrain: "lowland-moated", population: 250, fortRelief: "auto", relief: 1 },
  ...LANDFORMS.map(l => ({ ...l, fortRelief: "auto" as const, relief: 3 }))
];

function standaloneSettings(spec: Spec): GenerationSettings {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(spec.population),
    historicalPeriod: "highMedieval",
    fortTerrain: spec.fortTerrain,
    fortRelief: spec.fortRelief,
    elevationRelief: spec.relief,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" }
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

function fmgSettings(spec: Spec): GenerationSettings {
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
    fortRelief: spec.fortRelief,
    elevationRelief: spec.relief,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" },
    descriptor
  };
}

function generateFort(spec: Spec, seed: string, frameScale: number): { doc: VectorCityDocument; ms: number } {
  const settings = spec.route.startsWith("fmg") ? fmgSettings(spec) : standaloneSettings(spec);
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale };
  const t0 = performance.now();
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
  const doc = dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
  return { doc, ms: performance.now() - t0 };
}

const r1 = (v: number) => Number(v.toFixed(1));
const r3 = (v: number) => Number(v.toFixed(3));

/** A rise this steep over one 4 m step of the ascent is a cliff, not a stair (45°). */
const CLIFF = 1;
const STEP_METERS = 4;

/** The ascent's steps steeper than a cliff, off its bridges and viaducts (as the H4 audit reads them). */
function ascentCliffSteps(doc: VectorCityDocument, line: Point[], height: (p: Point) => number): number {
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`]!,
    plan = vectorFortApproachPlan(doc),
    spans: [Point, Point][] = [
      ...(plan?.viaduct
        ? [
            [plan.viaduct.stoneFrom, plan.viaduct.stoneTo] as [Point, Point],
            ...(plan.viaduct.drawbridgeFrom && plan.viaduct.drawbridgeTo
              ? [[plan.viaduct.drawbridgeFrom, plan.viaduct.drawbridgeTo] as [Point, Point]]
              : [])
          ]
        : []),
      ...Object.values(doc.connections.bridges)
        .filter(b => b.roadPathId === approach.id)
        .map(b => [evaluateAnchor(approach, b.from), evaluateAnchor(approach, b.to)] as [Point, Point])
    ],
    ditch = plan?.ditch?.footprint,
    spanned = (p: Point) =>
      spans.some(([a, b]) => pointSegmentDistance(p, a, b) < 1.5) || (!!ditch && containsRegion([ditch], p));
  const samples: { p: Point; s: number; h: number }[] = [{ p: line[0], s: 0, h: height(line[0]) }];
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      d = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = Math.max(1, Math.ceil(d / STEP_METERS));
    for (let k = 1; k <= n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      samples.push({ p, s: s + (d * k) / n, h: height(p) });
    }
    s += d;
  }
  let cliffs = 0;
  for (let i = 1; i < samples.length; i++) {
    if (spanned(samples[i].p) || spanned(samples[i - 1].p)) continue;
    let k = i;
    while (k < samples.length - 1 && samples[k].s - samples[i - 1].s < STEP_METERS && !spanned(samples[k + 1].p)) k++;
    const stride = samples[k].s - samples[i - 1].s;
    if (stride >= STEP_METERS - 1e-6 && Math.abs(samples[k].h - samples[i - 1].h) / stride > CLIFF) cliffs++;
  }
  return cliffs;
}

interface H6Case {
  route: Route;
  fortTerrain: FortTerrainSetting;
  fortRelief: FortReliefSetting;
  relief: number;
  seed: string;
  archetype?: string;
  reliefClass?: FortReliefClass;
  plannedRiseMeters?: number;
  askedRiseMeters?: number;
  cappedDiagnostic: boolean;
  rock: boolean;
  castle: boolean;
  castleOnRockShare?: number;
  /** The castle's centre lies inside the town's site (`site.domain`). */
  castleInDomain?: boolean;
  castleRiseMeters: number;
  maxCliffMeters: number;
  steepShare45: number;
  guardedArcShare?: number;
  meetsRise?: boolean;
  meetsCliff?: boolean;
  meetsSteep?: boolean;
  meetsArc?: boolean;
  ascent: boolean;
  connected: boolean;
  ascentLengthMeters?: number;
  cliffSteps?: number;
  approachViolations: number;
  approachMode?: string;
  validationErrors: number;
  wallWaterViolations: number;
  diagnostics: string[];
  generateMs: number;
  reliefJsonChars: number;
  /** The 3D ground's vertex coordinates, as `RENDER_BUDGET` counts them. */
  terrainFloats: number;
  renderMs: number;
  /** `frameScale` 2 gives the same relief parts and castle (seed 0 at `Relief scale` 1 only). */
  frameScaleSameRelief?: boolean;
  frameScaleCastleShiftMeters?: number;
}

function castleCentre(doc: VectorCityDocument): Point | undefined {
  const castle = doc.environment?.features[CASTLE_FEATURE_ID];
  return castle ? polygonCentroid(castle.boundary.outer) : undefined;
}

function measure(spec: Spec, seed: string, checkFrame: boolean): H6Case {
  const { doc, ms } = generateFort(spec, seed, 1);
  const relief = doc.environment?.relief,
    rock = strongholdRock(doc),
    castle = doc.environment?.features[CASTLE_FEATURE_ID],
    height = vectorTerrain(doc).heightAt,
    summary = doc.context.fortStronghold,
    metrics = evaluateStrongholdReliefMetrics(doc),
    diagnostics = [...new Set((doc.generation?.diagnostics ?? []).map(d => d.code))].sort();
  const t0 = performance.now(),
    data = vectorRenderData(doc),
    renderMs = performance.now() - t0,
    mesh = data.terrain;
  const row: H6Case = {
    route: spec.route,
    fortTerrain: spec.fortTerrain,
    fortRelief: spec.fortRelief,
    relief: spec.relief,
    seed,
    ...(summary
      ? {
          archetype: summary.archetype,
          reliefClass: summary.reliefClass,
          plannedRiseMeters: summary.castleRiseMeters,
          ...(summary.askedRiseMeters !== undefined ? { askedRiseMeters: summary.askedRiseMeters } : {})
        }
      : {}),
    cappedDiagnostic: diagnostics.includes("fort-relief-capped"),
    rock: !!rock,
    castle: !!castle,
    castleRiseMeters: r1(metrics.castleRiseMeters),
    maxCliffMeters: r1(metrics.maxCliffMeters),
    steepShare45: r3(metrics.steepShare45),
    ascent: false,
    connected: false,
    approachViolations: 0,
    validationErrors: validateVectorDocument(doc).length,
    wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
    diagnostics,
    generateMs: Math.round(ms),
    reliefJsonChars: relief ? JSON.stringify(relief).length : 0,
    terrainFloats: mesh ? mesh.points.length * 3 : 0,
    renderMs: Math.round(renderMs)
  };
  if (castle && doc.site) row.castleInDomain = containsRegion(doc.site.domain, polygonCentroid(castle.boundary.outer));
  if (rock && relief) {
    const natural = naturalHeightFunction(relief);
    row.guardedArcShare = r3(guardedArcShare(rock.brow, polygonCentroid(rock.brow), natural));
    if (castle) {
      const area = Math.abs(regionArea(castle.boundary)),
        onRock = regionBoolean([castle.boundary], [{ outer: rock.brow, holes: [] }], "intersection");
      row.castleOnRockShare = r3(onRock.reduce((sum, p) => sum + Math.abs(regionArea(p)), 0) / area);
    }
  }
  if (summary && spec.relief === 1 && summary.archetype !== "lowland-moated") {
    const t = TARGETS[summary.reliefClass];
    row.meetsRise = row.castleRiseMeters >= t.rise[0] && row.castleRiseMeters <= t.rise[1];
    row.meetsCliff = row.maxCliffMeters >= t.cliff;
    row.meetsSteep = row.steepShare45 >= t.steep[0] && row.steepShare45 <= t.steep[1];
    row.meetsArc =
      row.guardedArcShare !== undefined && row.guardedArcShare >= t.arc[0] && row.guardedArcShare <= t.arc[1];
  }
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (approach) {
    const line = samplePath(approach).map(s => s.point),
      end = line.at(-1)!;
    row.ascent = true;
    row.connected = Object.values(doc.paths)
      .filter(p => p.role === "road" && p.id !== approach.id)
      .some(road => {
        const pts = samplePath(road).map(s => s.point);
        return pts.some((p, i) => i > 0 && pointSegmentDistance(end, pts[i - 1], p) <= 3);
      });
    row.ascentLengthMeters = r1(
      line.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0)
    );
    row.cliffSteps = ascentCliffSteps(doc, line, height);
  }
  const geometry = fortApproachGeometry(doc);
  if (geometry) {
    row.approachViolations = checkFortApproach(geometry).length;
    row.approachMode = geometry.mode;
  }
  if (checkFrame) {
    const wide = generateFort(spec, seed, 2).doc,
      parts = (d: VectorCityDocument) => JSON.stringify(d.environment?.relief?.parts ?? []),
      a = castleCentre(doc),
      b = castleCentre(wide);
    row.frameScaleSameRelief = parts(doc) === parts(wide);
    if (a && b) row.frameScaleCastleShiftMeters = r1(Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  return row;
}

const median = (vs: number[]) => {
  if (!vs.length) return 0;
  const s = [...vs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

it.skipIf(!OUT)(
  "audits the steep stronghold through Generate city against §3.2 and the budgets (steep-stronghold H6)",
  () => {
    const cases: H6Case[] = [];
    const failures: { seed: string; error: string }[] = [];
    for (const spec of SPECS)
      for (let i = 0; i < SEEDS; i++) {
        const seed = `h6-${spec.route}-${spec.fortTerrain}-${i}`;
        try {
          cases.push(measure(spec, seed, i === 0 && spec.relief === 1));
        } catch (error) {
          failures.push({ seed: `${seed}/${spec.fortRelief}/${spec.relief}`, error: String(error) });
        }
      }
    const judged = cases.filter(c => c.meetsRise !== undefined),
      byClass = (["hill", "upland", "mountain"] as const).map(cls => {
        const rows = judged.filter(c => c.reliefClass === cls);
        return {
          reliefClass: cls,
          cases: rows.length,
          rise: rows.filter(c => c.meetsRise).length,
          cliff: rows.filter(c => c.meetsCliff).length,
          steep: rows.filter(c => c.meetsSteep).length,
          arc: rows.filter(c => c.meetsArc).length,
          all: rows.filter(c => c.meetsRise && c.meetsCliff && c.meetsSteep && c.meetsArc).length
        };
      }),
      framed = cases.filter(c => c.frameScaleSameRelief !== undefined);
    const summary = {
      seeds: SEEDS,
      cases: cases.length,
      failures: failures.length,
      byClass,
      askedClassHeld: cases.filter(
        c => c.fortRelief !== "auto" && c.archetype !== "lowland-moated" && c.reliefClass === c.fortRelief
      ).length,
      askedClassCases: cases.filter(c => c.fortRelief !== "auto" && c.archetype !== "lowland-moated").length,
      capped: cases.filter(c => c.askedRiseMeters !== undefined).length,
      cappedWithDiagnostic: cases.filter(c => c.askedRiseMeters !== undefined && c.cappedDiagnostic).length,
      castleOffRock: cases.filter(c => c.rock && (c.castleOnRockShare ?? 0) < 0.9).map(c => c.seed),
      castleOutsideDomain: cases.filter(c => c.castleInDomain === false).length,
      ascentUnconnected: cases.filter(c => c.ascent && !c.connected).map(c => c.seed),
      noAscent: cases.filter(c => c.rock && !c.ascent).map(c => c.seed),
      ascentCliffCases: cases.filter(c => (c.cliffSteps ?? 0) > 0).map(c => c.seed),
      approachViolations: cases.reduce((n, c) => n + c.approachViolations, 0),
      invalid: cases.filter(c => c.validationErrors > 0).map(c => c.seed),
      wallWater: cases.filter(c => c.wallWaterViolations > 0).map(c => c.seed),
      frameScaleChecked: framed.length,
      frameScaleSameRelief: framed.filter(c => c.frameScaleSameRelief).length,
      frameScaleMaxCastleShiftMeters: Math.max(0, ...framed.map(c => c.frameScaleCastleShiftMeters ?? 0)),
      medianGenerateMs: Math.round(median(cases.map(c => c.generateMs))),
      medianGenerateMsRelief1: Math.round(median(cases.filter(c => c.relief === 1).map(c => c.generateMs))),
      medianGenerateMsRelief3: Math.round(median(cases.filter(c => c.relief === 3).map(c => c.generateMs))),
      maxGenerateMs: Math.max(0, ...cases.map(c => c.generateMs)),
      maxReliefJsonChars: Math.max(0, ...cases.map(c => c.reliefJsonChars)),
      overJsonBudget: cases.filter(c => c.reliefJsonChars > RELIEF_JSON_BUDGET).length,
      maxTerrainFloats: Math.max(0, ...cases.map(c => c.terrainFloats)),
      overRenderBudget: cases.filter(c => c.terrainFloats > RENDER_BUDGET).length,
      medianRenderMs: Math.round(median(cases.map(c => c.renderMs))),
      maxRenderMs: Math.max(0, ...cases.map(c => c.renderMs))
    };
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ summary, failures, cases }, null, 1)}\n`);
  },
  7_200_000
);
