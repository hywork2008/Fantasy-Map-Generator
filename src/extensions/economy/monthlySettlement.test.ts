import { describe, expect, it } from "vitest";
import { PRODUCTION_CYCLE_STEPS } from "./generators/production/productionCycle";
import { listSettlementStepIds, RIGHT_HOLDERS } from "./generators/settlementSteps";
import { MONTHLY_SETTLEMENT_STEPS, parseSettlementRequest } from "./monthlySettlement";

// The one order of a month's settlement (docs/plan/economy/advance-time-economy-pipeline.md Phase 1).
// Changing it changes the numbers: update this list only together with a baseline comparison.
const MONTHLY_ORDER = [
  "foodCalendar/settleMonthlyFoodConsumption",
  "foodCalendar/FoodProduction.generateMonthlyLedger",
  "foodCalendar/Markets.settleGrainArbitrage",
  "foodCalendar/ConstructionOperations.constrainEffectiveCapacity",
  "foodCalendar/UrbanLaborIntake.raidBanditFood",
  "foodCalendar/recordQuarterlyNonFoodDemand",
  "foodCalendar/compactLivestockLots",
  "foodCalendar/scheduleLivestockFeedPeriods",
  "Production.produce",
  "settleMonthlyHeating",
  "spoilSummerHides",
  "settleForestGlasshouses",
  "settleForestTarKilns",
  "MetallurgWork.fulfillFromMarkets",
  "MetallurgWork.settleMonthly",
  "requestMetallurgMaterials",
  "MetallurgWork.refreshMaterialForecasts",
  "InnStays.settleMonthly",
  "spendUrbanHouseholdSurplus",
  "spendRuralHouseholdsInTowns",
  "GuildTreasury.settleMonthly",
  "Markets.settleCraftConsignments",
  "settleCraftCredit",
  "MerchantTradeCapital.settleCapitalAccounts",
  "payOutMarketSurplus",
  "payTownWorks",
  "Taxes.collectTaxes",
  "settleNavyWageArrears",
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
  "startCycle/minesSmelters/reviewExtractionCrews",
  "startCycle/minesSmelters/MineOperations.produceMonth",
  "startCycle/minesSmelters/SmelterOperations.produceMonth",
  "startCycle/quarryAshConstruction/reanchorBurgWorks",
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
  "startCycle/pricesAndLabor/recordWoolHerdPrices",
  "startCycle/pricesAndLabor/beginPortProductionCycle",
  "startCycle/pricesAndLabor/TransportAssetOrders.beginProductionCycle",
  "startCycle/pricesAndLabor/refreshAleHouseholdDemand",
  "startCycle/settleVillageKilns",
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
  "startCycle/settleCollectionHeirs",
  "startCycle/settleCourtPainters",
  "startCycle/settleCharacterCollectionSales",
  "burgLoop",
  "finishCycle/settleSlaughter",
  "finishCycle/merchantPrep/MerchantTradeCapital.ensureAllMarkets",
  "finishCycle/merchantPrep/ExportStaging.seedInheritedExportWarehouseIfNeeded",
  "finishCycle/settlePomaceWineMarketProcessing",
  "finishCycle/Markets.runGlobalTrade",
  "finishCycle/Caravans.spawnFromDeals",
  "finishCycle/settleByproductExport",
  "finishCycle/settleSaltpeterImport",
  "finishCycle/settleLivestockFeed",
  "finishCycle/holdFarmIronwareBudgets",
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

  // Not every map has every kind of site, so a settlement report on one map can miss a wrong declaration.
  it("lets every kind of extraction site sell goods and pay its workers and right holders", () => {
    const extraction = PRODUCTION_CYCLE_STEPS.flatMap(entry => ("steps" in entry ? entry.steps : [entry]))
      .flatMap(entry => ("steps" in entry ? entry.steps : [entry]))
      .filter(step => /^(Mine|Smelter|Quarry|Volcanic)Operations\.produceMonth$/.test(step.id));
    expect(extraction).toHaveLength(4);
    for (const step of extraction)
      expect("moves" in step ? step.moves : [], step.id).toEqual([
        "goods",
        "market",
        "urbanHousehold",
        ...RIGHT_HOLDERS
      ]);
  });

  // Only a dissolved market whose parish has a lord purse moves one, which a map without nobility never shows.
  it("lets a market's dissolution move its parish purses", () => {
    const step = MONTHLY_SETTLEMENT_STEPS.find(entry => entry.id === "Markets.dissolveUnviableMarkets");
    expect(step && "moves" in step ? step.moves : []).toContain("lordPurse");
  });
});

describe("settlement request", () => {
  it("accepts each kind with only its own fields", () => {
    expect(parseSettlementRequest({ kind: "calendarMonth", month: 12 })).toEqual({ kind: "calendarMonth", month: 12 });
    expect(parseSettlementRequest({ kind: "fastForward", firstMonth: 3, monthsElapsed: 12 })).toEqual({
      kind: "fastForward",
      firstMonth: 3,
      monthsElapsed: 12
    });
  });

  it("rejects a missing kind, the old payloads and stray fields", () => {
    for (const value of [
      undefined,
      null,
      [],
      {},
      { skipFoodConsumption: true },
      { monthsElapsed: 3 },
      { kind: "calendarMonth" },
      { kind: "calendarMonth", month: 0 },
      { kind: "calendarMonth", month: 13 },
      { kind: "calendarMonth", month: 1.5 },
      { kind: "calendarMonth", month: 1, livestockFeedPeriod: 3 },
      { kind: "producerRefresh" },
      { kind: "fastForward", firstMonth: 1, monthsElapsed: 0 },
      { kind: "fastForward", firstMonth: 1, monthsElapsed: 1.5 },
      { kind: "fastForward", monthsElapsed: 1 },
      { kind: "fastForward" },
      { kind: "regenerate" }
    ]) {
      expect(parseSettlementRequest(value)).toBeNull();
    }
  });
});
