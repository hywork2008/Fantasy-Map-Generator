/**
 * Steep-stronghold H6 audit (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §3.2, §15): the whole check of the
 * steep stronghold through Generate city. Every route (standalone landforms, river, coast, FMG flat and FMG relief)
 * with each relief class asked for (`fortRelief`) at `Relief scale` 1, and the drawn class at `Relief scale` 3; each
 * fort is measured against §3.2 (rise, cliff, steep share, guarded arc), its ascent, its gate approach, the document
 * check, the wall over water (`wallWaterViolations`), the cap diagnostic (`fort-relief-capped`), the budgets (time,
 * relief JSON, 3D ground floats) and, at `Relief scale` 1, the same ground and castle at `frameScale` 2.
 * Runs only when `CE_FORT_RELIEF_H6_OUT` is set; `CE_FORT_RELIEF_H6_SEEDS` sets the seeds per case (default 2).
 *
 * The stepped-castle metrics (docs/plan/ce-meshless-fort-stepped-castle.md §11, stage P0) are read from the castle as the
 * 3D view raises it (`vectorCastleAssembly`): its tiers, the climbs inside and outside it, its foundations and the
 * floats of its kit parts.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type * as THREE from "three";
import { it } from "vitest";
import { createCastleAssembly } from "@/buildings/fortresses/castleKit";
import gothengsfeld from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import hrafjorni from "@/city-editor/data/fixtures/hrafjorni-shore-corner-20261130.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import {
  CASTLE_FEATURE_ID,
  vectorCastleAssembly,
  vectorFortApproachPlan,
  vectorFortFacilityLayout
} from "@/city-editor/generators/vector/generation/castle";
import {
  CASTLE_TIER_COUNT,
  castleTierArea,
  isMultiBranchCastleTiers,
  placeCastleComponents,
  planCastleTiers
} from "@/city-editor/generators/vector/generation/castleTierPlan";
import {
  castleTierProblems,
  castleTiersFromEarthworks,
  foundationHeightMeters,
  TIER_MIN_AREA_M2,
  withCastleTierEarthworks
} from "@/city-editor/generators/vector/generation/castleTiers";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { fortTargetCurtainArea } from "@/city-editor/generators/vector/generation/fortCurtain";
import { FORT_FACILITY_CATALOG } from "@/city-editor/generators/vector/generation/fortFacilities";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import {
  CART_LEG_MAX_RISE_METERS,
  FOOT_LEG_MAX_RISE_METERS
} from "@/city-editor/generators/vector/terrain/strongholdBlueprint";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefClass, FortReliefSetting, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";
import {
  evaluateFortSiteRedesignMetrics,
  evaluateStrongholdReliefMetrics,
  guardedArcShare
} from "./fortTerrainMetrics";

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

/** How far from an open wall's end the tower where the curtain steps stands over its foot. */
const TIER_TOWER_REACH_METERS = 4;
/** Stepped-castle targets of each class (stepped castle §4.2, §11): tiers, and the climb from the gate to the summit. */
const TIER_TARGETS: Record<FortReliefClass, { tiers: [number, number]; innerClimb: number }> = {
  hill: { tiers: [1, 3], innerClimb: 15 },
  upland: { tiers: [2, 6], innerClimb: 60 },
  mountain: { tiers: [3, 9], innerClimb: 120 }
};
/** The ascent's budget outside the castle (steep stronghold §8.3): the cart road's and the mule track's rise. */
const OUTER_CLIMB_BUDGET = CART_LEG_MAX_RISE_METERS + FOOT_LEG_MAX_RISE_METERS;
/** Adjacent tiers' step against a retaining wall, and through a corridor (stepped castle §4.2). */
const MAX_TIER_STEP = 12;
/** Tallest podium or retaining wall (stepped castle §5.2). */
const MAX_FOUNDATION = 14;
/** Summit's share of the curtain's target area, with two tiers or more on non-mesa sites (stepped castle §6.2, §11). */
const SUMMIT_SHARE: [number, number] = [0.1, 0.25];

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
  /** Fort site & terrain redesign metrics (docs/plan/ce-meshless-fort-site-and-terrain-redesign.md §6). */
  castleCenterOffsetMeters?: number;
  orphanAccessLegs: number;
  steepNonApproachRoads: number;
  steepCampBuildings: number;
  hasCircularTownDraft: boolean;
  /** Stepped castle §11 (P0 baseline of the flat castle): the court's tiers, one, or two with a raised inner ward. */
  tierCount?: number;
  /** From the gate's level up to the highest tier's floor. */
  castleInnerClimbMeters?: number;
  /** From the ascent's foot (where it meets the road) up to the gate's level. */
  castleOuterClimbMeters?: number;
  maxTierStepMeters?: number;
  /**
   * The tallest stone under a part of the castle (stepped castle §5.2, P1): from its floor to the lowest natural ground at
   * its foot (`foundationHeightMeters`), along its walls and under its towers, gates and buildings.
   */
  maxFoundationMeters?: number;
  /** The court's terrace face above the finished ground. */
  maxTerraceMeters?: number;
  /** The tallest skirt of a wall, tower, gate, building or outwork. */
  maxSkirtMeters?: number;
  /** The natural ground above (cut) and below (fill) the court's floor along the curtain's foot (stepped castle §5.2). */
  courtCutMeters?: number;
  courtFillMeters?: number;
  /** The highest tier's area over the curtain's target area (`fortTargetCurtainArea`), with two tiers or more. */
  summitAreaShare?: number;
  /** Whether the castle spreads across multiple slopes from the summit (stepped castle §3.2, §11). */
  multiBranch?: boolean;
  /** Diagnostic `fort-castle-unreachable` (stepped castle §8.3). */
  unreachableDiagnostic: boolean;
  /** The castle kit's vertex floats (positions), apart from the ground's `RENDER_BUDGET`. */
  castleRenderFloats?: number;
  meetsTierCount?: boolean;
  meetsInnerClimb?: boolean;
  meetsOuterClimb?: boolean;
  meetsTierStep?: boolean;
  meetsFoundation?: boolean;
  meetsSummitShare?: boolean;
  /** Stepped castle P2: the tiers `planCastleTiers` lays down the rock's way up below the castle as it stands (a dry
   * run; the castle is not built on them yet). */
  plan?: {
    tierCount: number;
    roles: string[];
    stop: string;
    innerClimbMeters: number;
    maxStepMeters: number;
    corridors: number;
    /** Tiers smaller than their role's least floor (§4.2). */
    smallTiers: number;
    /** The summit's share of all the tiers' floor. */
    summitShareOfTiers: number;
    /** All the tiers' floor over the curtain's target area. */
    areaOfTarget: number;
    problems: string[];
    components: number;
    unplaced: string[];
    meetsTierCount: boolean;
    ms: number;
  };
}

