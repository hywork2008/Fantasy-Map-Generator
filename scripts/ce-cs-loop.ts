#!/usr/bin/env tsx
/**
 * Headless CE meshless city generator & CS import fidelity verification loop.
 *
 * Examples:
 *   npm run ce:generate -- --out temp/city.json --population 3000 --wall ellipse --rivers through --verify
 *   npm run cs:loop -- --count 5 --out-dir temp/cs-loop --strict
 */
import fs from "node:fs";
import path from "node:path";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { CoastKind, RiverKind } from "@/city-editor/types/generation";
import type { HistoricalPeriod } from "@/city-editor/types/primitives";
import { type CeImportVerificationReport, verifyCeImportFidelity } from "@/city-simulator/core/ceImportVerify";
import {
  type CeMeshlessGenerateOptions,
  type GroupOption,
  generateCeMeshlessCity,
  type LayoutOption,
  type ResolvedCeMeshlessParams,
  type WallOption
} from "./lib/ceVectorGenerator";

const args = process.argv.slice(2);

function flag(name: string): string | undefined {
  const idx = args.indexOf(`--${name}`);
  if (idx < 0 || idx + 1 >= args.length) return undefined;
  const val = args[idx + 1];
  return val.startsWith("--") ? undefined : val;
}

function boolFlag(name: string): boolean | undefined {
  if (args.includes(`--${name}`)) return true;
  if (args.includes(`--no-${name}`)) return false;
  return undefined;
}

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Usage:
  npx tsx scripts/ce-cs-loop.ts [options]

