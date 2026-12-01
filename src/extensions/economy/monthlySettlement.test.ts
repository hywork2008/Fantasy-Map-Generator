import { describe, expect, it } from "vitest";
import { PRODUCTION_CYCLE_STEPS } from "./generators/production-generator";
import { listSettlementStepIds, type SettlementEntry } from "./generators/settlementSteps";
import { MONTHLY_SETTLEMENT_STEPS } from "./monthlySettlement";

// The one order of a month's settlement (docs/plan/economy/advance-time-economy-pipeline.md Phase 1).
// Changing it changes the numbers: update this list only together with a baseline comparison.
const MONTHLY_ORDER = [
  "Production.produce",
  "settleMonthlyHeating",
  "spoilSummerHides",
  "settleForestGlasshouses",
  "MetallurgWork.fulfillFromMarkets",
  "MetallurgWork.settleMonthly",
  "requestMetallurgMaterials",
  "MetallurgWork.refreshMaterialForecasts",
  "InnStays.settleMonthly",
  "settleMonthlyFoodConsumption",
  "spendUrbanHouseholdSurplus",
  "spendRuralHouseholdsInTowns",
  "Markets.settleCraftConsignments",
  "settleCraftCredit",
  "MerchantTradeCapital.settleCapitalAccounts",
  "payOutMarketSurplus",
  "payTownWorks",
  "Taxes.collectTaxes",
  "Markets.dissolveUnviableMarkets",
  "refreshStateEconomySummaries",
  "synchronizePlayerCommerce"
];

const PRODUCTION_ORDER = [
  "startCycle/resetCycleCaches",
  "startCycle/scheduleLivestockFeedPeriods",
  "startCycle/setDeals",
  "startCycle/Goods.sync",
  "startCycle/Markets.syncForProductionCycle",
  "startCycle/beginFlowCycleCapture",
  "startCycle/SmithingWorkshopAccounting.beginProductionCycle",
  "startCycle/Markets.collectRuralProduction",
  "startCycle/harvestLivestockForage",
  "startCycle/settleCropResiduePreparation",
  "startCycle/minesSmelters/MineOperations.reanchorOperations",
  "startCycle/minesSmelters/MineOperations.produceMonth",
  "startCycle/minesSmelters/SmelterOperations.produceMonth",
  "startCycle/quarryAshConstruction/QuarryOperations.produceMonth",
  "startCycle/quarryAshConstruction/VolcanicOperations.produceMonth",
  "startCycle/quarryAshConstruction/ConstructionOperations.produceMonth",
  "startCycle/SaltLogistics.settleMonth",
  "startCycle/settleWinterSlaughter",
  "startCycle/monthlyLedgers/Minting.settleMonthly",
  "startCycle/monthlyLedgers/MilitaryResources.settleMonthly",
  "startCycle/monthlyLedgers/TradeSecurity.settleMonthly",
  "startCycle/monthlyLedgers/OverseasRelations.settleMonthly",
  "startCycle/MetallurgWork.stageStateMilitaryMaterials",
  "startCycle/pricesAndLabor/Markets.initializeMarketPrices",
  "startCycle/pricesAndLabor/beginPortProductionCycle",
  "startCycle/pricesAndLabor/TransportAssetOrders.beginProductionCycle",
  "startCycle/pricesAndLabor/refreshAleHouseholdDemand",
  "startCycle/filterNonStapleGoods",
  "startCycle/buildProductionIndex",
  "startCycle/reconcileStrategicLaborMarkets",
  "startCycle/setStrategicLaborMarkets",
  "startCycle/indexStrategicLaborMarkets",
  "startCycle/sortBurgs",
  "startCycle/indexConstructionOperations",
  "startCycle/indexCraftEmployment",
  "startCycle/getBasicWorkersByBurg",
  "startCycle/getChildLabourEquivalent",
  "startCycle/indexCraftDomainEmployment",
  "startCycle/MerchantTradeCapital.ensureAllMarkets",
  "startCycle/Markets.settleCraftConsignments",
  "startCycle/allocateMarketProcurementBudgets",
  "startCycle/settleMilling",
  "startCycle/settleLordsDues",
  "startCycle/spendLordPurses",
  "burgLoop",
  "finishCycle/settleSlaughter",
  "finishCycle/merchantPrep/MerchantTradeCapital.ensureAllMarkets",
  "finishCycle/merchantPrep/ExportStaging.seedInheritedExportWarehouseIfNeeded",
  "finishCycle/settlePomaceWineMarketProcessing",
  "finishCycle/Markets.runGlobalTrade",
  "finishCycle/Caravans.spawnFromDeals",
  "finishCycle/settleByproductExport",
  "finishCycle/settleLivestockFeed",
  "finishCycle/fillBurgsDemand",
  "finishCycle/settleMarketMaintenance",
  "finishCycle/settleArmsTheft",
  "finishCycle/syncLedgers/syncBurgMarketLedgers",
  "finishCycle/syncLedgers/settleTextileHouseholdDemand",
  "finishCycle/syncLedgers/settleFoodProcessingHouseholds",
  "finishCycle/syncLedgers/settleIronwareHouseholds",
  "finishCycle/syncLedgers/settleIronwareBuyers",
  "finishCycle/syncLedgers/recordCarcassAndBreadWork",
  "finishCycle/syncLedgers/recordFlowCycleEnd",
  "finishCycle/syncLedgers/MerchantTransportAssets.topUpFleetsFromExportDemand",
  "finishCycle/syncLedgers/setCraftEmploymentRecords",
  "finishCycle/syncLedgers/setCraftDomainEmploymentRecords"
];

function preparingSkipped<C>(entries: readonly SettlementEntry<C>[], prefix = ""): string[] {
  return entries.flatMap(entry =>
    "steps" in entry
      ? preparingSkipped(entry.steps, `${prefix}${entry.id}/`)
      : entry.preparing === false
        ? [`${prefix}${entry.id}`]
        : []
  );
}

describe("monthly settlement order", () => {
  it("runs the month's steps in the settled order", () => {
    expect(listSettlementStepIds(MONTHLY_SETTLEMENT_STEPS)).toEqual(MONTHLY_ORDER);
  });

  it("runs the production cycle's steps in the settled order", () => {
    expect(listSettlementStepIds(PRODUCTION_CYCLE_STEPS)).toEqual(PRODUCTION_ORDER);
  });

  it("gives every step a unique id", () => {
    for (const ids of [MONTHLY_ORDER, PRODUCTION_ORDER]) expect(new Set(ids).size).toBe(ids.length);
  });

  // The Preparing economy pass's finish never ran the ironware households and buyers (kept as found).
  it("leaves out of the Preparing economy pass only the ironware settlement", () => {
    expect(preparingSkipped(MONTHLY_SETTLEMENT_STEPS)).toEqual([]);
    expect(preparingSkipped(PRODUCTION_CYCLE_STEPS)).toEqual([
      "finishCycle/syncLedgers/settleIronwareHouseholds",
      "finishCycle/syncLedgers/settleIronwareBuyers"
    ]);
  });
});
