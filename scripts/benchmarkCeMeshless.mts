#!/usr/bin/env node
/**
 * Times the meshless Generate city stage by stage on fixed towns, and hashes each finished document, so a later run
 * shows both what a change saved and whether it changed a town. One process, one town after another: districts are
 * planned here, not in the page's workers, so the total is longer than the page's (benchmarkCeMeshlessPage.mjs).
 *
 *   npm run ce:meshless-perf -- [--cases city5000,town2500] [--seeds ms-0,ms-1] [--repeat 1] [--json out.json]
 *     [--compare baseline.json]
 *
 * `--compare` lists the stages against an earlier `--json` file and exits with 1 when a town's hash differs.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>");
for (const name of ["window", "document", "Node", "Element", "SVGElement", "SVGSVGElement"])
  Object.defineProperty(globalThis, name, { value: dom.window[name], writable: true, configurable: true });
const { createGridDocument, DEFAULT_CITY_SIZE, DEFAULT_GRID_KIND } = await import("@/city-editor/generators/document");
const { defaultGenerationSettings } = await import("@/city-editor/generators/generation/settings");
const { dispatchVectorGeneration } = await import("@/city-editor/generators/vector/generation/dispatch");
const { defaultVectorCityChoices, vectorCityRequest } = await import(
  "@/city-editor/generators/vector/generation/editorCity"
);
const { vectorStandaloneSettings } = await import("@/city-editor/generators/vector/generation/handoffSettings");
const { vectorUrbanLandUse, withVectorLandUse } = await import("@/city-editor/generators/vector/generation/urban");
const { clearVectorGeometryCache } = await import("@/city-editor/generators/vector/geometry/surfaces");

type Case = { group: string; population: number; fabric: string };
/** The settings of `.env.sample`'s meshless city first; the others exercise the other engines and sizes. */
const CASES: Record<string, Case> = {
  city5000: { group: "city", population: 5000, fabric: "compact-medium-v2" },
  city8000: { group: "city", population: 8000, fabric: "compact-medium-v2" },
  city20000: { group: "city", population: 20000, fabric: "compact-medium-v2" },
  town2500: { group: "town", population: 2500, fabric: "burgage" },
  village300: { group: "village", population: 300, fabric: "burgage-village" },
  fort300: { group: "fort", population: 300, fabric: "compact" }
};
const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const names = option("cases", Object.keys(CASES).join(",")).split(","),
  seeds = option("seeds", "ms-0,ms-1,ms-2").split(","),
  repeat = Number(option("repeat", "1")),
  jsonPath = option("json", ""),
  comparePath = option("compare", "");

const round = (ms: number) => Math.round(ms * 10) / 10;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function run({ group, population, fabric }: Case, seed: string) {
  const base = {
    ...defaultGenerationSettings(),
    buildingPattern: "medieval",
    facilityLayout: "population",
    townWallRings: "single"
  } as ReturnType<typeof defaultGenerationSettings>;
  const settings = {
    ...base,
    ...vectorStandaloneSettings(base, undefined, {
      plotFabric: fabric,
      historicalPeriod: "lateMedieval",
      wallShape: "organic",
      settlementGroup: group,
      targetPopulation: population,
      citadel: true
    } as Parameters<typeof vectorStandaloneSettings>[2])
  };
  const { frame } = createGridDocument({ size: DEFAULT_CITY_SIZE, grid: DEFAULT_GRID_KIND, seed });
  const input = { seed, settings, frame };
  const stages: Record<string, number> = {};
  const observe = (prefix: string) => (phase: string, ms: number) => {
    const key = `${prefix}/${phase}`;
    stages[key] = (stages[key] ?? 0) + ms;
  };
  clearVectorGeometryCache();
  const started = performance.now();
  const request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
    throw new Error("unreachable");
  });
  stages["page/request"] = performance.now() - started;
  const generated = performance.now();
  const town = dispatchVectorGeneration(
    request.source,
    { ...request.task, landUse: false },
    { skeletonTimings: observe("skeleton"), timings: observe("urban") }
  ).document;
  const generationMs = performance.now() - generated;
  const split = performance.now();
  const landUse = town.urban ? vectorUrbanLandUse(town) : undefined;
  const landUseMs = performance.now() - split;
  const text = JSON.stringify(landUse ? withVectorLandUse(town, landUse) : town);
  return {
    generationMs,
    landUseMs,
    stages,
    sha256: createHash("sha256").update(text).digest("hex"),
    bytes: text.length,
    houses: town.urban?.report.housingBuildings
  };
}

