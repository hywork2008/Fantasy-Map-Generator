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

/** Medical doctrine shares a pin can hold (same fields as State.medicalDoctrine). */
export interface DebugMedicalDoctrineShares {
  bloodletting?: number;
  mercurialTherapy?: number;
  miasma?: number;
  arsphenamine?: number;
}

/** Host values a debug command pinned (§3.3); the annual recalculation writes these instead. */
export interface DebugStatePins {
  contactMobility?: number;
  medicalDoctrine?: DebugMedicalDoctrineShares;
}

export interface DebugPins {
  /** Keyed by state id. */
  states?: Record<number, DebugStatePins>;
}

export interface DebugSimulationState {
  log: DebugLogEntry[];
  /** Absent until a command pins a host value. Extension pins live in the extension's own slice. */
  pins?: DebugPins;
}

function jsonCopy(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}

function ensureDebugState(): DebugSimulationState {
  simulationContext.debug ??= { log: [] };
  return simulationContext.debug;
}

/** Records one world-changing debug command. */
export function appendDebugLog(extensionId: string, command: string, payload: unknown): void {
  ensureDebugState().log.push({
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

/** The pinned host values of one state, if any. */
export function getStateDebugPins(stateId: number): Readonly<DebugStatePins> | undefined {
  return simulationContext.debug?.pins?.states?.[stateId];
}

/**
 * Sets (value given) or clears (undefined) one pinned host value of a state. Returns whether a
 * pin was there before. Empty containers are dropped so the saved state stays minimal.
 */
export function setStateDebugPin<K extends keyof DebugStatePins>(
  stateId: number,
  field: K,
  value: DebugStatePins[K] | undefined
): boolean {
  const states = simulationContext.debug?.pins?.states;
  const had = states?.[stateId]?.[field] !== undefined;
  if (value === undefined) {
    if (!had) return false;
    const pins = states![stateId];
    delete pins[field];
    if (!Object.keys(pins).length) delete states![stateId];
    if (!Object.keys(states!).length) delete simulationContext.debug!.pins;
    return true;
  }
  const debug = ensureDebugState();
  debug.pins ??= {};
  debug.pins.states ??= {};
  debug.pins.states[stateId] ??= {};
  debug.pins.states[stateId][field] = value;
  return had;
}

/** Removes one pin of `command`'s value for `id`; true when a pin was removed. */
export type DebugUnpinHandler = (id: unknown) => boolean;

const unpinHandlers = new Map<string, DebugUnpinHandler>();

/**
 * Registers how `debug.unpin` removes the pins a command sets (§3.3, §5.8). The host registers
 * its own; an extension registers one for each of its pinning commands.
 */
export function registerDebugUnpinHandler(command: string, handler: DebugUnpinHandler): () => void {
  if (unpinHandlers.has(command)) throw new Error(`Debug unpin handler for ${command} is already registered`);
  unpinHandlers.set(command, handler);
  return () => {
    if (unpinHandlers.get(command) === handler) unpinHandlers.delete(command);
  };
}

export function getDebugUnpinHandler(command: string): DebugUnpinHandler | undefined {
  return unpinHandlers.get(command);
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
  assertValidDebugPins(value.pins);
}

const DOCTRINE_FIELDS = new Set(["bloodletting", "mercurialTherapy", "miasma", "arsphenamine"]);

const isShare = (value: unknown): boolean => typeof value === "number" && value >= 0 && value <= 1;

function assertValidDebugPins(pins: unknown): void {
  if (pins === undefined) return;
  if (!isRecord(pins)) throw new Error("Archive simulation.debug.pins must be an object");
  if (pins.states === undefined) return;
  if (!isRecord(pins.states)) throw new Error("Archive simulation.debug.pins.states must be an object");
  for (const [stateId, statePins] of Object.entries(pins.states)) {
    const where = `Archive simulation.debug.pins.states[${stateId}]`;
    if (!/^[1-9][0-9]*$/.test(stateId) || !isRecord(statePins)) throw new Error(`${where} is invalid`);
    const { contactMobility, medicalDoctrine } = statePins;
    if (contactMobility !== undefined && !isShare(contactMobility))
      throw new Error(`${where}.contactMobility must be 0..1`);
    if (medicalDoctrine !== undefined) {
      if (
        !isRecord(medicalDoctrine) ||
        Object.entries(medicalDoctrine).some(([field, share]) => !DOCTRINE_FIELDS.has(field) || !isShare(share))
      )
        throw new Error(`${where}.medicalDoctrine is invalid`);
    }
  }
}
