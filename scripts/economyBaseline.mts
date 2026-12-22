#!/usr/bin/env tsx
/**
 * New-map baseline of the European economy (docs/plan/economy-region-profile.md §4 G3, G4).
 *
 * The golden test loads a saved map, whose goods are its own, so it misses a change to what a NEW map is
 * given. This generates small province maps headless from fixed seeds, advances them 12 months, and
 * compares the sections' digests with the stored ones, at the start (G3) and after the year (G4).
 *
 *   npm run economy:baseline                      # compare with src/simulation/__golden__/economy-europe.json
 *   npm run economy:baseline -- --update          # rewrite it (explain why in the commit)
 *   npm run economy:baseline -- --out temp/base   # also write the .fmg files, for scripts/simGoldenDiff.mts
 *
 * A section the stored file lacks (a new setting) is listed as added and does not fail the run.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeAndValidateWorldArchive } from "../src/runtime/worldArchive";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";
import { canonicalJson } from "../src/simulation/goldenHash";

type Sections = Record<string, string>;
type CaseReport = Record<"start" | "year", Sections>;

const BASELINE = resolve(import.meta.dirname, "../src/simulation/__golden__/economy-europe.json");

const COMMON = {
  template: "continents",
  mapScope: "province",
  mapScopeCells: "500",
  mapWidth: "1920",
  mapHeight: "1080",
  culturesSet: "european",
  initialSettlementPattern: "standard",
  populationRate: "1000",
  urbanization: "1",
  "fmg-caravan-raids": "off"
};

/**
 * One map per period the European calibration is used in. Latitude and rainfall are chosen so that England's,
 * the Mediterranean, the wet maritime and the boreal crop tables are all in use; no small map has the
 * temperateWarm or continental bands, which only europeBaseline.test.ts covers.
 */
const CASES: Readonly<Record<string, { seed: string; settings: Record<string, string> }>> = {
  "high-medieval": {
    seed: "3101",
    settings: { year: "1300", historicalPeriod: "highMedieval", gunpowderEraEnabled: "false", latitude: "30" }
  },
  "late-medieval": {
    seed: "3102",
    settings: { year: "1350", historicalPeriod: "lateMedieval", gunpowderEraEnabled: "false", latitude: "38", prec: "50" }
  },
  "age-of-exploration": {
    seed: "3103",
    settings: { year: "1550", historicalPeriod: "ageOfExploration", gunpowderEraEnabled: "true", latitude: "45", prec: "50" }
  }
};

/** Sections split one level further, so a mismatch names the table and a new option shows as added. */
const SPLIT = new Set(["world", "world.pack", "world.options", "simulation", "simulation.extensions"]);
const SPLIT_EXTENSION = "simulation.extensions.economy";
/** Written from the clock or from the archive's own bytes, not by the simulation. */
const VOLATILE_KEYS = new Set(["mapId", "mapHistory", "bankRoutes", "notes"]);
const VOLATILE_LEAVES = new Set(["inputHash"]);

function dropVolatileLeaves(value: unknown): void {
  if (!value || typeof value !== "object" || ArrayBuffer.isView(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (VOLATILE_LEAVES.has(key)) delete (value as Record<string, unknown>)[key];
    else dropVolatileLeaves(child);
  }
}

function digestSections(value: unknown, path: string, out: Sections): void {
  if ((SPLIT.has(path) || path === SPLIT_EXTENSION) && value && typeof value === "object") {
    for (const key of Object.keys(value).sort())
      if (!VOLATILE_KEYS.has(key)) digestSections((value as Record<string, unknown>)[key], `${path}.${key}`, out);
    return;
  }
  out[path] = createHash("sha256").update(canonicalJson(value)).digest("hex").slice(0, 16);
}

async function runCase(name: string, outDir: string | undefined): Promise<CaseReport> {
  const { seed, settings } = CASES[name];
  const host = createNodeSimulationHost({ settings: { ...COMMON, ...settings } });
  const capture = async (at: keyof CaseReport): Promise<Sections> => {
    const bytes = await host.saveArchive();
    if (outDir) writeFileSync(resolve(outDir, `${name}-${at}.fmg`), bytes);
    const { document } = await decodeAndValidateWorldArchive({
      blob: new Blob([bytes as BlobPart]),
      header: bytes.subarray(0, 4)
    });
    dropVolatileLeaves(document.simulation);
    const sections: Sections = {};
    digestSections(document.world, "world", sections);
    digestSections(document.simulation, "simulation", sections);
    return sections;
  };
  await host.generate({ seed });
  const start = await capture("start");
  host.advance({ months: 12 });
  // Economy's monthly settlement runs right after the advance returns.
  await new Promise(done => setImmediate(done));
  const year = await capture("year");
  host.dispose();
  return { start, year };
}

/** Each case runs in its own process: a host keeps its world in module state. */
function runCaseProcess(name: string, outDir: string | undefined): Promise<CaseReport> {
  return new Promise((done, fail) => {
    const child = spawn(
      process.execPath,
      [
        "--max-old-space-size=1536",
        "--import",
        "tsx",
        fileURLToPath(import.meta.url),
        "--case",
        name,
        ...(outDir ? ["--out", outDir] : [])
      ],
      { stdio: ["ignore", "ignore", "pipe", "ipc"] }
    );
    let report: CaseReport | undefined;
    let errors = "";
    child.stderr?.on("data", data => {
      errors = (errors + data).slice(-4000);
    });
    child.on("message", message => {
      report = message as CaseReport;
    });
    child.on("error", fail);
    child.on("close", code =>
      code === 0 && report ? done(report) : fail(new Error(`${name} failed (exit ${code})\n${errors}`))
    );
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const index = args.indexOf(name);
    return index < 0 ? undefined : args[index + 1];
  };
  const outDir = flag("--out") && resolve(flag("--out") as string);
  if (outDir) mkdirSync(outDir, { recursive: true });

  const only = flag("--case");
  if (only) {
    const report = await runCase(only, outDir);
    await new Promise<void>((done, fail) =>
      process.send?.(report, (error: Error | null) => (error ? fail(error) : done()))
    );
    process.disconnect();
    return;
  }

  const names = Object.keys(CASES);
  const reports = await Promise.all(names.map(name => runCaseProcess(name, outDir)));
  const actual = Object.fromEntries(names.map((name, index) => [name, reports[index]]));
  if (args.includes("--update")) {
    writeFileSync(BASELINE, `${JSON.stringify(actual, null, 2)}\n`);
    console.log(`wrote ${BASELINE}`);
    return;
  }

  const expected = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, CaseReport>;
  let failed = false;
  for (const name of names)
    for (const at of ["start", "year"] as const) {
      const before = expected[name]?.[at] ?? {};
      const after = actual[name][at];
      const changed = Object.keys(before).filter(key => before[key] !== after[key]);
      const added = Object.keys(after).filter(key => !(key in before));
      if (changed.length || !Object.keys(before).length) failed = true;
      console.log(
        `${name} ${at}: ${changed.length ? `CHANGED ${changed.join(", ")}` : `same (${Object.keys(before).length} sections)`}` +
          (added.length ? `; added ${added.join(", ")}` : "")
      );
    }
  if (failed) process.exitCode = 1;
}

await main();
