/**
 * Famine relief and the towns' discontent, State by State, month by month
 * (docs/plan/famine-relief-and-discontent.md §7). Only reads the world; no money moves.
 * Usage: tsx scripts/auditFamineRelief.mts <archive.fmg> <output.jsonl> [months=13] [--commands scenario.json]
 *   [--then <month> scenario.json] [--setting key=value]... [--option key=value]...
 * `--commands` runs a debug scenario first (docs/plan/simulation-debug-commands.md §6), e.g. one that
 * pins some States in famine with `debug.climate.setDisaster`; a failing step stops the run unless it
 * is `optional`. `--then` runs a second scenario after that month (e.g. `debug.unpin` to end the
 * famine); its `$name` values are the ids the first scenario bound. `--setting` sets a world setting
 * (e.g. `fmg-burg-uprisings=on`). `--option` sets a map option after loading (e.g.
 * `conflictAutonomy=autonomous`, so States plan their own wars; docs/plan/burg-defection.md D2);
 * FMG_CONFLICT_AUTONOMY=peace overrides it for calibration (docs/plan/calibration-peace-mode.md).
 * Unknown settings and options stop the run (scripts/lib/worldRunOptions.mts); the header records
 * what was applied, the caravan-raid default and the conflict policy in effect included.
 * The first line is a header with the scenario's results; then one line a month with, for every
 * State with towns: form, famine stage and shortfall, the year's relief by means, coverage `r` and
 * expectation `e`, and over its towns the relief grievance (and how many weigh a foreign State's
 * relief), discontent (mean, max, share above the effect floor 40) and food security; its rural and
 * urban population points and the year's flight and crossings (`state.emigration`); the towns in
 * petition and in uprising and the taxes the uprisings withheld (`state.uprisingWithheld`), with
 * each town's stage changes listed on the month they happened (`front`: the town is on the front line). Per State
 * also the front-line towns (an enemy regiment within the front radius) and the uprisings among
 * front-line and rear towns (docs/plan/war-status-review.md §5.3). Caravan raids are off (measurement default).
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getBurgMarketLedgers } from "../src/extensions/economy/context/trade";
import { DISCONTENT_EFFECT_FLOOR } from "../src/extensions/economy/generators/burgDiscontent";
import { getReliefExpectation, getRulerCompassion } from "../src/extensions/economy/generators/famineRelief";
import { enemyArmyPositions, warIntensityCap } from "../src/extensions/economy/generators/warFront";
import { isWarFootingActive } from "../src/extensions/economy/generators/warFooting";
import type { Burg, State } from "../src/extensions/hostTypes";
import { isStateInActiveConflict } from "../src/generators/activeConflict";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { applyWorldRunOptions, takeWorldRunOptions } from "./lib/worldRunOptions.mts";

const argv = process.argv.slice(2);
const commandsAt = argv.indexOf("--commands");
const commands = commandsAt >= 0 ? argv.splice(commandsAt, 2)[1] : undefined;
const thenAt = argv.indexOf("--then");
const [thenMonthText, thenCommands] = thenAt >= 0 ? argv.splice(thenAt, 3).slice(1) : [];
const thenMonth = thenMonthText === undefined ? undefined : Number(thenMonthText);
const run = takeWorldRunOptions(argv);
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
    "Usage: auditFamineRelief.mts <archive.fmg> <output.jsonl> [months=13] [--commands scenario.json] [--then <month> scenario.json] [--setting key=value]... [--option key=value]..."
  );
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
// Caravan raids are random; measurements run without them unless `--setting` turns them on.
const { settings, mapOptions } = applyWorldRunOptions(host, run, { "fmg-caravan-raids": "off" });
const steps = commands ? JSON.parse(readFileSync(commands, "utf8")) : undefined;
const scenario = steps ? await host.runDebugScenario(steps) : undefined;
writeFileSync(output, `${JSON.stringify({ input, months, settings, mapOptions, scenario: scenario?.results })}\n`);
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

let intensityOf = new Map<number, number>();
/** Towns of States at war with an enemy regiment within the front radius (war-status-review.md §5.3). */
let frontTowns = new Set<number>();

function stateRow(state: State, towns: Burg[]) {
  const discontent = towns.map(burg => burg.discontent ?? 0);
  const relief = state.lastReliefByMeans;
  return {
    state: state.i,
    form: state.form,
    stage: state.droughtStage ?? "calm",
    shortfall: round(state.droughtSeverity ?? 0),
    expected: round(getReliefExpectation(state)),
    // The ruler's compassion answers petitions (§4.8); a successor brings their own.
    rulerCompassion: getRulerCompassion(state),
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
    withheld: state.uprisingWithheld ?? null,
    // Towns that left (docs/plan/burg-defection.md): the totals must follow the new borders.
    invited: towns.filter(burg => burg.unrestStage === "uprising" && burg.unrestInvitedBy).length,
    defectionLog: state.defectionLog?.length ?? 0,
    civilUnrest: Boolean(state.civilUnrest),
    legitimacy: state.coupLegitimacy ?? null,
    militaryDiscontent: round(state.militaryDiscontent ?? 0, 1),
    aggregateTowns: state.burgs ?? null,
    aggregateCells: state.cells ?? null,
    // Which "at war" test holds (docs/plan/famine-relief-and-discontent.md P5): the war intensity
    // behind the towns' war discontent follows the active conflict; war footing follows Enemy relations.
    activeConflict: isStateInActiveConflict(state.i),
    hasEnemy: state.diplomacy?.includes("Enemy") ?? false,
    warFooting: isWarFootingActive(state),
    warIntensity: round(mean(towns.map(burg => intensityOf.get(burg.i) ?? 0)), 2),
    // Front-line towns and the uprisings among front-line and rear towns (§5.3, §11.2).
    frontTowns: towns.filter(burg => frontTowns.has(burg.i as number)).length,
    frontUprising: towns.filter(burg => burg.unrestStage === "uprising" && frontTowns.has(burg.i as number)).length,
    rearUprising: towns.filter(
      burg => burg.unrestStage === "uprising" && !frontTowns.has(burg.i as number) && isStateInActiveConflict(state.i)
    ).length
  };
}

