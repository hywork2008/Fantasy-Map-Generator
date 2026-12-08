#!/usr/bin/env node
/**
 * Times the standalone (no FMG descriptor) mesh-first city generation with the editor's
 * default settings: the default population, population facilities on burgage-dense plots, a single wall ring.
 * Each seed also rolls the geography as Randomize geography does. The hash of the finished document shows
 * whether a speed change also changed the town.
 *
 *   npm run ce:standalone-perf -- [--seeds 8] [--prefix perf] [--seed-list a,b] [--repeat 1] [--warmup 1]
 *     [--profile] [--top 25] [--fabric-callers] [--log-expansion] [--json out.json]
 */
const { JSDOM } = await import("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
for (const name of ["window", "document", "Node", "Element", "HTMLElement", "SVGElement", "DOMParser", "XMLSerializer", "localStorage", "navigator", "getComputedStyle"])
  Object.defineProperty(globalThis, name, { value: (dom.window as unknown as Record<string, unknown>)[name], writable: true, configurable: true });
const { createGridDocument, DEFAULT_CITY_SIZE, DEFAULT_GRID_KIND } = await import(
  "../src/city-editor/generators/document"
);
const { generateCityOnDocument } = await import("../src/city-editor/generators/generation/generateCity");
const { defaultGenerationSettings } = await import("../src/city-editor/generators/generation/settings");
const { randomSiteConfig } = await import("../src/city-editor/generators/site/siteConfig");
const { makeRng } = await import("../src/city-editor/generators/prng");
const { defaultPopulationSettings } = await import("../src/city-editor/generators/populationPlan");
const { ProcessingProfiler } = await import("../src/utils/processingProfiler");
const { writeFileSync } = await import("node:fs");
const { createHash } = await import("node:crypto");
const { clearBlockFabricCache, setFabricBuildRecorder } = await import("../src/city-editor/generators/blockInfill");

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const seeds = Number(option("seeds", "8"));
const prefix = option("prefix", "perf");
const warmup = Number(option("warmup", "1"));
const top = Number(option("top", "25"));
const jsonPath = option("json", "");
/** Explicit seeds (comma separated) instead of `<prefix>-0` … `<prefix>-<seeds - 1>`. */
const seedList = option("seed-list", "");
/** Runs per seed; the fastest is reported, which damps the noise of a busy machine. */
const repeat = Number(option("repeat", "1"));
const seedNames = seedList ? seedList.split(",") : Array.from({ length: seeds }, (_, i) => `${prefix}-${i}`);

function run(seed: string, profiler?: InstanceType<typeof ProcessingProfiler>) {
  const settings = {
    ...defaultGenerationSettings(),
    buildingPattern: "medieval" as const,
    facilityLayout: "population" as const,
    plotFabric: "burgage-dense" as const,
    townWallRings: "single" as const,
    // What the population controls add for a new standalone city.
    population: defaultPopulationSettings(),
    historicalPeriod: "ageOfExploration" as const,
    config: randomSiteConfig(makeRng(seed))
  };
  // A new seed in the editor starts without derived fabrics, so neither does a repeated run.
  clearBlockFabricCache();
  const document = createGridDocument({ size: DEFAULT_CITY_SIZE, grid: DEFAULT_GRID_KIND, seed });
  const started = performance.now();
  const observer = args.includes("--log-expansion")
    ? (sample: {
        phase: string;
        attempt?: number;
        counts?: Record<string, number>;
        failure?: { reason: string };
      }) => {
        if (sample.failure)
          console.log(`  ${seed} attempt ${sample.attempt} rejected at ${sample.phase}: ${sample.failure.reason}`);
        else if (
          sample.phase === "fit-housing" ||
          sample.phase === "housing-area-plan" ||
          sample.phase === "population-facilities"
        )
          console.log(`  ${seed} ${sample.phase} ${JSON.stringify(sample.counts ?? {})}`);
      }
    : undefined;
  const city = generateCityOnDocument(document, settings, seed, observer, undefined, profiler);
  return { ms: performance.now() - started, ok: city !== null, city };
}

for (let i = 0; i < warmup; i++) run(`${prefix}-warmup-${i}`);
const fabricCallers = new Map<string, { built: number; cached: number }>();
if (args.includes("--fabric-callers"))
  setFabricBuildRecorder(cached => {
    const frames = (new Error().stack ?? "").split("\n").slice(3, 7).map(line => line.trim().replace(/^at /, "").replace(/\(.*src\//, "(")).join(" < ");
    const entry = fabricCallers.get(frames) ?? { built: 0, cached: 0 };
    entry[cached ? "cached" : "built"]++;
    fabricCallers.set(frames, entry);
  });
const totals = new Map<string, { elapsedMs: number; selfMs: number; calls: number }>();
const rows: Array<{ seed: string; ms: number; ok: boolean; hash: string; config: string }> = [];
for (const seed of seedNames) {
  // Without --profile the run matches the editor: the profiler skips the per-document fabric cache.
  const profiler = args.includes("--profile") ? new ProcessingProfiler() : undefined;
  let result = run(seed, profiler);
  for (let i = 1; i < repeat; i++) {
    const again = run(seed);
    if (again.ms < result.ms) result = { ...again };
  }
  const config = randomSiteConfig(makeRng(seed));
  rows.push({
    seed,
    ms: Math.round(result.ms),
    ok: result.ok,
    hash: "",
    config: `${config.coast}/r${config.rivers.length}/${Object.entries(config.features)
      .filter(([, on]) => on)
      .map(([k]) => k)
      .join("+")}`
  });
  for (const timing of profiler?.snapshot() ?? []) {
    const path = timing.path.replace(/attempt-\d+/g, "attempt-*");
    const entry = totals.get(path) ?? { elapsedMs: 0, selfMs: 0, calls: 0 };
    entry.elapsedMs += timing.elapsedMs;
    entry.selfMs += timing.selfMs;
    entry.calls += timing.calls;
    totals.set(path, entry);
  }
  // The document's hash, to see whether a speed change also changed the town.
  const hash = createHash("sha256")
    .update(JSON.stringify(result.city, (_, value) => (value instanceof Map ? [...value] : value)) ?? "null")
    .digest("hex")
    .slice(0, 12);
  rows.at(-1)!.hash = hash;
  const report = result.city?.facilityReport;
  const facilities = report ? `${report.placed}/${report.required}` : "-";
  console.log(
    `${seed}\t${Math.round(result.ms)} ms\t${result.ok ? "ok" : "FAILED"}\t${hash}\tfacilities ${facilities}\t${rows.at(-1)!.config}`
  );
}
const total = rows.reduce((sum, row) => sum + row.ms, 0);
const sorted = rows.map(row => row.ms).sort((a, b) => a - b);
console.log(
  `total ${total} ms, mean ${Math.round(total / rows.length)} ms, median ${sorted[Math.floor(sorted.length / 2)]} ms, failed ${rows.filter(r => !r.ok).length}`
);
if (totals.size) console.log("\nTop self time (all seeds):");
for (const [path, entry] of [...totals].sort((a, b) => b[1].selfMs - a[1].selfMs).slice(0, top))
  console.log(`${Math.round(entry.selfMs).toString().padStart(7)} self ${Math.round(entry.elapsedMs).toString().padStart(7)} total ${entry.calls.toString().padStart(5)}x  ${path}`);
if (fabricCallers.size) {
  console.log("\nbuildBlockFabric callers:");
  for (const [frames, entry] of [...fabricCallers].sort((a, b) => b[1].built - a[1].built))
    console.log(`${entry.built} built ${entry.cached} cached  ${frames}`);
}
if (jsonPath) writeFileSync(jsonPath, JSON.stringify({ rows, totals: Object.fromEntries(totals) }, null, 2));
