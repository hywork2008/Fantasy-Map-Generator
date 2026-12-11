/**
 * The host's debug commands (docs/plan/simulation-debug-commands.md §4, §5.1, §5.2, §5.8),
 * registered under `extensionId: "debug"` whatever extensions are enabled.
 */

import { worldContext } from "@/context/worldContext";
import { buildBurgDemographics } from "@/generators/burgDemographics";
import { States } from "@/generators/states-generator";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import type { DataTopic } from "@/runtime/worldTopics";
import {
  DEBUG_EXTENSION_ID,
  type DebugMedicalDoctrineShares,
  defineDebugCommand,
  getDebugUnpinHandler,
  registerDebugUnpinHandler,
  setStateDebugPin
} from "./debugState";
import {
  checkedShare,
  checkedStateId,
  debugPayload,
  debugSetTechnologyAbandonment,
  debugSetTechnologyDiffusion,
  debugSetTechnologyStage,
  debugSetWorldTechnologyStage
} from "./debugTechnology";

const DOCTRINE_FIELDS: readonly (keyof DebugMedicalDoctrineShares)[] = [
  "bloodletting",
  "mercurialTherapy",
  "miasma",
  "arsphenamine"
];

function checkedPin(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Error("pin must be true or false");
  return value;
}

/**
 * `pin: true` keeps the value through the annual recalculation; `pin: false` writes once and
 * drops an earlier pin of the same value, so the next recalculation is the usual one (§3.3).
 */
function debugSetContactMobility(payload: unknown) {
  const input = debugPayload(payload, "debug.state.setContactMobility");
  const stateId = checkedStateId(input.stateId);
  const value = checkedShare(input.value, "value");
  const pin = checkedPin(input.pin);
  const state = worldContext.pack.states[stateId];
  const changed = state.contactMobility !== value;
  state.contactMobility = value;
  const hadPin = setStateDebugPin(stateId, "contactMobility", pin ? value : undefined);
  return { changed: changed || pin || hadPin, result: { id: stateId, value, pin } };
}

function debugSetMedicalDoctrine(payload: unknown) {
  const input = debugPayload(payload, "debug.state.setMedicalDoctrine");
  const stateId = checkedStateId(input.stateId);
  const pin = checkedPin(input.pin);
  if (!input.shares || typeof input.shares !== "object" || Array.isArray(input.shares))
    throw new Error(`shares must be an object of ${DOCTRINE_FIELDS.join(", ")}`);
  const shares: DebugMedicalDoctrineShares = {};
  for (const [field, share] of Object.entries(input.shares)) {
    if (!DOCTRINE_FIELDS.includes(field as keyof DebugMedicalDoctrineShares))
      throw new Error(`Unknown medical doctrine ${field}`);
    const value = checkedShare(share, field);
    // Same shape as the annual writer: a zero share is left out.
    if (value > 0) shares[field as keyof DebugMedicalDoctrineShares] = value;
  }
  const state = worldContext.pack.states[stateId];
  const changed = JSON.stringify(state.medicalDoctrine ?? null) !== JSON.stringify(shares);
  state.medicalDoctrine = { ...shares };
  const hadPin = setStateDebugPin(stateId, "medicalDoctrine", pin ? { ...shares } : undefined);
  return { changed: changed || pin || hadPin, result: { id: stateId, shares, pin } };
}

/** Government forms a state can take (states-generator.ts `defineStateForms`). */
const STATE_FORMS = ["Monarchy", "Republic", "Union", "Theocracy", "Anarchy"] as const;

/** The form name a new form gets when none is given: the generator's most common one, no dice. */
const DEFAULT_FORM_NAMES: Record<(typeof STATE_FORMS)[number], string> = {
  Monarchy: "Kingdom",
  Republic: "Republic",
  Union: "Union",
  Theocracy: "Theocracy",
  Anarchy: "Council"
};

/**
 * `debug.state.setForm`: `stateId`, `form`, `formName?`. Writes what the State Editor writes:
 * `form`, `formName` (the given one; kept when the form does not change; otherwise the form's
 * usual name) and `fullName` from them. Anything read from the form follows at once; what was
 * built from it before (titles, holdings) is left to the usual yearly processing.
 */
function debugSetStateForm(payload: unknown) {
  const input = debugPayload(payload, "debug.state.setForm");
  const stateId = checkedStateId(input.stateId);
  const form = input.form;
  if (!STATE_FORMS.includes(form as (typeof STATE_FORMS)[number]))
    throw new Error(`form must be ${STATE_FORMS.join(", ")}`);
  if (input.formName !== undefined && (typeof input.formName !== "string" || !input.formName.trim()))
    throw new Error("formName must be a non-empty string");
  const state = worldContext.pack.states[stateId];
  const previous = { form: state.form, formName: state.formName };
  const formName =
    (input.formName as string | undefined)?.trim() ??
    (state.form === form && state.formName ? state.formName : DEFAULT_FORM_NAMES[form as (typeof STATE_FORMS)[number]]);
  state.form = form as string;
  state.formName = formName;
  const fullName = States.getFullName(state);
  const changed = previous.form !== form || previous.formName !== formName || state.fullName !== fullName;
  state.fullName = fullName;
  return { changed, result: { id: stateId, form, formName, fullName, previous } };
}

