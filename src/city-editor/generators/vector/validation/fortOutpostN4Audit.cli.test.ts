/**
 * N4-0 of the scattered castle (docs/plan/ce-meshless-fort-scattered-castle.md §9): how many gates, small wards and
 * watch towers the way up of today's stepped castles would take (§3, §4), without changing what is generated.
 *
 *   CE_FORT_OUTPOST_N4_OUT=docs/analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.json \
 *     npx vitest run src/city-editor/generators/vector/validation/fortOutpostN4Audit.cli.test.ts
 *
 * N4-2 (§8): the outposts the generation lays, measured on the generated document (`CE_FORT_OUTPOST_N4_2_OUT`), against
 * the N4-0 record's generation time (`CE_FORT_OUTPOST_N4_BASELINE`, the N4-0 JSON). N4-4 runs the same with the outposts as
 * they are drawn (§7, N4-3): the gates drawn against those the way up passes, the walls' feet against the ground, the
 * drawn walls over still water, the `castle-outpost-orphan` warnings and the time to lay them out.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import {
  CASTLE_FEATURE_ID,
  castleApproachExclusion,
  castleOutpostSearchInput
} from "@/city-editor/generators/vector/generation/castle";
import {
  type CastleOutpostSearchInput,
  castleOutpostGateWings,
  castleOutpostsFromEarthworks,
  chooseCastleOutposts,
  searchCastleOutposts
} from "@/city-editor/generators/vector/generation/castleOutposts";
import {
  castleOutpostWarnings,
  vectorCastleOutposts
} from "@/city-editor/generators/vector/generation/castleOutpostWorks";
import { castleTiersFromEarthworks } from "@/city-editor/generators/vector/generation/castleTiers";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortReliefClass, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { detectWallWaterViolations } from "@/city-simulator/core/ceImportVerify";
import { validateVectorDocument } from "./document";
import { checkFortApproach, fortApproachGeometry } from "./fortApproach";

const OUT = process.env.CE_FORT_OUTPOST_N4_OUT;
const SEEDS = Number(process.env.CE_FORT_OUTPOST_N4_SEEDS ?? 2);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

type Route = "plain" | "river" | "coast";

const LANDFORMS: { fortTerrain: FortTerrainSetting; route: Route }[] = [
  { fortTerrain: "spur-fort", route: "plain" },
  { fortTerrain: "summit-crag", route: "plain" },
  { fortTerrain: "ridge-crest", route: "plain" },
  { fortTerrain: "mountain-pass", route: "plain" },
  { fortTerrain: "escarpment-edge", route: "plain" },
  { fortTerrain: "crag-and-tail", route: "plain" },
  { fortTerrain: "cuesta-crest", route: "plain" },
  { fortTerrain: "mesa", route: "plain" },
  { fortTerrain: "pinnacle", route: "plain" },
  { fortTerrain: "river-bend", route: "river" },
  { fortTerrain: "coastal-headland", route: "coast" }
];
const CLASSES: FortReliefClass[] = ["upland", "mountain"];

/** The design's thresholds (§3.2, §4), and others to weigh them against. */
const VARIANTS: { name: string; tuning: CastleOutpostSearchInput["tuning"]; ungraded?: boolean }[] = [
  { name: "adopted", tuning: undefined },
  /** The ground before the way up's roadbed is graded. */
  { name: "adopted-ungraded", tuning: undefined, ungraded: true },
  {
    name: "initial-design",
    tuning: { gate: { maxRoadGrade: 0.25, maxCutMeters: 3, maxFillMeters: 3 }, order: "score" },
    ungraded: true
  },
  { name: "adopted+long-stretch", tuning: { stretch: { maxMeters: 700 } } }
];

function generate(seed: string, fortTerrain: FortTerrainSetting, fortRelief: FortReliefClass, route: Route) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(250),
    historicalPeriod: "highMedieval",
    fortTerrain,
    fortRelief,
    elevationRelief: 1,
    forestSettings: { version: 1, mode: "surroundings", density: "standard" }
  };
  const water =
    route === "river" ? { rivers: ["meander"] } : route === "coast" ? { coast: "bay", rivers: [] } : { rivers: [] };
  settings.config = withPortTargets({
    ...settings.config,
    ...(water as Partial<GenerationSettings["config"]>),
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1, frameScale: 1 };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed,
      targetPopulation: 250,
      mode: "medieval-facilities",
      frameScale: 1
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  return dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
}

