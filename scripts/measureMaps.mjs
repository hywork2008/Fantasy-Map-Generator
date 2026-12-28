/**
 * Runs one measurement probe on several maps, at most two at a time: the only heavy work that may run side by side
 * (AGENTS.md, the rule on heavy processes; docs/tools/economy-calibration-loop.md §6.2).
 *
 *   npm run measure:maps -- --probe <probe.mts> --out <dir> [--prefix after-] [--ext jsonl] [--months 36]
 *                           [--jobs 2] [--heap 2048] [--root <checkout>] <map.fmg>...
 *
 * Each map runs `<probe> <map> <out>/<prefix><seed>.<ext> <months>` with its log beside the output; `world-2104.fmg`
 * has the seed 2104. Environment variables reach the probe. `--root` runs the probe of another checkout, such as the
 * worktree of the code before a change; `--probe` is then relative to it.
 *
 * Only one map runs at a time when memory is short or swap grows. After a failure no other map starts, and the command
 * to finish the rest is left to the caller: the maps not measured are listed.
 */
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const MAX_JOBS = 2;
/** The largest measured peak was 2.7 GB (world-2104, 36 months, 2048 MB heap limit, 2026-12-28). */
const MEMORY_BEYOND_HEAP_MB = 750;
const SWAP_GROWTH_LIMIT_MB = 512;
const SAMPLE_MS = 5000;

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    probe: { type: "string" },
    out: { type: "string" },
    prefix: { type: "string", default: "" },
    ext: { type: "string", default: "jsonl" },
    months: { type: "string", default: "36" },
    jobs: { type: "string", default: String(MAX_JOBS) },
    heap: { type: "string", default: "2048" },
    root: { type: "string", default: "." }
  }
});

function fail(message) {
  console.error(message);
  process.exit(1);
}

function wholeNumber(name, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(options[name]);
  if (!Number.isInteger(value) || value < 1 || value > max) fail(`--${name} must be a whole number from 1 to ${max}`);
  return value;
}

if (!options.probe || !options.out || !positionals.length) fail("Needs --probe, --out and at least one map");
const months = wholeNumber("months");
const jobs = wholeNumber("jobs", MAX_JOBS);
const heap = wholeNumber("heap");
const root = resolve(options.root);
const probe = resolve(root, options.probe);
const out = resolve(options.out);
const mapPaths = positionals.map(path => resolve(path));
for (const path of [probe, ...mapPaths]) if (!existsSync(path)) fail(`Not found: ${path}`);

const runs = mapPaths
  .map(map => {
    const name = `${options.prefix}${basename(map, ".fmg").replace(/^world-/, "")}`;
    return { map, name, output: join(out, `${name}.${options.ext}`), log: join(out, `${name}.log`) };
  })
  // The largest map takes the longest: starting with it keeps both lanes busy to the end.
  .sort((a, b) => statSync(b.map).size - statSync(a.map).size);
if (new Set(runs.map(run => run.name)).size !== runs.length) fail("Two maps would write the same output");
mkdirSync(out, { recursive: true });

function commandOutput(command, ...args) {
  try {
    return execFileSync(command, args, { encoding: "utf8" });
  } catch {
    return "";
  }
}

/** Free memory plus what macOS gives back on demand (file cache, purgeable pages); null where it is unknown. */
function availableMb() {
  const report = commandOutput("vm_stat");
  const pageSize = Number(report.match(/page size of (\d+) bytes/)?.[1]);
  if (!pageSize) return null;
  const pages = label => Number(report.match(new RegExp(`${label}:\\s+(\\d+)`))?.[1] ?? 0);
  return ((pages("Pages free") + pages("File-backed pages") + pages("Pages purgeable")) * pageSize) / 2 ** 20;
}

function swapUsedMb() {
  return Number(commandOutput("sysctl", "-n", "vm.swapusage").match(/used = ([\d.]+)M/)?.[1] ?? 0);
}

const time = () => new Date().toTimeString().slice(0, 8);
const startSwap = swapUsedMb();
const running = new Map();
const failed = [];
let swapGrew = false;
let stopping = false;

/** Whether another map may start beside the running one, which may not have reached its peak yet. */
function hasRoomForAnother() {
  if (running.size >= jobs || swapGrew) return false;
  const available = availableMb();
  if (available === null) return false;
  const perRun = heap + MEMORY_BEYOND_HEAP_MB;
  const yetToGrow = [...running.values()].reduce((sum, run) => sum + Math.max(0, perRun - run.rssMb), 0);
  if (available >= yetToGrow + perRun) return true;
  if (!hasRoomForAnother.told) console.log(`${time()} one map at a time: ${Math.round(available)} MB available`);
  hasRoomForAnother.told = true;
  return false;
}

function start(run) {
  // An output left from an earlier run must not pass for this one's.
  rmSync(run.output, { force: true });
  const log = openSync(run.log, "w");
  const child = spawn(
    process.execPath,
    [`--max-old-space-size=${heap}`, "--import", "tsx", probe, run.map, run.output, String(months)],
    { cwd: root, stdio: ["ignore", log, log] }
  );
  closeSync(log);
  const state = { child, rssMb: 0, peakMb: 0, startedAt: Date.now() };
  running.set(run, state);
  console.log(`${time()} ${run.name} started`);
  let ended = false;
  const end = result => {
    if (ended) return;
    ended = true;
    running.delete(run);
    const ok = result === 0 && existsSync(run.output) && statSync(run.output).size > 0;
    if (!ok) failed.push(run);
    const seconds = Math.round((Date.now() - state.startedAt) / 1000);
    const outcome = ok ? "done" : `FAILED (${result}), see ${run.log}`;
    console.log(`${time()} ${run.name} ${outcome}: ${seconds}s, peak ${state.peakMb} MB, swap ${swapUsedMb()} MB`);
    startNext();
  };
  child.on("error", error => end(error.message));
  child.on("exit", (code, signal) => end(code ?? signal));
}

function startNext() {
  if (!failed.length && !stopping) {
    while (runs.length && (running.size === 0 || hasRoomForAnother())) start(runs.shift());
  }
  if (running.size) return;
  clearInterval(sampler);
  const unmeasured = [...failed, ...runs];
  if (unmeasured.length) fail(`Not measured: ${unmeasured.map(run => run.map).join(" ")}`);
  console.log(`${time()} all done`);
}

const sampler = setInterval(() => {
  for (const state of running.values()) {
    state.rssMb = Math.round(Number(commandOutput("ps", "-o", "rss=", "-p", String(state.child.pid))) / 1024);
    state.peakMb = Math.max(state.peakMb, state.rssMb);
  }
  if (!swapGrew && swapUsedMb() - startSwap > SWAP_GROWTH_LIMIT_MB) {
    swapGrew = true;
    console.log(`${time()} swap grew by more than ${SWAP_GROWTH_LIMIT_MB} MB: the rest run one at a time`);
  }
}, SAMPLE_MS);

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    stopping = true;
    for (const { child } of running.values()) child.kill("SIGTERM");
  });
}

startNext();