function castleCentre(doc: VectorCityDocument): Point | undefined {
  const castle = doc.environment?.features[CASTLE_FEATURE_ID];
  return castle ? polygonCentroid(castle.boundary.outer) : undefined;
}

const ringOf = (path: Parameters<typeof samplePath>[0]): Point[] => {
  const pts = samplePath(path).map(s => s.point);
  return pts.length > 1 && Math.hypot(pts[0][0] - pts.at(-1)![0], pts[0][1] - pts.at(-1)![1]) < 1e-6
    ? pts.slice(0, -1)
    : pts;
};

/** Vertex floats (positions) of every mesh in `group`. */
function meshFloats(group: THREE.Object3D): number {
  let floats = 0;
  group.traverse(o => {
    const position = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.getAttribute("position") : undefined;
    if (position) floats += position.count * 3;
  });
  return floats;
}

/** Stepped castle §11 on the castle as `vectorCastleAssembly` raises it (P0: the flat castle's baseline). */
function measureTiers(
  doc: VectorCityDocument,
  row: H6Case,
  height: (p: Point) => number,
  natural: ((p: Point) => number) | undefined
): void {
  const assembly = vectorCastleAssembly(doc);
  if (!assembly) return;
  // A stepped castle (P3) stands on its saved tiers; a flat one on its court, with a raised inner ward or not.
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []),
    base = assembly.baseMeters,
    top = tiers.length ? Math.max(...tiers.map(t => t.levelMeters)) : (assembly.innerTerrace?.topMeters ?? base),
    { input } = assembly;
  row.tierCount = tiers.length || (assembly.innerTerrace ? 2 : 1);
  row.castleInnerClimbMeters = r1(top - base);
  row.maxTierStepMeters = r1(
    tiers.length
      ? Math.max(0, ...tiers.slice(1).map((t, i) => Math.abs(tiers[i].levelMeters - t.levelMeters)))
      : top - base
  );
  const skirts = [
    ...input.walls.flatMap(w => [w.skirtMeters ?? 0, ...(w.segmentSkirtMeters ?? [])]),
    ...input.towers.map(t => t.skirtMeters ?? 0),
    ...input.gates.map(g => g.skirtMeters ?? 0),
    ...input.buildings.map(b => b.skirtMeters ?? 0),
    ...input.outworks.map(o => o.skirtMeters ?? 0)
  ];
  row.maxSkirtMeters = r1(Math.max(0, ...skirts));
  row.maxTerraceMeters = r1(assembly.terrace ? Math.max(0, ...assembly.terrace.map(p => base - height(p))) : 0);
  if (natural) {
    const plan = (p: readonly [number, number]): Point => [p[0], -p[1]],
      foot = (level: number | undefined, points: Point[]) =>
        foundationHeightMeters(base + (level ?? 0), points.map(natural)),
      along = (line: readonly (readonly [number, number])[], closed: boolean): Point[] =>
        line.flatMap((p, i) => {
          if (i === line.length - 1 && !closed) return [plan(p)];
          const q = line[(i + 1) % line.length],
            n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / STEP_METERS));
          return Array.from(
            { length: n },
            (_, k): Point => plan([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n])
          );
        });
    row.maxFoundationMeters = r1(
      Math.max(
        0,
        // An open wall's ends meet the tower where the curtain steps to the next tier (stepped castle §6.3).
        ...input.walls.map(w => {
          const points = along(w.line, w.closed),
            ends = w.closed ? [] : [plan(w.line[0]), plan(w.line.at(-1)!)];
          return foot(
            w.baseMeters,
            points.filter(p => ends.every(e => Math.hypot(p[0] - e[0], p[1] - e[1]) > TIER_TOWER_REACH_METERS))
          );
        }),
        ...input.towers.map(t =>
          foot(
            t.baseMeters,
            Array.from({ length: 8 }, (_, k) =>
              plan([
                t.at[0] + Math.cos((k * Math.PI) / 4) * t.radiusMeters,
                t.at[1] + Math.sin((k * Math.PI) / 4) * t.radiusMeters
              ])
            )
          )
        ),
        ...input.gates.map(g => foot(g.baseMeters, [plan(g.at)])),
        ...input.buildings.map(b => foot(b.baseMeters, b.outline.map(plan)))
      )
    );
  }
  const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
  if (curtain && natural) {
    const grounds = ringOf(curtain).map(natural);
    row.courtCutMeters = r1(Math.max(0, Math.max(...grounds) - base));
    row.courtFillMeters = r1(Math.max(0, base - Math.min(...grounds)));
  }
  if (tiers.length > 1) row.multiBranch = isMultiBranchCastleTiers(tiers);
  const garrison = doc.generation?.settings.castle?.garrison;
  if (tiers.length > 1 && garrison)
    row.summitAreaShare = r3(
      Math.abs(regionArea({ outer: tiers[0].outline, holes: [] })) / fortTargetCurtainArea(garrison)
    );
  else if (assembly.innerTerrace && garrison)
    row.summitAreaShare = r3(
      Math.abs(regionArea({ outer: assembly.innerTerrace.ring, holes: [] })) / fortTargetCurtainArea(garrison)
    );
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    gate = curtain ? Object.values(doc.connections.gates).find(g => g.wallPathId === curtain.id) : undefined;
  if (approach && gate && curtain) {
    const at = evaluateAnchor(curtain, gate.anchor),
      line = samplePath(approach).map(s => s.point),
      [a, b] = [line[0], line.at(-1)!],
      foot = Math.hypot(a[0] - at[0], a[1] - at[1]) > Math.hypot(b[0] - at[0], b[1] - at[1]) ? a : b;
    row.castleOuterClimbMeters = r1(base - height(foot));
  }
  const model = createCastleAssembly(input);
  row.castleRenderFloats = meshFloats(model.group);
  model.dispose();
}

