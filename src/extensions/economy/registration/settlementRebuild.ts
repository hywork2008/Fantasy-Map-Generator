import {
  SETTLEMENTS_REBUILDING_EVENT,
  SETTLEMENTS_REBUILT_EVENT,
  type SettlementsRebuiltDetail
} from "@/simulation/settlementRebuild";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getMarkets } from "../economyContext";
import type { EconomyInitialization } from "../generators/economyInitialization";
import { beginEconomyInitialization, finishEconomyInitialization } from "./economyGeneration";
import { ECONOMY_EXTENSION_ID, type Listen } from "./extensionEvents";

/** The economy cleared while Tools rebuilds the towns, the States or the population (settlements.rebuild). */
let pendingSettlementsInitialization: EconomyInitialization | null = null;

// Tools' Burgs, Settlement Pattern, States and Population (regeneration-balance.md §13.4 B, §15.4 1 B,
// §15): "begin" clears the economy while the old towns and States still hold their money, "finish" makes it again
// on the new ones. Each is its own commit, so the rebuild between them is a commit of its own too.
export function registerSettlementsRebuildCommand(api: SimulationExtensionAPI): () => void {
  return api.registerExtensionCommand({
    extensionId: ECONOMY_EXTENSION_ID,
    name: "settlements.rebuild",
    execute: value => {
      if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID))
        throw new Error("Economy must be enabled to rebuild settlements");
      const phase = (value as { phase?: unknown } | undefined)?.phase;
      if (phase === "begin") {
        if (pendingSettlementsInitialization) throw new Error("economy.settlements.rebuild has already begun");
        pendingSettlementsInitialization = beginEconomyInitialization();
        return { changed: true };
      }
      if (phase === "finish") {
        const initialization = pendingSettlementsInitialization;
        if (!initialization) throw new Error("economy.settlements.rebuild has not begun");
        pendingSettlementsInitialization = null;
        finishEconomyInitialization(api, initialization);
        return { changed: true };
      }
      throw new Error('economy.settlements.rebuild needs { phase: "begin" | "finish" }');
    }
  });
}

/** Makes the economy again around the rebuilds of Tools (settlements.rebuild). */
export function listenToSettlementRebuilds(api: SimulationExtensionAPI, on: Listen): void {
  // Before time starts too (regeneration-balance.md §15.4 1, B): the economy made at the map's generation holds the
  // old towns' and States' money. One not made yet (no markets) is left to the map-ready task.
  on(SETTLEMENTS_REBUILDING_EVENT, () => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID) || !getMarkets().length) return;
    api.dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "settlements.rebuild",
      payload: { phase: "begin" }
    });
  });
  // Made again after the people's records (the records phase): the people's purses are paid from the roster it left.
  on(SETTLEMENTS_REBUILT_EVENT, event => {
    if ((event as CustomEvent<SettlementsRebuiltDetail>).detail?.phase !== "economy") return;
    if (!pendingSettlementsInitialization) return;
    api.dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "settlements.rebuild",
      payload: { phase: "finish" }
    });
  });
}

/** Forgets a rebuild that never finished. */
export function dropPendingSettlementsInitialization(): void {
  pendingSettlementsInitialization?.stopStockWatch();
  pendingSettlementsInitialization = null;
}
