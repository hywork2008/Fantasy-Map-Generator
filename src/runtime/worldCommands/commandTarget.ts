import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import type { PresentationData } from "../presentationData";
import type { CoreEntityKind } from "../worldArchive";
import type { DataTopic } from "../worldTopics";

/**
 * A core removal about to happen: a town, a state (with its provinces), states merged into a ruling one, or a
 * province. Handlers run inside the same commit, after the command is validated and before any record changes, so
 * an extension can hand over what the records hold (docs/plan/economy/orphaned-asset-attribution.md §3.4).
 */
export type CoreRemoval =
  | { readonly kind: "burg"; readonly burgId: number }
  | { readonly kind: "state"; readonly stateId: number; readonly provinceIds: readonly number[] }
  | { readonly kind: "stateMerge"; readonly rulingStateId: number; readonly absorbedStateIds: readonly number[] }
  | { readonly kind: "province"; readonly provinceId: number };

/** Returns the topics it changed, added to the removal's commit. */
export type CoreRemovalHandler = (removal: CoreRemoval) => readonly DataTopic[] | undefined;

/**
 * What an edit command works on. The functions of this folder change the live world and return the topics they
 * changed; only the runtime calls them, inside a commit. Everything else dispatches through `worldRuntime.ts`.
 */
export interface CommandTarget {
  readonly world: WorldContext;
  readonly simulation: SimulationContext;
  readonly presentation: PresentationData;
  /** Throws when an extension's data still refers to a record about to be deleted. */
  assertOpaqueDeletesAllowed(deleted: readonly { readonly kind: CoreEntityKind; readonly id: number }[]): void;
  /** Calls the removal handlers; returns the topics they changed. */
  notifyCoreRemoval(removal: CoreRemoval): DataTopic[];
}
