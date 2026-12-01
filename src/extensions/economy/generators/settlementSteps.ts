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
import { measureTickStep, measureTickStepAsync } from "../../hostUtils";

export type SettlementRunMode = "sync" | "preparing";

export interface SettlementStep<C> {
  /** What the step does, named after the call it makes. Unique within its list. */
  readonly id: string;
  /** measureTickStep label. Omitted: the step runs inside its group's label. */
  readonly tick?: string;
  /** Runs only when this is true. Skipped steps are logged when tracing. */
  readonly when?: (context: C) => boolean;
  readonly run: (context: C) => void;
  /** Yielding variant for the Preparing economy pass. Returns false when cancelled. */
  readonly runAsync?: (context: C) => Promise<boolean>;
  /** false: not run in the Preparing economy pass (kept as found; see the step's comment). */
  readonly preparing?: false;
  /** Preparing economy pass: stop here (return false) when the pass has been cancelled. */
  readonly cancelCheckBefore?: true;
}

export interface SettlementGroup<C> {
  readonly id: string;
  readonly tick?: string;
  readonly steps: readonly SettlementEntry<C>[];
}

export type SettlementEntry<C> = SettlementStep<C> | SettlementGroup<C>;

export interface SettlementRunContext {
  /** Logs every step's wall time as "[Preparing economy] <id>: <ms> ms". */
  readonly trace?: boolean;
  /** Preparing economy pass: whether it has been cancelled. */
  readonly isCancelled?: () => boolean;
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

function shouldRun<C extends SettlementRunContext>(step: SettlementStep<C>, context: C, mode: SettlementRunMode) {
  if (mode === "preparing" && step.preparing === false) return false;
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
  mode: SettlementRunMode = "sync"
): void {
  for (const entry of entries) {
    if (isGroup(entry)) {
      const run = () => runSettlementSteps(entry.steps, context, mode);
      if (entry.tick) measureTickStep(entry.tick, run);
      else run();
      continue;
    }
    if (!shouldRun(entry, context, mode)) continue;
    const run = () => traced(context, entry.id, () => entry.run(context));
    if (entry.tick) measureTickStep(entry.tick, run);
    else run();
  }
}

function hasAsyncStep<C>(entry: SettlementEntry<C>): boolean {
  return isGroup(entry) ? entry.steps.some(hasAsyncStep) : entry.runAsync !== undefined;
}

/**
 * Runs the entries in order for the Preparing economy pass: steps with `runAsync` yield to the host, the rest run
 * as in runSettlementSteps. A group holding a yielding step cannot sit inside a synchronous measureTickStep, so its
 * own label is dropped in this mode. Returns false when the pass was cancelled.
 */
export async function runSettlementStepsIncrementally<C extends SettlementRunContext>(
  entries: readonly SettlementEntry<C>[],
  context: C
): Promise<boolean> {
  for (const entry of entries) {
    if (isGroup(entry)) {
      if (!hasAsyncStep(entry)) {
        runSettlementSteps([entry], context, "preparing");
        continue;
      }
      if (!(await runSettlementStepsIncrementally(entry.steps, context))) return false;
      continue;
    }
    if (entry.cancelCheckBefore && context.isCancelled?.()) return false;
    if (!shouldRun(entry, context, "preparing")) continue;
    const runAsync = entry.runAsync;
    if (!runAsync) {
      runSettlementSteps([entry], context, "preparing");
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