/** The outpost search's input from a generated fort: its way up from the gate, the ground under the road's grading. */
function outpostInput(doc: VectorCityDocument): CastleOutpostSearchInput | undefined {
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`],
    feature = doc.environment?.features[CASTLE_FEATURE_ID],
    relief = doc.environment?.relief;
  if (!approach || !feature || !relief) return undefined;
  let route = samplePath(approach).map(s => s.point);
  const centre = polygonCentroid(feature.boundary.outer),
    d = (p: Point) => Math.hypot(p[0] - centre[0], p[1] - centre[1]);
  if (d(route[0]) > d(route.at(-1)!)) route = route.reverse();
  const ungraded: VectorCityDocument = {
      ...doc,
      environment: {
        ...doc.environment!,
        relief: {
          ...relief,
          earthworks: relief.earthworks.filter(w => w.id !== `${CASTLE_FEATURE_ID}:approach-grade`)
        }
      }
    },
    terrain = vectorTerrain(ungraded),
    obstacles = [feature.boundary.outer, ...castleApproachExclusion(doc).map(p => p.outer)];
  let worksEnd = 0,
    walked = 0;
  for (let i = 1; i < route.length; i++) {
    walked += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
    if (walked > 200) break;
    if (obstacles.some(o => pointInPolygon(route[i], o))) worksEnd = walked;
  }
  return {
    route,
    ground: terrain.heightAt,
    blocked: p => terrain.waterAt(p) !== null,
    obstacles,
    roads: Object.values(doc.paths)
      .filter(p => p.role === "road" && p.id !== approach.id)
      .map(p => samplePath(p).map(s => s.point)),
    worksEndMeters: worksEnd
  };
}

const median = (vs: number[]) => {
  if (!vs.length) return 0;
  const s = [...vs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const r1 = (v: number) => Math.round(v * 10) / 10;

it.skipIf(!OUT)(
  "counts the outposts the way up of today's stepped castles would take (scattered castle N4-0)",
  () => {
    const cases: Record<string, unknown>[] = [],
      failures: { seed: string; error: string }[] = [];
    for (const landform of LANDFORMS)
      for (const reliefClass of CLASSES)
        for (let i = 0; i < SEEDS; i++) {
          const seed = `n4-${landform.fortTerrain}-${reliefClass}-${i}`;
          try {
            const t0 = performance.now(),
              doc = generate(seed, landform.fortTerrain, reliefClass, landform.route),
              generateMs = performance.now() - t0,
              rock = strongholdRock(doc),
              tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []),
              cls = doc.context.fortStronghold?.reliefClass,
              input = outpostInput(doc),
              eligible = !!rock && tiers.length >= 2 && !rock.access?.length && !!input && cls !== "hill";
            const row: Record<string, unknown> = {
              seed,
              archetype: doc.context.fortStronghold?.archetype,
              reliefClass: cls,
              rock: !!rock,
              tiers: tiers.length,
              eligible,
              generateMs: Math.round(generateMs)
            };
            if (input && cls) {
              const variants: Record<string, unknown> = {};
              for (const variant of VARIANTS) {
                const tuned = {
                    ...input,
                    tuning: variant.tuning,
                    ...(variant.ungraded ? {} : { ground: vectorTerrain(doc).heightAt })
                  },
                  t1 = performance.now(),
                  search = searchCastleOutposts(tuned),
                  choice = chooseCastleOutposts(search, tuned, cls),
                  searchMs = Math.round(performance.now() - t1),
                  result = {
                    searchMs,
                    stretch: {
                      fromMeters: r1(search.stretch.fromMeters),
                      toMeters: r1(search.stretch.toMeters),
                      climbMeters: r1(search.stretch.climbMeters)
                    },
                    gateCandidates: search.gates.length,
                    wardCandidates: search.wards.length,
                    passes: choice.outposts.filter(o => o.kind !== "tower").length,
                    wards: choice.outposts.filter(o => o.kind === "ward").length,
                    towers: choice.outposts.filter(o => o.kind === "tower").length,
                    gatesPassed: choice.gatesPassed,
                    climbShare: Math.round(choice.climbShare * 100) / 100,
                    stretchGrade:
                      Math.round(
                        (search.stretch.climbMeters /
                          Math.max(1, search.stretch.toMeters - search.stretch.fromMeters)) *
                          100
                      ) / 100,
                    steepestBetween: Math.round(choice.steepestBetween * 100) / 100
                  };
                variants[variant.name] =
                  variant.name === "adopted"
                    ? {
                        ...result,
                        rejected: search.rejected,
                        outposts: choice.outposts.map(o => ({
                          kind: o.kind,
                          atMeters: r1(o.fromMeters),
                          levelMeters: r1(o.levelMeters),
                          score: r1(o.score)
                        }))
                      }
                    : result;
              }
              // The finished road (its grading included) over the guarded stretch: its steepest 8 m.
              const finished = vectorTerrain(doc).heightAt,
                stretch = (variants.adopted as { stretch: { fromMeters: number; toMeters: number } }).stretch,
                road = samplePath(doc.paths[`${CASTLE_FEATURE_ID}:approach`]);
              let finishedMaxGrade = 0;
              const along = (d0: number) => {
                const at = road.find(q => q.distance >= d0) ?? road.at(-1)!;
                return at;
              };
              for (let d0 = 0; d0 + 8 <= stretch.toMeters; d0 += 2) {
                const a = along(d0),
                  b = along(d0 + 8);
                if (b.distance - a.distance < 4) continue;
                finishedMaxGrade = Math.max(
                  finishedMaxGrade,
                  Math.abs(finished(a.point) - finished(b.point)) / (b.distance - a.distance)
                );
              }
              Object.assign(row, {
                finishedMaxGrade: Math.round(finishedMaxGrade * 100) / 100,
                routeMeters: r1(samplePath(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).at(-1)!.distance),
                worksEndMeters: r1(input.worksEndMeters),
                variants
              });
            }
            cases.push(row);
          } catch (error) {
            failures.push({ seed, error: String(error) });
          }
        }
    type Result = Record<string, number> & { stretch: { fromMeters: number; toMeters: number } };
    const byClass = (variant: string) =>
      CLASSES.map(cls => {
        const rows = cases
            .filter(c => c.eligible && c.reliefClass === cls)
            .map(c => (c.variants as Record<string, Result>)[variant]),
          least = cls === "mountain" ? 2 : 1;
        return {
          reliefClass: cls,
          eligible: rows.length,
          leastPasses: least,
          withLeastPasses: rows.filter(r => r.passes >= least).length,
          medianPasses: median(rows.map(r => r.passes)),
          medianGatesPassed: median(rows.map(r => r.gatesPassed)),
          medianClimbShare: median(rows.map(r => r.climbShare)),
          medianStretchMeters: r1(median(rows.map(r => r.stretch.toMeters - r.stretch.fromMeters))),
          withGateCandidates: rows.filter(r => r.gateCandidates > 0).length,
          withWardCandidates: rows.filter(r => r.wardCandidates > 0).length,
          wards: rows.reduce((n, r) => n + r.wards, 0),
          towers: rows.reduce((n, r) => n + r.towers, 0),
          steepGuardedStretches: rows.filter(r => r.stretchGrade > 0.55).length,
          withLeastPassesBesideSteep: rows.filter(r => r.stretchGrade <= 0.55 && r.passes >= least).length,
          maxSteepestBetween: Math.max(0, ...rows.map(r => r.steepestBetween)),
          medianSearchMs: median(rows.map(r => r.searchMs)),
          maxSearchMs: Math.max(0, ...rows.map(r => r.searchMs))
        };
      });
    const rejected: Record<string, number> = {};
    for (const c of cases.filter(c => c.eligible))
      for (const [k, v] of Object.entries(
        ((c.variants as Record<string, { rejected: Record<string, number> }>).adopted.rejected as Record<
          string,
          number
        >) ?? {}
      ))
        rejected[k] = (rejected[k] ?? 0) + v;
    const summary = {
      seeds: SEEDS,
      cases: cases.length,
      failures: failures.length,
      eligible: cases.filter(c => c.eligible).length,
      ineligible: cases.filter(c => !c.eligible).map(c => `${c.seed} (${c.reliefClass}, tiers ${c.tiers})`),
      byVariant: Object.fromEntries(VARIANTS.map(v => [v.name, byClass(v.name)])),
      rejected,
      medianGenerateMs: median(cases.map(c => c.generateMs as number))
    };
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ summary, failures, cases }, null, 1)}\n`);
  },
  7_200_000
);

