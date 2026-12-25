import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { withPortTargets } from "@/city-editor/generators/site/siteConfig";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { fitVectorCastlePlan } from "./castleCourt";
import { vectorCastleGlacis } from "./castleGlacis";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { castleCurtainInset, vectorCastleProfile } from "./castleProfile";
import { dispatchVectorGeneration } from "./dispatch";
import { vectorInputFromEditor } from "./editorInput";
import { DEFAULT_VECTOR_GENERATION } from "./pipeline";
import { DEFAULT_VECTOR_URBAN } from "./urban";
import { vectorWallChoice } from "./wallShape";

/** The standalone editor's frame (VectorEditorPage): the site is planned for the population inside it. */
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
const POPULATIONS = (process.env.CE_CASTLE_POPULATIONS ?? "300,1000,3000,10000").split(",").map(Number);
const PERIODS = (process.env.CE_CASTLE_PERIODS ?? "earlyMedieval,highMedieval,lateMedieval,ageOfExploration").split(
  ","
) as ("earlyMedieval" | "highMedieval" | "lateMedieval" | "ageOfExploration")[];
const RELIEF = process.env.CE_CASTLE_RELIEF?.split(":");
const SEEDS = Array.from({ length: Number(process.env.CE_CASTLE_SEEDS ?? 8) }, (_, i) => `c0-${i}`);

const ring = (doc: VectorCityDocument, id: string): Point[] | undefined => {
  const path = doc.paths[id];
  if (!path) return undefined;
  const points = samplePath(path).map(s => s.point);
  return Math.hypot(points[0][0] - points.at(-1)![0], points[0][1] - points.at(-1)![1]) < 1e-6
    ? points.slice(0, -1)
    : points;
};
const area = (points: Point[]) => Math.abs(polygonArea(points));
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
/** Share of `polygon`'s vertices outside `outer`. */
const outside = (polygon: Point[], outer: Point[]) => polygon.filter(p => !pointInPolygon(p, outer)).length;