/** Stepped castle P2 dry run: the tiers down the rock's way up, and the castle's buildings placed on them. */
function measureTierPlan(doc: VectorCityDocument, row: H6Case): void {
  const rock = strongholdRock(doc),
    summary = doc.context.fortStronghold,
    relief = doc.environment?.relief,
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    assembly = vectorCastleAssembly(doc),
    garrison = doc.generation?.settings.castle?.garrison;
  if (!rock || !summary || !relief || !curtain || !assembly || !garrison) return;
  // Built on its tiers (P3): what was built, not a dry run.
  const built = castleTiersFromEarthworks(relief.earthworks);
  if (built.length) {
    const layout = vectorFortFacilityLayout(doc),
      [least, most] = CASTLE_TIER_COUNT[summary.reliefClass],
      total = castleTierArea(built);
    row.plan = {
      tierCount: built.length,
      roles: built.map(t => t.role),
      stop: "built",
      innerClimbMeters: r1(Math.max(...built.map(t => t.levelMeters)) - assembly.baseMeters),
      maxStepMeters: row.maxTierStepMeters ?? 0,
      corridors: 0,
      smallTiers: built.filter(t => Math.abs(regionArea({ outer: t.outline, holes: [] })) < TIER_MIN_AREA_M2[t.role])
        .length,
      summitShareOfTiers: r3(Math.abs(regionArea({ outer: built[0].outline, holes: [] })) / total),
      areaOfTarget: r3(total / fortTargetCurtainArea(garrison)),
      problems: castleTierProblems(relief.earthworks, (a, b, minArea) =>
        regionsOverlap([{ outer: a, holes: [] }], [{ outer: b, holes: [] }], minArea)
      ),
      components: (layout?.facilities.length ?? 0) + (layout?.unplacedOnTiers?.length ?? 0),
      unplaced: layout?.unplacedOnTiers ?? [],
      meetsTierCount: built.length >= least && built.length <= most,
      ms: 0
    };
    return;
  }
  const t0 = performance.now(),
    court = vectorTerrain({
      ...doc,
      environment: {
        ...doc.environment!,
        relief: { ...relief, earthworks: relief.earthworks.filter(w => !w.id.startsWith(CASTLE_FEATURE_ID)) }
      }
    }),
    ring = ringOf(curtain),
    target = fortTargetCurtainArea(garrison),
    summitCenter = polygonCentroid(ring),
    spine = rock.access?.length
      ? [summitCenter, ...rock.access.flatMap(a => a.line)]
      : rock.accessBearing !== undefined
        ? [
            summitCenter,
            ...[100, 200, 300].map(
              (d): Point => [
                summitCenter[0] + Math.cos(rock.accessBearing!) * d,
                summitCenter[1] + Math.sin(rock.accessBearing!) * d
              ]
            )
          ]
        : [summitCenter],
    plan = planCastleTiers({
      summit: { outline: ring, levelMeters: assembly.baseMeters },
      spine,
      ground: court.heightAt,
      blocked: p => court.waterAt(p) !== null,
      reliefClass: summary.reliefClass,
      on: "rock",
      targetAreaM2: target
    }),
    components = (vectorFortFacilityLayout(doc)?.facilities ?? [])
      .filter(f => FORT_FACILITY_CATALOG[f.fortFacilityId].category !== "approach")
      .map(f => ({ id: f.id, kind: f.fortFacilityId, widthMeters: f.widthMeters, depthMeters: f.depthMeters })),
    placing = placeCastleComponents(plan.tiers, components, { insetMeters: 3.6, gapMeters: 1.5, spine: plan.spine }),
    ms = performance.now() - t0,
    [least, most] = CASTLE_TIER_COUNT[summary.reliefClass],
    total = castleTierArea(plan.tiers);
  row.plan = {
    tierCount: plan.tiers.length,
    roles: plan.tiers.map(t => t.role),
    stop: plan.stop,
    innerClimbMeters: r1(plan.tiers[0].levelMeters - plan.tiers.at(-1)!.levelMeters),
    maxStepMeters: r1(Math.max(0, ...plan.links.map(l => l.stepMeters))),
    corridors: plan.links.filter(l => !l.touching).length,
    smallTiers: plan.tiers.filter(t => Math.abs(regionArea({ outer: t.outline, holes: [] })) < TIER_MIN_AREA_M2[t.role])
      .length,
    summitShareOfTiers: r3(Math.abs(regionArea({ outer: plan.tiers[0].outline, holes: [] })) / total),
    areaOfTarget: r3(total / target),
    problems: castleTierProblems(withCastleTierEarthworks(relief.earthworks, plan.tiers), (a, b, minArea) =>
      regionsOverlap([{ outer: a, holes: [] }], [{ outer: b, holes: [] }], minArea)
    ),
    components: components.length,
    unplaced: placing.unplaced.map(id => components.find(c => c.id === id)!.kind),
    meetsTierCount: plan.tiers.length >= least && plan.tiers.length <= most,
    ms: Math.round(ms)
  };
}