const OUT_N4_2 = process.env.CE_FORT_OUTPOST_N4_2_OUT;
const BASELINE = process.env.CE_FORT_OUTPOST_N4_BASELINE;

/** Least distance from `p` to a ring's edge. */
function edgeDistance(p: Point, ring: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return best;
}

/** `line`'s points a metre apart. */
function everyMetre(line: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (line.length) out.push(line.at(-1)!);
  return out;
}

/** §8's measures of the outposts a generated fort holds. */
function measureOutposts(doc: VectorCityDocument) {
  const rock = strongholdRock(doc),
    tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []),
    cls = doc.context.fortStronghold?.reliefClass,
    input = castleOutpostSearchInput(doc),
    eligible = !!rock && tiers.length >= 2 && !rock.access?.length && !!input && !!cls && cls !== "hill";
  if (!input || !cls) return { eligible };
  const terrain = vectorTerrain(doc),
    outposts = castleOutpostsFromEarthworks(doc.environment?.relief?.earthworks ?? [], input.route),
    passes = outposts.filter(o => o.kind !== "tower"),
    search = searchCastleOutposts(input),
    lowest = Math.min(...passes.map(o => o.levelMeters)),
    climbShare =
      passes.length && search.stretch.climbMeters > 0
        ? Math.max(0, Math.min(1, (search.stretch.topMeters - lowest) / search.stretch.climbMeters))
        : 0,
    stretchGrade = search.stretch.climbMeters / Math.max(1, search.stretch.toMeters - search.stretch.fromMeters),
    road = everyMetre(input.route).flatMap((p, i, a) =>
      i ? [[(a[i - 1][0] + p[0]) / 2, (a[i - 1][1] + p[1]) / 2] as Point, p] : [p]
    );
  let floorMismatch = 0;
  for (const o of passes)
    for (const p of road)
      if (pointInPolygon(p, o.outline) && Math.abs(terrain.heightAt(p) - o.levelMeters) > 0.3) floorMismatch++;
  const stillWater = (doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons),
    wallLines: Point[][] = [];
  let bypassable = 0,
    wingClash = 0;
  for (const o of outposts) {
    if (o.kind === "ward") wallLines.push([...o.outline, o.outline[0]]);
    const wings = castleOutpostGateWings(o, input);
    if (!wings) continue;
    if ("reason" in wings) {
      if (wings.reason === "bypass") bypassable++;
      else wingClash++;
    } else wallLines.push(...wings.wings);
  }
  let waterViolations = 0;
  for (const line of wallLines)
    for (const p of everyMetre(line))
      if (stillWater.some(w => pointInPolygon(p, w.outer) && edgeDistance(p, w.outer) > 2)) waterViolations++;
  // As drawn (N4-3): each gate and ward's gates, the walls' feet on the ground (their footing 0.5 m aside), over water.
  const t0 = performance.now(),
    drawn = vectorCastleOutposts(doc),
    drawMs = Math.round(performance.now() - t0);
  let drawnGates = 0,
    wallFloat = 0,
    wallFloatMax = 0,
    drawnWaterViolations = 0;
  for (const { works } of drawn) {
    drawnGates += works.gates.length;
    for (const wall of works.walls) {
      const line = wall.closed ? [...wall.line, wall.line[0]] : wall.line;
      for (let i = 1; i < line.length; i++)
        for (const p of everyMetre([line[i - 1], line[i]])) {
          // Its skirt and footing reach this far down under the stretch.
          const float = wall.baseMeters - terrain.heightAt(p) - (wall.skirtsMeters[i - 1] ?? 0) - 0.5;
          if (float > 0) {
            wallFloat++;
            wallFloatMax = Math.max(wallFloatMax, float);
          }
          if (stillWater.some(w => pointInPolygon(p, w.outer) && edgeDistance(p, w.outer) > 2)) drawnWaterViolations++;
        }
    }
  }
  const geometry = fortApproachGeometry(doc);
  return {
    eligible,
    reliefClass: cls,
    gates: outposts.filter(o => o.kind === "gate").length,
    wards: outposts.filter(o => o.kind === "ward").length,
    towers: outposts.filter(o => o.kind === "tower").length,
    passes: passes.length,
    routeGatesPassed: 1 + passes.reduce((n, o) => n + (o.kind === "ward" ? 2 : 1), 0),
    outpostClimbShare: Math.round(climbShare * 100) / 100,
    stretchGrade: Math.round(stretchGrade * 100) / 100,
    outpostFloorMismatch: floorMismatch,
    outpostBypassable: bypassable,
    outpostWingClash: wingClash,
    outpostWaterViolations: waterViolations,
    outpostGatesUndrawn: passes.reduce((n, o) => n + (o.kind === "ward" ? 2 : 1), 0) - drawnGates,
    outpostWallFloat: wallFloat,
    outpostWallFloatMaxMeters: Math.round(wallFloatMax * 100) / 100,
    outpostDrawnWaterViolations: drawnWaterViolations,
    outpostOrphans: castleOutpostWarnings(doc).length,
    outpostDrawMs: drawMs,
    validationErrors: validateVectorDocument(doc),
    approachViolations: geometry ? checkFortApproach(geometry).length : 0,
    wallWaterViolations: detectWallWaterViolations(doc, 2.0).length,
    outposts: outposts.map(o => ({ id: o.id, atMeters: r1(o.atMeters), levelMeters: r1(o.levelMeters), face: o.face }))
  };
}

