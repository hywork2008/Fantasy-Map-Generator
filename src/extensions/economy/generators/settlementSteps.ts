/**
 * Ordered step lists for the economy's settlements (docs/plan/economy/advance-time-economy-pipeline.md Phase 1).
 *
 * A settlement used to be the call order of a few long functions — `production.settle`'s body in simulation.ts,
 * and Production's start/finish cycle with a hand-copied "Incrementally" twin for the Preparing economy pass that
 * had drifted from it. The order now lives in one list per settlement, and both the synchronous and the yielding
 * run walk the same list, so a step cannot be added to one and forgotten in the other.
 *
 * A step's `tick` is its `measureTickStep` label (profiling and the money-flow audits attribute by it); a group's
 * `tick` wraps all its steps, as the nested measureTickStep calls did.
 */

import { measureTickStep, measureTickStepAsync } from "@/extensions/hostUtils";
import { withFrozenClimateInputs } from "@/generators/climateInputScope";
import type { AccountKind } from "./accounts";
import type { StockStore } from "./stockMoves";

/** What a step can move: a kind of money account, the markets' goods rows (`goods`) or the granaries. */
export type MoveTarget = AccountKind | "goods" | "granary";

/** Who can own a mine, a mill, a saltworks or a lord's right and so be paid from it (rightsOwnership.ts). */
export const RIGHT_HOLDERS: readonly MoveTarget[] = ["state", "department", "burg", "lordPurse", "character"];

export interface SettlementStep<C> {
  /** What the step does, named after the call it makes. Unique within its list. */
  readonly id: string;
  /** measureTickStep label. Omitted: the step runs inside its group's label. */
  readonly tick?: string;
  /**
   * The money accounts and stores the step may change. Omitted: none. The settlement report lists a change outside
   * them (`undeclaredMoves`) and settlementReport.node.test.ts fails on it, so a step cannot start to pay from a purse
   * or draw from a store it has no business with unnoticed. A step that runs another list (Production.produce)
   * declares only what it moves itself.
   */
  readonly moves?: readonly MoveTarget[];
  /** Runs only when this is true. Skipped steps are logged when tracing. */
  readonly when?: (context: C) => boolean;
  readonly run: (context: C) => void;
  /** Yielding variant for the Preparing economy pass. Returns false when cancelled. */
  readonly runAsync?: (context: C) => Promise<boolean>;
  /** Preparing economy pass: stop here (return false) when the pass has been cancelled. */
  readonly cancelCheckBefore?: true;
}

export interface SettlementGroup<C> {
  readonly id: string;
  readonly tick?: string;
  /** Runs the group's steps inside something, e.g. a random stream of their own. Synchronous groups only. */
  readonly around?: (run: () => void) => void;
  readonly steps: readonly SettlementEntry<C>[];
}

export type SettlementEntry<C> = SettlementStep<C> | SettlementGroup<C>;

export interface SettlementRunContext {
  /** Logs every step's wall time as "[Preparing economy] <id>: <ms> ms". */
  readonly trace?: boolean;
  /** Preparing economy pass: whether it has been cancelled. */
  readonly isCancelled?: () => boolean;
  /**
   * Preparing economy pass: wraps each synchronous step, e.g. in a cache the synchronous run holds for the whole
   * list. The yielding pass cannot hold it across a yield, since the map may change while it waits.
   */
  readonly aroundSyncStep?: <T>(run: () => T) => T;
}

interface RunningStep {
  /** The step's id, prefixed with its groups' ids ("group/step"). */
  readonly path: string;
  readonly moves: readonly MoveTarget[];
}

const NO_MOVES: readonly MoveTarget[] = [];
const running: RunningStep[] = [];

/** The innermost step running now, for the ledgers. Null outside a list and in a step's yielding variant. */
export function getRunningSettlementStep(): RunningStep | null {
  return running.length ? running[running.length - 1] : null;
}

/** The target a stock ledger's store names. */
export function stockMoveTarget(store: StockStore): MoveTarget {
  return store === "granary" ? "granary" : "goods";
}

let stepObserver: ((path: string) => void) | null = null;

/** Observation only (docs/analytics): called with each synchronous step's path after it has run. */
export function setSettlementStepObserver(observer: ((path: string) => void) | null): void {
  stepObserver = observer;
}