function measure(spec: Spec, seed: string, checkFrame: boolean): H6Case {
  const { doc, ms } = generateFort(spec, seed, 1);
  const relief = doc.environment?.relief,
    rock = strongholdRock(doc),
    castle = doc.environment?.features[CASTLE_FEATURE_ID],
    height = vectorTerrain(doc).heightAt,
    summary = doc.context.fortStronghold,
    metrics = evaluateStrongholdReliefMetrics(doc),
    redesign = evaluateFortSiteRedesignMetrics(doc),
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
    unreachableDiagnostic: diagnostics.includes("fort-castle-unreachable"),
    generateMs: Math.round(ms),
    reliefJsonChars: relief ? JSON.stringify(relief).length : 0,
    terrainFloats: mesh ? mesh.points.length * 3 : 0,
    renderMs: Math.round(renderMs),
    ...(castle ? { castleCenterOffsetMeters: r1(redesign.castleCenterOffsetMeters) } : {}),
    orphanAccessLegs: redesign.orphanAccessLegs,
    steepNonApproachRoads: redesign.steepNonApproachRoads,
    steepCampBuildings: redesign.steepCampBuildings,
    hasCircularTownDraft: redesign.hasCircularTownDraft
  };
  if (castle && doc.site) row.castleInDomain = containsRegion(doc.site.domain, polygonCentroid(castle.boundary.outer));
  if (rock && relief) {
    const natural = naturalHeightFunction(relief);
    row.guardedArcShare = r3(guardedArcShare(rock.brow, polygonCentroid(rock.brow), natural));
    if (castle) {
      // A stepped castle's tiers below the summit stand on its way up, off the brow by design (stepped castle §3.2): its
      // summit's floor is what must stand on the rock.
      const tiers = castleTiersFromEarthworks(relief.earthworks),
        held = tiers.length > 1 ? { outer: tiers[0].outline, holes: [] } : castle.boundary,
        area = Math.abs(regionArea(held)),
        onRock = regionBoolean([held], [{ outer: rock.brow, holes: [] }], "intersection");
      row.castleOnRockShare = r3(onRock.reduce((sum, p) => sum + Math.abs(regionArea(p)), 0) / area);
    }
  }
  if (castle) measureTiers(doc, row, height, relief ? naturalHeightFunction(relief) : undefined);
  if (castle && rock) measureTierPlan(doc, row);
  if (summary && rock && castle && row.tierCount !== undefined) {
    const t = TIER_TARGETS[summary.reliefClass];
    row.meetsTierCount = row.tierCount >= t.tiers[0] && row.tierCount <= t.tiers[1];
    row.meetsInnerClimb = (row.castleInnerClimbMeters ?? 0) <= t.innerClimb;
    if (row.castleOuterClimbMeters !== undefined)
      row.meetsOuterClimb = row.castleOuterClimbMeters <= OUTER_CLIMB_BUDGET;
    row.meetsTierStep = (row.maxTierStepMeters ?? 0) <= MAX_TIER_STEP;
    row.meetsFoundation = (row.maxFoundationMeters ?? 0) <= MAX_FOUNDATION;
    if (row.summitAreaShare !== undefined && summary.archetype !== "mesa")
      row.meetsSummitShare = row.summitAreaShare >= SUMMIT_SHARE[0] && row.summitAreaShare <= SUMMIT_SHARE[1];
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

const stat = (vs: number[]) =>
  vs.length ? { min: Math.min(...vs), median: r1(median(vs)), max: Math.max(...vs) } : undefined;

/** Stepped castle §11 over the forts on a rock mass, by relief class (P0 baseline). */
function steppedSummary(cases: H6Case[]) {
  const onRock = cases.filter(c => c.rock && c.castle && c.reliefClass && c.tierCount !== undefined);
  const count = (rows: H6Case[], key: keyof H6Case) => ({
    judged: rows.filter(c => c[key] !== undefined).length,
    met: rows.filter(c => c[key] === true).length
  });
  const planned = onRock.filter(c => c.plan);
  return {
    plan: (["hill", "upland", "mountain"] as const).map(cls => {
      const rows = planned.filter(c => c.reliefClass === cls);
      return {
        reliefClass: cls,
        cases: rows.length,
        tierCount: rows.filter(c => c.plan!.meetsTierCount).length,
        tierCounts: Object.fromEntries(
          [...new Set(rows.map(c => c.plan!.tierCount))]
            .sort()
            .map(n => [n, rows.filter(c => c.plan!.tierCount === n).length])
        ),
        allPlaced: rows.filter(c => !c.plan!.unplaced.length).length,
        unplaced: rows.reduce((n, c) => n + c.plan!.unplaced.length, 0),
        components: rows.reduce((n, c) => n + c.plan!.components, 0),
        withProblems: rows.filter(c => c.plan!.problems.length).length,
        withCorridors: rows.filter(c => c.plan!.corridors).length,
        withSmallTiers: rows.filter(c => c.plan!.smallTiers).length,
        stops: Object.fromEntries(
          [...new Set(rows.map(c => c.plan!.stop))].map(s => [s, rows.filter(c => c.plan!.stop === s).length])
        ),
        innerClimbMeters: stat(rows.map(c => c.plan!.innerClimbMeters)),
        maxStepMeters: stat(rows.map(c => c.plan!.maxStepMeters)),
        summitShareOfTiers: stat(rows.map(c => c.plan!.summitShareOfTiers)),
        areaOfTarget: stat(rows.map(c => c.plan!.areaOfTarget)),
        ms: stat(rows.map(c => c.plan!.ms))
      };
    }),
    castleOffRock: cases.filter(c => c.rock && (c.castleOnRockShare ?? 0) < 0.9).length,
    unreachableDiagnostics: cases.filter(c => c.unreachableDiagnostic).length,
    maxCastleRenderFloats: Math.max(0, ...cases.map(c => c.castleRenderFloats ?? 0)),
    multiBranchCount: onRock.filter(c => c.multiBranch).length,
    multiBranchRate: (() => {
      const eligible = onRock.filter(
        c =>
          (c.reliefClass === "upland" || c.reliefClass === "mountain") &&
          ["summit-crag", "ridge-crest", "spur-fort", "mountain-pass"].includes(c.archetype ?? "")
      );
      return {
        eligible: eligible.length,
        met: eligible.filter(c => c.multiBranch).length,
        rate: eligible.length ? r3(eligible.filter(c => c.multiBranch).length / eligible.length) : 0
      };
    })(),
    byClass: (["hill", "upland", "mountain"] as const).map(cls => {
      const rows = onRock.filter(c => c.reliefClass === cls),
        values = (key: keyof H6Case) => rows.map(c => c[key]).filter((v): v is number => typeof v === "number");
      return {
        reliefClass: cls,
        cases: rows.length,
        tierCounts: Object.fromEntries(
          [...new Set(rows.map(c => c.tierCount!))].sort().map(n => [n, rows.filter(c => c.tierCount === n).length])
        ),
        tierCount: count(rows, "meetsTierCount"),
        innerClimb: count(rows, "meetsInnerClimb"),
        outerClimb: count(rows, "meetsOuterClimb"),
        tierStep: count(rows, "meetsTierStep"),
        foundation: count(rows, "meetsFoundation"),
        summitShare: count(rows, "meetsSummitShare"),
        castleInnerClimbMeters: stat(values("castleInnerClimbMeters")),
        castleOuterClimbMeters: stat(values("castleOuterClimbMeters")),
        maxFoundationMeters: stat(values("maxFoundationMeters")),
        maxTerraceMeters: stat(values("maxTerraceMeters")),
        maxSkirtMeters: stat(values("maxSkirtMeters")),
        courtCutMeters: stat(values("courtCutMeters")),
        courtFillMeters: stat(values("courtFillMeters")),
        castleRenderFloats: stat(values("castleRenderFloats"))
      };
    })
  };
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
      maxRenderMs: Math.max(0, ...cases.map(c => c.renderMs)),
      redesign: {
        castleCenterOffsetMeters: stat(
          cases.map(c => c.castleCenterOffsetMeters).filter((v): v is number => typeof v === "number")
        ),
        orphanAccessCases: cases.filter(c => c.orphanAccessLegs > 0).length,
        orphanAccessLegsTotal: cases.reduce((n, c) => n + c.orphanAccessLegs, 0),
        steepNonApproachRoadCases: cases.filter(c => c.steepNonApproachRoads > 0).length,
        steepCampBuildingCases: cases.filter(c => c.steepCampBuildings > 0).length,
        circularTownDraftCases: cases.filter(c => c.hasCircularTownDraft).length
      },
      stepped: steppedSummary(cases)
    };
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ summary, failures, cases }, null, 1)}\n`);
  },
  7_200_000
);
