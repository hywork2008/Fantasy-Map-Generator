/**
 * World teardown registry (docs/plan/world-teardown.md §3).
 *
 * `WorldRuntime` keeps the same `worldContext`, `pack`, `grid` and `simulationContext` objects when it
 * replaces the world (it swaps their contents), so module caches keyed on those objects, or rebuilt only when
 * their identity changes, would carry the previous world's values into the next one. Modules that hold such
 * caches, or per-map state (annual gates, last results), register a teardown here. `WorldRuntime` runs every
 * teardown once before `world.generate` stages a new world and before `world.replace` writes the loaded one.
 *
 * Register only state that can be rebuilt from the world. State that must survive a save and reload belongs in
 * the saved world, not here. This module imports nothing, so any layer may register.
 */

export type WorldTeardownReason = "generate" | "replace";

interface WorldTeardownEntry {
  readonly id: string;
  readonly teardown: (reason: WorldTeardownReason) => void;
}

const entries: WorldTeardownEntry[] = [];

/** Registers `teardown` under `id` (for error reports). Returns the function that removes it. */
export function registerWorldTeardown(id: string, teardown: (reason: WorldTeardownReason) => void): () => void {
  const entry: WorldTeardownEntry = { id, teardown };
  entries.push(entry);
  return () => {
    const index = entries.indexOf(entry);
    if (index >= 0) entries.splice(index, 1);
  };
}

/** Runs every registered teardown in registration order. One failing teardown does not stop the others. */
export function runWorldTeardown(reason: WorldTeardownReason): void {
  for (const entry of [...entries]) {
    try {
      entry.teardown(reason);
    } catch (error) {
      console.error(`[worldTeardown] '${entry.id}' failed`, error);
    }
  }
}

/** Ids of the registered teardowns, in order (tests and diagnostics). */
export function listWorldTeardowns(): string[] {
  return entries.map(entry => entry.id);
}
