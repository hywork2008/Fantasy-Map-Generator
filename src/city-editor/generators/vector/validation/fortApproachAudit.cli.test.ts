/**
 * The gate approach audit (docs/plan/ce-meshless-fort-approach-consistency.md §10.2): forts of every site terrain and
 * approach mode, a few seeds each, checked by `verifyFortApproach`. Runs only with `CE_FORT_APPROACH_OUT` (a JSON file
 * to write); `CE_FORT_APPROACH_SEEDS` sets the seeds per combination (default 3).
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
import type { CastleSiteTerrain, FortApproachMode } from "@/city-editor/types/castle";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { checkFortApproach, type FortApproachViolation, fortApproachGeometry } from "./fortApproach";

const OUT = process.env.CE_FORT_APPROACH_OUT;
const SEEDS = Number(process.env.CE_FORT_APPROACH_SEEDS ?? 3);
const FRAME = { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 };
const TERRAINS: CastleSiteTerrain[] = ["auto", "natural", "low-hill", "steep-hill", "cliff-crag"];
const MODES: FortApproachMode[] = [
  "auto",
  "crag-viaduct",
  "drawbridge-moat",
  "stone-bridge-moat",
  "barbican-moat",
  "barbican-flat",
  "graded-ramp"
];
const POPULATIONS = [80, 250, 600];

/** A standalone fort as the panel's Generate city makes it (settlement group `fort`, no rivers). */
function fort(seed: string, population: number, siteTerrain: CastleSiteTerrain, approachMode: FortApproachMode) {
  const settings: GenerationSettings = {
    ...defaultGenerationSettings(),
    population: defaultPopulationSettings(population),
    settlementGroup: "fort",
    castle: { position: "auto", size: "auto", siteTerrain, approachMode }
  };
  settings.config = withPortTargets({
    ...settings.config,
    rivers: [],
    features: { ...settings.config.features, citadel: true, walls: false, plaza: false }
  });
  const editorInput = { seed, settings, frame: FRAME, lotOccupancy: 1 },
    request = vectorCityRequest(
      editorInput,
      { ...defaultVectorCityChoices(editorInput), seed, targetPopulation: population, mode: "medieval-facilities" },
      () => {
        throw new Error("editor input expected");
      }
    );
  return dispatchVectorGeneration(request.source, request.task).document;
}

it.skipIf(!OUT)(
  "audits fort gate approaches over site terrain × approach mode",
  () => {
    const cases: unknown[] = [];
    const started = performance.now();
    for (const terrain of TERRAINS)
      for (const mode of MODES)
        for (let i = 0; i < SEEDS; i++) {
          const seed = `fa-${terrain}-${mode}-${i}`,
            population = POPULATIONS[i % POPULATIONS.length],
            t0 = performance.now();
          let violations: FortApproachViolation[] = [],
            resolved: { terrain?: string; mode?: string; barbicans?: number; bridge?: boolean } = {},
            error: string | undefined,
            diagnostics: string[] = [];
          try {
            const doc = fort(seed, population, terrain, mode);
            // The approach's own diagnostics: a mode given up for the terrain says so (§5.3).
            diagnostics = (doc.generation?.diagnostics ?? [])
              .filter(d => d.code.startsWith("castle-approach-"))
              .map(d => (d.reason ? `${d.code}:${d.reason}` : d.code));
            const drawn = vectorRenderData(doc, "housing")
              .surfaces.filter(
                s =>
                  s.kind === "bridge" ||
                  (s.id.startsWith(CASTLE_FEATURE_ID) && s.kind !== "road" && s.pieceRole !== "ground")
              )
              .flatMap(s => s.polygons);
            const geometry = fortApproachGeometry(doc, drawn);
            if (geometry) {
              violations = checkFortApproach(geometry);
              resolved = {
                terrain: geometry.terrain,
                mode: geometry.mode,
                barbicans: geometry.barbicans.length,
                bridge: !!geometry.bridge
              };
            }
          } catch (e) {
            error = String(e);
          }
          cases.push({
            seed,
            population,
            asked: { terrain, mode },
            resolved,
            ms: Math.round(performance.now() - t0),
            ...(error ? { error } : {}),
            ...(diagnostics.length ? { diagnostics } : {}),
            violations: violations.map(v => ({
              ...v,
              ...(v.measured !== undefined ? { measured: Number(v.measured.toFixed(3)) } : {})
            }))
          });
        }
    mkdirSync(dirname(OUT!), { recursive: true });
    writeFileSync(
      OUT!,
      `${JSON.stringify({ seedsPerCombination: SEEDS, ms: Math.round(performance.now() - started), cases }, null, 1)}\n`
    );
  },
  3_600_000
);