/**
 * Same path as the Burg Editor (burg-editor.ts changePopulation): `pack.burgs[].population`
 * is the projection of `simulation.burgs[id].population`, and the age buckets are rebuilt at
 * the new total with the burg's own group profile. `population` is in the unit of
 * `pack.burgs[].population` (what `debug.read` shows), not in people.
 */
function debugSetBurgPopulation(payload: unknown) {
  const input = debugPayload(payload, "debug.burg.setPopulation");
  const burgId = input.burgId;
  const burg =
    Number.isInteger(burgId) && (burgId as number) > 0 ? worldContext.pack.burgs?.[burgId as number] : undefined;
  if (!burg || typeof burg !== "object" || burg.removed) throw new Error(`No live burg ${String(burgId)}`);
  const population = input.population;
  if (typeof population !== "number" || !Number.isFinite(population) || population < 0)
    throw new Error("population must be a number 0 or more");
  const changed = burg.population !== population;
  burg.population = population;
  const capacity = burg.demographics?.capacity ?? population;
  burg.demographics = buildBurgDemographics(
    population,
    capacity,
    burg.group,
    burg.demographics?.effectiveCapacity ?? capacity,
    burg.demographics?.seedCapacity ?? capacity
  );
  const people = Math.round(population * worldContext.populationRate * worldContext.urbanization);
  return { changed, result: { id: burgId as number, population, people } };
}

/** `debug.unpin`: `{ command, id }` names the pinning command and what it pinned. */
function debugUnpin(payload: unknown) {
  const input = debugPayload(payload, "debug.unpin");
  if (typeof input.command !== "string") throw new Error("debug.unpin needs the pinning command's name");
  const handler = getDebugUnpinHandler(input.command);
  if (!handler) throw new Error(`${input.command} has no pins to remove`);
  const removed = handler(input.id);
  return { changed: removed, result: { id: input.id, command: input.command, removed } };
}

const TECHNOLOGY_TOPICS: readonly DataTopic[] = ["simulation.states", "simulation.clock"];
const STATE_TOPICS: readonly DataTopic[] = ["map.politics", "simulation.states", "simulation.clock"];

function hostCommand(
  name: string,
  topics: readonly DataTopic[],
  execute: ExtensionCommandDefinition["execute"]
): ExtensionCommandDefinition {
  return defineDebugCommand({ extensionId: DEBUG_EXTENSION_ID, name, topics, execute });
}

export const HOST_DEBUG_COMMANDS: readonly ExtensionCommandDefinition[] = [
  hostCommand("debug.technology.setStage", TECHNOLOGY_TOPICS, debugSetTechnologyStage),
  hostCommand("debug.technology.setDiffusion", TECHNOLOGY_TOPICS, debugSetTechnologyDiffusion),
  hostCommand("debug.technology.setAbandonment", TECHNOLOGY_TOPICS, debugSetTechnologyAbandonment),
  hostCommand("debug.technology.setWorld", TECHNOLOGY_TOPICS, debugSetWorldTechnologyStage),
  hostCommand("debug.state.setContactMobility", STATE_TOPICS, debugSetContactMobility),
  hostCommand("debug.state.setMedicalDoctrine", STATE_TOPICS, debugSetMedicalDoctrine),
  hostCommand("debug.state.setForm", ["map.politics", "simulation.states", "simulation.clock"], debugSetStateForm),
  hostCommand(
    "debug.burg.setPopulation",
    ["map.settlements", "simulation.burgs", "simulation.clock"],
    debugSetBurgPopulation
  ),
  // Pins can sit anywhere (host or extension slices); every extension topic is not known here.
  hostCommand("debug.unpin", ["simulation.states", "simulation.clock"], debugUnpin)
];

const stateUnpin =
  (field: "contactMobility" | "medicalDoctrine") =>
  (id: unknown): boolean =>
    Number.isInteger(id) ? setStateDebugPin(id as number, field, undefined) : false;

/** Registers the host's debug commands and unpin handlers; returns the function that removes them. */
export function registerHostDebugCommands(register: (command: ExtensionCommandDefinition) => () => void): () => void {
  const unregister = [
    ...HOST_DEBUG_COMMANDS.map(command => register(command)),
    registerDebugUnpinHandler("debug.state.setContactMobility", stateUnpin("contactMobility")),
    registerDebugUnpinHandler("debug.state.setMedicalDoctrine", stateUnpin("medicalDoctrine"))
  ];
  return () => {
    for (const remove of unregister.splice(0).reverse()) remove();
  };
}
