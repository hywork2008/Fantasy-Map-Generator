/**
 * Economy's famine and town unrest debug commands (docs/plan/famine-relief-and-discontent.md §7).
 * `debug.climate.setDisaster` forces a State's harvest shortfall and disaster stage, so relief,
 * discontent and migration can be measured on maps whose weather never drew a famine (P0).
 * `debug.economy.setBurgDiscontent` writes towns' discontent, so petitions, uprisings and
 * defections can be reached without waiting out a famine first (P5).
 */

import { getWorldContext } from "@/extensions/economy/economyContext";
import { clampBurgDiscontent, DISCONTENT_MAX } from "@/extensions/economy/generators/burgDiscontent";
import {
  ClimateDisasters,
  DISASTER_KINDS,
  DISASTER_STAGES,
  type DisasterKind,
  type DisasterStage,
  getDebugDisasterPins,
  setDebugDisasterPins
} from "@/extensions/economy/generators/climateDisasters";
import type { Burg } from "@/extensions/hostTypes";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { defineDebugCommand, registerDebugUnpinHandler } from "@/simulation/debug/debugState";

const COMMAND = "debug.climate.setDisaster";

function payloadOf(value: unknown, command = COMMAND): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${command} needs an object payload`);
  return value as Record<string, unknown>;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], key: string, fallback?: T): T {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!allowed.includes(value as T)) throw new Error(`${key} must be ${allowed.join(", ")}`);
  return value as T;
}

/**
 * `debug.climate.setDisaster`: `stateId`, `stage`, `shortfall` (0 to under 1), `kind?` (drought by
 * default), `pin?`. Without `pin` it holds for one annual settlement: now when this year's has run,
 * otherwise the coming one. `pin: true` forces it every year until `debug.unpin`.
 */
function setDisaster(value: unknown) {
  const input = payloadOf(value);
  const stateId = input.stateId;
  const state =
    Number.isInteger(stateId) && (stateId as number) > 0
      ? getWorldContext().pack.states?.[stateId as number]
      : undefined;
  if (!state || state.removed) throw new Error(`No live state ${String(stateId)}`);
  const stage = oneOf<DisasterStage>(input.stage, DISASTER_STAGES, "stage");
  const shortfall = input.shortfall;
  if (typeof shortfall !== "number" || !(shortfall >= 0 && shortfall < 1))
    throw new Error("shortfall must be a number from 0 to under 1");
  const kind = oneOf<DisasterKind>(input.kind, DISASTER_KINDS, "kind", "drought");
  if (input.pin !== undefined && typeof input.pin !== "boolean") throw new Error("pin must be true or false");
  const pin = input.pin === true;
  const appliedNow = ClimateDisasters.forceStateDisaster({ stateId: state.i, stage, shortfall, kind }, pin);
  return {
    changed: true,
    result: { id: state.i, stage, shortfall, kind, pin, appliedNow, treasury: state.treasury ?? 0 }
  };
}

/**
 * `debug.economy.setBurgDiscontent`: `discontent` (0..100) and either `burgId` (one town) or
 * `stateId` (every town of the State). Writes once: the monthly settlement moves it on by the usual
 * rules, and the petition and uprising stages follow from it as usual (each needs its months above
 * the threshold, so the ruler answers a petition as in play). The stages themselves are not written.
 */
function setBurgDiscontent(value: unknown) {
  const COMMAND_NAME = "debug.economy.setBurgDiscontent";
  const input = payloadOf(value, COMMAND_NAME);
  const discontent = input.discontent;
  if (typeof discontent !== "number" || !(discontent >= 0 && discontent <= DISCONTENT_MAX))
    throw new Error(`discontent must be a number from 0 to ${DISCONTENT_MAX}`);
  if ((input.burgId === undefined) === (input.stateId === undefined))
    throw new Error(`${COMMAND_NAME} needs either burgId or stateId`);
  const { pack } = getWorldContext();
  const burgs = (pack.burgs ?? []) as Burg[];
  let towns: Burg[];
  if (input.burgId !== undefined) {
    const burg =
      Number.isInteger(input.burgId) && (input.burgId as number) > 0 ? burgs[input.burgId as number] : undefined;
    if (!burg?.i || burg.removed) throw new Error(`No live burg ${String(input.burgId)}`);
    towns = [burg];
  } else {
    const stateId = input.stateId;
    const state = Number.isInteger(stateId) && (stateId as number) > 0 ? pack.states?.[stateId as number] : undefined;
    if (!state || state.removed) throw new Error(`No live state ${String(stateId)}`);
    towns = burgs.filter(burg => burg?.i && !burg.removed && burg.state === state.i);
    if (!towns.length) throw new Error(`State ${state.i} has no town`);
  }
  const written = clampBurgDiscontent(discontent);
  let changed = false;
  for (const burg of towns) {
    if (burg.discontent !== written) changed = true;
    burg.discontent = written;
  }
  return { changed, result: { burgIds: towns.map(burg => burg.i), discontent: written } };
}

/** `debug.unpin` of a forced disaster: `id` is the State's id. */
function unpinDisaster(id: unknown): boolean {
  if (!Number.isInteger(id)) return false;
  const pins = getDebugDisasterPins();
  const kept = pins.filter(pin => pin.stateId !== id);
  if (kept.length === pins.length) return false;
  setDebugDisasterPins(kept);
  return true;
}

const CLIMATE_DEBUG_COMMANDS: readonly ExtensionCommandDefinition[] = [
  defineDebugCommand({
    extensionId: "economy",
    name: COMMAND,
    topics: ["extension.economy", "simulation.states", "simulation.clock"],
    execute: setDisaster
  }),
  defineDebugCommand({
    extensionId: "economy",
    name: "debug.economy.setBurgDiscontent",
    topics: ["extension.economy", "map.settlements", "simulation.clock"],
    execute: setBurgDiscontent
  })
];

/** Registers the commands and the disaster's unpin handler; returns the function that removes them. */
export function registerClimateDebugCommands(
  register: (command: ExtensionCommandDefinition) => () => void
): () => void {
  const unregister = [
    ...CLIMATE_DEBUG_COMMANDS.map(definition => register(definition)),
    registerDebugUnpinHandler(COMMAND, unpinDisaster)
  ];
  return () => {
    for (const remove of unregister.splice(0).reverse()) remove();
  };
}