function observe(population: number, period: string, seed: string, citadel: boolean) {
  const settings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(population),
    historicalPeriod: period as "highMedieval",
    // Natural relief (CE_CASTLE_RELIEF=dome:3 or dome:3:spur): preset, scale and landform.
    ...(RELIEF
      ? {
          elevationPreset: RELIEF[0] as "dome",
          elevationRelief: Number(RELIEF[1]),
          ...(RELIEF[2] ? { terrainField: { template: RELIEF[2] as "spur" } } : {})
        }
      : {}),
    // A wall shape (CE_CASTLE_WALLSHAPE=bastioned) and a castle moat (CE_CASTLE_MOAT=1), as the city settings set them.
    ...(process.env.CE_CASTLE_WALLSHAPE ? { wallShape: process.env.CE_CASTLE_WALLSHAPE as "bastioned" } : {}),
    ...(process.env.CE_CASTLE_MOAT ? { moats: { castle: true } } : {})
  };
  // The city settings panel with the rivers set to none: the port follows the waters (`withPortTargets`).
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    features: {
      ...settings.config.features,
      citadel,
      // A fort (FMG's `fort` burg group): a castle with no town wall and no plaza (CE_CASTLE_FORT=1).
      ...(process.env.CE_CASTLE_FORT ? { walls: false, plaza: false } : {})
    }
  });
  const row: Record<string, unknown> = { population, period, seed, citadel };
  const started = performance.now();
  try {
    const input = vectorInputFromEditor({ settings, seed, frame: FRAME, lotOccupancy: 1 });
    input.context.targetPopulation = population;
    const wall = vectorWallChoice(settings, seed, input.context.historicalPeriod, FRAME.extentMeters);
    row.wall = wall.wall;
    if (wall.settlement) Object.assign(row, { settlement: wall.settlement, garrison: wall.castle?.garrison });
    const hub = input.site!.center;
    row.siteRadius = round(
      Math.max(...input.site!.domain.flatMap(d => d.outer.map(p => Math.hypot(p[0] - hub[0], p[1] - hub[1])))),
      0
    );
    // As the generation panel does: a fort is the compound engine's, its castle, camp and huts housing every person
    // (docs/plan/ce-meshless-burg-group-generation.md G2).
    const doc = dispatchVectorGeneration(input, {
      kind: "city",
      settings: { ...DEFAULT_VECTOR_GENERATION, seed, ...wall },
      urban: { ...DEFAULT_VECTOR_URBAN, population, lotOccupancy: 1 }
    }).document;
    const report = doc.urban!.report,
      townWall = ring(doc, "auto-wall");
    Object.assign(row, {
      houses: report.housingBuildings,
      dwellingsRequired: report.requiredDwellings,
      dwellingsCapacity: report.capacityDwellings,
      capacityInside: report.capacityInside,
      capacityOutside: report.capacityOutside,
      unplacedPopulation: report.unplacedPopulation,
      townWallArea: townWall ? round(area(townWall), 0) : null,
      diagnostics: [...new Set((doc.generation?.diagnostics ?? []).map(d => d.code))]
    });
    const feature = doc.environment?.features[CASTLE_FEATURE_ID];
    row.castle = !!feature;
    if (feature) {
      const boundary = feature.boundary.outer,
        centre = polygonCentroid(boundary),
        // A castle on the town wall keeps only its town side as its own curtain; its works stand on the whole one.
        curtain = pathIsClosed(doc.paths[`${CASTLE_FEATURE_ID}:curtain`])
          ? ring(doc, `${CASTLE_FEATURE_ID}:curtain`)
          : offsetRing(boundary, -castleCurtainInset(doc, wall, true, boundary)),
        // As `raiseVectorCastle` resolves it: by era and culture, then by where the castle stands (overhaul C3).
        styled = vectorCastleProfile(
          doc,
          doc.generation!.settings,
          !pathIsClosed(doc.paths[`${CASTLE_FEATURE_ID}:curtain`]) ||
            doc.generation!.settings.castle?.placement === "detached"
        ),
        style = styled.profile.style;
      Object.assign(row, {
        style,
        styleReplaced: styled.replaced,
        // On the town wall (castle overhaul §4.2): the castle's own curtain is the open town side.
        integrated: !pathIsClosed(doc.paths[`${CASTLE_FEATURE_ID}:curtain`]),
        moat: !!doc.paths[`${CASTLE_FEATURE_ID}:moat`],
        // Houses on the castle's precinct or on the open ground before it (2026-11-27): none should stand there.
        housesInGlacis: (() => {
          const glacis = vectorCastleGlacis(doc),
            inside = (q: Point) =>
              pointInPolygon(q, boundary) ||
              glacis.some(g => pointInPolygon(q, g.outer) && !g.holes.some(h => pointInPolygon(q, h)));
          let n = 0;
          for (const cell of Object.values(doc.fabric?.cells ?? {}))
            for (let i = 0; i < cellHouseCount(cell); i++) if (inside(polygonCentroid(cellHouseRing(cell, i)))) n++;
          return n;
        })(),
        detached: doc.generation?.settings.castle?.placement === "detached",
        ditches: (doc.environment?.relief?.earthworks ?? [])
          .filter(w => w.ownerId === CASTLE_FEATURE_ID && w.kind === "ditch")
          .map(w => w.id.split(":")[2]),
        // How far the castle stands over the town's centre, and its approach's length.
        castleRise: doc.environment?.relief
          ? round(vectorTerrain(doc).heightAt(centre) - vectorTerrain(doc).heightAt(hub))
          : 0,
        approachLength: round(samplePath(doc.paths[`${CASTLE_FEATURE_ID}:approach`]).at(-1)!.distance, 0),
        castleArea: round(area(boundary), 0),
        castleShare: townWall ? round(area(boundary) / area(townWall), 3) : null,
        castleOutsideTownWall: townWall ? outside(boundary, townWall) : null,
        castleFromHub: round(Math.hypot(centre[0] - hub[0], centre[1] - hub[1]), 0),
        curtainArea: curtain ? round(area(curtain), 0) : null,
        curtainSide: curtain ? round(Math.sqrt(area(curtain)), 1) : null,
        curtainVertices: curtain?.length ?? null,
        // Corners sampled twice (a segment's end and the next one's start) arm no tower (`outwardCorner`).
        curtainRepeats: curtain
          ? curtain.filter(
              (p, i, a) => Math.hypot(p[0] - a[(i + 1) % a.length][0], p[1] - a[(i + 1) % a.length][1]) < 1e-6
            ).length
          : null,
        structurePieces: feature.pieces.filter(p => p.role === "structure").length,
        // Raised pieces standing over or beyond the castle's own curtain.
        piecesBeyondCurtain: curtain
          ? feature.pieces.filter(p => p.role === "structure" && outside(p.polygon.outer, curtain) > 0).length
          : null
      });
      const gate = Object.values(doc.connections.gates).find(g => g.wallPathId === `${CASTLE_FEATURE_ID}:curtain`);
      if (curtain && gate) {
        // The style's plan before its pieces are clipped to the precinct, as `raiseVectorCastle` draws it.
        const gatePoint = evaluateAnchor(doc.paths[`${CASTLE_FEATURE_ID}:curtain`], gate.anchor),
          styledPlan = buildFortressPlanOnRing(curtain, gatePoint, styled.profile),
          plan = fitVectorCastlePlan(styledPlan, curtain, gatePoint, {
            wallWidthMeters: styledPlan.wallWidthMeters ?? 4.2,
            artillery: styled.replaced
          }),
          bastions = plan.towers.filter(t => t.kind === "star_bastion" && t.polygon);
        Object.assign(row, {
          planBuildings: plan.buildings.length,
          planRanges: plan.buildings.filter(b => b.id.startsWith("curtain-range-")).length,
          planBuiltShare: round(
            plan.buildings.reduce((n, b) => n + area(b.polygon), 0) / Math.max(1, area(curtain)),
            3
          ),
          planGunTowers: plan.towers.filter(t => t.kind === "gun_tower").length,
          planWardGate: plan.defensiveGates.some(d => d.kind === "simple_gate"),
          planInnerWall: plan.ramparts.some(r => r.kind === "inner_wall"),
          planBuildingsBeyondCurtain: plan.buildings.filter(b => outside(b.polygon, curtain) > 0).length,
          planBastions: bastions.length,
          // Outward corners the style could arm before its towers are spaced (`fitTowers`).
          planTowers: plan.towers.length,
          bastionFace: bastions.length
            ? round(
                Math.max(
                  ...bastions[0].polygon!.map((p, i, a) => {
                    const q = a[(i + 1) % a.length];
                    return Math.hypot(q[0] - p[0], q[1] - p[1]);
                  })
                )
              )
            : null
        });
      }
    }
  } catch (error) {
    row.error = String(error instanceof Error ? error.message : error).slice(0, 160);
  }
  row.ms = Math.round(performance.now() - started);
  return row;
}

/** Castle overhaul C0 (docs/plan/ce-meshless-castle-overhaul.md §9): meshless castles on the standalone defaults.
 * CE_CASTLE_C0_OUT=docs/analytics/ce-meshless-castle-c0-20261127.json npx vitest run <this file> */
const output = process.env.CE_CASTLE_C0_OUT;
it.runIf(!!output)(
  "C0: meshless castle observation",
  () => {
    const rows: Record<string, unknown>[] = [];
    for (const population of POPULATIONS)
      for (const period of PERIODS)
        for (const citadel of [true, false])
          for (const seed of SEEDS) {
            rows.push(observe(population, period, seed, citadel));
            console.log(JSON.stringify(rows.at(-1)));
          }
    writeFileSync(output!, `${JSON.stringify(rows, null, 1)}\n`);
  },
  3_600_000
);
