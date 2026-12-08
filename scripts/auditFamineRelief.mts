/**
 * Famine relief and the towns' discontent, State by State, month by month
 * (docs/plan/famine-relief-and-discontent.md §7). Only reads the world; no money moves.
 * Usage: tsx scripts/auditFamineRelief.mts <archive.fmg> <output.jsonl> [months=13] [--commands scenario.json]
 *   [--then <month> scenario.json] [--setting key=value]...
 * `--commands` runs a debug scenario first (docs/plan/simulation-debug-commands.md §6), e.g. one that
 * pins some States in famine with `debug.climate.setDisaster`; a failing step stops the run unless it
 * is `optional`. `--then` runs a second scenario after that month (e.g. `debug.unpin` to end the
 * famine); its `$name` values are the ids the first scenario bound. `--setting` sets a world setting
 * (e.g. `fmg-burg-uprisings=on`).
 * The first line is a header with the scenario's results; then one line a month with, for every
 * State with towns: form, famine stage and shortfall, the year's relief by means, coverage `r` and
 * expectation `e`, and over its towns the relief grievance (and how many weigh a foreign State's
 * relief), discontent (mean, max, share above the effect floor 40) and food security; its rural and
 * urban population points and the year's flight and crossings (`state.emigration`); the towns in
 * petition and in uprising and the taxes the uprisings withheld (`state.uprisingWithheld`), with
 * each town's stage changes listed on the month they happened. Caravan raids are off (measurement default).
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { DISCONTENT_EFFECT_FLOOR } from "../src/extensions/economy/generators/burgDiscontent";
import { getReliefExpectation } from "../src/extensions/economy/generators/famineRelief";
import type { Burg, State } from "../src/extensions/hostTypes";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";

const argv = process.argv.slice(2);
const commandsAt = argv.indexOf("--commands");
const commands = commandsAt >= 0 ? argv.splice(commandsAt, 2)[1] : undefined;
const thenAt = argv.indexOf("--then");
const [thenMonthText, thenCommands] = thenAt >= 0 ? argv.splice(thenAt, 3).slice(1) : [];
const thenMonth = thenMonthText === undefined ? undefined : Number(thenMonthText);
const settings: Record<string, string> = {};
for (let at = argv.indexOf("--setting"); at >= 0; at = argv.indexOf("--setting")) {
  const [key, value] = (argv.splice(at, 2)[1] ?? "").split("=");
  if (!key || value === undefined) throw new Error("--setting needs key=value");
  settings[key] = value;
}
const [input, output, length = "13"] = argv;
const months = Number(length);
if (
  !input ||
  !output ||
  !Number.isSafeInteger(months) ||
  months < 1 ||
  (commandsAt >= 0 && !commands) ||
  (thenAt >= 0 && (!Number.isSafeInteger(thenMonth) || !thenCommands))
)
  throw new Error(
    "Usage: auditFamineRelief.mts <archive.fmg> <output.jsonl> [months=13] [--commands scenario.json] [--then <month> scenario.json] [--setting key=value]..."
  );
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  ...settings
};
const steps = commands ? JSON.parse(readFileSync(commands, "utf8")) : undefined;
const scenario = steps ? await host.runDebugScenario(steps) : undefined;
writeFileSync(output, `${JSON.stringify({ input, months, settings, scenario: scenario?.results })}\n`);
// A failed `optional` step (a form no State has here) does not stop the run.
if (scenario?.results.some(result => !result.ok && !steps[result.index]?.optional)) {
  host.dispose();
  throw new Error("The debug scenario failed; see the header line");
}

/** The ids the first scenario bound with `as`, for `$name` in the `--then` scenario. */
function boundIds(): Map<string, unknown> {
  const bound = new Map<string, unknown>();
  for (const result of scenario?.results ?? []) {
    const name = steps?.[result.index]?.as;
    const value = (result as { result?: unknown }).result;
    if (!name || !result.ok) continue;
    bound.set(name, value && typeof value === "object" && "id" in value ? (value as { id: unknown }).id : value);
  }
  return bound;
}

function bind(value: unknown, bound: Map<string, unknown>): unknown {
  if (typeof value === "string" && value.startsWith("$") && bound.has(value.slice(1))) return bound.get(value.slice(1));
  if (Array.isArray(value)) return value.map(item => bind(item, bound));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, bind(item, bound)]));
  return value;
}

function stateRow(state: State, towns: Burg[]) {
  const discontent = towns.map(burg => burg.discontent ?? 0);
  const relief = state.lastReliefByMeans;
  return {
    state: state.i,
    form: state.form,
    stage: state.droughtStage ?? "calm",
    shortfall: round(state.droughtSeverity ?? 0),
    expected: round(getReliefExpectation(state)),
    coverage: state.reliefCoverage ?? null,
    relief: relief ? { year: relief.year, remission: relief.remission, alms: relief.alms, grain: relief.grain } : null,
    treasury: round(state.treasury ?? 0, 0),
    towns: towns.length,
    grievance: round(mean(towns.map(burg => burg.reliefGrievance?.value ?? 0))),
    aggrieved: towns.filter(burg => (burg.reliefGrievance?.value ?? 0) > 0).length,
    foreignAggrieved: towns.filter(burg => burg.reliefGrievance?.foreignStateId).length,
    foreignGap: round(mean(towns.map(burg => burg.reliefGrievance?.foreignGap ?? 0))),
    rural: round(state.rural ?? 0, 1),
    urban: round(state.urban ?? 0, 1),
    emigration: state.emigration ?? null,
    discontent: round(mean(discontent), 2),
    discontentMax: round(Math.max(0, ...discontent), 2),
    over40: round(discontent.filter(value => value > DISCONTENT_EFFECT_FLOOR).length / towns.length),
    foodSecurity: round(mean(towns.map(burg => (typeof burg.foodSecurity === "number" ? burg.foodSecurity : 1)))),
    petition: towns.filter(burg => burg.unrestStage === "petition").length,
    uprising: towns.filter(burg => burg.unrestStage === "uprising").length,
    withheld: state.uprisingWithheld ?? null
  };
}

const stageOf = new Map<number, string>();
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const { pack } = getWorldContext();
  const burgs = (pack.burgs as Burg[]).filter(burg => burg?.i && !burg.removed);
  const changes = [];
  for (const burg of burgs) {
    const stage = burg.unrestStage ?? "none";
    if ((stageOf.get(burg.i as number) ?? "none") === stage) continue;
    changes.push({
      burg: burg.i,
      state: burg.state,
      from: stageOf.get(burg.i as number) ?? "none",
      to: stage,
      discontent: round(burg.discontent ?? 0, 1),
      security: burg.security ?? null
    });
    stageOf.set(burg.i as number, stage);
  }
  const rows = (pack.states as State[])
    .filter(state => state?.i && !state.removed)
    .map(state => stateRow(state, burgs.filter(burg => burg.state === state.i)))
    .filter(row => row.towns > 0);
  const sim = host.simulation;
  appendFileSync(
    output,
    `${JSON.stringify({ month, date: `${sim.currentYear}-${sim.currentMonth}`, states: rows, unrestChanges: changes })}\n`
  );
  if (month === thenMonth && thenCommands) {
    const then = await host.runDebugScenario(bind(JSON.parse(readFileSync(thenCommands, "utf8")), boundIds()) as never);
    appendFileSync(output, `${JSON.stringify({ month, then: then.results })}\n`);
    if (!then.ok) {
      host.dispose();
      throw new Error("The --then scenario failed; see its line");
    }
  }
}
host.dispose();
