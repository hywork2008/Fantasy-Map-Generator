/**
 * Steep-stronghold H5 audit (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §11, §15): generates whole forts,
 * the steep landforms at relief ×1 and ×3, and measures their drawing: the 3D ground's floats against
 * `RENDER_BUDGET`, the 2D contours left on cliffs and the hachures drawn there, and the wood standing on ground steeper
 * than 45° (§9). Runs only when `CE_FORT_RELIEF_H5_OUT` is set; `CE_FORT_RELIEF_H5_SEEDS` sets the seeds (default 2).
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
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorHandoffSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { strongholdRock } from "@/city-editor/generators/vector/terrain/fortStrongholdSite";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

const OUT = process.env.CE_FORT_RELIEF_H5_OUT;
const SEEDS = Number(process.env.CE_FORT_RELIEF_H5_SEEDS ?? 2);
/** Floats the 3D ground may hold (`RENDER_BUDGET` in terrainGeometry.ts). */
const RENDER_BUDGET = 1_800_000;
/** Steeper than this a contour point stands on a cliff (rise over run). */
const CLIFF_GRADE = 1.5;
/** Steeper than this no wood should stand (45°). */
const WOOD_GRADE = 1;

const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };

type Route = "standalone" | "river" | "coast" | "fmg-flat" | "fmg-relief";

interface H3Spec {
  route: Route;
  fortTerrain: FortTerrainSetting;
  population: number;
  relief?: number;
}