type Row = {
  case: string;
  seed: string;
  error?: string;
  sha256?: string;
  bytes?: number;
  houses?: number;
  generationMs?: number;
  generationRunsMs?: number[];
  landUseMs?: number;
  stages?: Record<string, number>;
};
const towns = names.flatMap(name => seeds.map(seed => ({ name, seed })));
// The engine keeps the plans of the last two generations: a repeat right after its own town would be served from them.
if (repeat > 1 && towns.length < 3) throw new Error("Repeats need three towns or more, so that none reuses its plans");
// The engines' code is compiled by a town that is not counted.
run(CASES[names[0]], "ms-warmup");
type Run = ReturnType<typeof run>;
const finished = towns.map((): { runs: Run[]; error?: string } => ({ runs: [] }));
for (let turn = 0; turn < repeat; turn++)
  for (const [i, { name, seed }] of towns.entries()) {
    const own = finished[i];
    if (own.error) continue;
    try {
      own.runs.push(run(CASES[name], seed));
      if (own.runs.at(-1)!.sha256 !== own.runs[0].sha256) own.error = "The same seed gave different towns";
    } catch (error) {
      own.error = error instanceof Error ? error.message : String(error);
    }
  }
const rows = towns.map(({ name, seed }, i): Row => {
  const { runs, error } = finished[i];
  if (error) return { case: name, seed, error };
  const { sha256, bytes, houses } = runs[0];
  return {
    case: name,
    seed,
    sha256,
    bytes,
    houses,
    generationMs: round(median(runs.map(r => r.generationMs))),
    generationRunsMs: runs.map(r => round(r.generationMs)),
    landUseMs: round(median(runs.map(r => r.landUseMs))),
    stages: Object.fromEntries(
      Object.keys(runs[0].stages).map(key => [key, round(median(runs.map(r => r.stages[key] ?? 0)))])
    )
  };
});
for (const row of rows)
  console.log(
    `${row.case}\t${row.seed}\t${row.error ? `ERROR ${row.error}` : `${row.generationMs} ms\tland use ${row.landUseMs} ms\t${row.houses} houses\t${row.sha256!.slice(0, 12)}`}`
  );

const git = (...command: string[]) => execFileSync("git", command, { encoding: "utf8" }).trim();
const report = {
  format: "ce-meshless-stage-benchmark",
  version: 1,
  measuredAtUtc: new Date().toISOString(),
  revision: git("rev-parse", "HEAD"),
  changedSources: git("status", "--porcelain", "--", "src").split("\n").filter(Boolean),
  environment: { node: process.version, cpu: cpus()[0]?.model, os: `${platform()} ${release()}` },
  scope: "Median of the repeats per town, one Node process, districts planned in it. No worker transfer or drawing.",
  repeat,
  cases: Object.fromEntries(names.map(name => [name, CASES[name]])),
  maxRssMegabytes: Math.round(process.resourceUsage().maxRSS / 1024),
  rows
};
if (jsonPath) writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);

/** Mean milliseconds per town of each stage. */
function stageMeans(of: Row[]): Map<string, number> {
  const sums = new Map<string, number>(),
    done = of.filter(row => row.stages);
  for (const row of done)
    for (const [stage, ms] of Object.entries({ ...row.stages, "land-use": row.landUseMs! }))
      sums.set(stage, (sums.get(stage) ?? 0) + ms / done.length);
  return sums;
}
const before = comparePath ? (JSON.parse(readFileSync(comparePath, "utf8")) as typeof report) : undefined;
for (const name of names) {
  const now = stageMeans(rows.filter(row => row.case === name)),
    was = before && stageMeans(before.rows.filter(row => row.case === name && seeds.includes(row.seed)));
  console.log(`\n${name}: mean ms per town${was ? " (baseline)" : ""}`);
  for (const [stage, ms] of [...now].sort((a, b) => b[1] - a[1]))
    if (ms >= 1)
      console.log(`${ms.toFixed(1).padStart(9)}${was ? ` (${(was.get(stage) ?? 0).toFixed(1)})` : ""}  ${stage}`);
}
if (before) {
  const changed = rows.filter(row => {
    const old = before.rows.find(o => o.case === row.case && o.seed === row.seed);
    return old && (old.sha256 !== row.sha256 || old.error !== row.error);
  });
  console.log(
    changed.length
      ? `\nCHANGED towns: ${changed.map(row => `${row.case}/${row.seed}`).join(", ")}`
      : "\nEvery town is the same as the baseline."
  );
  if (changed.length) process.exitCode = 1;
}
