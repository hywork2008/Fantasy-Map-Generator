/**
 * Debug command that sets a State's ruler's personality (docs/plan/simulation-debug-commands.md
 * §5.10), so a measurement can compare a compassionate and a hard ruler on the same State instead
 * of relying on the map's draw (docs/plan/famine-relief-and-discontent.md P5: answers to petitions
 * follow the ruler's compassion).
 *
 * It writes the living ruler's own traits (and their copy in the ability profile), which every reader of the ruler's personality sees. It
 * does not pin them: a successor comes with their own personality. The result names the ruler.
 */

import { getSimulationCharacters } from "@/extensions/characters/charactersContext";
import type { CharacterPersonality } from "@/extensions/characters/characterTypes";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { defineDebugCommand } from "@/simulation/debug/debugState";
import { getRulerId, getWorldContext } from "../nobilityContext";

const COMMAND = "debug.ruler.setPersonality";

/** Traits the command may set (CharacterPersonality), each 0..100. */
const TRAITS: readonly (keyof CharacterPersonality)[] = [
  "boldness",
  "compassion",
  "greed",
  "honor",
  "rationality",
  "sociability",
  "vengefulness",
  "zeal",
  "energy",
  "piety",
  "guile",
  "confidence"
];

function payloadOf(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    throw new Error(`${COMMAND} needs an object payload`);
  return payload as Record<string, unknown>;
}

/**
 * `debug.ruler.setPersonality`: `stateId`, `personality` (some of the traits, 0..100). Fails when
 * the State has no living ruler.
 */
function setRulerPersonality(payload: unknown) {
  const input = payloadOf(payload);
  const stateId = input.stateId;
  const state = Number.isInteger(stateId) ? getWorldContext().pack.states[stateId as number] : undefined;
  if (!state?.i || state.removed) throw new Error(`No live state ${String(stateId)}`);
  const traits = input.personality;
  if (!traits || typeof traits !== "object" || Array.isArray(traits) || !Object.keys(traits).length)
    throw new Error(`personality must be an object of ${TRAITS.join(", ")}`);
  for (const [trait, value] of Object.entries(traits)) {
    if (!TRAITS.includes(trait as keyof CharacterPersonality)) throw new Error(`Unknown personality trait ${trait}`);
    if (typeof value !== "number" || !(value >= 0 && value <= 100)) throw new Error(`${trait} must be a number 0..100`);
  }
  const rulerId = getRulerId(state);
  const ruler = getSimulationCharacters().find(character => character.i === rulerId && !character.dead);
  if (!ruler?.personality) throw new Error(`State ${state.i} has no living ruler`);
  const previous: Partial<CharacterPersonality> = {};
  let changed = false;
  for (const [trait, value] of Object.entries(traits) as [keyof CharacterPersonality, number][]) {
    previous[trait] = ruler.personality[trait];
    if (ruler.personality[trait] !== value) changed = true;
    ruler.personality[trait] = value;
    // The ability profile repeats the traits (characterTypes.ts); keep the copy in step.
    if (ruler.abilityProfile?.values && trait in ruler.abilityProfile.values)
      ruler.abilityProfile.values[trait] = value;
  }
  return { changed, result: { id: state.i, rulerId: ruler.i, personality: traits, previous } };
}

/** Registers the command; returns the function that removes it. */
export function registerRulerDebugCommands(register: (command: ExtensionCommandDefinition) => () => void): () => void {
  return register(
    defineDebugCommand({
      extensionId: "nobility",
      name: COMMAND,
      topics: ["extension.characters", "extension.nobility", "simulation.states", "simulation.clock"],
      execute: setRulerPersonality
    })
  );
}
