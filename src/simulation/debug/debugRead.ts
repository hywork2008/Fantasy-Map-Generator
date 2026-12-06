/**
 * `debug.read` (docs/plan/simulation-debug-commands.md §5.8): reads a value of the live world by
 * path and returns a JSON-safe copy. It changes nothing, so it is a plain function, not a command:
 * a command that changes nothing produces no commit and its result would be lost.
 */

import { simulationContext } from "../../context/simulationContext";
import { worldContext } from "../../context/worldContext";

export interface DebugReadRequest {
  /** Dotted path from `pack`, `world` or `simulation`, e.g. `pack.states.3.medicalDoctrine`. */
  path?: string;
  /** With `slice`: reads `simulation.extensions.<extensionId>.<slice>`. */
  extensionId?: string;
  slice?: string;
  /** Start and length of the part of an array to return in full. */
  range?: [number, number];
}

/** Arrays longer than this, and every typed array, come back as a summary unless `range` cuts them. */
export const DEBUG_READ_ARRAY_LIMIT = 1000;
const MAX_DEPTH = 8;

export interface DebugArraySummary {
  summary: "array";
  length: number;
  min?: number;
  max?: number;
}

type TypedArray = ArrayLike<number> & ArrayBufferView;

const isTypedArray = (value: unknown): value is TypedArray => ArrayBuffer.isView(value) && !(value instanceof DataView);

function summarize(values: ArrayLike<unknown>): DebugArraySummary {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let numeric = values.length > 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      numeric = false;
      break;
    }
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return numeric ? { summary: "array", length: values.length, min, max } : { summary: "array", length: values.length };
}

function toJsonSafe(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) return String(value);
    if (typeof value === "function" || typeof value === "symbol") return undefined;
    if (typeof value === "bigint") return String(value);
    return value;
  }
  if (isTypedArray(value)) return summarize(value);
  if (seen.has(value)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[depth]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (value.length > DEBUG_READ_ARRAY_LIMIT) return summarize(value);
      return value.map(item => toJsonSafe(item, depth + 1, seen) ?? null);
    }
    if (value instanceof Map) return toJsonSafe(Object.fromEntries(value), depth, seen);
    if (value instanceof Set) return toJsonSafe([...value], depth, seen);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const safe = toJsonSafe(item, depth + 1, seen);
      if (safe !== undefined) out[key] = safe;
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function resolvePath(path: string): unknown {
  const [root, ...rest] = path.split(".").filter(Boolean);
  let current: unknown =
    root === "pack"
      ? worldContext.pack
      : root === "world"
        ? worldContext
        : root === "simulation"
          ? simulationContext
          : (() => {
              throw new Error(`debug.read: path must start with pack, world or simulation (got ${path})`);
            })();
  for (const key of rest) {
    if (current === null || current === undefined) throw new Error(`debug.read: ${path} does not exist`);
    if (current instanceof Map)
      current = current.get(Number.isNaN(Number(key)) ? key : Number(key)) ?? current.get(key);
    else current = (current as Record<string, unknown>)[key];
  }
  if (current === undefined) throw new Error(`debug.read: ${path} does not exist`);
  return current;
}

/** Reads one value of the live world. */
export function debugRead(request: DebugReadRequest): unknown {
  if (!request || typeof request !== "object")
    throw new Error("debug.read requires { path } or { extensionId, slice }");
  let value: unknown;
  if (request.path) value = resolvePath(request.path);
  else if (request.extensionId && request.slice)
    value = (simulationContext.extensions as Record<string, Record<string, unknown> | undefined>)[
      request.extensionId
    ]?.[request.slice];
  else throw new Error("debug.read requires { path } or { extensionId, slice }");

  if (request.range) {
    const [start, length] = request.range;
    if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length < 0)
      throw new Error("debug.read: range must be [start, length] of non-negative integers");
    if (!Array.isArray(value) && !isTypedArray(value)) throw new Error("debug.read: range needs an array");
    value = Array.from(value as ArrayLike<unknown> as unknown[]).slice(start, start + length);
    return (value as unknown[]).map(item => toJsonSafe(item, 1, new WeakSet()) ?? null);
  }
  return toJsonSafe(value, 0, new WeakSet()) ?? null;
}
