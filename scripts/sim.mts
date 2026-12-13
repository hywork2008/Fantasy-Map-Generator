#!/usr/bin/env tsx
/**
 * Headless simulation runner (docs/plan/simulation-core-separation.md §20, S6).
 *
 * Loads a .fmg into a DOM-free SimulationHost (Node Adapter), advances it and writes the world:
 *
 *   npm run sim -- <map.fmg> [--days N] [--months N] [--years N] [--out world.fmg]
 *   npm run sim -- --generate [--seed S] [--settings settings.json] [--days N] [--out world.fmg]
 *                 [--extensions economy,nobility] [--timeline continue|new] [--settings settings.json]
 *                 [--hash]
 *
 * --generate   make a new world instead of loading one (docs/plan/dom-free-generation.md G5): the browser's
 *              generation without its stage review or drawing, then every map-ready task. --settings gives the
 *              request and its locks as the browser keeps them (e.g. {"template": "continents", "mapScope":
 *              "province"}); unlocked options are randomized from the seed as in the browser. A request without
 *              mapWidth/mapHeight uses a 1920x1080 canvas. Precreated PNG heightmaps need a browser.
 * --seed       the seed of --generate (default: a new one, printed)
 * --timeline   continue (default) replays the saved RNG; new starts a fresh timeline from the seed.
 * --settings   JSON object of settings (localStorage keys → string values), for keys the .fmg does not carry:
 *              world settings, and Options values such as {"culturesSet": "european"} that an older map
 *              lacks (docs/plan/options-three-sections.md K2).
 * --world-setting key=value   set a world setting (simulation/worldSettings.ts) on the loaded world,
 *              e.g. fmg-money-supply=on; repeatable. Unlike --settings it overrides the .fmg's value.
 * --commands scenario.json   run a debug scenario (docs/plan/simulation-debug-commands.md §6) after
 *              loading, before the --days/--months/--years advance; stops the run if a step fails.
 * --command-results f.ndjson   with --commands: one line per scenario step (ids, read values, errors).
 * --hash       print the golden digest of the result (same hash as `npm run test:sim-golden`).
 * --sample-every-months N   advance in N-month strides and append an observatory sample per stride
 *              to --samples (docs/plan/approach-traffic-observatory.md §6); same strides as sim:server.
 * --sample-detail burgs,routes,approaches,corridors,markets,wealth,luxury,trade,farmland,iron   limit the sample
 *                            (default: all but farmland and iron; iron: the iron shortfall's loss, npm run iron:metric)
 * --money-flows f.ndjson   with --sample-every-months: per stride, the change of every money stock
 *              attributed to the tick step that made it (docs/plan/initial-wealth-calibration.md §5.1)
 * --settlement-reports f.ndjson   one line per economy settlement (MonthlySettlementReport,
 *              src/extensions/economy/generators/settlementReport.ts): each account kind's and Good's
 *              opening/closing/posted/residual, the moves by step and channel, the claims. Works with or
 *              without the sampling options.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { HEADLESS_CANVAS_SIZE } from "../src/generators/generationPrepare";
import {
  BUILTIN_SIMULATION_EXTENSION_IDS,
  createNodeSimulationHost,
  hasStoredCanvasSize
} from "../src/simulation/adapters/node";
import { generationRequestStore } from "../src/state/generationRequestStore";
import { hashArchiveBytes } from "../src/simulation/goldenHash";
import { WORLD_SETTING_KEYS } from "../src/simulation/worldSettings";
import { setTickStepObserver } from "../src/generators/tickProfiler";
import { startSettlementReports } from "../src/extensions/economy/generators/settlementReport";
import { advanceSampled, createMoneyFlowRecorder, createObserveViews, parseDetails } from "./lib/observeViews.mts";

const log = (message: string) => console.error(`[sim] ${message}`);

function parseArgs(argv: string[]) {
  const options = {
    input: "",
    generate: false,
    seed: undefined as string | undefined,
    years: 0,
    months: 0,
    days: 0,
    out: undefined as string | undefined,
    extensions: BUILTIN_SIMULATION_EXTENSION_IDS,
    timeline: "continue" as "continue" | "new",
    settings: undefined as Record<string, string> | undefined,
    worldSettings: {} as Record<string, string>,
    hash: false,
    sampleEveryMonths: 0,
    samples: undefined as string | undefined,
    sampleDetail: undefined as string | undefined,
    moneyFlows: undefined as string | undefined,
    settlementReports: undefined as string | undefined,
    commands: undefined as string | undefined,
    commandResults: undefined as string | undefined
  };
  const args = [...argv];
  const value = (flag: string) => {
    const next = args.shift();
    if (!next || next.startsWith("--")) throw new Error(`Missing value for ${flag}`);
    return next;
  };
  const count = (flag: string) => {
    const n = Number(value(flag));
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${flag} must be a non-negative integer`);
    return n;
  };
  while (args.length) {
    const arg = args.shift() as string;
    if (arg === "--days") options.days = count(arg);
    else if (arg === "--generate") options.generate = true;
    else if (arg === "--seed") options.seed = value(arg);
    else if (arg === "--months") options.months = count(arg);
    else if (arg === "--years") options.years = count(arg);
    else if (arg === "--out") options.out = resolve(value(arg));
    else if (arg === "--extensions") options.extensions = value(arg).split(",").filter(Boolean);
    else if (arg === "--timeline") {
      const mode = value(arg);
      if (mode !== "continue" && mode !== "new") throw new Error("--timeline must be continue or new");
      options.timeline = mode;
    } else if (arg === "--settings") options.settings = JSON.parse(readFileSync(resolve(value(arg)), "utf8"));
    else if (arg === "--world-setting") {
      const [key, ...rest] = value(arg).split("=");
      if (!(WORLD_SETTING_KEYS as readonly string[]).includes(key) || !rest.length)
        throw new Error(`--world-setting must be key=value with key in ${WORLD_SETTING_KEYS.join(", ")}`);
      options.worldSettings[key] = rest.join("=");
    } else if (arg === "--hash") options.hash = true;
    else if (arg === "--sample-every-months") options.sampleEveryMonths = count(arg);
    else if (arg === "--samples") options.samples = resolve(value(arg));
    else if (arg === "--sample-detail") options.sampleDetail = value(arg);
    else if (arg === "--money-flows") options.moneyFlows = resolve(value(arg));
    else if (arg === "--settlement-reports") options.settlementReports = resolve(value(arg));
    else if (arg === "--commands") options.commands = resolve(value(arg));
    else if (arg === "--command-results") options.commandResults = resolve(value(arg));
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else if (!options.input) options.input = resolve(arg);
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  if (!options.input && !options.generate)
    throw new Error("Usage: npm run sim -- <map.fmg> | --generate [--seed S] [--days N] [--out world.fmg]");
  if (options.input && options.generate) throw new Error("--generate makes a world; do not give a map file too");
  if (options.seed !== undefined && !options.generate) throw new Error("--seed goes with --generate");
  if (options.generate && options.timeline !== "continue") throw new Error("--timeline is for a loaded map");
  if (Boolean(options.sampleEveryMonths) !== Boolean(options.samples))
    throw new Error("--sample-every-months and --samples go together");
  if (options.moneyFlows && !options.samples) throw new Error("--money-flows needs --sample-every-months and --samples");
  if (options.commandResults && !options.commands) throw new Error("--command-results needs --commands");
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const host = createNodeSimulationHost({ extensions: options.extensions, settings: options.settings });
  let started = performance.now();
  if (options.generate) {
    if (!hasStoredCanvasSize(options.settings))
      log(`no mapWidth/mapHeight in the settings: canvas ${HEADLESS_CANVAS_SIZE.mapWidth}x${HEADLESS_CANVAS_SIZE.mapHeight}`);
    await host.generate(options.seed === undefined ? {} : { seed: options.seed });
  } else {
    const bytes = readFileSync(options.input);
    await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      timeline: { mode: options.timeline }
    });
  }
  if (Object.keys(options.worldSettings).length)
    (host.simulation as { worldSettings?: Record<string, string> }).worldSettings = {
      ...(host.simulation.worldSettings ?? {}),
      ...options.worldSettings
    };
  // A generated world ran every map-ready task already.
  if (!options.generate) await host.prepare();
  const date = () => `${host.simulation.currentYear}-${host.simulation.currentMonth}-${host.simulation.currentDay}`;
  const source = options.generate
    ? `generated seed ${host.world.seed} (${host.world.graphWidth}x${host.world.graphHeight}, ${generationRequestStore.getState().template})`
    : `loaded ${options.input}`;
  log(`${source} (${options.extensions.join(", ") || "core only"}) at ${date()} in ${ms(started)}`);
  const debugCommands = host.simulation.debug?.log.length ?? 0;
  if (debugCommands) log(`this world was changed by ${debugCommands} debug commands (simulation.debug.log)`);

  if (options.commands) {
    started = performance.now();
    const scenario = await host.runDebugScenario(JSON.parse(readFileSync(options.commands, "utf8")));
    if (options.commandResults)
      writeFileSync(options.commandResults, scenario.results.map(result => `${JSON.stringify(result)}\n`).join(""));
    for (const result of scenario.results.filter(result => !result.ok))
      log(`scenario step ${result.index} (${result.command ?? "advance"}) failed: ${result.error}`);
    log(`ran ${scenario.results.length} scenario steps to ${date()} in ${ms(started)}`);
    if (!scenario.ok) {
      host.dispose();
      process.exitCode = 1;
      return;
    }
  }

  let reports = 0;
  let stopReports: (() => void) | null = null;
  const reportFile = options.settlementReports;
  if (reportFile) {
    writeFileSync(reportFile, "");
    stopReports = startSettlementReports(report => {
      reports++;
      appendFileSync(reportFile, `${JSON.stringify(report)}\n`);
    });
  }

  started = performance.now();
  const duration = { years: options.years, months: options.months, days: options.days };
  if (options.samples) {
    const observe = createObserveViews(
      () => host.world,
      () => ({ year: host.simulation.currentYear, month: host.simulation.currentMonth, day: host.simulation.currentDay, tick: host.simulation.tickCount })
    );
    const details = parseDetails(options.sampleDetail);
    // Luxury flows are counted between samples; start the first interval at the loaded date.
    if (details.includes("luxury")) observe.luxury();
    if (details.includes("trade")) observe.trade();
    writeFileSync(options.samples, "");
    const recorder = options.moneyFlows ? createMoneyFlowRecorder(() => host.world) : null;
    if (recorder && options.moneyFlows) {
      writeFileSync(options.moneyFlows, "");
      setTickStepObserver(recorder.observer);
    }
    const strides = await advanceSampled(host, duration, options.sampleEveryMonths, () => {
      const sample = observe.sample(details);
      appendFileSync(options.samples as string, `${JSON.stringify(sample)}\n`);
      if (recorder && options.moneyFlows)
        appendFileSync(options.moneyFlows, `${JSON.stringify({ date: sample.date, totals: recorder.totals(), flows: recorder.flush() })}\n`);
    });
    setTickStepObserver(null);
    log(`wrote ${strides} samples to ${options.samples}`);
  } else {
    host.advance(duration);
    // Economy's monthly settlement runs right after the advance returns.
    await new Promise(done => setImmediate(done));
  }
  log(`advanced to ${date()} (tick ${host.simulation.tickCount}) in ${ms(started)}`);
  if (stopReports) {
    stopReports();
    log(`wrote ${reports} settlement reports to ${options.settlementReports}`);
  }

  if (options.out || options.hash) {
    const result = await host.saveArchive();
    if (options.out) {
      writeFileSync(options.out, result);
      log(`wrote ${options.out} (${result.byteLength} bytes)`);
    }
    if (options.hash) console.log((await hashArchiveBytes(result)).digest);
  }
  host.dispose();
}

function ms(started: number): string {
  return `${Math.round(performance.now() - started)} ms`;
}

await main();
