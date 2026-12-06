import { getShipbuildingRuntimeState } from "@/extensions/shipbuilding/shipbuildingContext";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { defineDebugCommand } from "@/simulation/debug/debugState";

/**
 * `debug.hulls.remove` (docs/plan/simulation-debug-commands.md §5.9): takes a State hull out of its
 * fleet, as a loss would, so that its yards build again up to the fleet target
 * (docs/plan/shipyard-build-speed.md §5.1). `hullId` names the hull; `stateId` takes that State's
 * newest. A hull on an overseas escort is refused, as Economy's expedition still counts it.
 */
function removeHull(value: unknown): ReturnType<ExtensionCommandDefinition["execute"]> {
  const { hullId, stateId } = (value ?? {}) as { hullId?: unknown; stateId?: unknown };
  const hulls = getShipbuildingRuntimeState().hulls;
  let hull = Number.isInteger(hullId) ? hulls[hullId as number] : undefined;
  if (!Number.isInteger(hullId)) {
    if (!Number.isInteger(stateId)) throw new Error("debug.hulls.remove needs { hullId } or { stateId }");
    hull = Object.values(hulls)
      .filter(candidate => candidate.owner === "state" && candidate.ownerId === stateId)
      .sort((a, b) => b.id - a.id)[0];
  }
  if (hull?.owner !== "state") throw new Error(`debug.hulls.remove: no State hull for ${JSON.stringify(value)}`);
  if (hull.duty === "overseas") throw new Error(`debug.hulls.remove: hull ${hull.id} is on an overseas escort`);
  delete hulls[hull.id];
  return { changed: true, result: { id: hull.id, stateId: hull.ownerId, shipClassId: hull.shipClassId } };
}

/** Registers the commands; returns the function that removes them. */
export function registerHullDebugCommands(
  extensionId: string,
  register: (command: ExtensionCommandDefinition) => () => void
): () => void {
  const unregister = register(
    defineDebugCommand({
      extensionId,
      name: "debug.hulls.remove",
      topics: ["extension.shipbuilding", "simulation.clock"],
      execute: removeHull
    })
  );
  return unregister;
}