const stageOf = new Map<number, string>();
const departed = new Set<number>();
/** The State each town that left was under last month, to see it taken back (burg-defection.md D2). */
const ownerOfLeft = new Map<number, number>();
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const { pack } = getWorldContext();
  const burgs = (pack.burgs as Burg[]).filter(burg => burg?.i && !burg.removed);
  const statesAtWar = new Set(
    (pack.states as State[]).filter(state => state?.i && !state.removed && isStateInActiveConflict(state.i)).map(state => state.i)
  );
  const enemyArmies = enemyArmyPositions(pack.states as State[], statesAtWar);
  frontTowns = new Set(
    burgs
      .filter(burg => burg.state && statesAtWar.has(burg.state))
      .filter(burg => warIntensityCap(burg, enemyArmies.get(burg.state as number) ?? [], 0) > 0)
      .map(burg => burg.i as number)
  );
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
      security: burg.security ?? null,
      front: frontTowns.has(burg.i as number)
    });
    stageOf.set(burg.i as number, stage);
  }
  const defections = [];
  for (const burg of burgs) {
    const leaving = burg.defection;
    if (!leaving || departed.has(burg.i as number)) continue;
    departed.add(burg.i as number);
    defections.push({
      burg: burg.i,
      kind: leaving.kind,
      from: leaving.fromStateId,
      to: leaving.toStateId,
      cells: leaving.cells.length,
      league: burg.independentGovernance?.leagueId ?? null,
      discontent: round(burg.discontent ?? 0, 1)
    });
  }
  // A town that left changing hands again: taken back by force, incorporated, or taken by another.
  const retaken = [];
  for (const burg of burgs) {
    if (!departed.has(burg.i as number)) continue;
    const before = ownerOfLeft.get(burg.i as number);
    const now = burg.state ?? 0;
    if (before !== undefined && before !== now) {
      const left = burg.defection;
      const sameMonth =
        left && left.year === host.simulation.currentYear && left.month === host.simulation.currentMonth;
      retaken.push({
        burg: burg.i,
        from: before,
        to: now,
        how: sameMonth ? left.kind : burg.independentGovernance?.protectorStateId === now ? "incorporation" : "capture",
        discontent: round(burg.discontent ?? 0, 1)
      });
    }
    ownerOfLeft.set(burg.i as number, now);
  }
  // Each State's war goals on towns that left it (`stateHistory`), with their tension.
  const goals = (host.simulation as { strategicGoals?: Record<number, { targetBurg: number; targetState: number; tension: number }[]> }).strategicGoals ?? {};
  const reclaimGoals = [];
  for (const [stateId, list] of Object.entries(goals)) {
    for (const goal of list ?? []) {
      if (!departed.has(goal.targetBurg)) continue;
      reclaimGoals.push({ state: Number(stateId), burg: goal.targetBurg, targetState: goal.targetState, tension: round(goal.tension, 1) });
    }
  }
  const cellsOf = new Map<number, number>();
  for (const stateId of pack.cells.state) cellsOf.set(stateId, (cellsOf.get(stateId) ?? 0) + 1);
  const free = burgs.filter(burg => !burg.state && burg.defection);
  intensityOf = new Map(getBurgMarketLedgers().map(ledger => [ledger.burgId, ledger.warIntensity ?? 0]));
  const rows = (pack.states as State[])
    .filter(state => state?.i && !state.removed)
    .map(state => stateRow(state, burgs.filter(burg => burg.state === state.i)))
    .filter(row => row.towns > 0)
    .map(row => ({ ...row, cellsNow: cellsOf.get(row.state as number) ?? 0 }));
  const sim = host.simulation;
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      date: `${sim.currentYear}-${sim.currentMonth}`,
      states: rows,
      unrestChanges: changes,
      defections,
      retaken,
      reclaimGoals,
      autonomous: { towns: free.length, leagues: new Set(free.map(burg => burg.independentGovernance?.leagueId)).size }
    })}\n`
  );
  if (month === thenMonth && thenCommands) {
    const thenSteps = JSON.parse(readFileSync(thenCommands, "utf8"));
    const then = await host.runDebugScenario(bind(thenSteps, boundIds()) as never);
    appendFileSync(output, `${JSON.stringify({ month, then: then.results })}\n`);
    // As with the first scenario, a failed `optional` step (a name no State was bound to) does not stop the run.
    if (then.results.some(result => !result.ok && !thenSteps[result.index]?.optional)) {
      host.dispose();
      throw new Error("The --then scenario failed; see its line");
    }
  }
}
host.dispose();