function standaloneSettings(spec: H3Spec): GenerationSettings {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    settlementGroup: "fort",
    population: defaultPopulationSettings(spec.population),
    historicalPeriod: "highMedieval",
    fortTerrain: spec.fortTerrain,
    elevationRelief: spec.relief ?? 1,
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
    forestSettings: { version: 1, mode: "surroundings", density: "standard" },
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

const STEEP: FortTerrainSetting[] = [
  "summit-crag",
  "ridge-crest",
  "pinnacle",
  "mesa",
  "cuesta-crest",
  "crag-and-tail",
  "spur-fort",
  "mountain-pass",
  "escarpment-edge"
];
const SPECS: H3Spec[] = [
  ...[1, 3].flatMap(relief =>
    STEEP.map(fortTerrain => ({ route: "standalone" as Route, fortTerrain, population: 250, relief }))
  ),
  ...[1, 3].map(relief => ({
    route: "river" as Route,
    fortTerrain: "river-bend" as FortTerrainSetting,
    population: 250,
    relief
  })),
  ...[1, 3].map(relief => ({
    route: "coast" as Route,
    fortTerrain: "coastal-headland" as FortTerrainSetting,
    population: 250,
    relief
  })),
  { route: "fmg-relief", fortTerrain: "auto", population: 500 }
];

const r3 = (v: number) => Number(v.toFixed(3));

function slope(height: (p: Point) => number, p: Point): number {
  return (
    Math.hypot(
      height([p[0] + 1, p[1]]) - height([p[0] - 1, p[1]]),
      height([p[0], p[1] + 1]) - height([p[0], p[1] - 1])
    ) / 2
  );
}

interface H5Case {
  route: Route;
  fortTerrain: FortTerrainSetting;
  relief: number;
  seed: string;
  riseMeters?: number;
  terrainVertices: number;
  terrainFloats: number;
  terrainTriangles: number;
  withinBudget: boolean;
  contourPoints: number;
  contourPointsOnCliff: number;
  hachures: number;
  woodSamples: number;
  woodOnSteepShare: number;
  woodNearRockSamples: number;
  woodNearRockOnSteepShare: number;
  generateMs: number;
  renderMs: number;
}

function measure(spec: H3Spec, seed: string): H5Case {
  const { doc, ms } = generateFort(spec, seed, 1);
  const t0 = performance.now();
  const data = vectorRenderData(doc);
  const renderMs = performance.now() - t0;
  const natural = naturalHeightFunction(doc.environment!.relief!);
  const rock = strongholdRock(doc);
  const mesh = data.terrain;
  const vertices = mesh ? mesh.points.length : 0;
  let contourPoints = 0,
    onCliff = 0;
  for (const line of data.contours ?? [])
    for (const p of line.points) {
      contourPoints++;
      if (slope(natural, p) > CLIFF_GRADE) onCliff++;
    }
  // The wood within 500 m of the rock, read every 4 m.
  const centre: Point = rock ? polygonCentroid(rock.brow) : (doc.site?.center ?? [0, 0]);
  const wood = [
    ...(doc.environment?.forest?.regions ?? []),
    ...Object.values(doc.regions)
      .filter(r => r.kind === "forest")
      .map(r => ({ outer: r.outer, holes: r.holes }))
  ];
  // Near the rock: within its brow's reach and 100 m beyond, where its faces fall.
  const near = rock ? Math.max(...rock.brow.map(q => Math.hypot(q[0] - centre[0], q[1] - centre[1]))) + 100 : 0;
  let samples = 0,
    steep = 0,
    nearSamples = 0,
    nearSteep = 0;
  if (wood.length)
    for (let y = -500; y <= 500; y += 4)
      for (let x = -500; x <= 500; x += 4) {
        const p: Point = [centre[0] + x, centre[1] + y];
        if (!containsRegion(wood, p)) continue;
        samples++;
        const isSteep = slope(natural, p) > WOOD_GRADE;
        if (isSteep) steep++;
        if (Math.hypot(x, y) <= near) {
          nearSamples++;
          if (isSteep) nearSteep++;
        }
      }
  const floats = vertices * 3 + (mesh?.colors.length ?? 0);
  return {
    route: spec.route,
    fortTerrain: spec.fortTerrain,
    relief: spec.relief ?? 1,
    seed,
    ...(rock ? { riseMeters: Number((rock.summitMeters - natural(doc.site?.center ?? [0, 0])).toFixed(1)) } : {}),
    terrainVertices: vertices,
    terrainFloats: floats,
    terrainTriangles: mesh ? mesh.indices.length / 3 : 0,
    withinBudget: vertices * 3 <= RENDER_BUDGET,
    contourPoints,
    contourPointsOnCliff: onCliff,
    hachures: data.cliffHachures?.length ?? 0,
    woodSamples: samples,
    woodOnSteepShare: samples ? r3(steep / samples) : 0,
    woodNearRockSamples: nearSamples,
    woodNearRockOnSteepShare: nearSamples ? r3(nearSteep / nearSamples) : 0,
    generateMs: Math.round(ms),
    renderMs: Math.round(renderMs)
  };
}

it.skipIf(!OUT)(
  "audits the drawing of the stronghold's cliffs and the wood on its faces (steep-stronghold H5)",
  () => {
    const cases: H5Case[] = [];
    const failures: { seed: string; error: string }[] = [];
    for (const spec of SPECS)
      for (let i = 0; i < SEEDS; i++) {
        const seed = `h5-${spec.route}-${spec.fortTerrain}-${spec.relief ?? 1}-${i}`;
        try {
          cases.push(measure(spec, seed));
        } catch (error) {
          failures.push({ seed, error: String(error) });
        }
      }
    const max = (key: keyof H5Case) => Math.max(...cases.map(c => Number(c[key]) || 0));
    const summary = {
      cases: cases.length,
      failures: failures.length,
      maxTerrainVertices: max("terrainVertices"),
      maxTerrainFloats: max("terrainFloats"),
      allWithinBudget: cases.every(c => c.withinBudget),
      contourPointsOnCliff: cases.reduce((n, c) => n + c.contourPointsOnCliff, 0),
      contourPoints: cases.reduce((n, c) => n + c.contourPoints, 0),
      hachures: cases.reduce((n, c) => n + c.hachures, 0),
      woodSamples: cases.reduce((n, c) => n + c.woodSamples, 0),
      woodOnSteepShare: r3(
        cases.reduce((n, c) => n + c.woodOnSteepShare * c.woodSamples, 0) /
          Math.max(
            1,
            cases.reduce((n, c) => n + c.woodSamples, 0)
          )
      ),
      woodNearRockOnSteepShare: r3(
        cases.reduce((n, c) => n + c.woodNearRockOnSteepShare * c.woodNearRockSamples, 0) /
          Math.max(
            1,
            cases.reduce((n, c) => n + c.woodNearRockSamples, 0)
          )
      ),
      maxRenderMs: max("renderMs"),
      meanRenderMs: Math.round(cases.reduce((n, c) => n + c.renderMs, 0) / Math.max(1, cases.length))
    };
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(OUT!, `${JSON.stringify({ summary, failures, cases }, null, 1)}\n`);
  },
  3_600_000
);
