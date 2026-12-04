#!/usr/bin/env tsx
/**
 * Harbour-model baseline (docs/plan/fmg-harbour-model.md §7, stage H0) for saved worlds.
 *
 * Loads each .fmg in Node and measures it twice: as saved, and after the current load repair
 * (`repairDualPortPlacements`) has re-sited river/sea ports and relinked their roads. The repair
 * is forced even when the archive records it as current, so both columns exist for every map.
 *
 * Usage:
 *   npx tsx scripts/harbourDiagnostics.mts [--out report.json] [--details 20] [--no-repair] [--quay-scope cellAndAdjacentWater|homeCell] <file.fmg> ...
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const args = process.argv.slice(2);
let out: string | undefined;
let details = 20;
let repair = true;
let quayScope: "cellAndAdjacentWater" | "homeCell" | undefined;
const files: string[] = [];
while (args.length) {
  const arg = args.shift()!;
  if (arg === "--out") out = args.shift();
  else if (arg === "--details") details = Number(args.shift());
  else if (arg === "--no-repair") repair = false;
  else if (arg === "--quay-scope") {
    const value = args.shift();
    if (value !== "cellAndAdjacentWater" && value !== "homeCell") throw new Error("--quay-scope cellAndAdjacentWater|homeCell");
    quayScope = value;
  }
  else files.push(arg);
}
if (!files.length) {
  console.error("Usage: npx tsx scripts/harbourDiagnostics.mts [--out report.json] [--details 20] [--no-repair] [--quay-scope cellAndAdjacentWater|homeCell] <file.fmg> ...");
  process.exit(1);
}

const log = (message: string) => console.error(`[harbours] ${message}`);
const { createNodeSimulationHost } = await import("../src/simulation/adapters/node");
const { harbourDiagnostics } = await import("../src/services/harbourDiagnostics");
const { repairDualPortPlacements } = await import("../src/runtime/dualPortPlacementTask");
const { optionsStore } = await import("../src/state/optionsStore");

// One host per process: the core keeps module-level state, so each file replaces the world.
const host = createNodeSimulationHost({ extensions: [] });
const report: Record<string, unknown> = {};
for (const file of files) {
  const bytes = readFileSync(file);
  const started = performance.now();
  await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const world = host.world;
  const unit = optionsStore.getState().distanceUnit;
  log(`${basename(file)}: loaded ${Math.round(performance.now() - started)} ms, ${world.pack.cells.i.length} cells`);
  const measure = () => {
    const t = performance.now();
    const result = harbourDiagnostics(world, unit, { detailLimit: details, quayScope });
    log(`  measured in ${Math.round(performance.now() - t)} ms`);
    return result;
  };
  const saved = measure();
  const entry: Record<string, unknown> = {
    seed: world.seed,
    mapName: world.options.mapName ?? null,
    cells: world.pack.cells.i.length,
    metersPerMapUnit: saved.metersPerMapUnit,
    loadRepairs: world.options.loadRepairs ?? null,
    saved
  };
  if (repair) {
    const before = new Map(world.pack.burgs.filter(b => b?.i).map(b => [b.i, [b.x, b.y]]));
    const t = performance.now();
    await repairDualPortPlacements({ isCurrent: () => true, reportProgress: () => {} } as never);
    const moved = world.pack.burgs.filter(b => {
      const p = b?.i ? before.get(b.i) : undefined;
      return p && Math.hypot(p[0] - b.x, p[1] - b.y) > 1e-7;
    });
    const shifts = moved
      .map(b => Math.hypot(before.get(b.i)![0] - b.x, before.get(b.i)![1] - b.y) * saved.metersPerMapUnit)
      .sort((a, b) => a - b);
    const q = (f: number) => (shifts.length ? Math.round(shifts[Math.min(shifts.length - 1, Math.floor(f * shifts.length))]) : 0);
    log(`  repair: ${moved.length} towns moved in ${Math.round(performance.now() - t)} ms`);
    entry.repair = { moved: moved.length, shiftMeters: { p50: q(0.5), p90: q(0.9), max: q(1) } };
    entry.repaired = measure();
  }
  report[basename(file)] = entry;
}

const summary = Object.fromEntries(
  Object.entries(report).map(([name, entry]) => {
    const e = entry as { saved: { counts: unknown }; repaired?: { counts: unknown }; repair?: unknown };
    return [name, { saved: e.saved.counts, ...(e.repaired ? { repair: e.repair, repaired: e.repaired.counts } : {}) }];
  })
);
if (out) {
  writeFileSync(out, JSON.stringify(report, null, 2));
  log(`wrote ${out}`);
}
console.log(JSON.stringify(summary, null, 2));
process.exit(0);
