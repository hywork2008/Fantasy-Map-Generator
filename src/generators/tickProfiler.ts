import { rn } from "../utils";
import { DEBUG, TIME } from "../utils/debug";

/**
 * Aggregates per-step wall-clock cost across advanceTime() calls so the incremental cost of
 * adding a new tick hook (or core simulation step) can be measured instead of guessed.
 *
 * Recording is gated by TIME OR DEBUG.tickProfiler, not TIME alone: TIME defaults to false
 * (it also drives the much heavier console.time/timeEnd calls elsewhere, which measurably slow
 * a long SVG advance — see commit that flipped it off), but a bare performance.now() diff here
 * is cheap enough to opt into on demand via localStorage.setItem("debug",
 * JSON.stringify({ tickProfiler: true })) and reload, without paying the console.time cost.
 * The auto-printed summary stays gated by DEBUG.tickProfiler alone so normal play doesn't get a
 * console.table on every Advance Day/Month/Year batch.
 */
const RECORDING_ENABLED = TIME || DEBUG.tickProfiler === true;
export interface TickProfileEntry {
  label: string;
  calls: number;
  totalMs: number;
  lastMs: number;
  maxMs: number;
}

const _entries = new Map<string, TickProfileEntry>();

/**
 * Optional read-only observer told when each step starts and ends (measurement tools such as the
 * money-flow recorder, docs/plan/initial-wealth-calibration.md §5.1). It must not change the
 * world. Unset in normal play, which keeps measureTickStep's behaviour unchanged.
 */
export interface TickStepObserver {
  enter(label: string): void;
  exit(label: string): void;
}
// The observer measureTickStep calls: the one slot set by setTickStepObserver and the listeners added with
// addTickStepObserver, combined; null when there are none, so normal play keeps no wrapper.
let _observer: TickStepObserver | null = null;
let _slot: TickStepObserver | null = null;
const _listeners = new Set<TickStepObserver>();

function rebuildObserver(): void {
  const all = [...(_slot ? [_slot] : []), ..._listeners];
  _observer =
    all.length > 1
      ? {
          enter(label) {
            for (const each of all) each.enter(label);
          },
          exit(label) {
            for (let i = all.length - 1; i >= 0; i--) all[i].exit(label);
          }
        }
      : (all[0] ?? null);
}

/** Sets the one observer slot (or clears it with null). Observers added with addTickStepObserver stay. */
export function setTickStepObserver(observer: TickStepObserver | null): void {
  _slot = observer;
  rebuildObserver();
}

/**
 * Adds an observer alongside the slot (the monthly settlement report, which runs together with a script's own
 * recorder); returns its removal.
 */
export function addTickStepObserver(observer: TickStepObserver): () => void {
  _listeners.add(observer);
  rebuildObserver();
  return () => {
    _listeners.delete(observer);
    rebuildObserver();
  };
}

function observed<T>(label: string, fn: () => T): T {
  const observer = _observer!;
  observer.enter(label);
  try {
    return fn();
  } finally {
    observer.exit(label);
  }
}

/** Runs `fn`, recording its wall-clock cost under `label`. Zero overhead when recording is disabled. */
export function measureTickStep<T>(label: string, fn: () => T): T {
  if (_observer) {
    const inner = fn;
    fn = () => observed(label, inner);
  }
  if (!RECORDING_ENABLED) return fn();

  const start = performance.now();
  const result = fn();
  record(label, performance.now() - start);
  return result;
}

/**
 * Same as measureTickStep(), for an async step (e.g. one of the "*Incrementally" economy-
 * generation entry points that yield to the browser between batches). The recorded duration
 * spans the full awaited call, including any yields, so it reflects the effective wall-clock
 * cost a caller actually waited through — not just the synchronous dispatch time a plain
 * measureTickStep(label, () => asyncFn()) would capture.
 */
export async function measureTickStepAsync<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (_observer) {
    const observer = _observer;
    const inner = fn;
    fn = async () => {
      observer.enter(label);
      try {
        return await inner();
      } finally {
        observer.exit(label);
      }
    };
  }
  if (!RECORDING_ENABLED) return fn();

  const start = performance.now();
  const result = await fn();
  record(label, performance.now() - start);
  return result;
}

function record(label: string, elapsedMs: number): void {
  const entry = _entries.get(label) ?? { label, calls: 0, totalMs: 0, lastMs: 0, maxMs: 0 };
  entry.calls += 1;
  entry.totalMs += elapsedMs;
  entry.lastMs = elapsedMs;
  entry.maxMs = Math.max(entry.maxMs, elapsedMs);
  _entries.set(label, entry);
}

/** Snapshot of every measured step so far, most expensive (total time) first. */
export function getTickProfile(): TickProfileEntry[] {
  return Array.from(_entries.values()).sort((a, b) => b.totalMs - a.totalMs);
}

export function resetTickProfile(): void {
  _entries.clear();
}

/** Prints the current profile as a table, when DEBUG.tickProfiler is enabled. No-op otherwise. */
export function logTickProfile(): void {
  if (!DEBUG.tickProfiler) return;
  const entries = getTickProfile();
  if (!entries.length) return;

  console.table(
    entries.map(entry => ({
      step: entry.label,
      calls: entry.calls,
      "total ms": rn(entry.totalMs, 2),
      "avg ms": rn(entry.totalMs / entry.calls, 2),
      "last ms": rn(entry.lastMs, 2),
      "max ms": rn(entry.maxMs, 2)
    }))
  );
}
