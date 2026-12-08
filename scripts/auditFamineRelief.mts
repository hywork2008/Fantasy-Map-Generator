/**
 * Famine relief and the towns' discontent, State by State, month by month
 * (docs/plan/famine-relief-and-discontent.md §7). Only reads the world; no money moves.
 * Usage: tsx scripts/auditFamineRelief.mts <archive.fmg> <output.jsonl> [months=13] [--commands scenario.json]
 * `--commands` runs a debug scenario first (docs/plan/simulation-debug-commands.md §6), e.g. one that
 * pins some States in famine with `debug.climate.setDisaster`; a failing step stops the run unless it
 * is `optional`.
 * The first line is a header with the scenario's results; then one line a month with, for every
 * State with towns: form, famine stage and shortfall, the year's relief by means, coverage `r` and
 * expectation `e`, and over its towns the relief grievance (and how many weigh a foreign State's
 * relief), discontent (mean, max, share above the effect floor 40) and food security; its rural and
 * urban population points and the year's flight and crossings (`state.emigration`). Caravan raids are off (measurement default).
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
const [input, output, length = "13"] = argv;
const months = Number(length);
if (!input || !output || !Number.isSafeInteger(months) || months < 1 || (commandsAt >= 0 && !commands))
  throw new Error("Usage: auditFamineRelief.mts <archive.fmg> <output.jsonl> [months=13] [--commands scenario.json]");
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
const steps = commands ? JSON.parse(readFileSync(commands, "utf8")) : undefined;
const scenario = steps ? await host.runDebugScenario(steps) : undefined;
writeFileSync(output, `${JSON.stringify({ input, months, scenario: scenario?.results })}\n`);
// A failed `optional` step (a form no State has here) does not stop the run.
if (scenario?.results.some(result => !result.ok && !steps[result.index]?.optional)) {
  host.dispose();
  throw new Error("The debug scenario failed; see the header line");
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
    foodSecurity: round(mean(towns.map(burg => (typeof burg.foodSecurity === "number" ? burg.foodSecurity : 1))))
  };
}

for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const { pack } = getWorldContext();
  const burgs = (pack.burgs as Burg[]).filter(burg => burg?.i && !burg.removed);
  const rows = (pack.states as State[])
    .filter(state => state?.i && !state.removed)
    .map(state => stateRow(state, burgs.filter(burg => burg.state === state.i)))
    .filter(row => row.towns > 0);
  const sim = host.simulation;
  appendFileSync(output, `${JSON.stringify({ month, date: `${sim.currentYear}-${sim.currentMonth}`, states: rows })}\n`);
}
host.dispose();
