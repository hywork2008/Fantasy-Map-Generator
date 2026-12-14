/**
 * Steep-stronghold H4 audit (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §8, §9, §15): generates whole forts
 * on the routes of the H3 audit and follows the castle's ascent road (`feature:castle:approach`) over the finished
 * ground: whether it reaches the town's roads, how steep it runs (the cart, mule and stair shares of its length),
 * whether it climbs a cliff, how the curtain keeps to the brow, and the gate approach rules (`checkFortApproach`).
 * Runs only when `CE_FORT_RELIEF_H4_OUT` is set; `CE_FORT_RELIEF_H4_SEEDS` sets the seeds per case (default 3).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import gothengsfeld from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import hrafjorni from "@/city-editor/data/fixtures/hrafjorni-shore-corner-20261130.json";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID, vectorFortApproachPlan } from "@/city-editor/generators/vector/generation/castle";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";

const OUT = process.env.CE_FORT_RELIEF_H4_OUT;
const SEEDS = Number(process.env.CE_FORT_RELIEF_H4_SEEDS ?? 3);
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

function generateFort(spec: H3Spec, seed: string, frameScale: number): { doc: VectorCityDocument; ms: number } {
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

/** Grades the ascent is measured against (§8.1): a cart road, a mule track, a walk; steeper is a stair. */
const CART = 0.1,
  MULE = 0.18,
  WALK = 0.35,
  /** A rise this steep over one sampling step is a cliff, not a stair (45°). */
  CLIFF = 1;
const STEP_METERS = 4;

interface H4Case {
  route: Route;
  fortTerrain: FortTerrainSetting;
  population: number;
  seed: string;
  ms: number;
  rock: boolean;
  castleOnRockShare?: number;
  riseMeters?: number;
  ascent: boolean;
  /** The ascent's far end lies on another road. */
  connected: boolean;
  ascentLengthMeters?: number;
  /** Height the ascent climbs, gate over its far end. */
  ascentClimbMeters?: number;
  /** Steepest grade over 20 m of the ascent. */
  maxGrade20?: number;
  cartShare?: number;
  muleShare?: number;
  walkShare?: number;
  stairShare?: number;
  cliffSteps?: number;
  /** The steepest step off any bridge, and how far from the gate it lies. */
  worstGrade?: number;
  worstAtMeters?: number;
  /** Share of the curtain's ring within 12 m of the brow (inside it). */
  curtainOnBrowShare?: number;
  approachViolations: number;
  approachMode?: string;
  validationErrors: number;
  wallWaterViolations: number;
}

function ascentProfile(line: Point[], height: (p: Point) => number, spanned: (p: Point) => boolean) {
  const samples: { p: Point; s: number; h: number }[] = [];
  let s = 0;
  for (let i = 0; i < line.length; i++) {
    if (i > 0) {
      const a = line[i - 1],
        b = line[i],
        d = Math.hypot(b[0] - a[0], b[1] - a[1]),
        n = Math.max(1, Math.ceil(d / STEP_METERS));
      for (let k = 1; k <= n; k++) {
        const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        samples.push({ p, s: s + (d * k) / n, h: height(p) });
      }
      s += d;
    } else samples.push({ p: line[0], s: 0, h: height(line[0]) });
  }
  const bins = { cart: 0, mule: 0, walk: 0, stair: 0 };
  let cliffSteps = 0,
    maxGrade20 = 0,
    worst = { grade: 0, at: 0 };
  for (let i = 1; i < samples.length; i++) {
    const ds = samples[i].s - samples[i - 1].s;
    // A bridge or a viaduct carries the road over the ground it spans.
    if (ds <= 0 || spanned(samples[i].p) || spanned(samples[i - 1].p)) continue;
    const g = Math.abs(samples[i].h - samples[i - 1].h) / ds;
    // A step is read over a stride of at least `STEP_METERS`: the short chords round a turn would read a bump of
    // the ground's sampling as a cliff.
    let k = i;
    while (k < samples.length - 1 && samples[k].s - samples[i - 1].s < STEP_METERS && !spanned(samples[k + 1].p)) k++;
    const stride = samples[k].s - samples[i - 1].s,
      stepGrade = stride >= STEP_METERS - 1e-6 ? Math.abs(samples[k].h - samples[i - 1].h) / stride : 0;
    if (stepGrade > worst.grade) worst = { grade: stepGrade, at: samples[k].s };
    if (stepGrade > CLIFF) cliffSteps++;
    if (g <= CART + 0.005) bins.cart += ds;
    else if (g <= MULE + 0.005) bins.mule += ds;
    else if (g <= WALK + 0.005) bins.walk += ds;
    else bins.stair += ds;
    let j = i;
    while (j < samples.length - 1 && samples[j].s - samples[i - 1].s < 20 && !spanned(samples[j + 1].p)) j++;
    const span = samples[j].s - samples[i - 1].s;
    if (span >= 16) maxGrade20 = Math.max(maxGrade20, Math.abs(samples[j].h - samples[i - 1].h) / span);
  }
  return { length: s, bins, cliffSteps, maxGrade20, worst, climb: samples[0].h - samples.at(-1)!.h };
}

