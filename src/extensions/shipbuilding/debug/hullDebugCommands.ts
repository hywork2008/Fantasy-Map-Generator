import type { Burg } from "@/extensions/hostTypes";
import type { ShipyardCandidate } from "@/extensions/shipbuilding/generators/shipyardCandidates";
import { countStateFleet, determineOwner } from "@/extensions/shipbuilding/generators/shipyardQueue";
import { getShipbuildingRuntimeState, getWorldContext } from "@/extensions/shipbuilding/shipbuildingContext";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { registerDebugFindCondition } from "@/simulation/debug/debugFind";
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

type ShipHullOwner = ReturnType<typeof determineOwner>;

/** The live burgs with a shipyard, and who owns each yard (`determineOwner()`). */
function shipyardOwners(candidates: readonly ShipyardCandidate[]): Map<Burg, ShipHullOwner> {
  const burgs = getWorldContext().pack.burgs;
  const owners = new Map<Burg, ShipHullOwner>();
  for (const { burgId } of candidates) {
    const burg = burgs[burgId];
    if (burg && !burg.removed) owners.set(burg, determineOwner(burg));
  }
  return owners;
}

const hasStateShipyard = (candidates: readonly ShipyardCandidate[], matches: (burg: Burg) => boolean): boolean => {
  for (const [burg, owner] of shipyardOwners(candidates)) if (owner === "state" && matches(burg)) return true;
  return false;
};

const wholeNumber = (value: unknown, key: string): number => {
  if (!Number.isInteger(value) || (value as number) < 0)
    throw new Error(`debug.fleet.setTarget: ${key} must be a whole number of 0 or more`);
  return value as number;
};

/**
 * `debug.fleet.setTarget` (docs/plan/payment-verification-scenarios.md §3.2): sets the State hulls a
 * State's yards build up to (`stateFleetTargets`, docs/plan/shipyard-build-speed.md §5.1), either as
 * `target` or as the fleet it holds now (`countStateFleet()`) plus `shortfall`. Targets are not
 * recomputed monthly, so no pin is needed. A State without a State yard is refused: nobody would build.
 */
function setFleetTarget(
  value: unknown,
  candidates: readonly ShipyardCandidate[]
): ReturnType<ExtensionCommandDefinition["execute"]> {
  const { stateId, target, shortfall } = (value ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(stateId)) throw new Error("debug.fleet.setTarget needs { stateId }");
  if ((target === undefined) === (shortfall === undefined))
    throw new Error("debug.fleet.setTarget needs either { target } or { shortfall }");
  if (!hasStateShipyard(candidates, burg => burg.state === stateId))
    throw new Error(`debug.fleet.setTarget: State ${stateId} has no State shipyard`);
  const fleet = countStateFleet(stateId as number, getWorldContext().pack.burgs);
  const next = target === undefined ? fleet + wholeNumber(shortfall, "shortfall") : wholeNumber(target, "target");
  const runtime = getShipbuildingRuntimeState();
  const previous = runtime.stateFleetTargets?.[stateId as number];
  runtime.stateFleetTargets = { ...runtime.stateFleetTargets, [stateId as number]: next };
  return {
    changed: next !== previous,
    result: { id: stateId, previousTarget: previous ?? null, target: next, fleet }
  };
}

const boolOf = (value: unknown, key: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`debug.find: ${key} must be true or false`);
  return value;
};

/** `debug.find` conditions on the host's kinds (payment-verification-scenarios.md §3.3). */
function registerShipyardFindConditions(candidates: () => readonly ShipyardCandidate[]): (() => void)[] {
  return [
    registerDebugFindCondition(
      "state",
      "hasStateShipyard",
      (stateId, value) =>
        hasStateShipyard(candidates(), burg => burg.state === stateId) === boolOf(value, "hasStateShipyard")
    ),
    registerDebugFindCondition("burg", "shipyard", (burgId, value) => {
      if (value !== "state" && value !== "market") throw new Error('debug.find: shipyard must be "state" or "market"');
      for (const [burg, owner] of shipyardOwners(candidates())) if (burg.i === burgId) return owner === value;
      return false;
    }),
    registerDebugFindCondition(
      "market",
      "hasStateShipyard",
      (marketId, value) =>
        hasStateShipyard(candidates(), burg => burg.market === marketId) === boolOf(value, "hasStateShipyard")
    )
  ];
}

/** Registers the commands and find conditions; returns the function that removes them. */
export function registerHullDebugCommands(
  extensionId: string,
  register: (command: ExtensionCommandDefinition) => () => void,
  candidates: () => readonly ShipyardCandidate[]
): () => void {
  const unregister = [
    register(
      defineDebugCommand({
        extensionId,
        name: "debug.hulls.remove",
        topics: ["extension.shipbuilding", "simulation.clock"],
        execute: removeHull
      })
    ),
    register(
      defineDebugCommand({
        extensionId,
        name: "debug.fleet.setTarget",
        topics: ["extension.shipbuilding", "simulation.clock"],
        execute: value => setFleetTarget(value, candidates())
      })
    ),
    ...registerShipyardFindConditions(candidates)
  ];
  return () => {
    for (const remove of unregister.splice(0).reverse()) remove();
  };
}
