/**
 * Scenario files (docs/plan/simulation-debug-commands.md §6): a JSON list of debug commands and
 * time advances, run in order. `as` binds a step's id to a name; a later `"$name"` argument is
 * replaced by it. The same runner serves the browser (`window.fmg.debug.run`) and `npm run sim`.
 */

import type { ExtensionCommandRequest, WorldCommit } from "@/runtime/worldRuntime";
import { debugFind } from "./debugFind";
import { debugRead } from "./debugRead";
import { DEBUG_EXTENSION_ID } from "./debugState";

export interface DebugCommandStep {
  command: string;
  /** Required for commands not named `debug.*`; overrides the owner otherwise. */
  extensionId?: string;
  payload?: unknown;
  /** Name under which this step's id is kept for later `"$name"` arguments. */
  as?: string;
  /** A failure is reported and the scenario goes on. */
  optional?: boolean;
}

export interface DebugAdvanceStep {
  advance: { days?: number; months?: number; years?: number };
}

export type DebugScenarioStep = DebugCommandStep | DebugAdvanceStep;

export interface DebugScenarioStepResult {
  index: number;
  ok: boolean;
  command?: string;
  advance?: DebugAdvanceStep["advance"];
  result?: unknown;
  error?: string;
  /** The simulation date after the step, `year-month-day`. */
  date: string;
}

export interface DebugScenarioPorts {
  dispatch(request: ExtensionCommandRequest): WorldCommit<unknown> | null;
  advance(duration: { years: number; months: number; days: number }): Promise<void> | void;
  date(): string;
}

/** Which extension registers each `debug.<area>.*` command family (§4). */
export const DEBUG_COMMAND_OWNERS: Readonly<Record<string, string>> = {
  technology: DEBUG_EXTENSION_ID,
  state: DEBUG_EXTENSION_ID,
  burg: DEBUG_EXTENSION_ID,
  unpin: DEBUG_EXTENSION_ID,
  mineral: "economy",
  mines: "economy",
  markets: "economy",
  trade: "economy",
  procurement: "economy",
  economy: "economy",
  climate: "economy",
  characters: "characters",
  war: "nobility",
  ruler: "nobility",
  hulls: "shipbuilding",
  fleet: "shipbuilding"
};

/** Commands that read the world; run as functions because an unchanged command returns no commit. */
const READ_FUNCTIONS: Readonly<Record<string, (payload: never) => unknown>> = {
  "debug.read": debugRead,
  "debug.find": debugFind
};

export function debugCommandOwner(step: DebugCommandStep): string {
  if (step.extensionId) return step.extensionId;
  const [prefix, area] = step.command.split(".");
  if (prefix !== "debug") throw new Error(`${step.command} is not a debug command; give its extensionId`);
  const owner = DEBUG_COMMAND_OWNERS[area];
  if (!owner) throw new Error(`Unknown debug command family ${area}; give its extensionId`);
  return owner;
}

function substitute(value: unknown, bindings: ReadonlyMap<string, unknown>): unknown {
  if (typeof value === "string" && value.startsWith("$")) {
    const name = value.slice(1);
    if (!bindings.has(name)) throw new Error(`No earlier step was bound as ${name}`);
    return bindings.get(name);
  }
  if (Array.isArray(value)) return value.map(item => substitute(item, bindings));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item, bindings)]));
  }
  return value;
}

/** `debug.read` paths name ids inside them (`pack.burgs.$port`): each `$name` segment is replaced. */
function substitutePathSegments(payload: unknown, bindings: ReadonlyMap<string, unknown>): unknown {
  if (!payload || typeof payload !== "object" || typeof (payload as { path?: unknown }).path !== "string")
    return payload;
  const path = (payload as { path: string }).path
    .split(".")
    .map(segment => (segment.startsWith("$") ? String(substitute(segment, bindings)) : segment))
    .join(".");
  return { ...payload, path };
}

/** The value `as` binds: the result's `id`, or the result itself when it is a number or string. */
function boundValue(result: unknown, command: string): unknown {
  if (typeof result === "number" || typeof result === "string") return result;
  if (result && typeof result === "object" && "id" in result) return (result as { id: unknown }).id;
  throw new Error(`${command} returned no id to bind`);
}

function isAdvanceStep(step: DebugScenarioStep): step is DebugAdvanceStep {
  return typeof step === "object" && step !== null && "advance" in step;
}

function checkedDuration(advance: unknown): { years: number; months: number; days: number } {
  if (!advance || typeof advance !== "object") throw new Error("advance needs { days, months or years }");
  const { years = 0, months = 0, days = 0 } = advance as Record<string, unknown>;
  const counts = [years, months, days];
  if (counts.some(count => !Number.isInteger(count) || (count as number) < 0) || counts.every(count => count === 0))
    throw new Error("advance needs a positive whole number of days, months or years");
  return { years: years as number, months: months as number, days: days as number };
}

/** Runs the steps in order. Stops at the first failing step that is not `optional`. */
export async function runDebugScenario(
  steps: readonly DebugScenarioStep[],
  ports: DebugScenarioPorts
): Promise<{ ok: boolean; results: DebugScenarioStepResult[] }> {
  if (!Array.isArray(steps)) throw new Error("A debug scenario is an array of steps");
  const bindings = new Map<string, unknown>();
  const results: DebugScenarioStepResult[] = [];
  for (const [index, step] of steps.entries()) {
    if (isAdvanceStep(step)) {
      try {
        await ports.advance(checkedDuration(step.advance));
        results.push({ index, ok: true, advance: step.advance, date: ports.date() });
        continue;
      } catch (error) {
        results.push({ index, ok: false, advance: step.advance, error: String(error), date: ports.date() });
        return { ok: false, results };
      }
    }
    const commandStep = step as DebugCommandStep;
    try {
      if (!commandStep || typeof commandStep.command !== "string" || !commandStep.command)
        throw new Error("A step needs a command or an advance");
      let payload = substitute(commandStep.payload, bindings);
      if (commandStep.command === "debug.read") payload = substitutePathSegments(payload, bindings);
      const read = READ_FUNCTIONS[commandStep.command];
      const result = read
        ? read(payload as never)
        : ports.dispatch({ extensionId: debugCommandOwner(commandStep), name: commandStep.command, payload })?.result;
      if (commandStep.as) bindings.set(commandStep.as, boundValue(result, commandStep.command));
      results.push({ index, ok: true, command: commandStep.command, result, date: ports.date() });
    } catch (error) {
      results.push({
        index,
        ok: false,
        command: commandStep?.command,
        error: error instanceof Error ? error.message : String(error),
        date: ports.date()
      });
      if (!commandStep?.optional) return { ok: false, results };
    }
  }
  return { ok: results.every(result => result.ok), results };
}