function measureCase(spec: H3Spec, seed: string): H4Case {
  const { doc, ms } = generateFort(spec, seed, 1);
  const rock = strongholdRock(doc),
    castle = doc.environment?.features[CASTLE_FEATURE_ID],
    height = vectorTerrain(doc).heightAt,
    approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  const row: H4Case = {
    route: spec.route,
    fortTerrain: spec.fortTerrain,
    population: spec.population,
    seed,
    ms: Math.round(ms),
    rock: !!rock,
    ascent: !!approach,
    connected: false,
    approachViolations: 0,
    validationErrors: validateVectorDocument(doc).length,
    wallWaterViolations: detectWallWaterViolations(doc, 2.0).length
  };
  if (rock) {
    row.riseMeters = r1(rock.summitMeters - height(doc.site!.center));
    if (castle) {
      const area = Math.abs(regionArea(castle.boundary)),
        onRock = regionBoolean([castle.boundary], [{ outer: rock.brow, holes: [] }], "intersection");
      row.castleOnRockShare = r3(onRock.reduce((sum, p) => sum + Math.abs(regionArea(p)), 0) / area);
    }
    const curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`];
    if (curtain) {
      const ring = samplePath(curtain).map(s => s.point),
        near = ring.filter(p => {
          let best = Infinity;
          for (let i = 0; i < rock.brow.length; i++) {
            const a = rock.brow[i],
              b = rock.brow[(i + 1) % rock.brow.length];
            best = Math.min(best, pointSegmentDistance(p, a, b));
          }
          return best <= 12;
        });
      row.curtainOnBrowShare = r3(near.length / ring.length);
    }
  }
  if (approach) {
    const line = samplePath(approach).map(s => s.point),
      end = line.at(-1)!,
      others = Object.values(doc.paths).filter(p => p.role === "road" && p.id !== approach.id);
    row.connected = others.some(road => {
      const pts = samplePath(road).map(s => s.point);
      return pts.some((p, i) => i > 0 && pointSegmentDistance(end, pts[i - 1], p) <= 3);
    });
    const plan = vectorFortApproachPlan(doc),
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
      // The gate's ditch is crossed by its bridge.
      ditch = plan?.ditch?.footprint,
      spanned = (p: Point) =>
        spans.some(([a, b]) => pointSegmentDistance(p, a, b) < 1.5) || (!!ditch && containsRegion([ditch], p));
    const profile = ascentProfile(line, height, spanned);
    row.worstGrade = r3(profile.worst.grade);
    row.worstAtMeters = r1(profile.worst.at);
    row.ascentLengthMeters = r1(profile.length);
    row.ascentClimbMeters = r1(profile.climb);
    row.maxGrade20 = r3(profile.maxGrade20);
    row.cartShare = r3(profile.bins.cart / profile.length);
    row.muleShare = r3(profile.bins.mule / profile.length);
    row.walkShare = r3(profile.bins.walk / profile.length);
    row.stairShare = r3(profile.bins.stair / profile.length);
    row.cliffSteps = profile.cliffSteps;
  }
  const geometry = fortApproachGeometry(doc);
  if (geometry) {
    row.approachViolations = checkFortApproach(geometry).length;
    row.approachMode = geometry.mode;
  }
  return row;
}

it.skipIf(!OUT)(
  "audits the stronghold's ascent road, curtain and gate approach on every route (steep-stronghold H4)",
  () => {
    const cases: H4Case[] = [];
    const failures: { route: Route; fortTerrain: FortTerrainSetting; seed: string; error: string }[] = [];
    for (const spec of SPECS)
      for (let i = 0; i < SEEDS; i++) {
        const seed = `h3-${spec.route}-${spec.fortTerrain}-${spec.population}-${i}`;
        try {
          cases.push(measureCase(spec, seed));
        } catch (error) {
          failures.push({ route: spec.route, fortTerrain: spec.fortTerrain, seed, error: String(error) });
        }
      }
    const groups = new Map<string, H4Case[]>();
    for (const c of cases) {
      const key = `${c.route}/${c.fortTerrain}/${c.population}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    const mean = (vs: number[]) => (vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0);
    const summary = [...groups].map(([key, rows]) => ({
      key,
      cases: rows.length,
      connected: rows.filter(r => r.connected).length,
      meanRiseMeters: r1(mean(rows.map(r => r.riseMeters ?? 0))),
      meanClimbMeters: r1(mean(rows.map(r => r.ascentClimbMeters ?? 0))),
      meanLengthMeters: r1(mean(rows.map(r => r.ascentLengthMeters ?? 0))),
      maxGrade20: r3(Math.max(0, ...rows.map(r => r.maxGrade20 ?? 0))),
      meanStairShare: r3(mean(rows.map(r => r.stairShare ?? 0))),
      cliffCases: rows.filter(r => (r.cliffSteps ?? 0) > 0).length,
      minCastleOnRockShare: r3(Math.min(1, ...rows.map(r => r.castleOnRockShare ?? 1))),
      meanCurtainOnBrowShare: r3(mean(rows.map(r => r.curtainOnBrowShare ?? 0))),
      approachViolations: rows.reduce((s, r) => s + r.approachViolations, 0),
      invalid: rows.filter(r => r.validationErrors > 0).length,
      wallWater: rows.filter(r => r.wallWaterViolations > 0).length,
      meanMs: Math.round(mean(rows.map(r => r.ms)))
    }));
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ seeds: SEEDS, summary, failures, cases }, null, 2)}\n`);
  },
  3_600_000
);
