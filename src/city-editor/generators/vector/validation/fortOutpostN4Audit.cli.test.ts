/**
 * N4-0 of the scattered castle (docs/plan/ce-meshless-fort-scattered-castle.md §9): how many gates, small wards and
 * watch towers the way up of today's stepped castles would take (§3, §4), without changing what is generated.
 *
 *   CE_FORT_OUTPOST_N4_OUT=docs/analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.json \
 *     npx vitest run src/city-editor/generators/vector/validation/fortOutpostN4Audit.cli.test.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { CASTLE_FEATURE_ID, castleApproachExclusion } from "@/city-editor/generators/vector/generation/castle";
import {
  type CastleOutpostSearchInput,
  chooseCastleOutposts,
  searchCastleOutposts
} from "@/city-editor/generators/vector/generation/castleOutposts";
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
