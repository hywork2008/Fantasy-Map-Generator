/**
 * Debug commands' host state (docs/plan/simulation-debug-commands.md §3, §8): the log of every
 * command that changed the world, saved with it so a measurement can tell such a world apart.
 * Absent on a world no debug command has touched, so those worlds save and hash as before.
 */

import { simulationContext } from "../../context/simulationContext";
import type { ExtensionCommandDefinition } from "../../runtime/worldRuntime";

/** Extension id under which the host registers its own debug commands (technology, states, burgs). */
export const DEBUG_EXTENSION_ID = "debug";

/** Ledger channel for goods and money a debug command creates or destroys (§8). */
export const DEBUG_LEDGER_CHANNEL = "debug";

export interface DebugLogEntry {
  year: number;
  month: number;
  day: number;
  tick: number;
  extensionId: string;
  command: string;
  /** JSON copy of the command's payload. */
  payload: unknown;
}

export interface DebugSimulationState {
  log: DebugLogEntry[];
}

function jsonCopy(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}

/** Records one world-changing debug command. */
export function appendDebugLog(extensionId: string, command: string, payload: unknown): void {
  simulationContext.debug ??= { log: [] };
  simulationContext.debug.log.push({
    year: simulationContext.currentYear,
    month: simulationContext.currentMonth,
    day: simulationContext.currentDay,
    tick: simulationContext.tickCount,
    extensionId,
    command,
    payload: jsonCopy(payload)
  });
}

export function getDebugLog(): readonly DebugLogEntry[] {
  return simulationContext.debug?.log ?? [];
}

/** A new map has no debug history. */
export function resetDebugState(): void {
  delete simulationContext.debug;
}

/**
 * Wraps a debug command so every call that changed the world is logged. Every debug command,
 * the host's and the extensions', is defined through this.
 */
export function defineDebugCommand(definition: ExtensionCommandDefinition): ExtensionCommandDefinition {
  if (!definition.name.startsWith("debug.")) throw new Error(`Debug command ${definition.name} must start with debug.`);
  return {
    ...definition,
    execute: payload => {
      const outcome = definition.execute(payload);
      if (outcome.changed) appendDebugLog(definition.extensionId, definition.name, payload);
      return outcome;
    }
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Archive check of `simulation.debug`; undefined is valid (no debug command ever ran). */
export function assertValidDebugState(value: unknown): void {
  if (value === undefined) return;
  if (!isRecord(value) || !Array.isArray(value.log)) throw new Error("Archive simulation.debug.log must be an array");
  for (const [index, entry] of value.log.entries()) {
    if (
      !isRecord(entry) ||
      !["year", "month", "day", "tick"].every(key => Number.isFinite(entry[key])) ||
      typeof entry.extensionId !== "string" ||
      !entry.extensionId ||
      typeof entry.command !== "string" ||
      !entry.command ||
      !("payload" in entry)
    ) {
      throw new Error(`Archive simulation.debug.log[${index}] is invalid`);
    }
  }
}
