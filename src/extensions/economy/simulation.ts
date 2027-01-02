import { buildWorldRoster } from "@/extensions/characters/roster/build";
import { FUNERAL_DEMAND_EVENT, setFrontierSpendingPayee } from "@/extensions/hostCore";
import type { SimulationExtension, SimulationExtensionAPI } from "@/types/extension-api";
import { getCadencePhase, setCadencePhase } from "./context/cadencePhases";
import {
  clearEconomyContext,
  getBurgMarketLedgers,
  getDistantRealms,
  getMarkets,
  getMetallurgAssetLedgers,
  getTradeSecurityLedgers,
  getWorldContext,
  initEconomyContext
} from "./economyContext";
import { clearBurgMarketLedgers, syncBurgMarketLedgers } from "./generators/burgMarketLedgers";
import { registerCharacterLivestockTransfers } from "./generators/characterLivestockTransfers";
import { DevelopmentPotential } from "./generators/developmentPotential";
import { clearFaunaPopulation } from "./generators/faunaPopulation";
import { resetEffectiveCapacities } from "./generators/foodImportNetwork";
import { FoodProduction } from "./generators/foodProduction";
import { consumeFuneralMaterialsFromPending } from "./generators/funeralGoodsConsumption";
import { payStateHouseholds } from "./generators/householdWealth";
import { clearLiveAnimalCatchAccumulators } from "./generators/liveAnimalCatch";
import { invalidateLivestockBodyPolicyCache } from "./generators/livestockBodyPolicy";
import { clearMarketManagers, syncMarketManagers } from "./generators/marketManagers";
import { Markets } from "./generators/markets-generator";
import { clearMarketMerchantPortfolios } from "./generators/merchantPortfolios";
import { MetallurgWork } from "./generators/metallurgWork";
import { OverseasRelations } from "./generators/overseasRelations";
import { initializeRosterCash, registerPersonalCash } from "./generators/personalCash";
import { clearPlayerMarketCommerce } from "./generators/playerCommerce";
import { clearPublicWorksSettlements } from "./generators/publicWorks";
import { clearRetailInventory } from "./generators/retailInventory";
import { registerRuralHunger, unregisterRuralHunger } from "./generators/ruralHunger";
import { restartSettlementPeriod } from "./generators/settlementReport";
import { StrategicProcurement } from "./generators/strategicProcurement";
import { clearStrategicProcurementExpenses, clearVoyageIncome } from "./generators/taxes-generator";
import { TradeSecurity } from "./generators/tradeSecurity";
import { clearTreasuryAllocationSnapshots } from "./generators/treasuryAllocation";
import {
  clearUrbanPregnancyBirthFloorRegistration,
  registerUrbanPregnancyBirthFloor,
  unregisterUrbanPregnancyBirthFloor
} from "./generators/urbanPregnancy";
import { clearViticultureAllocationShares } from "./generators/viticultureAllocation";
import { runLoadedWorldMigration } from "./loadedWorldMigrations";
import { registerCharacterCommands } from "./registration/characterCommands";
import { registerClearCommand } from "./registration/clearCommand";
import { enrichFoundedSettlements, synchronizePlayerCommerce } from "./registration/economyGeneration";
import { ECONOMY_EXTENSION_ID } from "./registration/extensionEvents";
import { registerGoodsAndMarketCommands } from "./registration/goodsAndMarketCommands";
import { refreshEconomyForGunpowderEra } from "./registration/gunpowderEra";
import { listenToLayersReinitialized, listenToWorldLoaded } from "./registration/loadedWorld";
import { registerEconomyMapReadyTask } from "./registration/mapReadyTask";
import { isSettlementPromotionEvent } from "./registration/payloads";
import { registerProductionCommands, registerRefreshAndDebugCommands } from "./registration/settlementCommands";
import {
  dropPendingSettlementsInitialization,
  listenToSettlementRebuilds,
  registerSettlementsRebuildCommand
} from "./registration/settlementRebuild";
import { createSettlementScheduler } from "./registration/settlementScheduler";
import { listenToShipbuilding } from "./registration/shipbuildingEvents";
import { listenToSnapshotRequests } from "./registration/snapshotRequests";
import { registerEconomyTickSystems } from "./registration/tickSystems";
import { teardownEconomyWorldState } from "./worldTeardown";

