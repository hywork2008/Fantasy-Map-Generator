/**
 * What each technology unlocks, collected at display time from the places that actually gate on
 * technology (docs/plan/technology-tree-and-erroneous-knowledge.md §4, §8.3). Nothing here is
 * copied into the technology definitions, so the tree cannot drift from the real gates.
 *
 * Military units are read by the host itself; extensions (Economy's Goods) register a provider so
 * the host never imports them.
 */

import type { MilitaryUnit } from "../types/models";
import type { TechnologyStage } from "./technologyTypes";

export interface TechnologyGate {
  readonly id: string;
  readonly minimum: TechnologyStage;
}

export interface TechnologyUnlock {
  readonly technologyId: string;
  readonly minimum: TechnologyStage;
  readonly kind: "good" | "militaryUnit";
  /** Display name: the Good name or the military unit name. */
  readonly label: string;
  readonly icon?: string;
}

/**
 * Composite gate every aviation-type unit needs on top of its own requiresTechnology
 * (docs/plan/military-era-progression.md §4.4): an engine for motive power and Aluminum-era
 * electrolysis for the airframe. military-generator.ts applies the weaker of the two shares.
 */
export const AVIATION_TECHNOLOGY_GATES: readonly TechnologyGate[] = [
  { id: "internalCombustionEngine", minimum: "adopted" },
  { id: "electrolyticIndustry", minimum: "demonstrated" }
];

/** One row per (unit, gate): requiresTechnology, plus the aviation composite gate by unit type. */
export function listMilitaryTechnologyUnlocks(units: readonly MilitaryUnit[]): TechnologyUnlock[] {
  const unlocks: TechnologyUnlock[] = [];
  for (const unit of units) {
    if (unit.enabled === false) continue;
    const gates: TechnologyGate[] = [];
    if (unit.requiresTechnology) gates.push(unit.requiresTechnology);
    if (unit.type === "aviation") gates.push(...AVIATION_TECHNOLOGY_GATES);
    for (const gate of gates) {
      unlocks.push({
        technologyId: gate.id,
        minimum: gate.minimum,
        kind: "militaryUnit",
        label: unit.name,
        icon: unit.icon
      });
    }
  }
  return unlocks;
}

type TechnologyUnlockProvider = () => readonly TechnologyUnlock[];

const providers = new Set<TechnologyUnlockProvider>();

/** Registers an extension's unlock list; returns the matching unregister function. */
export function registerTechnologyUnlockProvider(provider: TechnologyUnlockProvider): () => void {
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
}

/** Every known unlock: the given military units plus all registered providers. */
export function listTechnologyUnlocks(militaryUnits: readonly MilitaryUnit[]): TechnologyUnlock[] {
  const unlocks = listMilitaryTechnologyUnlocks(militaryUnits);
  for (const provider of providers) unlocks.push(...provider());
  return unlocks;
}
