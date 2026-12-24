// @vitest-environment jsdom
/**
 * Draws and measures unwalled towns for the review of docs/plan/ce-meshless-unwalled-irregular-town.md §7–§8, from a
 * standalone city's default settings with a town group and no wall.
 *
 *   CE_TOWN_OUT=/tmp/towns CE_TOWN_CASES=city:5000:compact-medium-v2:a[:dry|bay|riverport|slope|dome|basin|valley][,…] \
 *     npx vitest run src/city-editor/generators/vector/validation/unwalledTown.cli.test.ts
 *
 * `dry` has no river, `bay` a sea harbour, `riverport` quays on its river; `slope`, `dome`, `basin` and `valley` lay it on
 * that relief. Each case writes `<case>.svg` and `<case>.json` (the city), and a line of `metrics.jsonl`.
 */
import fs from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorStandaloneSettings } from "@/city-editor/generators/vector/generation/handoffSettings";
import { serializeVectorSvg } from "@/city-editor/services/io/vector/exports";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { ElevationPreset, SettlementGroup } from "@/city-editor/types/generationSettings";
import { validateVectorDocument } from "./document";
import { measureUnwalledTown } from "./unwalledTownMetrics";

const RELIEF: readonly ElevationPreset[] = ["slope", "dome", "basin", "valley"];
const OUT = process.env.CE_TOWN_OUT,
  CASES = process.env.CE_TOWN_CASES?.split(",").filter(Boolean) ?? [];

it.skipIf(!OUT || !CASES.length).each(CASES.length ? CASES : ["none"])(
  "draws the unwalled town %s",
  name => {
    const [group, people, plotFabric, seed, land] = name.split(":"),
      population = Number(people),
      base: GenerationSettings = {
        ...defaultGenerationSettings(),
        buildingPattern: "medieval",
        facilityLayout: "population"
      },
      standalone = { ...base, ...vectorStandaloneSettings(base) },
      settings: GenerationSettings = {
        ...standalone,
        settlementGroup: group as SettlementGroup,
        plotFabric: plotFabric as PlotFabric,
        ...(RELIEF.includes(land as ElevationPreset) ? { elevationPreset: land as ElevationPreset } : {}),
        config: {
          ...standalone.config,
          ...(land === "dry" ? { rivers: [] } : {}),
          ...(land === "bay" ? { coast: "bay" as const, rivers: [] } : {}),
          ...(land === "riverport" ? { rivers: ["through" as const] } : {}),
          features: {
            ...standalone.config.features,
            walls: false,
            ...(land === "bay" || land === "riverport" ? { port: true } : {})
          }
        },
        population: { ...defaultPopulationSettings(population), targetPopulation: population }
      },
      started = performance.now(),
      request = vectorCityRequest(
        {
          settings,
          seed,
          frame: { extentMeters: 1200, cityRadiusMeters: 250, blockSizeMeters: 50 },
          lotOccupancy: 1
        } as Parameters<typeof vectorCityRequest>[0],
        {
          seed,
          targetPopulation: population,
          mode: "medieval-facilities",
          plotFabric: plotFabric as PlotFabric,
          lotOccupancy: 1,
          tanneryBends: "continuous",
          wall: "none",
          wallPicked: false,
          settlementGroup: group as SettlementGroup
        },
        () => {
          throw new Error("editor-input");
        }
      ),
      doc = dispatchVectorGeneration(request.source, request.task).document,
      ms = Math.round(performance.now() - started),
      file = join(OUT!, name.replaceAll(":", "_"));
    fs.mkdirSync(OUT!, { recursive: true });
    fs.writeFileSync(`${file}.json`, JSON.stringify(doc));
    fs.writeFileSync(`${file}.svg`, serializeVectorSvg(doc));
    const report = doc.urban?.report;
    fs.appendFileSync(
      join(OUT!, "metrics.jsonl"),
      `${JSON.stringify({
        name,
        ms,
        ...measureUnwalledTown(doc),
        unplacedPopulation: report?.unplacedPopulation,
        facilities: `${report?.placedFacilities}/${report?.requiredFacilities}`,
        errors: validateVectorDocument(doc),
        diagnostics: doc.generation?.diagnostics.map(d => `${d.code}:${d.entityId}`)
      })}\n`
    );
  },
  120_000
);