Generation options (omitted options are randomized per run):
  --seed <string>             Seed (for --count > 1, suffixed with -1, -2, ...)
  --group <name|mixed>        FMG settlement group: capital | city | town | fort | monastery | caravanserai |
                              trading_post | village | hamlet, or mixed (one per seed). Omitted: no group
  --population <number>       Target population (e.g. 2500; with --group, drawn from the group's range)
  --period <id>               earlyMedieval | highMedieval | lateMedieval | ageOfExploration | enlightenment
  --wall <shape>              none | ellipse | rectangle | polygon | bastioned
  --rivers <list|none>        through | bend | fork | confluence (comma-separated) or none
  --coast <kind>              none | bay | straight | peninsula
  --port / --no-port          Toggle harbor
  --castle / --no-castle      Toggle castle
  --layout <kind>             organic | circulade | bram | classic
  --plot-fabric <kind>        compact | compact-medium | burgage | burgage-dense
  --land-use                  Include deferred open-land split (slower)

Execution & output options:
  --count <number>            Number of cities to generate (default: 1)
  --out <file.json>           Output JSON file (for --count 1)
  --out-dir <dir>             Output directory for batch / saved JSONs (default: temp/cs-loop)
  --save-all                  Save every generated JSON in batch mode (default: save diffs/errors only)
  --verify                    Run CS import verification after generation (default: true when --count > 1)
  --no-verify                 Skip CS verification
  --strict                    Exit with code 1 if any verification diff or generation error occurs
  --json                      Output machine-readable JSON summary`);
  process.exit(0);
}

const count = Math.max(1, Number.parseInt(flag("count") ?? "1", 10) || 1);
const jsonMode = args.includes("--json");
const strictMode = args.includes("--strict");
const saveAll = args.includes("--save-all");
const outFile = flag("out");
const outDir = path.resolve(flag("out-dir") ?? "temp/cs-loop");
const verifyOpt = boolFlag("verify");
const runVerify = verifyOpt ?? (count > 1 || !outFile);

function parseRivers(raw: string | undefined): RiverKind[] | "none" | undefined {
  if (!raw) return undefined;
  if (raw === "none") return "none";
  return raw
    .split(",")
    .map(s => s.trim())
    .filter(Boolean) as RiverKind[];
}

function buildOptions(runIndex: number): CeMeshlessGenerateOptions {
  const baseSeed = flag("seed");
  const seed = baseSeed ? (count > 1 ? `${baseSeed}-${runIndex + 1}` : baseSeed) : undefined;
  const popRaw = flag("population");
  const population = popRaw ? Number(popRaw) : undefined;

  return {
    seed,
    group: flag("group") as GroupOption | undefined,
    population: population && Number.isFinite(population) ? population : undefined,
    historicalPeriod: flag("period") as HistoricalPeriod | undefined,
    wall: flag("wall") as WallOption | undefined,
    rivers: parseRivers(flag("rivers")),
    coast: flag("coast") as CoastKind | undefined,
    port: boolFlag("port"),
    castle: boolFlag("castle"),
    layout: flag("layout") as LayoutOption | undefined,
    plotFabric: flag("plot-fabric") as PlotFabric | undefined,
    landUse: args.includes("--land-use")
  };
}

interface LoopRunSummary {
  index: number;
  ok: boolean;
  error?: string;
  resolvedParams?: ResolvedCeMeshlessParams;
  generationMs?: number;
  savedJsonPath?: string;
  verification?: CeImportVerificationReport;
}

const results: LoopRunSummary[] = [];

for (let i = 0; i < count; i++) {
  const opts = buildOptions(i);
  try {
    const generated = generateCeMeshlessCity(opts);
    const verification = runVerify ? verifyCeImportFidelity(generated.document) : undefined;
    const ok = verification ? verification.ok : true;

    let savedJsonPath: string | undefined;
    if (count === 1 && outFile) {
      savedJsonPath = path.resolve(outFile);
      fs.mkdirSync(path.dirname(savedJsonPath), { recursive: true });
      fs.writeFileSync(savedJsonPath, JSON.stringify(generated.document), "utf8");
    } else if (saveAll || !ok) {
      fs.mkdirSync(outDir, { recursive: true });
      const tag = ok ? "pass" : "diff";
      savedJsonPath = path.join(outDir, `ce-vector-${generated.resolvedParams.seed}-${tag}.json`);
      fs.writeFileSync(savedJsonPath, JSON.stringify(generated.document), "utf8");
    }

    const entry: LoopRunSummary = {
      index: i + 1,
      ok,
      resolvedParams: generated.resolvedParams,
      generationMs: generated.generationMs,
      savedJsonPath,
      verification
    };
    results.push(entry);

    if (!jsonMode) {
      const p = generated.resolvedParams;
      const status = verification ? (ok ? "PASS" : "DIFF") : "GENERATED";
      const riversLabel = p.rivers.length > 0 ? p.rivers.join("+") : "none";
      console.log(
        `[${i + 1}/${count}] ${status} seed=${p.seed}${p.group ? ` group=${p.group}` : ""} pop=${p.population} wall=${p.wall} rivers=${riversLabel} coast=${p.coast} layout=${p.layout} fabric=${p.plotFabric} (${generated.generationMs}ms)`
      );
      if (verification && !verification.ok) {
        console.log(
          `    missing=${verification.missingRoads.count} (${verification.missingRoads.totalLengthMeters}m) phantom=${verification.phantomEdges.count} unbridged=${verification.unbridgedRiverCrossings.length} wallWater=${verification.wallWaterViolations.length} unmapped=${verification.facilities.unmappedPlacements.length}`
        );
      } else if (verification) {
        console.log(
          `    CS: ${verification.csGraph.nodes}n/${verification.csGraph.edges}e shops=${verification.facilities.importedShops} unmapped=${verification.facilities.unmappedPlacements.length} people=${verification.housing.totalPopulation} unreachable=${verification.csGraph.unreachableHouses}h/${verification.csGraph.unreachableShops}s (cov=${verification.timingsMs.coverageMs}ms)`
        );
      }
      if (savedJsonPath) {
        console.log(`    saved: ${savedJsonPath}`);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    results.push({ index: i + 1, ok: false, error: message });
    if (!jsonMode) {
      console.error(`[${i + 1}/${count}] ERROR: ${message}`);
    }
  }
}

const passed = results.filter(r => r.ok).length;
const failed = results.length - passed;

if (jsonMode) {
  console.log(JSON.stringify({ total: results.length, passed, failed, results }, null, 2));
} else if (count > 1) {
  console.log(`=== Loop Summary: ${passed}/${results.length} passed, ${failed} diff/error ===`);
}

if (strictMode && failed > 0) {
  process.exit(1);
}