export {
  ECONOMY_EXTENSION_ID,
  ECONOMY_GOODS_CHANGED_EVENT,
  ECONOMY_INITIALIZED_EVENT
} from "./registration/extensionEvents";

export type { EconomyRegenerationTarget } from "./registration/payloads";

/**
 * Economy simulation entry (docs/plan/simulation-core-separation.md §7, S5): the commands, the tick chain, the
 * map-ready task, the production settlement scheduler and the cross-extension events, each in registration/.
 * Layers, dialogs, tooltips and Balance History stay in `index.tsx`; they follow the data through
 * ECONOMY_GOODS_CHANGED_EVENT and ECONOMY_INITIALIZED_EVENT.
 */
function register(api: SimulationExtensionAPI): () => void {
  const listeners: [string, (event: Event) => void][] = [];
  const on = (type: string, listener: (event: Event) => void) => {
    api.events.addEventListener(type, listener);
    listeners.push([type, listener]);
  };

  initEconomyContext(api);
  const unregisterWorldTeardown = api.onWorldTeardown("economy", teardownEconomyWorldState);
  const unregisterPersonalCash = registerPersonalCash(api);
  const unregisterCharacterLivestockTransfers = registerCharacterLivestockTransfers(api.events, () =>
    api.isExtensionEnabled(ECONOMY_EXTENSION_ID)
  );
  // Frontier works and settlement are paid to the State's people (docs/plan/money-supply-mint.md §4.2).
  setFrontierSpendingPayee((stateId, amount) =>
    api.isExtensionEnabled(ECONOMY_EXTENSION_ID) ? payStateHouseholds(stateId, amount) : 0
  );
  const unregisterCommands = [
    ...registerGoodsAndMarketCommands(api),
    ...registerProductionCommands(api),
    registerSettlementsRebuildCommand(api),
    ...registerRefreshAndDebugCommands(api),
    ...registerCharacterCommands(api),
    registerClearCommand(api)
  ];
  // The tasks after the economy's (Characters, personal cash, ships) still change its money and goods.
  on("fmg:map-ready-tasks-completed", () => restartSettlementPeriod());
  listenToSnapshotRequests(api, on);

  const unsubscribe = api.subscribeExtensionState((state, prevState) => {
    const isEnabled = state.enabledExtensions[ECONOMY_EXTENSION_ID];
    const wasEnabled = prevState.enabledExtensions[ECONOMY_EXTENSION_ID];
    if (isEnabled && !wasEnabled) {
      // Demography birth floor: pregnancy due sets a lower bound on urban births (PR-P2).
      registerUrbanPregnancyBirthFloor();
      registerRuralHunger();
      // Data generation is deliberately deferred. During core map generation the
      // coordinator will run this task after the map is complete; for a live map
      // it runs only Economy's task, without resetting unrelated extensions.
      if (getMarkets().length) {
        // Reconcile geography and caches after edits made while paused, retaining wallets
        // and stocks. Full initialization would reset the existing economy.
        Markets.sync();
        Markets.expandTerritories();
        for (const ledger of getBurgMarketLedgers()) {
          const burg = getWorldContext().pack.burgs[ledger.burgId];
          if (burg && !burg.removed) ledger.marketId = burg.market || ledger.marketId;
        }
        if (api.isExtensionEnabled("characters")) initializeRosterCash(buildWorldRoster());
      } else api.requestMapReadyTask("economy.initialization");
    } else if (!isEnabled && wasEnabled) {
      // Pausing an extension must not destroy private wallets or reissue bootstrap money on resume.
      unregisterUrbanPregnancyBirthFloor();
      unregisterRuralHunger();
    }
  });

  // Already enabled at registration (e.g. persisted preference).
  if (api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
    registerUrbanPregnancyBirthFloor();
    registerRuralHunger();
    // A persisted preference is restored before the first map has generated.
    // Defer state-dependent data work until fmg:generate-post-core in that case.
    if (getWorldContext().pack.states?.length) {
      DevelopmentPotential.generate();
      if (!getTradeSecurityLedgers().length) TradeSecurity.generate();
      if (!getDistantRealms().length) OverseasRelations.generate();
      if (getMarkets().length) {
        syncMarketManagers();
        syncBurgMarketLedgers();
        synchronizePlayerCommerce();
        FoodProduction.seedFoodLedgerBootstrap();
        // Both run: each records its version (the armoury's scale, docs/plan/arms-stockpile.md §4.5).
        const migratedMetallurg = [
          runLoadedWorldMigration("metallurgUnitScale"),
          runLoadedWorldMigration("armsStockpile")
        ].some(Boolean);
        if (!getMetallurgAssetLedgers().length) {
          MetallurgWork.generate();
          MetallurgWork.settleMonthly();
        } else if (migratedMetallurg) {
          MetallurgWork.settleMonthly();
        }
      }
    }
  }
  const unregisterMapReadyTask = registerEconomyMapReadyTask(api);
  listenToSettlementRebuilds(api, on);

  on("fmg:gunpowder-era-changed", () => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    refreshEconomyForGunpowderEra(api);
  });
  listenToWorldLoaded(api, on);

  const settlements = createSettlementScheduler(api);

  // Core owns burg creation; the extension only enriches the newly created
  // settlement after it announces the completed promotion transaction.
  on("fmg:settlement-promoted", event => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID) || !isSettlementPromotionEvent(event)) return;

    const { cellId, burgId } = event.detail;
    enrichFoundedSettlements([{ cellId, burgId }]);
  });

  // Funerals draw their materials once a month: the deaths of the month's days queue up in the core's pending
  // demand and are drawn together at the month's first funeral, a draw per payer and good instead of one every
  // simulated day (docs/analytics/advance-time-perf-20261222.md §5). The month drawn is saved with the world, so a
  // reloaded one does not draw a second time in it.
  on(FUNERAL_DEMAND_EVENT, () => {
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
    const month = api.simulationContext.currentYear * 12 + api.simulationContext.currentMonth;
    if (month === getCadencePhase("funeralDrawMonth")) return;
    setCadencePhase("funeralDrawMonth", month);
    consumeFuneralMaterialsFromPending();
  });
  listenToShipbuilding(api, on);

  const unregisterTickSystems = registerEconomyTickSystems(api, settlements.owe);

  const unregisterMarketTerritorySystem = api.registerSimulationSystem({
    id: "economy.marketTerritories",
    phase: "finalize",
    reads: ["map.politics", "simulation.cells", "extension.economy"],
    writes: ["extension.economy", "simulation.burgs"],
    cadence: { every: 1 },
    profileLabel: "economyMarketTerritories",
    run: (_context, writer) => {
      if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
      if (!Markets.syncStateBoundedTerritories()) return;
      syncBurgMarketLedgers();
      writer.markChanged("extension.economy", "simulation.burgs");
    }
  });
  listenToLayersReinitialized(api, on);

  return () => {
    for (const unregister of unregisterCommands) unregister();
    dropPendingSettlementsInitialization();
    unregisterTickSystems();
    unregisterMarketTerritorySystem();
    settlements.unregister();
    unregisterWorldTeardown();
    unsubscribe();
    unregisterMapReadyTask();
    for (const [type, listener] of listeners) api.events.removeEventListener(type, listener);
    clearVoyageIncome();
    clearStrategicProcurementExpenses();
    clearTreasuryAllocationSnapshots();
    clearPublicWorksSettlements();
    clearLiveAnimalCatchAccumulators();
    clearFaunaPopulation();
    invalidateLivestockBodyPolicyCache();
    clearViticultureAllocationShares();
    resetEffectiveCapacities(getWorldContext().pack.burgs);
    StrategicProcurement.clear();
    clearBurgMarketLedgers();
    clearMarketManagers();
    clearMarketMerchantPortfolios();
    clearRetailInventory();
    clearPlayerMarketCommerce();

    clearUrbanPregnancyBirthFloorRegistration();
    setFrontierSpendingPayee(null);
    unregisterCharacterLivestockTransfers();
    unregisterPersonalCash();
    clearEconomyContext();
  };
}

export const economySimulation: SimulationExtension = {
  id: ECONOMY_EXTENSION_ID,
  requires: ["characters"],
  register
};