function runStep<C extends SettlementRunContext>(step: SettlementStep<C>, context: C, prefix: string): void {
  const path = `${prefix}${step.id}`;
  running.push({ path, moves: step.moves ?? NO_MOVES });
  try {
    step.run(context);
  } finally {
    running.pop();
  }
  stepObserver?.(path);
}

function isGroup<C>(entry: SettlementEntry<C>): entry is SettlementGroup<C> {
  return "steps" in entry;
}

function traced<T>(context: SettlementRunContext, id: string, fn: () => T): T {
  if (!context.trace) return fn();
  const startedAt = performance.now();
  try {
    return fn();
  } finally {
    console.log(`[Preparing economy] ${id}: ${Math.round(performance.now() - startedAt)} ms`);
  }
}

async function tracedAsync<T>(context: SettlementRunContext, id: string, fn: () => Promise<T>): Promise<T> {
  if (!context.trace) return fn();
  const startedAt = performance.now();
  try {
    return await fn();
  } finally {
    console.log(`[Preparing economy] ${id}: ${Math.round(performance.now() - startedAt)} ms`);
  }
}

function shouldRun<C extends SettlementRunContext>(step: SettlementStep<C>, context: C) {
  if (step.when && !step.when(context)) {
    if (context.trace) console.log(`[Preparing economy] ${step.id}: skipped`);
    return false;
  }
  return true;
}

/** Runs the entries in order, synchronously. */
export function runSettlementSteps<C extends SettlementRunContext>(
  entries: readonly SettlementEntry<C>[],
  context: C,
  prefix = ""
): void {
  for (const entry of entries) {
    if (isGroup(entry)) {
      const runSteps = () => runSettlementSteps(entry.steps, context, `${prefix}${entry.id}/`);
      const around = entry.around;
      const run = around ? () => around(runSteps) : runSteps;
      if (entry.tick) measureTickStep(entry.tick, run);
      else run();
      continue;
    }
    if (!shouldRun(entry, context)) continue;
    const run = () => traced(context, entry.id, () => runStep(entry, context, prefix));
    if (entry.tick) measureTickStep(entry.tick, run);
    else run();
  }
}

function hasAsyncStep<C>(entry: SettlementEntry<C>): boolean {
  return isGroup(entry) ? entry.steps.some(hasAsyncStep) : entry.runAsync !== undefined;
}

/** A synchronous part of the yielding pass: the climate inputs cannot change inside it, so its caches validate once. */
function runSyncInPass<C extends SettlementRunContext>(
  entries: readonly SettlementEntry<C>[],
  context: C,
  prefix: string
): void {
  const run = () => runSettlementSteps(entries, context, prefix);
  withFrozenClimateInputs(() => (context.aroundSyncStep ? context.aroundSyncStep(run) : run()));
}

/**
 * Runs the entries in order for the Preparing economy pass: steps with `runAsync` yield to the host, the rest run
 * as in runSettlementSteps. A group holding a yielding step cannot sit inside a synchronous measureTickStep, so its
 * own label is dropped in this mode. Returns false when the pass was cancelled.
 */
export async function runSettlementStepsIncrementally<C extends SettlementRunContext>(
  entries: readonly SettlementEntry<C>[],
  context: C,
  prefix = ""
): Promise<boolean> {
  for (const entry of entries) {
    if (isGroup(entry)) {
      if (!hasAsyncStep(entry)) {
        runSyncInPass([entry], context, prefix);
        continue;
      }
      if (!(await runSettlementStepsIncrementally(entry.steps, context, `${prefix}${entry.id}/`))) return false;
      continue;
    }
    if (entry.cancelCheckBefore && context.isCancelled?.()) return false;
    if (!shouldRun(entry, context)) continue;
    const runAsync = entry.runAsync;
    if (!runAsync) {
      runSyncInPass([entry], context, prefix);
      continue;
    }
    const run = () => tracedAsync(context, entry.id, () => runAsync(context));
    const completed = entry.tick ? await measureTickStepAsync(entry.tick, run) : await run();
    if (!completed) return false;
  }
  return true;
}

/** Step ids in run order, a group's steps prefixed with the group's id ("group/step"). For order tests. */
export function listSettlementStepIds<C>(entries: readonly SettlementEntry<C>[], prefix = ""): string[] {
  return entries.flatMap(entry =>
    isGroup(entry) ? listSettlementStepIds(entry.steps, `${prefix}${entry.id}/`) : [`${prefix}${entry.id}`]
  );
}