it.skipIf(!OUT_N4_2)(
  "measures the outposts the generation lays on the way up and draws (scattered castle N4-2, N4-4)",
  () => {
    const baseline = BASELINE
        ? new Map(
            (JSON.parse(readFileSync(BASELINE, "utf8")).cases as { seed: string; generateMs: number }[]).map(c => [
              c.seed,
              c.generateMs
            ])
          )
        : new Map<string, number>(),
      cases: Record<string, unknown>[] = [],
      failures: { seed: string; error: string }[] = [];
    for (const landform of LANDFORMS)
      for (const reliefClass of CLASSES)
        for (let i = 0; i < SEEDS; i++) {
          const seed = `n4-${landform.fortTerrain}-${reliefClass}-${i}`;
          try {
            const t0 = performance.now(),
              doc = generate(seed, landform.fortTerrain, reliefClass, landform.route),
              generateMs = Math.round(performance.now() - t0);
            cases.push({
              seed,
              archetype: doc.context.fortStronghold?.archetype,
              generateMs,
              baselineMs: baseline.get(seed),
              ...measureOutposts(doc)
            });
          } catch (error) {
            failures.push({ seed, error: String(error) });
          }
        }
    type Row = ReturnType<typeof measureOutposts> & { generateMs: number; baselineMs?: number };
    const rows = cases as unknown as Row[],
      byClass = CLASSES.map(cls => {
        const all = rows.filter(r => r.eligible && "reliefClass" in r && r.reliefClass === cls) as Extract<
            Row,
            { passes: number }
          >[],
          counted = all.filter(r => r.stretchGrade <= 0.55),
          least = cls === "mountain" ? 2 : 1;
        return {
          reliefClass: cls,
          eligible: all.length,
          steepGuardedStretches: all.length - counted.length,
          counted: counted.length,
          leastPasses: least,
          withLeastPasses: counted.filter(r => r.passes >= least).length,
          medianRouteGatesPassed: median(counted.map(r => r.routeGatesPassed)),
          medianClimbShare: median(counted.map(r => r.outpostClimbShare)),
          gates: all.reduce((n, r) => n + r.gates, 0),
          wards: all.reduce((n, r) => n + r.wards, 0),
          towers: all.reduce((n, r) => n + r.towers, 0)
        };
      }),
      measured = rows.filter(r => "passes" in r) as Extract<Row, { passes: number }>[],
      timed = rows.filter(r => r.baselineMs),
      summary = {
        seeds: SEEDS,
        cases: cases.length,
        failures: failures.length,
        byClass,
        outpostFloorMismatch: measured.reduce((n, r) => n + r.outpostFloorMismatch, 0),
        outpostBypassable: measured.reduce((n, r) => n + r.outpostBypassable, 0),
        outpostWingClash: measured.reduce((n, r) => n + r.outpostWingClash, 0),
        outpostWaterViolations: measured.reduce((n, r) => n + r.outpostWaterViolations, 0),
        outpostGatesUndrawn: measured.reduce((n, r) => n + r.outpostGatesUndrawn, 0),
        outpostWallFloat: measured.reduce((n, r) => n + r.outpostWallFloat, 0),
        outpostWallFloatMaxMeters: Math.max(0, ...measured.map(r => r.outpostWallFloatMaxMeters)),
        outpostDrawnWaterViolations: measured.reduce((n, r) => n + r.outpostDrawnWaterViolations, 0),
        outpostOrphans: measured.reduce((n, r) => n + r.outpostOrphans, 0),
        maxOutpostDrawMs: Math.max(0, ...measured.map(r => r.outpostDrawMs)),
        validationErrors: measured.reduce((n, r) => n + r.validationErrors.length, 0),
        validationErrorCodes: [...new Set(measured.flatMap(r => r.validationErrors))],
        approachViolations: measured.reduce((n, r) => n + r.approachViolations, 0),
        wallWaterViolations: measured.reduce((n, r) => n + r.wallWaterViolations, 0),
        medianGenerateMs: median(rows.map(r => r.generateMs)),
        medianBaselineMs: median(timed.map(r => r.baselineMs!)),
        medianGenerateRatio: Math.round(median(timed.map(r => r.generateMs / r.baselineMs!)) * 100) / 100
      };
    mkdirSync(dirname(OUT_N4_2!), { recursive: true });
    writeFileSync(OUT_N4_2!, `${JSON.stringify({ summary, failures, cases }, null, 1)}\n`);
  },
  7_200_000
);
