import { TIME } from "@/extensions/hostUtils";
import { withFrozenClimateInputs } from "@/generators/climateInputScope";
import { prepareMasterReference } from "@/simulation/masterReference";
import { uiPreferencesStore } from "@/state/uiPreferencesStore";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { Goods } from "../generators/goods-generator";
import { invalidateLivestockBodyPolicyCache } from "../generators/livestockBodyPolicy";
import { Markets } from "../generators/markets-generator";
import { Production } from "../generators/production-generator";
import {
  generateEconomyAfterCommerce,
  generateEconomyAfterProduction,
  generateEconomyBeforeProduction,
  synchronizePlayerCommerceIncrementally
} from "./economyGeneration";
import { ECONOMY_EXTENSION_ID, ECONOMY_INITIALIZED_EVENT } from "./extensionEvents";

/** The "Preparing economy" task of a new map. */
export function registerEconomyMapReadyTask(api: SimulationExtensionAPI): () => void {
  return api.registerMapReadyTask({
    id: "economy.initialization",
    label: "Preparing economy",
    run: async context => {
      invalidateLivestockBodyPolicyCache();
      const taskStartedAt = performance.now();
      const step = <T>(label: string, fn: () => T): T => {
        const startedAt = performance.now();
        try {
          // Each step runs synchronously: the climate inputs cannot change inside it (climateInputScope.ts).
          return withFrozenClimateInputs(fn);
        } finally {
          console.log(`[Preparing economy] ${label}: ${Math.round(performance.now() - startedAt)} ms`);
        }
      };
      const stepAsync = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
        const startedAt = performance.now();
        try {
          return await fn();
        } finally {
          console.log(`[Preparing economy] ${label}: ${Math.round(performance.now() - startedAt)} ms`);
        }
      };
      try {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID) || !context.isCurrent()) return;
        if (await stepAsync("prepareMasterReference", () => prepareMasterReference(api, context))) {
          step("Goods.sync", () => Goods.sync());
          step("Markets.sync", () => Markets.sync());
          api.events.dispatchEvent(new CustomEvent(ECONOMY_INITIALIZED_EVENT));
          return;
        }
        if (api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          TIME && console.time("generateEconomy");
          try {
            generateEconomyBeforeProduction(step);
            const isCancelled = () => !context.isCurrent() || !api.isExtensionEnabled(ECONOMY_EXTENSION_ID);
            // A user-controlled preference (Options > Generation, "Skip trade route generation")
            // defers Markets.runGlobalTrade()/Caravans.spawnFromDeals() — the data the Trade
            // layer/animation draws from — until requested via Tools > Economy > Regenerate >
            // Production (registered below as "economy-regenerate-production", which always calls
            // the synchronous Production.produce() regardless of this preference). Everything else
            // generates as usual; only the trade-matching pass is deferred, since profiling showed
            // it's the one chunk of this task that's purely about Trade-layer output a fresh map
            // rarely needs to see immediately.
            const skipGlobalTrade = uiPreferencesStore.getState().economySkipTradeOnGenerate;
            console.log(`[Preparing economy] skipGlobalTrade=${skipGlobalTrade}`);
            const completed = await stepAsync("Production.produceIncrementally", () =>
              Production.produceIncrementally({
                isCancelled,
                onProgress: (done, total) => context.reportProgress(total ? done / total : 1),
                skipGlobalTrade
              })
            );
            if (!completed || isCancelled()) return;
            generateEconomyAfterProduction(step);
            const commerceSynced = await stepAsync("synchronizePlayerCommerceIncrementally", () =>
              synchronizePlayerCommerceIncrementally({ isCancelled })
            );
            if (!commerceSynced || isCancelled()) return;
            generateEconomyAfterCommerce(step);
            // Balance History's first row and the redraw happen in the view (ECONOMY_INITIALIZED_EVENT).
            api.events.dispatchEvent(new CustomEvent(ECONOMY_INITIALIZED_EVENT));
          } finally {
            TIME && console.timeEnd("generateEconomy");
          }
        }
      } finally {
        console.log(`[Preparing economy] task total: ${Math.round(performance.now() - taskStartedAt)} ms`);
      }
    }
  });
}
