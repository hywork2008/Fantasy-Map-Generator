import { getTownHarvestHelperDays } from "@/extensions/economy/context/agriculture";
import { isWinterSlaughterExperimentEnabled } from "@/extensions/economy/context/winterSlaughter";
import {
  getBurgProductionRecords,
  getConstructionOperations,
  getCraftDomainEmploymentRecords,
  getCraftEmploymentRecords,
  getDeals,
  getGoodCellColumn,
  getGoods,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getSimulationMonth,
  getSimulationYear,
  getStrategicLaborMarkets,
  getStrategicProcurementOrders,
  getWorldContext,
  setBurgProductionRecords,
  setCraftDomainEmploymentRecords,
  setCraftEmploymentRecords,
  setDeals,
  setStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import type { Burg } from "@/extensions/hostTypes";
import { DEBUG, ERROR, rn, TIME } from "@/extensions/hostUtils";
import { withFrozenClimateInputs } from "@/generators/climateInputScope";
import { getMechanizedTextilesOutputMultiplier, getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getContainerReuseCost } from "@/simulation/containerReuseSettings";
import { getCraftEmploymentScale } from "@/simulation/craftSettings";
import { getMarketSettings } from "@/simulation/marketSettings";
import { yieldToHost } from "@/simulation/ports";
import { postBurgCash } from "./accounts";
import { PEAK_MONTH_WORK_MULTIPLIER, WORKABLE_DAYS_PER_ADULT_PER_MONTH } from "./agriculturalLandUse";
import { settleArmsTheft } from "./armsTheft";
import { reviewExtractionCrews } from "./basicEmployment";
import { isBrewedDrink } from "./brewedDrinks";
import { getDiscontentLaborMultiplier } from "./burgDiscontent";
import { creditHouseholdWealth, syncBurgMarketLedgers } from "./burgMarketLedgers";
import { reanchorBurgWorks } from "./burgWorksMarkets";
import { getByproductAuxNeeds } from "./byproductAuxUses";
import { settleByproductExport } from "./byproductExport";
import { Caravans } from "./caravans";
import { CELL_FOOD_PRESERVATION_LABOR_SHARE } from "./cellFoodRescue";
import {
  type ConstructionOperation,
  ConstructionOperations,
  getConstructionProductivityMultiplier
} from "./constructionEmployment";
import { drawCraftCredit, getCraftMonthlySpend, recordCraftIncome, recordCraftSpend } from "./craftCredit";
import {
  calibratedReserveFactor,
  consumerCoverageForCategory,
  domainShare,
  getAnnualLotsPerTownPerson,
  getCalibratedMonthlyLots,
  getGoodDemandCalibration,
  laborPointsForLots
} from "./craftDemandCalibration";
import { smoothCraftWorkers } from "./craftEmployment";
import { laborPeople, peopleToPoints } from "./craftScale";
import { getBasicWorkersByBurg, getChildLabourEquivalent, getCraftWorkforce } from "./craftWorkforce";
import { settleCropResiduePreparation } from "./cropResidueSettlement";
import { getMarketPriceLevel } from "./currencySufficiency";
import { getCurryingTallow } from "./curryingTallow";
import { ExportStaging } from "./exportStaging";
import { isMadeToOrder } from "./firearmSupply";
import { isReturnedCaskDrink } from "./foodLots";
import { hasViableFoodProcessingMargin } from "./foodProcessingEconomics";
import {
  ensureContainerCirculation,
  getFoodProcessingProductionHeadroom,
  getMarketPeople,
  getMonthlyHouseholdContainerDemand,
  POMACE_WINE_ANNUAL_LOTS_PER_PERSON,
  recordBeerCaskFilling,
  recordFoodMarketIntake,
  recordFoodProcessingConsumption,
  recordOrchardCaskFilling,
  recordWineCaskFilling,
  refreshAleHouseholdDemand,
  settleFoodProcessingHouseholds
} from "./foodProcessingLedger";
import {
  getMarketBuyerFactor,
  getRuralChandlerPeople,
  getRuralShoemakerPeople,
  isCountrysideGood
} from "./footwearDemand";
import { hasForestGlasshouses } from "./forestGlasshouses";
import { hasForestTarKilns } from "./forestTarKilns";
import { settleSaltpeterImport } from "./saltpeterImport";
// Registers the towns' Charcoal floor from the forged goods' recipes (docs/plan/arms-stockpile.md §9.5 option S2).
import "./forgeCharcoalFloor";
// Registers the brick the towns' builders lay as the brickmakers' floor.
import "./townBrickFloor";
import { hasCraftMoneyObserver, observeCraftMoney } from "./craftMoneyObserver";
import type { DemandCategory, Good } from "./goods-generator";
import {
  DEMAND_PRIORITY,
  expandRecipeByproducts,
  Goods,
  getDemandTargets,
  isFreshFoodGood,
  isGoodEnabled
} from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM, STATE_TECHNOLOGY_GATED_GOODS } from "./goodTechnologyUnlocks";
import { getGuildBonus } from "./guildKnowledge";
import {
  CRAFT_KNOWLEDGE_DOMAINS,
  type CraftDomainEmploymentRecord,
  type CraftKnowledgeDomain,
  getCraftDomainForGood
} from "./guildKnowledgeTypes";
import { GUILD_PROFIT_SHARE, GuildTreasury } from "./guildTreasury";
import { debitRuralHouseholdWealth, openRuralTownBudget, recordRuralTownGoodsPaid } from "./householdWealth";
import { withGrazingAllocationCache } from "./husbandry";
import { settleIronwareBuyers } from "./ironwareBuyers";
import { settleIronwareHouseholds } from "./ironwareHouseholds";
import { harvestLivestockForage, settleLivestockFeed } from "./livestockFeed";
import { scheduleLivestockFeedPeriods } from "./livestockFeedSchedule";
import { livestockFeedMonth } from "./livestockFeedState";
import { spendLordPurses } from "./lordHouseholds";
import { settleLordsDues } from "./lordsDues";
import { isLuxuryValueDemandEnabled, luxuryTierWeights } from "./luxuryDemand";
import { type LuxuryTier, luxuryTierOf } from "./luxuryTiers";
import { beginFlowCycleCapture, recordFlowCycleEnd } from "./marketFlowDiagnostics";
import { settleMarketMaintenance } from "./marketMaintenance";
import { allocateMarketProcurementBudgets } from "./marketProcurementBudget";
import { getPurchasableUnits } from "./marketPurchases";
import { Markets } from "./markets-generator";
import type { Deal, Market } from "./marketTypes";
import { MerchantTradeCapital } from "./merchantTradeCapital";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import { MerchantYardMaterials } from "./merchantYardMaterials";
import { MetallurgWork } from "./metallurgWork";
import { MilitaryResources } from "./militaryResources";
import { millersForSacks, settleMilling } from "./millCapacity";
import { MineOperations } from "./mineOperations";
import { isMineSuppliedGoodName } from "./mineralResources";
import { Minting } from "./minting";
import {
  type ExpectedWorkerArgs,
  expectedDomainWorkerPoints,
  expectedWorkerPoints,
  getOccupationalRowForGood,
  OCCUPATIONAL_CALIBRATION,
  type OccupationalCalibrationRow,
  type OccupationalPool
} from "./occupationalCalibration";
import { OverseasRelations } from "./overseasRelations";
import { beginPortProductionCycle } from "./portWarehouses";
import { getModifiers, MAX_BONUS_PRODUCTION } from "./production-utils";
import {
  type ProductionConstraint,
  type ProductionCycleDiagnostic,
  recordProductionDiagnostic
} from "./productionDiagnostics";
import type {
  DealRecord,
  Ingredient,
  MfgRecord,
  ProductionCandidate,
  ProductionRecipeEntry,
  ProductionRecord
} from "./productionRecordTypes";
import { QuarryOperations } from "./quarryOperations";
import {
  CONTAINER_PROFILES,
  type DrinkContainer,
  getContainerSetPerLot,
  getContainerYieldCap,
  isDrinkContainer,
  isReturnableDrink,
  planContainerDraw,
  type ReturnableDrink,
  recordContainerFilling
} from "./returnableContainers";
import { SaltLogistics } from "./saltLogistics";
import {
  RIGHT_HOLDERS,
  runSettlementSteps,
  runSettlementStepsIncrementally,
  type SettlementEntry,
  type SettlementRunContext
} from "./settlementSteps";
import { type SlaughterResult, settleSlaughter } from "./slaughter";
import { SmelterOperations } from "./smelterOperations";
import {
  getSmithingProductProgram,
  isSmithingWorkshopProductGood,
  SMITHING_PRODUCT_GOOD_NAMES,
  type SmithingProductProgram
} from "./smithingProductProgram";
import { SmithingWorkshopAccounting } from "./smithingWorkshopLedger";
import { postStock, setStock } from "./stockMoves";
import {
  getManufactureWageRate,
  getStrategicLaborProductivity,
  getStrategicOccupation,
  type LaborMarket,
  reconcileStrategicLaborMarkets
} from "./strategicLaborMarkets";
import {
  getStrategicDemandMultiplier,
  getStrategicLaborAllocationWeight,
  getStrategicProductionDemandByGood,
  type StrategicProductionDemand
} from "./strategicProductionDemand";
import { getSubsistenceWage } from "./subsistenceWage";
import {
  getAffordableTextileDemand,
  getBlanketProductionHeadroom,
  getGarmentProductionHeadroom,
  getHouseholdGarmentInventory,
  getMarketBlanketDemandProfile,
  getMarketTextileDemandProfile,
  settleTextileHouseholdDemand,
  withTextileDemandCycleCache,
  withTextileOrdersCache,
  withTextileOrdersCacheAsync
} from "./textileDemand";
import { HOUSEHOLD_GARMENT_NAMES, hasPhysicalTextileRecipe } from "./textileRecipeContracts";
import { buyTownLuxuries } from "./townLuxuryPurchases";
import {
  getMonthlySoapPotashFloor,
  getMonthlyTownSoapFloor,
  isTownSoapDemandGood,
  isTownSoapEnabled,
  isTownSoapGood,
  SOFT_SOAP,
  WHITE_SOAP
} from "./townSoap";
import { getFeltTownToolStock, getTownToolOutputMultiplier } from "./townToolStock";
import { TradeSecurity } from "./tradeSecurity";
import { getDrinkSellingWorkPoints, getTownBreadWorkPoints, getTownMendingWorkPoints } from "./tradeServiceWork";
import { TransportAssetOrders } from "./transportAssetOrders";
import { recordUrbanCraftCapacity } from "./urbanCraftCapacity";
import { refreshMillPlans } from "./villageMills";
import { advanceViticultureAllocationShares, getViticultureAllocationMultiplier } from "./viticultureAllocation";
import { VolcanicOperations } from "./volcanicOperations";
import { settleWinterSlaughter } from "./winterSlaughterSettlement";
import { hasPhysicalWoodRecipe } from "./woodRecipeContracts";
import { recordWoolHerdPrices } from "./woolHerdBalance";

export type {
  DealRecord,
  Ingredient,
  LocalRecord,
  MfgRecord,
  ProductionCandidate,
  ProductionRecipeEntry,
  ProductionRecord
} from "./productionRecordTypes";

const BONUS_URBAN_PRODUCTION = 1;
/** Days between production cycles, for the port warehouses' building clock. */
const PORT_CYCLE_DAYS = 30;

/**
 * Guaranteed labor share for goods with outstanding Metallurg/strategic-procurement demand
 * (state armories' Arms/Muskets/Harnesses/Artillery/Arrows/Bullets orders, Shipbuilding's
 * material orders) — see runWorkerLoop()'s "Phase 1b" for the starvation bug this fixes. Same
 * 15% share as CELL_FOOD_PRESERVATION_LABOR_SHARE, kept as its own constant because the two
 * carve-outs protect different things and are free to diverge later.
 */
const STRATEGIC_PRIORITY_LABOR_SHARE = 0.15;
/** The local stage's labor for one craft, as a multiple of its urban-table headcount (urban-craft-staffing.md §3 decision 3). */
const LOCAL_STAGE_CRAFT_CAP = 1.5;
/** Share of the Tools a town could not forge that its smiths mend instead (urban-craft-staffing.md §6.2, provisional). */
const SMITH_REPAIR_SHARE = 0.3;
/** Planning attempts the local stage gives one good in a cycle. */
const LOCAL_STAGE_ATTEMPTS_PER_GOOD = 4;

/**
 * Records a move on a town's own production shelf (`BurgProductionState.inventory`): what its workshops made onto it,
 * what they took from it as inputs, and what was left unsold. Transfers: the shelf is outside the market stock, and
 * these change no price or balance. Without them, a good made and used in the same town showed in no flow.
 */
function recordBurgShelf(
  category: "burgShelfMade" | "burgShelfUse" | "burgShelfUnsold",
  goodId: number,
  units: number,
  marketId: number,
  burgId: number | undefined,
  relatedGoodId?: number
): void {
  if (!(units > 1e-9)) return;
  recordGoodFlow({ direction: "transfer", category, goodId, units, marketId, burgId, relatedGoodId });
}

/** State-scoped technology availability for otherwise globally registered manufactured goods. */
export function isGoodManufacturableInState(good: Pick<Good, "name" | "requiredTechnology">, stateId: number): boolean {
  if (
    good.requiredTechnology &&
    !isTechnologyStageAtLeast(getTechnologyStage(good.requiredTechnology, stateId), GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM)
  ) {
    return false;
  }
  const stateGate = STATE_TECHNOLOGY_GATED_GOODS[good.name];
  return stateGate ? isTechnologyStageAtLeast(getTechnologyStage(stateGate.id, stateId), stateGate.minimum) : true;
}

/** Converts accumulated wine-press residue into Pomace Wine at the local market. */
export function settlePomaceWineMarketProcessing(market: Market): number {
  const pomace = getGoods().find(good => good.name === "Pomace");
  const barrels = getGoods().find(good => good.name === "Barrels");
  const pomaceWine = getGoods().find(good => good.name === "Pomace Wine");
  if (!pomace || !barrels || !pomaceWine || !isGoodEnabled(pomaceWine)) return 0;

  const recipe = pomaceWine.recipes?.find(candidate => candidate[pomace.i] && candidate[barrels.i]);
  if (!recipe) return 0;
  const pomacePerCask = recipe[pomace.i];
  const barrelsPerCask = recipe[barrels.i];
  const pomaceStock = market.goods[pomace.i]?.stock ?? 0;
  const barrelStock = market.goods[barrels.i]?.stock ?? 0;
  const currentWineStock = Math.max(0, market.goods[pomaceWine.i]?.stock ?? 0);
  // Cap Pomace Wine stock at 3 months of the market's household piquette demand (scaling with population)
  // so wine-pressing residue does not pile up indefinitely when demand is low.
  const marketPeople = market.rawGoodDemand !== undefined ? getMarketPeople(market) : 0;
  const stockHeadroom =
    marketPeople > 0
      ? Math.max(0, Math.max(2, (marketPeople * POMACE_WINE_ANNUAL_LOTS_PER_PERSON) / 12) * 3 - currentWineStock)
      : Infinity;
  const casks = rn(Math.min(pomaceStock / pomacePerCask, barrelStock / barrelsPerCask, stockHeadroom), 2);
  if (casks <= 0) return 0;

  setStock(
    market.goods[pomace.i],
    pomace.i,
    rn(Math.max(0, pomaceStock - casks * pomacePerCask), 2),
    "production.pomaceWine"
  );
  setStock(
    market.goods[barrels.i],
    barrels.i,
    rn(Math.max(0, barrelStock - casks * barrelsPerCask), 2),
    "production.pomaceWine"
  );
  const output = market.goods[pomaceWine.i] ?? { stock: 0, price: pomaceWine.value };
  market.goods[pomaceWine.i] = output;
  postStock(output, pomaceWine.i, casks, "production.pomaceWine", 2);

  for (const [good, units] of [
    [pomace, casks * pomacePerCask],
    [barrels, casks * barrelsPerCask]
  ] as const) {
    recordGoodFlow({
      direction: "sink",
      category: "recipeInput",
      goodId: good.i,
      units,
      marketId: market.i,
      relatedGoodId: pomaceWine.i
    });
    recordFoodProcessingConsumption(market, good.name, units);
  }
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: pomaceWine.i,
    units: casks,
    marketId: market.i
  });
  recordFoodMarketIntake(market, pomaceWine.name, casks);

  const marketIntake = getOrCreateCumulativeGoodsSales();
  if (marketIntake) marketIntake[pomaceWine.i] = rn((marketIntake[pomaceWine.i] ?? 0) + casks, 2);
  const marketProduction = getOrCreateMarketGoodProductionTotals();
  if (marketProduction) {
    const key = `${market.i}:${pomaceWine.i}`;
    marketProduction[key] = rn((marketProduction[key] ?? 0) + casks, 2);
  }
  return casks;
}

type DrinkContainerUse = {
  drink: ReturnableDrink;
  container: DrinkContainer;
  goodId: number;
  /** Container units a recipe lot buys: the trip's loss. */
  replacementPerLot: number;
  /** Container units one filled lot takes. */
  setPerLot: number;
};

/** The container a returnable drink's recipe fills (returnableContainers.ts), or null. */
function getDrinkContainerUse(
  good: Good,
  ingredients: readonly { goodId: number; amount: number }[]
): DrinkContainerUse | null {
  if (!isReturnableDrink(good.name)) return null;
  for (const ingredient of ingredients) {
    const name = Goods.get(ingredient.goodId)?.name ?? "";
    if (!isDrinkContainer(name) || !(ingredient.amount > 0)) continue;
    return {
      drink: good.name,
      container: name,
      goodId: ingredient.goodId,
      replacementPerLot: ingredient.amount,
      setPerLot: getContainerSetPerLot(good.name, name)
    };
  }
  return null;
}

/** Recipe ingredients with the new containers a filling buys beyond its replacement. */
function withNewContainers<T extends { goodId: number; amount: number }>(
  ingredients: readonly T[],
  use: DrinkContainerUse,
  market: Market,
  recipeLots: number,
  filledPerLot: number
): T[] {
  if (!(recipeLots > 0)) return [...ingredients];
  const draw = planContainerDraw(
    ensureContainerCirculation(market),
    use.drink,
    use.container,
    recipeLots * filledPerLot,
    recipeLots * use.replacementPerLot
  );
  return ingredients.map(ingredient =>
    ingredient.goodId === use.goodId
      ? { ...ingredient, amount: ingredient.amount + draw.extra / recipeLots }
      : ingredient
  );
}

export type RuralBudgetDemandEntry = {
  wantedUnits: number;
  availableStock: number;
  unitPrice: number;
};

/**
 * Water-filling scale factor in [0, 1] for countryside calibrated purchases in one market:
 * solves sum_g min(availableStock_g, scale * wantedUnits_g) * unitPrice_g = openBudget.
 * Goods whose scaled demand exceeds remaining stock take their full available stock and release
 * their unspendable demand back to the remaining budget, preventing scarce goods from depressing
 * the scale of abundant goods and leaving openRuralTownBudget unspent.
 */
export function solveRuralBudgetScale(openBudget: number, entries: readonly RuralBudgetDemandEntry[]): number {
  if (!(openBudget > 0)) return 0;
  const active = entries.filter(entry => entry.wantedUnits > 0 && entry.availableStock > 0.01 && entry.unitPrice > 0);
  if (!active.length) return 1;
  const maxBuyableBill = active.reduce(
    (sum, entry) => sum + Math.min(entry.availableStock, entry.wantedUnits) * entry.unitPrice,
    0
  );
  if (maxBuyableBill <= openBudget) return 1;

  let remainingBudget = openBudget;
  const uncapped = new Set(active);
  let scale = 1;
  while (uncapped.size > 0) {
    let uncappedBill = 0;
    for (const entry of uncapped) uncappedBill += entry.wantedUnits * entry.unitPrice;
    if (!(uncappedBill > 0)) return 0;
    scale = Math.min(1, remainingBudget / uncappedBill);
    let cappedAny = false;
    for (const entry of [...uncapped]) {
      if (scale * entry.wantedUnits > entry.availableStock) {
        remainingBudget = Math.max(0, remainingBudget - entry.availableStock * entry.unitPrice);
        uncapped.delete(entry);
        cappedAny = true;
      }
    }
    if (!cappedAny) break;
  }
  return scale;
}

/** A manufacture's lots after each cap (executeManufacture), for observation; `materials` is NaN where not checked. */
export interface ManufactureCapEvent {
  burgId: number;
  marketId: number;
  goodId: number;
  /** Lots the labour offered makes. */
  labour: number;
  /** Lots the action allows (the calibrated target left, the recipe's yield). */
  target: number;
  /** Lots the town's purse pays at the planned cost; infinite with no cost. */
  funds: number;
  /** Lots the market's inputs allow, before the fresh cost check. */
  materials: number;
  /** Lots made (0 when it failed). */
  made: number;
  /** Labour points a lot took (NaN when it failed before the labour was known). */
  laborPerLot: number;
  reason: ProductionConstraint | null;
}

let manufactureCapObserver: ((event: ManufactureCapEvent) => void) | null = null;

/** A town's month of production at its end, for observation. */
export interface BurgProductionEndEvent {
  burgId: number;
  marketId: number;
  /** Craft workforce and the points used, in labour points. */
  workforce: number;
  used: number;
  /** Craft credit the town drew before production (drawCraftCredit). */
  creditDrawn: number;
  /** The town's treasury when production began, after the credit. */
  treasuryAtStart: number;
  /** The town's treasury after the month's production. */
  treasury: number;
  /** Calibrated lots still unmade, by good id. Read only. */
  remainingCalibratedLots: ReadonlyMap<number, number>;
  /** The calibrated lots the month began with, by good id: [lots, the authored floor before the reserve, reserve factor, ordered lots]. */
  calibratedTargets: ReadonlyMap<number, readonly [number, number, number, number]>;
  /** The urban table's expected craft workers (population points), by pool; guild crafts only. */
  expectedByPool: ReadonlyMap<OccupationalPool, number>;
  /** The village shoemakers' labour points (farm people, outside `workforce` and `used`). */
  villageShoemakerUsed: number;
  /** The month's planning and execution diagnostics. Read only. */
  diagnostics: ProductionCycleDiagnostic | undefined;
}

let burgProductionEndObserver: ((event: BurgProductionEndEvent) => void) | null = null;

/** Observation only (docs/analytics): sees each town's month of production at its end. */
export function setBurgProductionEndObserver(observer: ((event: BurgProductionEndEvent) => void) | null): void {
  burgProductionEndObserver = observer;
}

/** Observation only (docs/analytics): sees each manufacture's caps. */
export function setManufactureCapObserver(observer: ((event: ManufactureCapEvent) => void) | null): void {
  manufactureCapObserver = observer;
}

export class ProductionModule {
  /** Burg population points per market, counted once a production cycle. */
  private urbanPopulationByMarket: Map<number, number> | null = null;
  /** "market:good" → this cycle's household-drink container floor (§12 item 20). */
  private householdContainerLots = new Map<string, number>();
  private get worldContext() {
    return getWorldContext();
  }

  private getSalesTax(burg: { state?: number }): number {
    const stateId = burg.state || 0;
    if (!stateId) return 0;
    return this.worldContext.pack.states?.[stateId]?.salesTax ?? 0;
  }

  /**
   * What a town workshop pays when it sells to its own market: a market toll in place of the
   * State sales tax, never above it (docs/plan/workshop-toll-war-subsidy.md §2.1).
   */
  private getCraftSaleToll(burg: { state?: number }): number {
    return Math.min(getMarketSettings().craftSaleToll, this.getSalesTax(burg));
  }

  produce(): void {
    withTextileDemandCycleCache(() => {
      TIME && console.time("generateProduction");
      try {
        runSettlementSteps(PRODUCTION_CYCLE_STEPS, newProductionCycleContext(this));
      } finally {
        TIME && console.timeEnd("generateProduction");
      }
    });
  }

  /**
   * The same production cycle as produce() — the same PRODUCTION_CYCLE_STEPS — but releases the main thread
   * between burg batches and through global trade and caravan spawning, so a newly generated map remains
   * interactive while economy data is prepared. Logs each step's wall time. The textile demand cache that
   * produce() holds for the whole cycle is held for each synchronous step and each burg batch only.
   */
  async produceIncrementally({
    isCancelled = () => false,
    onProgress = () => undefined,
    frameBudgetMs = 8,
    skipGlobalTrade = false
  }: IncrementalProductionOptions = {}): Promise<boolean> {
    TIME && console.time("generateProduction");
    try {
      return await runSettlementStepsIncrementally(
        PRODUCTION_CYCLE_STEPS,
        newProductionCycleContext(this, {
          trace: true,
          isCancelled,
          onProgress,
          frameBudgetMs,
          skipGlobalTrade,
          aroundSyncStep: withTextileDemandCycleCache
        })
      );
    } finally {
      TIME && console.timeEnd("generateProduction");
    }
  }

  /** Clears the per-cycle caches (the first of PRODUCTION_CYCLE_STEPS). */
  resetCycleCaches(): void {
    this.urbanPopulationByMarket = null;
    this.householdContainerLots.clear();
  }

  /**
   * Population points of a town's adults out in the fields and meadows this month, which its
   * workshops cannot employ (docs/plan/urban-harvest-help.md). Helpers work a peak month's days.
   */
  private getHarvestHelperPoints(burgId: number): number {
    const days = getTownHarvestHelperDays()[burgId * 12 + livestockFeedMonth() - 1] ?? 0;
    if (!(days > 0)) return 0;
    const people = days / (WORKABLE_DAYS_PER_ADULT_PER_MONTH * PEAK_MONTH_WORK_MULTIPLIER);
    return (
      people /
      (Math.max(1, this.worldContext.populationRate || 1) * Math.max(1e-9, this.worldContext.urbanization ?? 1))
    );
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  produceForBurg(burg: Burg, cycle: ProductionCycle): void {
    if (!burg.i || burg.removed || !burg.market) return;
    const market = Markets.get(burg.market);
    if (!market) return;

    const state = this.createBurgProductionState(
      burg,
      market,
      cycle.index,
      cycle.strategicLaborMarketById.get(market.i),
      cycle.constructionOperationByBurg.get(burg.i),
      Math.max(
        0,
        getCraftWorkforce(burg, cycle.basicWorkersByBurg.get(burg.i) ?? 0, cycle.childLabourEquivalent) -
          (cycle.saltWorkersByBurg.get(burg.i) ?? 0) -
          this.getHarvestHelperPoints(burg.i)
      )
    );
    // Book credit tides the workshops over the months the purse is low (craftCredit.ts).
    const creditDrawn = drawCraftCredit(burg);
    const treasuryAtStart = burg.treasury ?? 0;
    const startLots = burgProductionEndObserver ? new Map(state.remainingCalibratedLots) : null;
    const craftWorkersUsed = this.runWorkerLoop(cycle.index, state);
    if (burgProductionEndObserver && startLots) {
      const calibratedTargets = new Map<number, readonly [number, number, number, number]>();
      for (const [goodId, lots] of startLots) {
        const [floor, reserve] = state.calibratedTargetTrace?.get(goodId) ?? [lots, 1];
        calibratedTargets.set(goodId, [lots, floor, reserve, state.orderedCalibratedLots.get(goodId) ?? 0]);
      }
      const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
      const expectedArgs = this.getExpectedWorkerArgs(state, populationRate);
      const expectedByPool = new Map<OccupationalPool, number>();
      for (const row of OCCUPATIONAL_CALIBRATION)
        if (row.guildDomain) expectedByPool.set(row.pool, expectedWorkerPoints({ ...expectedArgs, row }));
      burgProductionEndObserver({
        burgId: burg.i ?? 0,
        marketId: market.i,
        workforce: state.workforce,
        used: craftWorkersUsed.total,
        creditDrawn,
        treasuryAtStart,
        treasury: burg.treasury ?? 0,
        remainingCalibratedLots: state.remainingCalibratedLots,
        calibratedTargets,
        expectedByPool,
        villageShoemakerUsed: craftWorkersUsed.village,
        diagnostics: state.productionDiagnostics
      });
    }
    recordUrbanCraftCapacity(
      burg.i,
      market.i,
      state.workforce,
      craftWorkersUsed.total,
      craftWorkersUsed.byDomain.get("textiles") ?? 0,
      getEconomyCalibrationState().applyCalibration,
      state.productionDiagnostics
    );
    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    cycle.craftObservationsByBurg.set(burg.i, {
      priorTotal: cycle.craftWorkersByBurg.get(burg.i) ?? 0,
      observedTotal: craftWorkersUsed.total,
      priorByDomain: new Map(
        CRAFT_KNOWLEDGE_DOMAINS.map(domain => [
          domain,
          cycle.craftDomainWorkersByKey.get(craftDomainKey(burg.i!, domain)) ?? 0
        ])
      ),
      observedByDomain: new Map(craftWorkersUsed.byDomain)
    });
    cycle.craftWorkersByBurg.set(
      burg.i,
      smoothCraftWorkers(cycle.craftWorkersByBurg.get(burg.i) ?? 0, craftWorkersUsed.total, populationRate)
    );
    for (const domain of CRAFT_KNOWLEDGE_DOMAINS) {
      const key = craftDomainKey(burg.i, domain);
      const observed = craftWorkersUsed.byDomain.get(domain) ?? 0;
      const smoothed = smoothCraftWorkers(cycle.craftDomainWorkersByKey.get(key) ?? 0, observed, populationRate);
      cycle.craftDomainWorkersByKey.set(key, smoothed);
    }
    // Phase 5 (docs/plan/biome-goods-producer-ecosystem.md §9.4): advances Wine/Raisins' smoothed
    // allocation shares from this cycle's market snapshot, read back next cycle by
    // getViticultureAllocationMultiplier() in makeProductionDecision() — same one-cycle-lag timing
    // as the craft employment smoothing above.
    advanceViticultureAllocationShares(burg.i, market);

    const phaseRevenue = this.sellInventoryToMarket(state, cycle.saleBudgetByBurg);
    postBurgCash(burg, phaseRevenue, "craft.sales");
    recordCraftIncome(burg.i, phaseRevenue);
    burg.product = rn(Math.max(0, phaseRevenue - state.ingredientCosts), 2);
    // Gives a treasury=0 Burg with no local resource a recovery chance even without new product
    // this cycle, drawing only from its own domain guilds' accumulated capital (docs/plan/
    // burg-treasury-equilibrium.md §3.2).
    GuildTreasury.payoutStrugglingBurg(burg);
    // The fraternities spend what they hold beyond their working capital in the town (docs/plan/guild-spending.md).
    GuildTreasury.spendGuildSurplus(burg);
    // The guild master lives on their own workshop's earnings (docs/plan/guild-master-workshop.md).
    recordCraftIncome(burg.i, -GuildTreasury.settleWorkshopEarnings(burg));

    setBurgProductionRecords(burg, state.records);
  }

  /**
   * Adds craft work done outside the worker loop — private tailoring commissions, and the
   * butchers', tanners' and bakers' work on what the town ate and the hides it took in
   * (docs/plan/urban-craft-staffing.md §6.4) — to a Burg's observed craft workers this cycle.
   * @internal A step of PRODUCTION_CYCLE_STEPS.
   */
  recordServiceEmployment(cycle: ProductionCycle, burgId: number, domain: CraftKnowledgeDomain, points: number): void {
    const observation = cycle.craftObservationsByBurg.get(burgId);
    if (!observation || !(points > 0)) return;
    observation.observedTotal += points;
    observation.observedByDomain.set(domain, (observation.observedByDomain.get(domain) ?? 0) + points);
    const rate = Math.max(1, this.worldContext.populationRate || 1);
    cycle.craftWorkersByBurg.set(burgId, smoothCraftWorkers(observation.priorTotal, observation.observedTotal, rate));
    cycle.craftDomainWorkersByKey.set(
      craftDomainKey(burgId, domain),
      smoothCraftWorkers(
        observation.priorByDomain.get(domain) ?? 0,
        observation.observedByDomain.get(domain) ?? 0,
        rate
      )
    );
  }

  /**
   * The victualling and leather trades' work on the month's carcasses and bread (§6.4), and the
   * selling and mending that make no Good (docs/plan/labor-per-good.md §10 L4). The butchers dress
   * and sell the Meat the town bought; the tanners work the hides its market took in, shared by the
   * market's towns by people; the bakers bake the bread the town ate and sell that of the mills'
   * flour; the alewives and coopers sell the ale and casks the town made; the old-clothes dealers,
   * menders and cobblers work on what the townspeople wear out (tradeServiceWork.ts).
   * @internal A step of PRODUCTION_CYCLE_STEPS.
   */
  recordCarcassAndBreadWork(cycle: ProductionCycle, slaughter: SlaughterResult): void {
    if (!getEconomyCalibrationState().applyCalibration) return;
    const rate = Math.max(1, this.worldContext.populationRate || 1);
    for (const [burgId, wains] of slaughter.meatBoughtByBurg)
      this.recordServiceEmployment(cycle, burgId, "victualling", laborPointsForLots("Meat", wains, rate));

    for (const burg of cycle.sortedBurgs) {
      if (!burg.i || burg.removed || !burg.market) continue;
      const market = Markets.get(burg.market);
      const hides = slaughter.leatherByMarket.get(burg.market) ?? 0;
      const marketPopulation = this.getUrbanPopulationOfMarket(burg.market);
      if (hides > 0 && marketPopulation > 0) {
        const share = rn(burg.population || 0, 2) / marketPopulation;
        this.recordServiceEmployment(cycle, burg.i, "leather", laborPointsForLots("Leather", hides * share, rate));
      }
      const diet = market?.foodLedger?.monthlyConsumption?.dietByBurg?.[burg.i];
      this.recordServiceEmployment(cycle, burg.i, "baking", getTownBreadWorkPoints(diet, rate));
      let beerLots = 0;
      let barrelLots = 0;
      for (const record of getBurgProductionRecords(burg)) {
        if (!isMfgRecord(record)) continue;
        const name = Goods.get(record.goodId)?.name;
        if (name && isBrewedDrink(name)) beerLots += record.units;
        else if (name === "Barrels") barrelLots += record.units;
      }
      const selling = getDrinkSellingWorkPoints(beerLots, barrelLots, rate);
      this.recordServiceEmployment(cycle, burg.i, "brewing", selling.brewing);
      this.recordServiceEmployment(cycle, burg.i, "woodworking", selling.cooperage);
      const mending = getTownMendingWorkPoints(rn(burg.population || 0, 2), rate);
      this.recordServiceEmployment(cycle, burg.i, "textiles", mending.textiles);
      this.recordServiceEmployment(cycle, burg.i, "leather", mending.leather);
      // The millers work what the town's mills ground this month; their guild is the bakers'
      // (occupationalCalibration.ts `milling`, grain-milling-methods.md §4.6).
      const milling = market?.foodLedger?.monthlyMilling;
      const sacks = milling?.month === getSimulationMonth() ? (milling.sacksByBurg[burg.i] ?? 0) : 0;
      if (sacks > 0)
        this.recordServiceEmployment(cycle, burg.i, "baking", peopleToPoints(millersForSacks(sacks), rate));
    }
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  fillBurgsDemand(sortedBurgs: Burg[], index: ProductionIndex): void {
    const calibratedPurchases = getEconomyCalibrationState().applyCalibration
      ? index.goods.filter(good => getGoodDemandCalibration(good.name)?.householdPurchase)
      : [];
    // Precompute each market's water-filling rural budget scale across all towns and countryside
    // goods (Boots, Candles, Leather Goods), tracking remaining market stock after towns' own
    // purchases so scarce goods never over-count stock across burgs and leave openBudget unspent.
    // Note: this pre-pass is an approximation (it deducts all burgs' urban purchases upfront and
    // ignores later category-demand stock draws and intra-loop price moves); openRuralTownBudget()
    // still enforces the exact remaining budget ceiling on each individual purchase.
    const ruralBudgetScaleByMarket = new Map<number, number>();
    if (calibratedPurchases.length) {
      const rate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
      const remainingStockByMarket = new Map<number, Map<number, number>>();
      const ruralDemandByMarket = new Map<number, Map<number, { wantedUnits: number; wantedBill: number }>>();
      for (const burg of sortedBurgs) {
        if (!burg.i || burg.removed || !burg.market) continue;
        const market = Markets.get(burg.market);
        if (!market) continue;
        const laborPeopleBurg = laborPeople(rn(burg.population || 0, 2), rate);
        let remainingTreasury = burg.treasury || 0;
        let marketStocks = remainingStockByMarket.get(market.i);
        if (!marketStocks) {
          marketStocks = new Map<number, number>();
          remainingStockByMarket.set(market.i, marketStocks);
        }
        for (const good of calibratedPurchases) {
          const marketGood = market.goods[good.i];
          if (!marketStocks.has(good.i)) marketStocks.set(good.i, Math.max(0, marketGood?.stock ?? 0));
          const stock = marketStocks.get(good.i) ?? 0;
          if (!(stock > 0.01) || !marketGood) continue;
          const units = getCalibratedMonthlyLots({
            goodName: good.name,
            laborPeopleBurg,
            port: Boolean(burg.port),
            capital: Boolean(burg.capital),
            market
          });
          if (!(units > 0.001)) continue;
          const price = Markets.customerBuyPrice(marketGood.price, burg.i, good.i);
          if (!(price > 0)) continue;
          const ruralShare = isCountrysideGood(good.name) ? 1 - 1 / getMarketBuyerFactor(market) : 0;
          const ruralUnits = units * ruralShare;
          const urbanUnits = units - ruralUnits;
          if (remainingTreasury > 0.01 && urbanUnits > 0.001) {
            const urbanBought = rn(Math.min(urbanUnits, stock, remainingTreasury / price), 2);
            if (urbanBought >= 0.01) {
              marketStocks.set(good.i, rn(Math.max(0, stock - urbanBought), 2));
              remainingTreasury = rn(Math.max(0, remainingTreasury - urbanBought * price), 2);
            }
          }
          if (!(ruralUnits > 0.001)) continue;
          let goodDemands = ruralDemandByMarket.get(market.i);
          if (!goodDemands) {
            goodDemands = new Map();
            ruralDemandByMarket.set(market.i, goodDemands);
          }
          const row = goodDemands.get(good.i) ?? { wantedUnits: 0, wantedBill: 0 };
          row.wantedUnits += ruralUnits;
          row.wantedBill += ruralUnits * price;
          goodDemands.set(good.i, row);
        }
      }
      for (const [marketId, goodDemands] of ruralDemandByMarket) {
        const market = Markets.get(marketId);
        if (!market) continue;
        const marketStocks = remainingStockByMarket.get(marketId);
        const entries: RuralBudgetDemandEntry[] = [];
        for (const [goodId, row] of goodDemands) {
          const availableStock = marketStocks?.get(goodId) ?? 0;
          if (row.wantedUnits > 0 && row.wantedBill > 0 && availableStock > 0.01) {
            entries.push({
              wantedUnits: row.wantedUnits,
              availableStock,
              unitPrice: row.wantedBill / row.wantedUnits
            });
          }
        }
        if (!entries.length) continue;
        ruralBudgetScaleByMarket.set(marketId, solveRuralBudgetScale(openRuralTownBudget(market), entries));
      }
    }
    for (const burg of sortedBurgs) {
      if (!burg.i || burg.removed || !burg.market) continue;
      const demandTargets = this.scaleDemandTargets(getDemandTargets(burg.population || 0), index);
      // Clothing is consumed by the textile household ledger below, which includes rural residents
      // and avoids charging a city Burg treasury for the whole market's countryside.
      const clothingIndex = DEMAND_PRIORITY.indexOf("clothing");
      if (clothingIndex >= 0) demandTargets[clothingIndex] = 0;
      this.fillDemandFromMarket({
        burg,
        demandCoverageByGood: index.demandCoverageByGood,
        demandGoodsByCategory: index.demandGoodsByCategory,
        demandTargets,
        records: getBurgProductionRecords(burg),
        calibratedPurchases,
        ruralBudgetScale: ruralBudgetScaleByMarket.get(burg.market) ?? 1
      });
    }
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  buildProductionIndex(goods: Good[]): ProductionIndex {
    const demandCoverageByGood = this.buildDemandCoverageByGood(goods);
    const demandGoodsByCategory = this.buildDemandGoodsByCategory(goods, demandCoverageByGood);
    const demandTargetScale = this.buildDemandTargetScale(goods, demandCoverageByGood);
    const recipes = this.buildRecipesArray(goods);
    const recipesByOutput = this.buildRecipesByOutput(recipes);
    // Flour's only recipe consumes ledger Grain. settleMilling owns that conversion.
    // Leaving Flour in this list spends a small town's only craft step on a buy that cannot land.
    const stapleIds = new Set(
      getGoods()
        .filter(good => good.tags.includes("stapleFood"))
        .map(good => good.i)
    );
    const productiveGoods = goods.filter(good => {
      const alternatives = recipesByOutput[good.i];
      if (!alternatives?.length) return false;
      return alternatives.some(recipe => recipe.ingredients.every(ingredient => !stapleIds.has(ingredient.goodId)));
    });
    const minWorkersByGood = this.buildMinWorkersByGood(goods, recipesByOutput);
    const preservationGoods = productiveGoods.filter(
      good =>
        good.tags.includes("food") &&
        recipesByOutput[good.i]!.some(recipe =>
          recipe.ingredients.some(ingredient => {
            const ingredientGood = Goods.get(ingredient.goodId);
            return ingredientGood ? isFreshFoodGood(ingredientGood) : false;
          })
        )
    );
    // 2026-08-08 (docs/temp/0807-alcoholic.md): a preservation good's first-claim priority below is
    // worthless if a craft-produced ingredient it depends on (Wine's Barrels) never accumulates stock,
    // because that ingredient itself still has to out-rank every other Good in Phase 2's normal
    // profit-ranked loop, cycle after cycle, just to get produced at all. Extend first claim to those
    // direct craft ingredients too — one level of the recipe graph only (not recursive), since the
    // observed bottleneck (Barrels) sits one step down and further raw inputs (Wood, Salt) are abundant
    // enough not to need it.
    //
    // 2026-08-08 correction (same doc): only extend it to an ingredient that appears in *every* recipe
    // alternative of at least one preservation good — a true single-point-of-failure dependency, not
    // merely "used somewhere". Wine's { Grapes, Barrels } is its only recipe, so Barrels qualifies. But
    // Cheese's four coagulant recipes ({ Milk, Salt }/{ Milk, Vinegar }/{ Milk, Rennet }/{ Milk, Ash })
    // were deliberately designed so no single one bottlenecks Cheese-making (see that recipe's own
    // doc-comment) — an earlier, broader version of this filter (any direct ingredient of any recipe)
    // wrongly gave Rennet the same first-claim priority as Cheese itself despite Rennet having zero
    // independent demandCoverage. With nothing capping its output to what Cheese's { Rennet: 0.1 } leg
    // actually consumes, Rennet's healthy margin let it win Phase 1's per-step ranking against Cheese
    // (and everything else in the priority set) essentially unbounded, flooding the market with surplus
    // Rennet while starving Cheese of its own priority turns (confirmed via Balance History: Rennet
    // stock/cumulative-sales ~16400 vs. Cheese's ~550).
    //
    // A drink's casks, pots and bottles are one slot (returnableContainers.ts): Wine goes out in one of
    // them in every recipe. The slot's first claim is the casks', the container Wine ships in and the
    // only one with a floor that bounds it (craftDemandCalibration.ts floorFromHouseholdDrinks).
    const fillsSlot = (recipe: Recipe, good: Good): boolean =>
      recipe.ingredients.some(ingredient => ingredient.goodId === good.i) ||
      (good.name === "Barrels" &&
        isReturnableDrink(recipe.good.name) &&
        recipe.ingredients.some(ingredient => isDrinkContainer(Goods.get(ingredient.goodId)?.name ?? "")));
    const preservationIngredientGoods = productiveGoods.filter(
      good =>
        !preservationGoods.includes(good) &&
        preservationGoods.some(preservationGood => {
          const recipeAlternatives = recipesByOutput[preservationGood.i]!;
          return recipeAlternatives.every(recipe => fillsSlot(recipe, good));
        })
    );
    // Beer has a bounded household-demand headroom, so daily-beverage priority cannot produce an
    // export stockpile. It needs this early pass because staple Grain otherwise already satisfies
    // generic food demand before a brewer can be selected.
    const dailyBeverageGoods = productiveGoods.filter(good => isBrewedDrink(good.name));
    const priorityGoods = [...preservationGoods, ...preservationIngredientGoods, ...dailyBeverageGoods];

    return {
      goods,
      demandCoverageByGood,
      demandGoodsByCategory,
      demandTargetScale,
      recipesByOutput,
      productiveGoods,
      priorityGoods,
      minWorkersByGood
    };
  }

  private createBurgProductionState(
    burg: Burg,
    market: Market,
    index: ProductionIndex,
    strategicLaborMarket: LaborMarket | undefined,
    constructionOperation: ConstructionOperation | undefined,
    workforce: number
  ): BurgProductionState {
    const population = rn(burg.population || 0, 2);
    const inventory: number[] = [];
    const demandTargets = this.scaleDemandTargets(getDemandTargets(population), index);
    const demandCoverage = this.calculateDemandCoverage(inventory, index.demandCoverageByGood);
    const records: ProductionRecord[] = [];
    const smithingProgramByGood = new Map<string, SmithingProductProgram>();
    if (burg.i) {
      for (const goodName of SMITHING_PRODUCT_GOOD_NAMES) {
        const program = getSmithingProductProgram(burg.i, goodName);
        if (program) smithingProgramByGood.set(goodName, program);
      }
    }

    const good = Goods.get(getGoodCellColumn()[burg.cell]);
    if (good && isGoodEnabled(good) && !isMineSuppliedGoodName(good.name)) {
      const modifier = getModifiers(good, burg.cell);
      // No lower clamp (matches the rural counterpart, getCellProduction in production-utils.ts):
      // burg.population is the raw pre-scaling population score (~0.05-20, the same unit
      // burgs-generator.ts's group thresholds use — e.g. fort: max 1, village: 0.1-2), so a MIN
      // floor here would give every hamlet/village/fort the same flat bonus regardless of how far
      // below that floor its actual size is. See docs/analytics/urban-resource-bonus-rebalance.md.
      const bonus = Math.min(population * BONUS_URBAN_PRODUCTION, MAX_BONUS_PRODUCTION);
      // Dynamic stand-in for the old static `burg.shanty` flag: an underdeveloped Burg's
      // buildingStock throttles its own local-bonus output (docs/plan/
      // urban-construction-industry.md §3.3, decision §7.1-2a). 1 (no penalty) for Burgs
      // without a construction operation yet.
      const localBonus = bonus * modifier * getConstructionProductivityMultiplier(constructionOperation);
      if (localBonus > 0) {
        inventory[good.i] = (inventory[good.i] || 0) + localBonus;
        records.push({ goodId: good.i, units: rn(localBonus, 2) });
        recordBurgShelf("burgShelfMade", good.i, localBonus, market.i, burg.i);
      }
    }

    return {
      burg,
      market,
      population,
      workforce,
      demandTargets,
      inventory,
      demandCoverage,
      records,
      ingredientCosts: 0,
      activeGoalGoodId: null,
      smithingProgramByGood,
      strategicLaborMarket,
      strategicDemandByGood: this.getCombinedStrategicDemand(market.i),
      ...this.buildRemainingCalibratedLots(burg, population, index, market.i)
    };
  }

  /**
   * Seeds this cycle's per-good calibrated lot targets (docs/plan/craft-demand-calibration.md
   * §3.5). Empty unless applyCalibration is on. Only goods with a demand calibration row are
   * tracked — every other good keeps runWorkerLoop()'s pre-PR-3, uncapped batching behavior.
   */
  private buildRemainingCalibratedLots(
    burg: Burg,
    population: number,
    index: ProductionIndex,
    marketId: number
  ): Pick<BurgProductionState, "remainingCalibratedLots" | "orderedCalibratedLots" | "calibratedTargetTrace"> {
    const remainingCalibratedLots = new Map<number, number>();
    const orderedCalibratedLots = new Map<number, number>();
    // Observation only: the floor before the reserve throttle, and the throttle.
    const calibratedTargetTrace = burgProductionEndObserver ? new Map<number, [number, number]>() : undefined;
    if (!getEconomyCalibrationState().applyCalibration)
      return { remainingCalibratedLots, orderedCalibratedLots, calibratedTargetTrace };

    // A cartwright's order is made on top of the authored floor: Harnesses' floor covers only the
    // cavalry's, so the smiths could not make the fittings the carts went without (§10.12).
    const transportMaterialDemand = TransportAssetOrders.getMaterialDemandByGood(marketId);
    // So are the State's own orders for the goods the military ledger counts (Arms, Arrows,
    // Harnesses, Bullets): the authored floor of a town's workshops fell far short of a large
    // army's (port-freight-queue-and-warehouses.md §10.18, §10.22). The demand is net of the goods
    // already in the market, so the burgs of one market do not each make the whole order.
    const militaryDemand = MetallurgWork.getProductionDemandByGood(marketId);
    const militaryOrder = (goodId: number): number => militaryDemand.get(goodId)?.outstandingUnits ?? 0;
    // And so are the shipwrights' procurement orders for the goods that count them (Nails, Ropes,
    // Sails, Tar): a household floor would otherwise cap a yard's rigging and caulking at the
    // town's own use (urban-craft-staffing.md §10.2).
    const procurementDemand = getStrategicProductionDemandByGood(getStrategicProcurementOrders(), marketId);
    const procurementOrder = (goodId: number): number => procurementDemand.get(goodId)?.outstandingUnits ?? 0;
    // The merchants' yards have no orders: what their hulls need and the market lacks is made as
    // the cartwrights' fittings are (merchant-yard-material-supply.md §4).
    const yardShortfall = MerchantYardMaterials.getShortfallByGood(marketId);
    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    const laborPeopleBurg = laborPeople(population, populationRate);
    const port = Boolean(burg.port);
    const capital = Boolean(burg.capital);
    const marketLaborPeople = laborPeople(this.getUrbanPopulationOfMarket(marketId), populationRate);
    const market = Markets.get(marketId);
    for (const good of index.productiveGoods) {
      const row = getGoodDemandCalibration(good.name);
      if (!row) {
        if (isMadeToOrder(good.name)) {
          const ordered =
            militaryOrder(good.i) +
            procurementOrder(good.i) +
            (marketLaborPeople > 0
              ? ((market?.merchantOrderLots?.[good.i] ?? 0) * laborPeopleBurg) / marketLaborPeople
              : 0);
          remainingCalibratedLots.set(good.i, ordered);
          if (ordered > 0) orderedCalibratedLots.set(good.i, ordered);
        }
        continue;
      }
      // Pine-forest kilns burn the market's Tar, the shipyards' and cartwrights' orders included
      // (forest-tar-kilns.md §3.4).
      if (good.name === "Tar" && hasForestTarKilns(market)) continue;
      // Without the town soap need, soap is made by profit as an uncalibrated good.
      if ((row.floorFromTownSoap || row.floorFromSoapPotash) && !isTownSoapEnabled()) continue;
      let lots = getCalibratedMonthlyLots({ goodName: good.name, laborPeopleBurg, port, capital, market });
      // Forest glasshouses make an inland market's Glass; its town glaziers keep the finishing work.
      // Port towns keep their glasshouses, as Venice and Barcelona melted plant soda ash shipped in.
      if (good.name === "Glass" && !port && hasForestGlasshouses(market)) lots = 0;
      // A per-head floor stops when the market already holds months of it; orders do not.
      if (row.annualLotsPerPerson != null) {
        let marketLots = (marketLaborPeople * (getAnnualLotsPerTownPerson(row, market) ?? 0)) / 12;
        // Casks follow what the market's households drink, shared by the towns' people (§12 item 20).
        if (row.floorFromHouseholdDrinks && market && marketLaborPeople > 0) {
          const key = `${marketId}:${good.i}`;
          let floor = this.householdContainerLots.get(key);
          if (floor === undefined) {
            floor = getMonthlyHouseholdContainerDemand(market, good);
            this.householdContainerLots.set(key, floor);
          }
          marketLots = floor;
          lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
        }
        // Soap follows the towns' soap need, soft soap also the white the market cannot make.
        if (row.floorFromTownSoap && market && marketLaborPeople > 0 && isTownSoapGood(good.name)) {
          const key = `${marketId}:${good.i}`;
          let floor = this.householdContainerLots.get(key);
          if (floor === undefined) {
            const whiteSoap = index.goods.find(candidate => candidate.name === WHITE_SOAP);
            floor = getMonthlyTownSoapFloor(market, good.name, whiteSoap);
            this.householdContainerLots.set(key, floor);
          }
          marketLots = floor;
          lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
        }
        // Potash follows what the market's soft soap floor boils (town-soap.md §3.5).
        if (row.floorFromSoapPotash && market && marketLaborPeople > 0) {
          const key = `${marketId}:${good.i}`;
          let floor = this.householdContainerLots.get(key);
          if (floor === undefined) {
            const softSoap = index.goods.find(candidate => candidate.name === SOFT_SOAP);
            const whiteSoap = index.goods.find(candidate => candidate.name === WHITE_SOAP);
            floor = getMonthlySoapPotashFloor(market, softSoap, whiteSoap, good.i);
            this.householdContainerLots.set(key, floor);
          }
          marketLots = floor;
          lots = (marketLots * laborPeopleBurg) / marketLaborPeople;
        }
        const reserve = calibratedReserveFactor(market?.goods[good.i]?.stock ?? 0, marketLots);
        calibratedTargetTrace?.set(good.i, [lots, reserve]);
        lots *= reserve;
      } else if (lots > 0) {
        // Apply the same 3-month reserve throttle to fixture-based calibrated goods (e.g. Paper, Lime)
        // so recipe-derived goods do not accumulate unboundedly when downstream demand is tiny.
        const marketLots = getCalibratedMonthlyLots({
          goodName: good.name,
          laborPeopleBurg: marketLaborPeople,
          port,
          capital,
          market
        });
        const reserve = calibratedReserveFactor(market?.goods[good.i]?.stock ?? 0, marketLots);
        calibratedTargetTrace?.set(good.i, [lots, reserve]);
        lots *= reserve;
      }
      // Merchants' orders for short markets elsewhere, shared by the market's towns by their hands
      // (docs/plan/merchant-production-orders.md §2.3).
      const merchantOrder =
        marketLaborPeople > 0 ? ((market?.merchantOrderLots?.[good.i] ?? 0) * laborPeopleBurg) / marketLaborPeople : 0;
      const ordered =
        merchantOrder +
        (transportMaterialDemand.get(good.i) ?? 0) +
        (yardShortfall.get(good.i) ?? 0) +
        (row.provenances.includes("militaryLedger") ? militaryOrder(good.i) : 0) +
        (row.provenances.includes("strategicOrder") ? procurementOrder(good.i) : 0);
      remainingCalibratedLots.set(good.i, Math.max(0, lots) + ordered);
      if (ordered > 0) orderedCalibratedLots.set(good.i, ordered);
    }
    return { remainingCalibratedLots, orderedCalibratedLots, calibratedTargetTrace };
  }

  private getUrbanPopulationOfMarket(marketId: number): number {
    if (!this.urbanPopulationByMarket) {
      this.urbanPopulationByMarket = new Map();
      for (const burg of this.worldContext.pack.burgs) {
        if (!burg?.i || burg.removed || !burg.market) continue;
        const total = this.urbanPopulationByMarket.get(burg.market) ?? 0;
        this.urbanPopulationByMarket.set(burg.market, total + rn(burg.population || 0, 2));
      }
    }
    return this.urbanPopulationByMarket.get(marketId) ?? 0;
  }

  /**
   * Public Metallurg orders and import procurement share one production-priority seam. Generic
   * production remains the sole owner of worker allocation, recipes, and material purchasing.
   */
  private getCombinedStrategicDemand(marketId: number): Map<number, StrategicProductionDemand> {
    const combined = new Map(getStrategicProductionDemandByGood(getStrategicProcurementOrders(), marketId));
    for (const demand of MetallurgWork.getProductionDemandByGood(marketId).values()) {
      const existing = combined.get(demand.goodId);
      if (existing) {
        existing.outstandingUnits += demand.outstandingUnits;
        existing.priorityCycles = Math.max(existing.priorityCycles, demand.priorityCycles);
      } else {
        combined.set(demand.goodId, { ...demand });
      }
    }
    // Fittings the cartwrights went without are made to their order
    // (port-freight-queue-and-warehouses.md §10.12).
    // So are the materials the merchants' yards lack (merchant-yard-material-supply.md §4).
    for (const source of [
      TransportAssetOrders.getMaterialDemandByGood(marketId),
      MerchantYardMaterials.getShortfallByGood(marketId)
    ]) {
      for (const [goodId, units] of source) {
        const existing = combined.get(goodId);
        if (existing) existing.outstandingUnits += units;
        else combined.set(goodId, { goodId, outstandingUnits: units, priorityCycles: 1 });
      }
    }
    // The orders for Tar go to the market's kilns where it has them (forest-tar-kilns.md §3.4).
    if (hasForestTarKilns(Markets.get(marketId)))
      for (const goodId of combined.keys()) if (Goods.get(goodId)?.name === "Tar") combined.delete(goodId);
    return combined;
  }

  /**
   * Returns how many of the Burg's population points were engaged manufacturing recipe-based
   * Goods this cycle (docs/plan/urban-employment-demand.md §3.7), both as a Burg-wide total (the
   * pre-existing `basicEmploymentDemand` signal) and broken down by craft-guild domain
   * (docs/plan/knowledge-guild-system.md §9 Phase 2).
   *
   * Two phases (2026-08-07, docs/plan/fauna-biome-realism.md §3 Phase M): perishable-preserving
   * goods and their direct craft ingredients (`index.priorityGoods` — Wine, Preserved food, Cheese,
   * Stockfish, Raisins, plus e.g. Barrels for Wine as of 2026-08-08, docs/temp/0807-alcoholic.md) get
   * first claim on this cycle's craft labour, ahead of the normal profit-ranked loop over every
   * productive Good. Root cause this fixes: `getDemandFocus()`/`getDemandEffect()` only ever boost
   * a Good that covers the single most-underserved demand category, and rural Grain alone routinely
   * saturates the "food" target — so food-only Goods (Cheese included) never receive a demand boost
   * and lose every ranked comparison to whichever non-food category currently has real shortage,
   * even when Milk/Grapes/Fish sit unprocessed in the market and would spoil. The ingredient half of
   * the set fixes the same problem one step down the chain: without it, a preservation good could win
   * this priority queue every cycle and still never produce anything, because a shared craft
   * ingredient like Barrels (also consumed by Beer/Liquor) never accumulates stock — it still has to
   * out-rank higher-margin luxury goods in Phase 2 on every cycle to get made at all. Both phases still
   * reuse `makeProductionDecision()`'s existing `projectedGain <= 0` guard (see there), so this
   * never forces a manufacturing loss — it only removes these goods from having to *out-rank*
   * unrelated categories to get a turn at all.
   */
  private runWorkerLoop(index: ProductionIndex, state: BurgProductionState): CraftWorkerUsage {
    state.productionDiagnostics = { rows: [], steps: 0, maxSteps: Math.max(0, Math.ceil(state.population)) };
    const applyCalibration = getEconomyCalibrationState().applyCalibration;
    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    const burgId = state.burg.i;
    const reservedTransportWork = burgId
      ? TransportAssetOrders.consumePlannedWork(burgId, state.workforce)
      : { total: 0, byDomain: new Map<CraftKnowledgeDomain, number>() };
    let workersUsed = reservedTransportWork.total;
    // The village shoemakers' labour: farm people, not the town's workforce.
    let villageWorkersUsed = 0;
    const byDomain = new Map<CraftDomainEmploymentRecord["domain"], number>();
    // Key Decision 10 (docs/plan/craft-demand-calibration.md): transport-asset construction labor
    // still draws down the Burg's population-point production budget (reservedTransportWork.total,
    // above), but is no longer counted as guild-craft practitioner labor once applyCalibration is
    // on — carts/wagons/barges are excluded from CraftDomainEmploymentRecord entirely.
    if (!applyCalibration) {
      for (const [domain, workers] of reservedTransportWork.byDomain) byDomain.set(domain, workers);
    }

    // Goods that produced zero output this cycle (ingredient/treasury shortfall) are dropped from
    // candidate lists for the rest of this call so a single stuck good cannot be re-selected every
    // step (docs/plan/craft-demand-calibration.md §3.5). Only populated when applyCalibration is on.
    const skippedGoodIds = new Set<number>();

    // Cap iterations to ceil(population) so floating-point leftovers cannot spin. Steps stay counted
    // on all the Burg's people, not its workforce: a step is an attempt, and a small town whose
    // workforce is under one point still tries its preserving, ordered and ranked work.
    const maxSteps = Math.max(0, Math.ceil(state.population));
    let step = 0;
    // Under calibration an attempt that spent no labor skips its goal and gives its step back, so a
    // small town's few steps are left for the work it can do (port-freight-queue-and-warehouses.md
    // §10.23). At most once a good, so the give-back cannot spin either.
    let failedStepsLeft = index.productiveGoods.length;
    const giveBackFailedStep = (decision: ProductionDecision): void => {
      this.skipFailedGoal(state, decision, skippedGoodIds);
      if (failedStepsLeft <= 0) return;
      failedStepsLeft--;
      step--;
    };

    // Phase 1: preservation goods and their direct craft ingredients only. This protects the rare
    // case of fresh cargo already in a Burg's market, but is intentionally capped: food safety is a
    // bounded reserve target, not permission to move the entire urban workforce away from valuable
    // construction, military, or luxury work. Cell-local fresh harvests use cellFoodRescue instead.
    rankingPhase = "priority";
    rankingPhaseStartStep = step;
    if (index.priorityGoods.length) {
      state.activeGoalGoodId = null;
      const priorityWorkCap = state.workforce * CELL_FOOD_PRESERVATION_LABOR_SHARE;
      let priorityWorkUsed = 0;
      for (; step < maxSteps && priorityWorkUsed < priorityWorkCap - 1e-9; step++) {
        const workersLeft = Math.min(state.workforce - workersUsed, priorityWorkCap - priorityWorkUsed);
        const workerFraction = Math.min(1, workersLeft);
        if (workerFraction <= 1e-9) break;

        const priorityCandidates = skippedGoodIds.size
          ? index.priorityGoods.filter(good => !skippedGoodIds.has(good.i))
          : index.priorityGoods;
        if (!priorityCandidates.length) break;

        const decision = this.makeProductionDecision(
          index,
          state,
          state.demandTargets,
          state.demandCoverage,
          state.activeGoalGoodId,
          workersLeft,
          workerFraction,
          priorityCandidates
        );
        if (!decision) break; // No more affordable/available preserving work this cycle.
        state.activeGoalGoodId = decision.goalGoodId;

        const laborBudget =
          applyCalibration && state.remainingCalibratedLots.has(decision.action.good.i)
            ? this.getCalibratedLaborBudget(state, decision.action.good, workersLeft, populationRate)
            : workerFraction;
        const { yieldLots, laborUsed } = this.executeManufacture(state, index, decision, laborBudget);
        const spent = applyCalibration ? laborUsed : workerFraction;
        this.settleCalibratedProduction(
          state,
          decision.action.good.i,
          yieldLots,
          laborUsed,
          applyCalibration,
          skippedGoodIds
        );
        workersUsed += spent;
        priorityWorkUsed += spent;
        if (applyCalibration && laborUsed <= 1e-9) giveBackFailedStep(decision);

        const domain = getCraftDomainForGood(decision.action.good.name);
        if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + spent);
      }
    }

    // Phase 1a, the local stage (docs/plan/urban-craft-staffing.md §6.2): before the orders and the
    // profit ranking, each guild good with a calibrated floor gets workshop labor up to the town's
    // own monthly need, each craft up to LOCAL_STAGE_CRAFT_CAP times its urban-table headcount.
    // Ranked by profit alone, a town's shoemakers and coopers lost every step to whatever paid best
    // (§2.2). A good whose materials or margin fail is left, its reason in the planning diagnostics.
    rankingPhase = "local";
    rankingPhaseStartStep = step;
    if (applyCalibration) {
      let expectedArgs: ReturnType<typeof this.getExpectedWorkerArgs> | null = null;
      const craftLaborLeft = new Map<OccupationalPool, number>();
      const craftLeft = (row: OccupationalCalibrationRow): number => {
        let left = craftLaborLeft.get(row.pool);
        if (left == null) {
          expectedArgs ??= this.getExpectedWorkerArgs(state, populationRate);
          left = expectedWorkerPoints({ ...expectedArgs, row }) * LOCAL_STAGE_CRAFT_CAP;
          craftLaborLeft.set(row.pool, left);
        }
        return left;
      };
      const spend = (row: OccupationalCalibrationRow, domain: CraftKnowledgeDomain | null, labor: number) => {
        craftLaborLeft.set(row.pool, craftLeft(row) - labor);
        workersUsed += labor;
        if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + labor);
      };

      // The towns' Charcoal comes first, so the smiths after it find their fuel in the market
      // (docs/plan/arms-stockpile.md §9.5 option S2). Charcoal has no guild row: burning it was the colliers'
      // work in the woods, outside the town crafts, so its labor is bounded by its own floor, not a craft's.
      const localGoods: { good: Good; row: OccupationalCalibrationRow | null }[] = [];
      const charcoal = index.productiveGoods.find(good => good.name === "Charcoal");
      if (charcoal) localGoods.push({ good: charcoal, row: null });
      for (const good of index.productiveGoods) {
        const row = getOccupationalRowForGood(good.name);
        if (row) localGoods.push({ good, row });
      }
      // The brickmakers' labor is bounded by their floor too, what the builders lay (townBrickFloor.ts). They come
      // last: the potters need the same Clay for the households' ware.
      const brick = index.productiveGoods.find(good => good.name === "Brick");
      if (brick) localGoods.push({ good: brick, row: null });

      // One good's local attempts, up to `lotsLeft()` of the good itself. The stage spends none of
      // the Burg's steps: a step is a population point of work, and a town of 3,000 people with
      // three of them had no step left for its shoemakers after its first goods (2101: 391 of 400
      // towns hit the step limit). Its own bound is a few attempts a good, for an ingredient or two
      // before the good itself. With a `crew`, the good itself is made with the crew's labour, not
      // the town's (the village shoemakers); its ingredients are still the town's work. False when
      // an attempt found no materials or margin, or spent no labour.
      const runLocalAttempts = (
        good: Good,
        row: OccupationalCalibrationRow | null,
        lotsLeft: () => number,
        crew?: { left: number }
      ): boolean => {
        const laborPerLot = laborPointsForLots(good.name, 1, populationRate);
        for (let attempt = 0; attempt < LOCAL_STAGE_ATTEMPTS_PER_GOOD; attempt++) {
          if (lotsLeft() <= 0.001) break;
          const townLeft = Math.min(state.workforce - workersUsed, row ? craftLeft(row) : lotsLeft() * laborPerLot);
          const workersLeft = crew ? crew.left : townLeft;
          const workerFraction = Math.min(1, workersLeft);
          if (workerFraction <= 1e-9) break;

          const decision = this.makeProductionDecision(
            index,
            state,
            state.demandTargets,
            state.demandCoverage,
            state.activeGoalGoodId,
            workersLeft,
            workerFraction,
            [good]
          );
          if (!decision) return false; // No materials or no margin this cycle.
          state.activeGoalGoodId = decision.goalGoodId;

          const actionGood = decision.action.good;
          const byCrew = crew != null && actionGood.i === good.i;
          let laborBudget = byCrew
            ? crew.left
            : state.remainingCalibratedLots.has(actionGood.i)
              ? this.getCalibratedLaborBudget(state, actionGood, townLeft, populationRate)
              : Math.min(1, townLeft);
          // The town's own need only; its orders are made in phase 1b and phase 2.
          if (actionGood.i === good.i) laborBudget = Math.min(laborBudget, lotsLeft() * laborPerLot);
          const { yieldLots, laborUsed } = this.executeManufacture(state, index, decision, laborBudget);
          // A failure here is the town's purse or margin, not the State's: phase 1b's state-funded
          // orders and phase 2 still try the good, so it is not skipped for the rest of the cycle.
          const localSkips = new Set<number>();
          this.settleCalibratedProduction(state, actionGood.i, yieldLots, laborUsed, true, localSkips);
          if (byCrew) {
            crew.left -= laborUsed;
            villageWorkersUsed += laborUsed;
          } else if (row) spend(row, getCraftDomainForGood(actionGood.name), laborUsed);
          else workersUsed += laborUsed;
          // A good whose whole target, orders included, is made is done for the cycle.
          if ((state.remainingCalibratedLots.get(actionGood.i) ?? 1) <= 0.001) skippedGoodIds.add(actionGood.i);
          if (laborUsed <= 1e-9) return false;
          if (localSkips.has(good.i)) break;
        }
        return true;
      };

      const failedGoodIds = new Set<number>();
      for (const { good, row } of localGoods) {
        state.activeGoalGoodId = null;
        // The farm families' share of the market's shoes is the village shoemakers' work; the town's
        // shoemakers make the townsfolk's (docs/plan/labor-per-good.md §8 item 3).
        const villageLots = this.getVillageShoemakerLots(state, good);
        if (!runLocalAttempts(good, row, () => this.getLocalCalibratedLots(state, good.i) - villageLots))
          failedGoodIds.add(good.i);
        if (villageLots > 0.001) {
          const start = this.getLocalCalibratedLots(state, good.i);
          const crew = { left: this.getVillageShoemakerPoints(state, populationRate) };
          state.activeGoalGoodId = null;
          runLocalAttempts(
            good,
            row,
            () =>
              Math.min(
                villageLots - (start - this.getLocalCalibratedLots(state, good.i)),
                this.getLocalCalibratedLots(state, good.i)
              ),
            crew
          );
        }
      }

      // Repair (§3 decision 4): the smiths mend a share of the Tools the town could not forge. It
      // makes no Good; the townsfolk pay the smiths, who are townsfolk too, so no purse changes.
      const tools = index.productiveGoods.find(good => good.name === "Tools");
      const smithing = tools && getOccupationalRowForGood(tools.name);
      if (tools && smithing && failedGoodIds.has(tools.i)) {
        const repairLabor = Math.min(
          this.getLocalCalibratedLots(state, tools.i) *
            laborPointsForLots(tools.name, 1, populationRate) *
            SMITH_REPAIR_SHARE,
          craftLeft(smithing),
          state.workforce - workersUsed
        );
        if (repairLabor > 1e-9) spend(smithing, "metallurgy", repairLabor);
      }
    }

    // Phase 1b: goods with outstanding Metallurg/strategic-procurement demand (state armories'
    // Arms/Muskets/Harnesses/Artillery/Arrows/Bullets orders, Shipbuilding's material orders) get
    // their own guaranteed labor share too, split proportionally to each good's own outstanding
    // backlog. The allocation caps each backlog's weight before splitting this reserve, so an
    // oversized Tools queue cannot absorb the firearm goods' share. Each good is planned via a
    // single-candidate makeProductionDecision call — never
    // ranked against its siblings — which is the actual fix: Phase 2's single-winner-per-step
    // ranking always favors whichever tracked good has the best intrinsic profit margin (e.g.
    // Muskets, ~370% margin over its Iron/Charcoal/Wood cost) and starves every other one
    // completely (e.g. Bullets, ~100% margin) even when both are individually profitable and
    // materials are abundant. Confirmed via a direct production run: Bullets' normalizedGain
    // stayed positive but ~18x below Muskets', so Bullets never won a single Phase-2 iteration
    // across 3 simulated months. getStrategicDemandMultiplier()'s own boost caps at 4.5x, which
    // cannot close an 18x margin gap either — the fix has to stop pitting these goods against each
    // other for the same production slot, not just nudge the ranking further.
    rankingPhase = "strategic";
    rankingPhaseStartStep = step;
    if (state.strategicDemandByGood.size) {
      const strategicGoods = index.productiveGoods.filter(good => state.strategicDemandByGood.has(good.i));
      const totalStrategicWeight = strategicGoods.reduce((total, good) => {
        const demand = state.strategicDemandByGood.get(good.i);
        return total + (demand ? getStrategicLaborAllocationWeight(demand) : 0);
      }, 0);
      if (strategicGoods.length && totalStrategicWeight > 0) {
        const strategicWorkCap = state.workforce * STRATEGIC_PRIORITY_LABOR_SHARE;
        let strategicWorkUsed = 0;

        for (const good of strategicGoods) {
          if (step >= maxSteps || strategicWorkUsed >= strategicWorkCap - 1e-9) break;
          if (skippedGoodIds.has(good.i)) continue;
          const demand = state.strategicDemandByGood.get(good.i);
          if (!demand) continue;
          const strategicWeight = getStrategicLaborAllocationWeight(demand);
          const share = Math.min(
            strategicWorkCap * (strategicWeight / totalStrategicWeight),
            strategicWorkCap - strategicWorkUsed
          );
          let shareUsed = 0;
          // The reserve makes the backlog, not the good's whole calibrated month: a supply market
          // whose orders were all but met made its full Arms floor here every month and heaped it up
          // (port-freight-queue-and-warehouses.md §10.31). Phase 2 may still make more for profit.
          let madeLots = 0;
          state.activeGoalGoodId = null;

          for (; step < maxSteps && shareUsed < share - 1e-9 && madeLots < demand.outstandingUnits - 1e-9; step++) {
            const workersLeft = Math.min(state.workforce - workersUsed, share - shareUsed);
            const workerFraction = Math.min(1, workersLeft);
            if (workerFraction <= 1e-9) break;

            const decision = this.makeProductionDecision(
              index,
              state,
              state.demandTargets,
              state.demandCoverage,
              state.activeGoalGoodId,
              workersLeft,
              workerFraction,
              [good]
            );
            if (!decision) break; // Not profitable (or infeasible) this cycle — move to the next good.
            state.activeGoalGoodId = decision.goalGoodId;

            const laborBudget =
              applyCalibration && state.remainingCalibratedLots.has(decision.action.good.i)
                ? this.getCalibratedLaborBudget(state, decision.action.good, workersLeft, populationRate)
                : workerFraction;
            const { yieldLots, laborUsed } = this.executeManufacture(state, index, decision, laborBudget);
            const spent = applyCalibration ? laborUsed : workerFraction;
            this.settleCalibratedProduction(
              state,
              decision.action.good.i,
              yieldLots,
              laborUsed,
              applyCalibration,
              skippedGoodIds
            );
            workersUsed += spent;
            strategicWorkUsed += spent;
            shareUsed += spent;
            if (decision.action.good.i === good.i) madeLots += yieldLots;

            const domain = getCraftDomainForGood(decision.action.good.name);
            if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + spent);
            if ((applyCalibration && laborUsed <= 1e-9) || skippedGoodIds.has(good.i)) {
              // This good is stuck or done; move to the next. A break skips the loop's step++, so
              // only a batch that did work is counted.
              if (laborUsed > 1e-9) step++;
              break;
            }
          }
          if (madeLots >= demand.outstandingUnits - 1e-9) state.strategicDemandByGood.delete(good.i);
        }
      }
    }

    // Phase 2: the normal profit-ranked loop over every productive Good, for whatever labour
    // phases 1/1b didn't use. Fresh sticky/active-goal state so the earlier phases' picks don't
    // bias phase 2's full-candidate ranking.
    rankingPhase = "profit";
    rankingPhaseStartStep = step;
    state.activeGoalGoodId = null;
    // Full good-ranking is O(productiveGoods); re-rank every few worker-units instead of
    // every unit. Output stays close when a burg's best craft is stable across a stretch.
    const reevalEvery = 4;
    let stickyDecision: ProductionDecision | null = null;
    for (; step < maxSteps; step++) {
      const workersLeft = state.workforce - workersUsed;
      const workerFraction = Math.min(1, workersLeft);
      if (workerFraction <= 1e-9) break;

      if (!stickyDecision || step % reevalEvery === 0) {
        const priceLevel = state.market ? getMarketPriceLevel(state.market) : 1;
        const phase2Candidates = index.productiveGoods.filter(good => {
          if (skippedGoodIds.has(good.i)) return false;
          // Suppress overproduction of uncalibrated manufactured goods sitting in surplus at depressed
          // prices (priceRatio <= 0.5 and stock >= 2), where the 0.25 markup floor would otherwise
          // keep Phase 2 manufacturing them forever.
          if (state.market?.goods && !state.remainingCalibratedLots.has(good.i)) {
            const marketGood = state.market.goods[good.i];
            const stock = marketGood?.stock ?? 0;
            const base = good.value * priceLevel;
            const priceRatio = base > 0 && marketGood?.price ? marketGood.price / base : 1;
            if (priceRatio <= 0.5 && stock >= 2) return false;
          }
          return true;
        });
        stickyDecision = this.makeProductionDecision(
          index,
          state,
          state.demandTargets,
          state.demandCoverage,
          state.activeGoalGoodId,
          workersLeft,
          workerFraction,
          phase2Candidates
        );
        if (!stickyDecision) break;
        state.activeGoalGoodId = stickyDecision.goalGoodId;
      }

      const chosenGood = stickyDecision.action.good;
      const laborBudget =
        applyCalibration && state.remainingCalibratedLots.has(chosenGood.i)
          ? this.getCalibratedLaborBudget(state, chosenGood, workersLeft, populationRate)
          : workerFraction;
      const { yieldLots, laborUsed } = this.executeManufacture(state, index, stickyDecision, laborBudget);
      const spent = applyCalibration ? laborUsed : workerFraction;
      this.settleCalibratedProduction(state, chosenGood.i, yieldLots, laborUsed, applyCalibration, skippedGoodIds);
      workersUsed += spent;
      if (applyCalibration && laborUsed <= 1e-9) giveBackFailedStep(stickyDecision);
      // A stuck good (zero output this attempt) must not keep winning the sticky slot — force a
      // fresh ranking next step so a different good gets a turn (docs/plan/craft-demand-calibration.md §3.5).
      if (skippedGoodIds.has(chosenGood.i)) stickyDecision = null;

      const domain = getCraftDomainForGood(chosenGood.name);
      if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + spent);
    }

    state.productionDiagnostics.steps = step;
    recordProductionDiagnostic(
      state.productionDiagnostics,
      "loop",
      null,
      step >= maxSteps ? ["stepLimit"] : workersUsed >= state.workforce - 1e-9 ? ["otherWork"] : []
    );
    return { total: workersUsed, byDomain, village: villageWorkersUsed };
  }

  /**
   * Labor budget (population points) offered to executeManufacture() for a good with a calibrated
   * monthly lot target (docs/plan/craft-demand-calibration.md §3.5). Bounded by whatever labor the
   * calling phase still has left, this good's remaining calibrated lots for the cycle (converted to
   * labor via its authored laborPointsPerLot), and — for guild-mapped goods — a domain-wide labor
   * cap so one good cannot absorb its whole domain's expected labor in a single batch. The cap is
   * the labor of the authored floor alone, so an order on top of the floor (cartwrights', the
   * State's) adds its own labor to it: capped at the floor, an order was cut into floor-sized
   * batches that spent the Burg's ceil(population) steps, leaving a small town's later goods and
   * phase 2 without a step (port-freight-queue-and-warehouses.md §10.23).
   */
  private getCalibratedLaborBudget(
    state: BurgProductionState,
    good: Good,
    workersLeft: number,
    populationRate: number
  ): number {
    const remainingLots = state.remainingCalibratedLots.get(good.i) ?? 0;
    const laborPerLot = Math.max(1e-9, laborPointsForLots(good.name, 1, populationRate));
    let cap = workersLeft;

    const domain = getCraftDomainForGood(good.name);
    if (domain) {
      const expected = expectedDomainWorkerPoints({ ...this.getExpectedWorkerArgs(state, populationRate), domain });
      const orderedLabor = (state.orderedCalibratedLots.get(good.i) ?? 0) * laborPerLot;
      cap = Math.min(cap, expected * domainShare(good.name, Boolean(state.burg.port)) + orderedLabor);
    }

    return Math.max(0, Math.min(cap, remainingLots * laborPerLot));
  }

  /** The Burg's inputs to the urban occupational table (occupationalCalibration.ts). */
  private getExpectedWorkerArgs(
    state: BurgProductionState,
    populationRate: number
  ): ExpectedWorkerArgs & { populationRate: number } {
    const stateId = state.burg.state || 0;
    const people = laborPeople(state.population, populationRate);
    const market = state.burg.market ? Markets.get(state.burg.market) : undefined;
    return {
      laborPeople: people,
      ruralChandlerPeople: getRuralChandlerPeople(people, market),
      populationRate,
      port: Boolean(state.burg.port),
      capital: Boolean(state.burg.capital),
      hasQuarry: false,
      period: this.worldContext.options.historicalPeriod,
      technologyAdopted: id => isTechnologyStageAtLeast(getTechnologyStage(id, stateId), "adopted"),
      employmentScale: getCraftEmploymentScale()
    };
  }

  /**
   * The farm families' share of a town's Boots lots this cycle, which the village shoemakers make
   * (docs/plan/labor-per-good.md §8 item 3). Zero for other goods and when only the towns buy.
   */
  private getVillageShoemakerLots(state: BurgProductionState, good: Good): number {
    if (good.name !== "Boots" || !isCountrysideGood(good.name)) return 0;
    const ruralShare = 1 - 1 / getMarketBuyerFactor(state.market);
    return Math.max(0, this.getLocalCalibratedLots(state, good.i) * ruralShare);
  }

  /** The village shoemakers counted in a town (`ruralShoemakersPerThousand`), in labour points. */
  private getVillageShoemakerPoints(state: BurgProductionState, populationRate: number): number {
    const people = getRuralShoemakerPeople(laborPeople(state.population, populationRate), state.market);
    return peopleToPoints(people, populationRate);
  }

  /** A good's calibrated lots left this cycle for the town's own use, net of the orders on top of it. */
  private getLocalCalibratedLots(state: BurgProductionState, goodId: number): number {
    const remaining = state.remainingCalibratedLots.get(goodId) ?? 0;
    return Math.max(0, remaining - (state.orderedCalibratedLots.get(goodId) ?? 0));
  }

  /**
   * After an attempt that spent no labor, skips its goal as well as the good it tried to make (an
   * ingredient, when preparing): planning the goal again picks the same failing step. The goal is
   * no longer the active one either, which makeProductionDecision() plans even outside its
   * candidates.
   */
  private skipFailedGoal(state: BurgProductionState, decision: ProductionDecision, skippedGoodIds: Set<number>): void {
    skippedGoodIds.add(decision.action.good.i);
    if (decision.goalGoodId !== null) skippedGoodIds.add(decision.goalGoodId);
    state.activeGoalGoodId = null;
  }

  /**
   * Decrements this cycle's remaining calibrated-lot target by what was actually produced, and
   * marks a good "skipped" for the rest of this runWorkerLoop() call when it produced nothing this
   * attempt (ingredient/treasury shortfall) — see the required test in
   * docs/plan/craft-demand-calibration.md §3.5: a good that plans positive lots but fails its
   * ingredient buy must not be re-selected every remaining step of the same cycle.
   */
  private settleCalibratedProduction(
    state: BurgProductionState,
    goodId: number,
    yieldLots: number,
    laborUsed: number,
    applyCalibration: boolean,
    skippedGoodIds: Set<number>
  ): void {
    if (!applyCalibration) return;
    const remaining = state.remainingCalibratedLots.get(goodId);
    const left = remaining == null ? null : Math.max(0, remaining - yieldLots);
    if (left != null) state.remainingCalibratedLots.set(goodId, left);
    // Both basic wardrobe products draw down the same household replacement ceiling.
    const good = Goods.get(goodId);
    if (good && HOUSEHOLD_GARMENT_NAMES.has(good.name) && yieldLots > 0) {
      for (const peer of getGoods()) {
        if (peer.i === goodId || !HOUSEHOLD_GARMENT_NAMES.has(peer.name)) continue;
        const peerRemaining = state.remainingCalibratedLots.get(peer.i);
        if (peerRemaining == null) continue;
        const peerLeft = Math.max(0, peerRemaining - yieldLots);
        state.remainingCalibratedLots.set(peer.i, peerLeft);
        if (peerLeft <= 0.001) skippedGoodIds.add(peer.i);
      }
    }
    // A good whose target is met is done too: another attempt only spends a step to make nothing
    // (executeManufacture() drops batches of 0.001 lot or less), which a small town cannot spare
    // (port-freight-queue-and-warehouses.md §10.23).
    if (laborUsed <= 1e-9 || (left != null && left <= 0.001)) skippedGoodIds.add(goodId);
  }

  /**
   * `laborBudget` is a population-point labor allocation, not a lot count. Prior to
   * docs/plan/craft-demand-calibration.md PR 3, this method assumed labor and yield were the same
   * quantity (`actualYield = Math.min(workerFraction, maxYield)`), which forced a low-labor-
   * intensity good like Barrels to produce hundreds of lots in a single step whenever a full 1.0
   * labor slice was offered. When `applyCalibration` is on, `laborBudget` is first converted to a
   * desired lot count via the good's authored `laborPointsPerLot` (craftDemandCalibration.ts) —
   * unmapped goods keep `laborPerLot = 1`, so `desiredLots` is numerically identical to the legacy
   * `workerFraction` for them. `laborUsed` reflects only the labor actually consumed by the final,
   * fully-capped `actualYield` — zero on every early-return path (nothing was actually
   * manufactured), never the full offered `laborBudget`.
   */
  private executeManufacture(
    state: BurgProductionState,
    index: ProductionIndex,
    decision: ProductionDecision,
    laborBudget: number
  ): { yieldLots: number; laborUsed: number } {
    const { good, ingredients, byproducts, maxYield, ingredientCostPerUnit, smithingProgram } = decision.action;
    const cultureModifier = getModifiers(good, state.burg.cell);
    // The Burg's craft guild for this Good's domain (GuildKnowledge.settleAnnual()) applies as an
    // efficiency multiplier alongside culture — docs/plan/knowledge-guild-system.md §6, §9 Phase 2.
    const domain = getCraftDomainForGood(good.name);
    const guildBonus = domain && state.burg.i ? getGuildBonus(state.burg.i, domain) : 1;
    // Mechanized spinning/weaving (docs/plan/technology-development-roadmap.md §8) stacks on top of
    // the guild-technique bonus for the whole textiles domain (Cloth/Garments/Sails), not just Cloth
    // itself — mechanization improved the whole weaving trade, and Garments/Sails are woven from it.
    const technologyBonus =
      domain === "textiles" && state.burg.state ? getMechanizedTextilesOutputMultiplier(state.burg.state) : 1;
    const discontentMultiplier = getDiscontentLaborMultiplier(state.burg.discontent);
    // A short town tool stock makes every craft lot take more labour (iron-distribution.md §5 J-1.10 option F-town).
    const townToolMultiplier = getTownToolOutputMultiplier(getFeltTownToolStock(state.market.i, state.burg.state ?? 0));
    const outputMultiplier =
      townToolMultiplier *
      cultureModifier *
      guildBonus *
      technologyBonus *
      decision.laborProductivity *
      discontentMultiplier *
      (smithingProgram?.outputMultiplier ?? 1);
    const physicalRecipe = hasPhysicalWoodRecipe(good.name) || hasPhysicalTextileRecipe(good.name);
    // Observation only: the lots each cap left (setManufactureCapObserver).
    const caps = {
      labour: Number.NaN,
      target: maxYield,
      funds: Number.POSITIVE_INFINITY,
      materials: Number.NaN,
      laborPerLot: Number.NaN
    };
    const observeCaps = (made: number, reason: ProductionConstraint | null) =>
      manufactureCapObserver?.({
        burgId: state.burg.i ?? 0,
        marketId: state.market.i,
        goodId: good.i,
        ...caps,
        made,
        reason
      });
    const failed = (reason: ProductionConstraint) => {
      recordProductionDiagnostic(state.productionDiagnostics, "execution", good.i, [reason]);
      observeCaps(0, reason);
      return { yieldLots: 0, laborUsed: 0 };
    };
    if (!(outputMultiplier > 0)) return failed("productivity");
    if (laborBudget <= 0) return failed("domainCap");
    const applyCalibration = getEconomyCalibrationState().applyCalibration;
    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    const baseLaborPerLot = applyCalibration ? Math.max(1e-9, laborPointsForLots(good.name, 1, populationRate)) : 1;
    const laborPerLot = baseLaborPerLot / (physicalRecipe ? outputMultiplier : 1);
    const desiredLots = laborBudget / laborPerLot;
    caps.labour = desiredLots;
    caps.laborPerLot = laborPerLot;
    let actualYield = Math.min(desiredLots, maxYield);
    // A State's military order is made on the town's own money and bought by the State from the market
    // when it draws the goods (docs/plan/market-stock-draw-payments.md §3.3).
    const availableFunds = state.burg.treasury ?? 0;
    const wageRate = getManufactureWageRate(state.strategicLaborMarket, good, getSubsistenceWage(state.market));
    const wageCostPerLot = laborPerLot * wageRate;

    if (HOUSEHOLD_GARMENT_NAMES.has(good.name)) {
      actualYield = Math.min(
        actualYield,
        getGarmentProductionHeadroom(state.market, getHouseholdGarmentInventory(state.inventory))
      );
    }
    if (good.name === "Wool Blankets") {
      actualYield = Math.min(actualYield, getBlanketProductionHeadroom(state.market, state.inventory[good.i] || 0));
    }
    const foodHeadroom = getFoodProcessingProductionHeadroom(state.market, good.name, state.inventory[good.i] || 0);
    actualYield = Math.min(actualYield, foodHeadroom);
    // A good with neither a calibrated floor nor a ceiling of its own makes at most a lot a point
    // of labor offered, as it did when such a lot cost a whole point. Its real work time is far less
    // (craftDemandCalibration.ts), and with nothing else to stop it Tar and Spinning Wheels ran to
    // thousands of lots a month (urban-craft-staffing.md §10.2, §10.3).
    if (applyCalibration && !getGoodDemandCalibration(good.name) && !Number.isFinite(foodHeadroom))
      actualYield = Math.min(actualYield, laborBudget);

    // Cap production by what the Burg (or State military fund) can actually afford. Without this,
    // ingredient purchases below had no budget check (Markets.buy() defaults to an unlimited budget)
    // and a Burg could keep manufacturing at a loss indefinitely, sinking burg.treasury unboundedly
    // negative — mirrors the budget cap fillDemandFromMarket already applies to demand-fulfillment
    // purchases. L2 Phase 1 adds wages to the same cap so labor-intensive goods stop where labor
    // is expensive and the purse is empty (docs/plan/economy-coupling-audit.md L2).
    const costPerLot = ingredientCostPerUnit + wageCostPerLot;
    if (costPerLot > 0) {
      const affordableYield = Math.max(0, availableFunds) / costPerLot;
      caps.funds = affordableYield;
      actualYield = Math.min(actualYield, affordableYield);
    }
    // A cask goes out full and must come back before it is filled again: the market's empties and
    // the casks it can buy cap the filling (returnableContainers.ts).
    const containerUse = getDrinkContainerUse(good, ingredients);
    const filledPerLot = physicalRecipe ? 1 : outputMultiplier;
    if (containerUse && actualYield > 0.001) {
      const containerGood = Goods.get(containerUse.goodId);
      const purchasable =
        (state.inventory[containerUse.goodId] || 0) +
        (containerGood ? getPurchasableUnits(state.market, containerGood) : 0);
      actualYield = Math.min(
        actualYield,
        getContainerYieldCap(
          ensureContainerCirculation(state.market).empties[containerUse.container] ?? 0,
          purchasable,
          containerUse.setPerLot,
          containerUse.replacementPerLot,
          filledPerLot
        )
      );
      if (actualYield <= 0.001) return failed("materials");
    }
    let execIngredients = containerUse
      ? withNewContainers(ingredients, containerUse, state.market, actualYield, filledPerLot)
      : ingredients;
    // The decision may be several steps old (a sticky goal), and the shelves have moved since: an
    // earlier step took the Barrels it counted. Every purchase below takes stock at once, so a
    // later ingredient that could not be bought left the earlier ones taken and unpaid for — the
    // brewers' grain vanished with the casks they could not get (urban-craft-staffing.md §10.12).
    // Size the batch to the inputs and purse there are now, before the first purchase.
    if (!physicalRecipe && actualYield > 0.001) {
      for (const ingredient of execIngredients) {
        if (!(ingredient.amount > 0)) continue;
        const ingredientGood = Goods.get(ingredient.goodId);
        const purchasable = ingredientGood ? getPurchasableUnits(state.market, ingredientGood) : 0;
        actualYield = Math.min(
          actualYield,
          ((state.inventory[ingredient.goodId] || 0) + purchasable) / ingredient.amount
        );
      }
      const freshCost = (lots: number): number =>
        lots * wageCostPerLot +
        execIngredients.reduce((total, ingredient) => {
          const fromMarket = Math.max(0, lots * ingredient.amount - (state.inventory[ingredient.goodId] || 0));
          return total + fromMarket * Markets.quoteMarket(state.market, ingredient.goodId, state.burg.i).buyPrice;
        }, 0);
      caps.materials = actualYield;
      const cost = freshCost(actualYield);
      if (cost > Math.max(0, availableFunds) && cost > 0) actualYield *= Math.max(0, availableFunds) / cost;
      if (actualYield <= 0.001) return failed(cost > 0 && !(availableFunds > 0) ? "funds" : "materials");
    }
    if (actualYield <= 0.001)
      return failed(costPerLot > 0 && availableFunds / costPerLot <= 0.001 ? "funds" : "outputTarget");
    const laborUsed = actualYield * laborPerLot;
    observeCaps(actualYield, null);

    // Physical recipes improve work speed, never create material through an output bonus.
    const produced = physicalRecipe ? actualYield : rn(actualYield * outputMultiplier, 2);
    if (!produced) return failed("outputTarget");

    if (containerUse)
      execIngredients = withNewContainers(ingredients, containerUse, state.market, actualYield, filledPerLot);
    // Plan all ingredient sourcing first; bail out before mutating state if any market buy fails.
    type Plan = { ingredientId: number; amount: number; fromInventory: number; deal: Deal | null };
    const plans: Plan[] = [];
    // Validate all physical inputs with fresh customer quotes before the first purchase.
    if (physicalRecipe) {
      let requiredBudget = 0;
      for (const ingredient of execIngredients) {
        const amount = Math.max(0, actualYield * ingredient.amount - (state.inventory[ingredient.goodId] || 0));
        const quote = Markets.quoteMarket(state.market, ingredient.goodId, state.burg.i);
        if (amount > quote.stock + 1e-9) return failed("materials");
        requiredBudget += amount * quote.buyPrice;
      }
      if (requiredBudget + laborUsed * wageRate > Math.max(0, availableFunds) + 1e-9) return failed("funds");
    }
    let remainingBudget = Math.max(0, availableFunds);
    for (const ingredient of execIngredients) {
      const ingredientId = ingredient.goodId;
      const amount = actualYield * ingredient.amount;
      const fromInventory = Math.min(state.inventory[ingredientId] || 0, amount);
      const fromMarket = Math.max(0, amount - fromInventory);

      let deal: Deal | null = null;
      if (fromMarket > (physicalRecipe ? 1e-12 : 0.01)) {
        deal = Markets.buy({
          burg: state.burg,
          good: Goods.get(ingredientId)!,
          units: fromMarket,
          exactUnits: physicalRecipe,
          budget: remainingBudget,
          flow: { category: "recipeInput", guildDomain: domain, relatedGoodId: good.i }
        });
        if (!deal || deal.units < fromMarket - (physicalRecipe ? 1e-9 : 0.01)) {
          // Null deal: no stock or no budget left at all. Partial deal: budget ran out mid-purchase
          // (the affordableYield cap above is an estimate and can drift from execution-time prices).
          // Either way, bail out before producing more than the ingredients actually paid for.
          const message = `Failed to acquire ${rn(fromMarket, 2)} units of ${Goods.get(ingredientId)?.name} from market for production of ${good.name}`;
          ERROR && console.error(message);
          return failed("procurementFailed");
        }
        remainingBudget = Math.max(0, remainingBudget - deal.units * deal.price);
      }
      plans.push({ ingredientId, amount, fromInventory, deal });
    }
    // Curriers stuff the leather of shoes, leather goods and harness with tallow; it is bought as
    // far as the market has it and the purse allows, and never stops the work (docs/plan/currying-tallow.md).
    const dressing = getCurryingTallow(good.name, execIngredients, actualYield);
    if (dressing && remainingBudget > 1e-9) {
      const deal = Markets.buy({
        burg: state.burg,
        good: dressing.tallow,
        units: dressing.units,
        budget: remainingBudget,
        flow: { category: "recipeInput", guildDomain: domain, relatedGoodId: good.i }
      });
      if (deal && deal.units > 0) {
        remainingBudget = Math.max(0, remainingBudget - deal.units * deal.price);
        plans.push({ ingredientId: dressing.tallow.i, amount: deal.units, fromInventory: 0, deal });
      }
    }
    // Historical auxiliary byproduct uses (fulling Soap for woolens, bellows Leather for forges/smelters):
    // bought as far as stock and remaining budget allow, and never stop the primary craft.
    for (const aux of getByproductAuxNeeds(good.name, actualYield)) {
      if (!(remainingBudget > 1e-9)) break;
      const deal = Markets.buy({
        burg: state.burg,
        good: aux.good,
        units: aux.units,
        budget: remainingBudget,
        flow: { category: "recipeInput", guildDomain: domain, relatedGoodId: good.i }
      });
      if (deal && deal.units > 0) {
        remainingBudget = Math.max(0, remainingBudget - deal.units * deal.price);
        plans.push({ ingredientId: aux.good.i, amount: deal.units, fromInventory: 0, deal });
      }
    }

    const recipe: ProductionRecipeEntry[] = [];
    let materialCost = 0;
    for (const { ingredientId, amount, fromInventory, deal } of plans) {
      if (deal) {
        state.records.push({ dealId: deal.i });
        const marketCost = deal.units * deal.price;
        materialCost += marketCost;
        state.ingredientCosts += marketCost;
        postBurgCash(state.burg, -marketCost, "craft.ingredients", physicalRecipe ? null : 2);
        recordCraftSpend(state.burg.i, marketCost);
      }
      recipe.push({ goodId: ingredientId, units: physicalRecipe ? amount : rn(amount, 2) });

      const ingredient = Goods.get(ingredientId);
      if (ingredient) recordFoodProcessingConsumption(state.market, ingredient.name, amount);

      state.inventory[ingredientId] = Math.max(0, (state.inventory[ingredientId] || 0) - fromInventory);
      recordBurgShelf("burgShelfUse", ingredientId, fromInventory, state.market.i, state.burg.i, good.i);
      this.addDemandCoverage(state.demandCoverage, ingredientId, -fromInventory, index.demandCoverageByGood);
    }

    const wageBill = rn(laborUsed * wageRate, 2);
    if (wageBill > 0) {
      postBurgCash(state.burg, -wageBill, "craft.wages");
      recordCraftSpend(state.burg.i, wageBill);
      creditHouseholdWealth(state.burg.i, wageBill, "craft.wages");
    }

    state.inventory[good.i] = (state.inventory[good.i] || 0) + produced;
    recordBurgShelf("burgShelfMade", good.i, produced, state.market.i, state.burg.i);

    const producedByproducts: ProductionRecipeEntry[] = [];
    for (const byproduct of byproducts) {
      // Byproducts follow consumed input (actualYield), not master/guild-enhanced sale output.
      const units = physicalRecipe ? actualYield * byproduct.amount : rn(actualYield * byproduct.amount, 2);
      if (units <= 0) continue;
      const byproductGood = Goods.get(byproduct.goodId);
      if (!byproductGood) continue;
      this.depositByproductInMarket(state, byproductGood, units, physicalRecipe);
      producedByproducts.push({ goodId: byproduct.goodId, units });
    }

    let reuseBill = 0;
    if (containerUse) {
      const circulation = ensureContainerCirculation(state.market);
      const filledLots = actualYield * filledPerLot;
      const draw = planContainerDraw(
        circulation,
        containerUse.drink,
        containerUse.container,
        filledLots,
        actualYield * containerUse.replacementPerLot
      );
      recordContainerFilling(circulation, containerUse.drink, containerUse.container, filledLots, draw);
      // Washing and mending the empties is the brewer's work, paid to the town's households.
      reuseBill = rn(draw.reused * (Goods.get(containerUse.goodId)?.value ?? 0) * getContainerReuseCost(), 2);
      if (reuseBill > 0) {
        postBurgCash(state.burg, -reuseBill, "craft.reuse");
        recordCraftSpend(state.burg.i, reuseBill);
        creditHouseholdWealth(state.burg.i, reuseBill, "craft.reuse");
      }
    }
    if (good.name === "Wine" || isBrewedDrink(good.name) || isReturnedCaskDrink(good.name)) {
      const barrelIngredient = ingredients.find(ingredient => Goods.get(ingredient.goodId)?.name === "Barrels");
      const replacementCasks = produced * (barrelIngredient?.amount ?? 0);
      if (good.name === "Wine") recordWineCaskFilling(state.market, produced, replacementCasks);
      else if (isReturnedCaskDrink(good.name))
        recordOrchardCaskFilling(state.market, good.name, produced, replacementCasks);
      else recordBeerCaskFilling(state.market, produced, replacementCasks);
    }

    this.addDemandCoverage(state.demandCoverage, good.i, produced, index.demandCoverageByGood);
    if (hasCraftMoneyObserver()) {
      observeCraftMoney({
        kind: "make",
        burgId: state.burg.i ?? 0,
        goodId: good.i,
        units: produced,
        materialCost,
        wages: wageBill,
        reuse: reuseBill
      });
    }

    const record: MfgRecord = { goodId: good.i, units: produced, recipe };
    if (producedByproducts.length) record.byproducts = producedByproducts;
    if (cultureModifier !== 1) record.cultureModifier = cultureModifier;
    if (smithingProgram) record.smithingProgram = smithingProgram;
    if (DEBUG.production) record.candidates = decision.candidates;
    state.records.push(record);

    if (state.burg.i && isSmithingWorkshopProductGood(good.name)) {
      SmithingWorkshopAccounting.recordProduction({
        burgId: state.burg.i,
        goodId: good.i,
        materials: recipe,
        materialCost,
        unitsProduced: produced,
        masterCharacterId: smithingProgram?.masterCharacterId ?? null
      });
    }

    recordProductionDiagnostic(state.productionDiagnostics, "execution", good.i, [], {
      outputLots: produced,
      laborPoints: laborUsed,
      wagesPaid: wageBill,
      materialCost
    });
    return { yieldLots: produced, laborUsed };
  }

  /** Places unavoidable manufacturing residue directly into the local market, without a sale. */
  private depositByproductInMarket(
    state: Pick<BurgProductionState, "burg" | "market">,
    good: Good,
    units: number,
    exactUnits = false
  ): void {
    const marketGood = state.market.goods[good.i] ?? { stock: 0, price: good.value };
    state.market.goods[good.i] = marketGood;
    setStock(
      marketGood,
      good.i,
      exactUnits ? marketGood.stock + units : rn(marketGood.stock + units, 2),
      "production.byproduct"
    );
    recordGoodFlow({
      direction: "source",
      category: "burgCraft",
      goodId: good.i,
      units,
      marketId: state.market.i,
      burgId: state.burg.i
    });
    recordFoodMarketIntake(state.market, good.name, units);

    const marketIntake = getOrCreateCumulativeGoodsSales();
    if (marketIntake) marketIntake[good.i] = rn((marketIntake[good.i] ?? 0) + units, 2);
    const marketProduction = getOrCreateMarketGoodProductionTotals();
    if (marketProduction) {
      const key = `${state.market.i}:${good.i}`;
      marketProduction[key] = rn((marketProduction[key] ?? 0) + units, 2);
    }
  }

  private sellInventoryToMarket(state: BurgProductionState, saleBudgetByBurg: ReadonlyMap<number, number>): number {
    let phaseRevenue = 0;
    const taxRate = this.getCraftSaleToll(state.burg);
    let remainingBudget = saleBudgetByBurg.get(state.burg.i!) ?? 0;
    // What the market's cash cannot buy it holds on consignment instead of the town losing it
    // (docs/plan/market-goods-settlement.md §2.2).
    const consign = getMarketSettings().craftSalePayment === "consignment";

    for (const goodIdStr in state.inventory) {
      const goodId = +goodIdStr;
      const units = state.inventory[goodId];
      if (units <= 0) continue;

      const good = Goods.get(goodId);
      if (!good || !isGoodEnabled(good)) {
        recordBurgShelf("burgShelfUnsold", goodId, units, state.market.i, state.burg.i);
        continue;
      }
      const exactUnits = hasPhysicalWoodRecipe(good.name) || hasPhysicalTextileRecipe(good.name);
      const deal = Markets.sell({
        burg: state.burg,
        good,
        units,
        taxRate,
        budget: remainingBudget,
        exactUnits
      });
      const consigned = consign
        ? Markets.consign({ burg: state.burg, good, units: units - (deal?.units ?? 0), exactUnits })
        : 0;
      if (consigned > 0) observeCraftMoney({ kind: "consigned", burgId: state.burg.i ?? 0, goodId, units: consigned });
      recordBurgShelf("burgShelfUnsold", goodId, units - (deal?.units ?? 0) - consigned, state.market.i, state.burg.i);
      if (!deal) continue;

      remainingBudget = rn(Math.max(0, remainingBudget - deal.units * deal.price), 2);

      const grossRevenue = deal.units * deal.price;
      const taxAmount = deal.tax ?? grossRevenue * taxRate;
      const revenue = grossRevenue - taxAmount;

      // Craft-domain manufactured goods split their after-tax MARGIN (not gross revenue) between
      // the domain guild's own treasury and the Burg's — private-industry vs. public-city wealth
      // (docs/plan/burg-treasury-equilibrium.md §3.1). Margin, not revenue, is what "value-added"
      // means: crediting gross revenue made a cheap-input/high-markup good (e.g. Paper off ~1-value
      // Hemp) the guild's best earner purely through sale volume, independent of how much profit it
      // actually turned. costBasis is this cycle's average local ingredient cost for the good,
      // captured alongside its price in initializeMarketPrices() (markets-generator.ts). Goods with
      // no guild domain (local-resource bonuses, unmapped goods) stay entirely burg.treasury, as before.
      const domain = state.burg.i ? getCraftDomainForGood(good.name) : null;
      let guildShare = 0;
      if (domain && revenue > 0) {
        const unitCost = state.market.goods[goodId]?.costBasis ?? 0;
        const margin = Math.max(0, revenue - unitCost * deal.units);
        guildShare = rn(margin * GUILD_PROFIT_SHARE, 2);
        GuildTreasury.creditGuildTreasury(state.burg.i!, domain, guildShare, "guild.profitShare");
        GuildTreasury.recordWorkshopMargin(state.burg.i!, domain, margin);
        phaseRevenue += revenue - guildShare;
      } else {
        phaseRevenue += revenue;
      }
      observeCraftMoney({
        kind: "sale",
        burgId: state.burg.i ?? 0,
        goodId,
        units: deal.units,
        revenue,
        guildShare
      });
      if (state.burg.i && isSmithingWorkshopProductGood(good.name)) {
        SmithingWorkshopAccounting.recordSale(state.burg.i, good.i, deal.units, revenue, guildShare);
      }
      state.records.push({ dealId: deal.i });
    }

    return phaseRevenue;
  }

  private buildRecipesByOutput(recipes: Recipe[]): Recipe[][] {
    const recipesByOutput: Recipe[][] = [];
    for (const recipe of recipes) {
      const outputId = recipe.good.i;
      const list = recipesByOutput[outputId];
      if (list) list.push(recipe);
      else recipesByOutput[outputId] = [recipe];
    }
    return recipesByOutput;
  }

  private buildMinWorkersByGood(goods: Good[], recipesByOutput: Recipe[][]): number[] {
    const minWorkersByGood: number[] = [];
    for (const good of goods) minWorkersByGood[good.i] = 1;

    for (let iteration = 0; iteration < goods.length; iteration++) {
      let changed = false;

      for (const good of goods) {
        const recipeList = recipesByOutput[good.i];
        if (!recipeList?.length) continue;

        let bestForGood = minWorkersByGood[good.i] ?? Infinity;
        for (const recipe of recipeList) {
          let workers = 1;
          for (const ingredient of recipe.ingredients) {
            const ingredientWorkers = minWorkersByGood[ingredient.goodId] ?? 1;
            workers += ingredientWorkers * ingredient.amount;
          }
          if (workers < bestForGood) bestForGood = workers;
        }

        if (bestForGood + 0.001 < (minWorkersByGood[good.i] ?? Infinity)) {
          minWorkersByGood[good.i] = bestForGood;
          changed = true;
        }
      }

      if (!changed) break;
    }

    return minWorkersByGood;
  }

  /**
   * What each good covers of the towns' demand categories, read by their purchases and their crafts
   * alike. Under calibration it is the calibrated coverage the market prices use
   * (consumerCoverageForCategory, docs/plan/town-demand-coverage.md): a good another ledger
   * accounts for (Sails by the shipwrights' orders, Arms by the military ledger, Boots by the
   * household floor) is not also bought or made for a category.
   */
  private buildDemandCoverageByGood(goods: Good[]): number[][] {
    const demandCoverageByGood: number[][] = [];
    const applyCalibration = getEconomyCalibrationState().applyCalibration;

    for (const good of goods) {
      const coverage: number[] = Array(DEMAND_PRIORITY.length).fill(0);
      // The towns' soap is drawn by their households' own need (townSoap.ts), not a category's.
      if (isTownSoapDemandGood(good)) {
        demandCoverageByGood[good.i] = coverage;
        continue;
      }
      for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
        coverage[category] = consumerCoverageForCategory(
          good,
          DEMAND_PRIORITY[category] as DemandCategory,
          applyCalibration
        );
      }
      demandCoverageByGood[good.i] = coverage;
    }

    return demandCoverageByGood;
  }

  /**
   * The share of each category's per-head target still left to the towns' category purchases: the
   * calibrated coverage over the catalogue's. The goods another ledger accounts for take their part
   * of the target with them, so it does not fall on the few goods left in the category (Tar alone in
   * military, docs/plan/town-demand-coverage.md §4). 1 with calibration off.
   */
  private buildDemandTargetScale(goods: Good[], demandCoverageByGood: number[][]): number[] {
    const calibrated = Array(DEMAND_PRIORITY.length).fill(0);
    const catalogue = Array(DEMAND_PRIORITY.length).fill(0);
    for (const good of goods) {
      if (isTownSoapDemandGood(good)) continue;
      for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
        catalogue[category] += good.demandCoverage?.[DEMAND_PRIORITY[category] as DemandCategory] || 0;
        calibrated[category] += demandCoverageByGood[good.i]?.[category] || 0;
      }
    }
    return catalogue.map((total, category) => (total > 0 ? Math.min(1, calibrated[category] / total) : 1));
  }

  private scaleDemandTargets(targets: number[], index: ProductionIndex): number[] {
    return targets.map((target, category) => target * (index.demandTargetScale[category] ?? 1));
  }

  private buildDemandGoodsByCategory(goods: Good[], demandCoverageByGood: number[][]): DemandGoodCandidate[][] {
    const demandGoodsByCategory: DemandGoodCandidate[][] = Array.from({ length: DEMAND_PRIORITY.length }, () => []);

    for (const good of goods) {
      const coverage = demandCoverageByGood[good.i];
      if (isWinterSlaughterExperimentEnabled() && good.tags.includes("liveAnimal") && good.tags.includes("food"))
        continue;
      if (!coverage) continue;

      for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
        const coverageWeight = coverage[category] || 0;
        if (coverageWeight <= 0) continue;
        demandGoodsByCategory[category].push({ good, goodId: good.i, coverageWeight });
      }
    }

    for (const candidates of demandGoodsByCategory) {
      candidates.sort(
        (a, b) => b.coverageWeight - a.coverageWeight || a.good.value - b.good.value || a.goodId - b.goodId
      );
    }

    return demandGoodsByCategory;
  }

  private calculateDemandCoverage(
    inventory: Record<number, number> | number[],
    demandCoverageByGood: number[][]
  ): number[] {
    const demandCoverage: number[] = Array(DEMAND_PRIORITY.length).fill(0);

    for (const goodIdStr in inventory) {
      const goodId = +goodIdStr;
      const amount = inventory[goodId] || 0;
      if (amount <= 0) continue;

      this.addDemandCoverage(demandCoverage, goodId, amount, demandCoverageByGood);
    }

    return demandCoverage;
  }

  private addDemandCoverage(
    demandCoverage: number[],
    goodId: number,
    amount: number,
    demandCoverageByGood: number[][]
  ): void {
    if (!amount) return;

    const coverage = demandCoverageByGood[goodId];
    if (!coverage) return;
    for (let category = 0; category < DEMAND_PRIORITY.length; category++) {
      const coveredAmount = coverage[category] || 0;
      if (!coveredAmount) continue;
      demandCoverage[category] += amount * coveredAmount;
    }
  }

  private fillDemandFromMarket({
    burg,
    demandCoverageByGood,
    demandGoodsByCategory,
    demandTargets,
    records,
    calibratedPurchases = [],
    ruralBudgetScale = 1
  }: {
    burg: Burg;
    demandCoverageByGood: number[][];
    demandGoodsByCategory: DemandGoodCandidate[][];
    demandTargets: number[];
    records: ProductionRecord[];
    calibratedPurchases?: readonly Good[];
    ruralBudgetScale?: number;
  }): void {
    const market = Markets.get(burg.market);
    if (!market) return;

    const demandCoverage = new Array(DEMAND_PRIORITY.length).fill(0);
    const addCoverage = (goodId: number, units: number) => {
      const coverage = demandCoverageByGood[goodId];
      for (let categoryIndex = 0; categoryIndex < DEMAND_PRIORITY.length; categoryIndex++)
        if (coverage?.[categoryIndex]) demandCoverage[categoryIndex] += units * coverage[categoryIndex];
    };

    // Goods with a per-head floor the town wears out or burns each month (Boots, Candles) are bought
    // to that floor first; the cheapest utilities bought less, and the craft stopped on the unsold
    // stock (docs/plan/urban-craft-staffing.md §10.4). What they cover counts toward the categories.
    if (calibratedPurchases.length) {
      const rate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
      const laborPeopleBurg = laborPeople(rn(burg.population || 0, 2), rate);
      for (const good of calibratedPurchases) {
        const units = getCalibratedMonthlyLots({
          goodName: good.name,
          laborPeopleBurg,
          port: Boolean(burg.port),
          capital: Boolean(burg.capital),
          market
        });
        if (!(units > 0.001) || (market.goods[good.i]?.stock ?? 0) <= 0.01) continue;
        // Footwear and candles for everyone: the farm families' share is paid from their month in town
        // (docs/plan/leather-uses.md §4.1, rural-town-spending.md §4.2), the rest by the town.
        const ruralShare = isCountrysideGood(good.name) ? 1 - 1 / getMarketBuyerFactor(market) : 0;
        const ruralUnits = units * ruralShare;
        const budget = burg.treasury || 0;
        if (budget > 0.01) {
          const deal = Markets.buy({ burg, good, units: units - ruralUnits, budget, flow: { category: "burgDemand" } });
          if (deal) {
            records.push({ dealId: deal.i });
            postBurgCash(burg, -(deal.units * deal.price), "burg.demandPurchase");
            addCoverage(good.i, deal.units);
          }
        }
        if (ruralUnits > 0.001 && (market.goods[good.i]?.stock ?? 0) > 0.01) {
          const openBudget = openRuralTownBudget(market);
          const availableStock = market.goods[good.i]?.stock ?? 0;
          const itemPrice = Markets.customerBuyPrice(market.goods[good.i].price, burg.i, good.i);
          const targetUnits = Math.min(
            availableStock,
            ruralBudgetScale < 1 ? ruralUnits * ruralBudgetScale : ruralUnits
          );
          const ruralBudget =
            ruralBudgetScale < 1 && itemPrice > 0 ? Math.min(openBudget, rn(targetUnits * itemPrice, 2)) : openBudget;
          if (!(ruralBudget > 0.01)) continue;
          const deal = Markets.buy({
            burg,
            good,
            units: ruralUnits,
            budget: ruralBudget,
            flow: { category: "burgDemand" }
          });
          if (!deal) continue;
          records.push({ dealId: deal.i });
          const paid = debitRuralHouseholdWealth(market, rn(deal.units * deal.price, 2), "burg.demandPurchase");
          recordRuralTownGoodsPaid(market, paid);
        }
      }
    }

    // docs/plan/luxury-value-demand.md §3: with the value demand on, luxuries are bought from a
    // budget after every other category instead of by unit count.
    const luxuryIndex = isLuxuryValueDemandEnabled() ? DEMAND_PRIORITY.indexOf("luxury") : -1;

    // A good calibrated per head (Preserved food, Candles) is bought for the categories up to that
    // month's floor and no further: the cheapest left in a category otherwise took all that was made,
    // as it took the shipwrights' Tar while Tar had a household row (docs/plan/town-demand-coverage.md §4).
    const applyCalibration = getEconomyCalibrationState().applyCalibration;
    const perHeadLeft = new Map<number, number>();
    const perHeadCap = (good: Good): number => {
      const known = perHeadLeft.get(good.i);
      if (known !== undefined) return known;
      const row = applyCalibration ? getGoodDemandCalibration(good.name) : undefined;
      const cap = row?.provenances.includes("householdPerCapita")
        ? getCalibratedMonthlyLots({
            goodName: good.name,
            laborPeopleBurg: laborPeople(
              rn(burg.population || 0, 2),
              Math.max(0, this.worldContext.populationRate ?? 0) || 1
            ),
            port: Boolean(burg.port),
            capital: Boolean(burg.capital),
            market
          })
        : Number.POSITIVE_INFINITY;
      perHeadLeft.set(good.i, cap);
      return cap;
    };

    for (let categoryIndex = 0; categoryIndex < DEMAND_PRIORITY.length; categoryIndex++) {
      if (categoryIndex === luxuryIndex) continue;
      let shortage = Math.max(0, demandTargets[categoryIndex] - demandCoverage[categoryIndex]);
      if (shortage <= 0.001) continue;

      const candidates = demandGoodsByCategory[categoryIndex];
      const sortedCandidates: { candidate: DemandGoodCandidate; costPerCoverage: number }[] = [];
      for (const candidate of candidates) {
        const marketGood = market.goods[candidate.goodId];
        const stock = marketGood?.stock || 0;
        if (stock <= 0.01) continue;
        const price = Markets.customerBuyPrice(marketGood.price, market.centerBurgId, candidate.goodId);
        const costPerCoverage = price / candidate.coverageWeight;
        sortedCandidates.push({ candidate, costPerCoverage });
      }
      sortedCandidates.sort((a, b) => a.costPerCoverage - b.costPerCoverage);

      // Keep 1 month of trailing craft working capital in burg.treasury for non-food categories
      // so utilities/construction/luxury purchases do not drain workshops to 0 (food always stays unrestricted).
      const craftReserve = DEMAND_PRIORITY[categoryIndex] === "food" ? 0 : getCraftMonthlySpend(burg.i);
      for (const { candidate } of sortedCandidates) {
        if (shortage <= 0.001) break;

        const budget = Math.max(0, (burg.treasury || 0) - craftReserve);
        if (budget <= 0.01) break;

        const units = Math.min(shortage / candidate.coverageWeight, perHeadCap(candidate.good));
        if (!(units > 0.001)) continue;
        const deal = Markets.buy({ burg, good: candidate.good, units, budget, flow: { category: "burgDemand" } });
        if (!deal) continue;
        perHeadLeft.set(candidate.goodId, perHeadCap(candidate.good) - deal.units);

        records.push({ dealId: deal.i });
        const totalCost = deal.units * deal.price;
        postBurgCash(burg, -totalCost, "burg.demandPurchase");
        addCoverage(candidate.goodId, deal.units);

        shortage = Math.max(0, demandTargets[categoryIndex] - demandCoverage[categoryIndex]);
      }
    }

    if (luxuryIndex >= 0) for (const deal of buyTownLuxuries(burg).deals) records.push({ dealId: deal.i });
  }

  private getDemandFocus(demandTargets: number[], demandCoverage: number[]): DemandFocus | null {
    for (let categoryIndex = 0; categoryIndex < DEMAND_PRIORITY.length; categoryIndex++) {
      const shortage = Math.max(0, demandTargets[categoryIndex] - demandCoverage[categoryIndex]);
      if (shortage <= 0.001) continue;

      return {
        category: DEMAND_PRIORITY[categoryIndex] as DemandCategory,
        categoryIndex,
        shortage
      };
    }

    return null;
  }

  private getDemandEffect(
    good: Good,
    demandFocus: DemandFocus | null,
    demandCoverageByGood: number[][],
    luxuryWeights: Record<LuxuryTier, number> | null = null
  ): DemandEffect {
    if (!demandFocus) return { multiplier: 1, category: null };

    let coverageWeight = demandCoverageByGood[good.i]?.[demandFocus.categoryIndex] || 0;
    // A town's luxury shortage favours the price tiers it buys (docs/plan/luxury-value-demand.md §3.4).
    if (luxuryWeights && demandFocus.category === "luxury") coverageWeight *= luxuryWeights[luxuryTierOf(good)];
    if (!coverageWeight) return { multiplier: 1, category: null };

    const multiplier = 1 + coverageWeight * demandFocus.shortage;
    return {
      multiplier,
      category: demandFocus.category
    };
  }

  private buildImmediateManufactureCandidate(
    state: BurgProductionState,
    recipe: Recipe,
    demandEffect: DemandEffect,
    units: number,
    goalGoodId?: number,
    constraints?: Set<ProductionConstraint>
  ): { action: PlannedAction; candidate: ProductionCandidate } | null {
    let maxYield = Infinity;
    let marketCostTotal = 0;

    for (const ingredient of recipe.ingredients) {
      const quote = Markets.quoteMarket(state.market, ingredient.goodId);
      const inventoryAvailable = state.inventory[ingredient.goodId] || 0;
      const marketAvailable = quote.stock || 0;
      const totalAvailable = inventoryAvailable + marketAvailable;
      if (totalAvailable < ingredient.amount * units - 0.001) {
        constraints?.add("materials");
        return null;
      }
      maxYield = Math.min(maxYield, totalAvailable / ingredient.amount);
    }

    // Casks must come back to be filled again: the market's empties and the casks it holds cap the
    // filling. Each empty refilled costs its washing, and a new cask beyond the recipe's replacement
    // its share of the trip's loss, as it comes back for later fillings (returnableContainers.ts).
    const containerUse = getDrinkContainerUse(recipe.good, recipe.ingredients);
    if (containerUse) {
      const quote = Markets.quoteMarket(state.market, containerUse.goodId);
      maxYield = Math.min(
        maxYield,
        getContainerYieldCap(
          ensureContainerCirculation(state.market).empties[containerUse.container] ?? 0,
          (state.inventory[containerUse.goodId] || 0) + (quote.stock || 0),
          containerUse.setPerLot,
          containerUse.replacementPerLot,
          1
        )
      );
      if (maxYield <= 0.001) {
        constraints?.add("materials");
        return null;
      }
    }

    if (!Number.isFinite(maxYield) || maxYield <= 0) {
      constraints?.add(!Number.isFinite(maxYield) ? "unboundedRecipeYield" : "nonPositiveRecipeYield");
      return null;
    }

    const actualUnits = Math.min(units, maxYield);
    if (containerUse) {
      const draw = planContainerDraw(
        ensureContainerCirculation(state.market),
        containerUse.drink,
        containerUse.container,
        actualUnits,
        actualUnits * containerUse.replacementPerLot
      );
      const containerGood = Goods.get(containerUse.goodId);
      const quote = Markets.quoteMarket(state.market, containerUse.goodId);
      marketCostTotal +=
        draw.reused * (containerGood?.value ?? 0) * getContainerReuseCost() +
        draw.extra * quote.buyPrice * CONTAINER_PROFILES[containerUse.container].lossPerTrip;
    }
    for (const ingredient of recipe.ingredients) {
      const quote = Markets.quoteMarket(state.market, ingredient.goodId);
      const inventoryAvailable = state.inventory[ingredient.goodId] || 0;
      const amountNeeded = actualUnits * ingredient.amount;
      const fromMarket = Math.max(0, amountNeeded - Math.min(inventoryAvailable, amountNeeded));
      marketCostTotal += fromMarket * quote.buyPrice;
    }

    const modifier = getModifiers(recipe.good, state.burg.cell);
    const smithingProgram = state.smithingProgramByGood.get(recipe.good.name) ?? null;
    const outQuote = Markets.quoteMarket(state.market, recipe.good.i);
    const sellValue =
      (outQuote.sellPrice || recipe.good.value) *
      (hasPhysicalWoodRecipe(recipe.good.name) || hasPhysicalTextileRecipe(recipe.good.name)
        ? 1
        : modifier * (smithingProgram?.outputMultiplier ?? 1));
    const ingredientCost = marketCostTotal / actualUnits;
    const salesTaxRate = this.getCraftSaleToll(state.burg);
    const postTaxSellValue = sellValue * (1 - salesTaxRate);
    if (!hasViableFoodProcessingMargin(recipe.good.name, sellValue, ingredientCost, salesTaxRate)) {
      constraints?.add("profitability");
      return null;
    }
    const projectedGain = (postTaxSellValue - ingredientCost) * demandEffect.multiplier;
    const score = projectedGain;

    return {
      action: {
        good: recipe.good,
        ingredients: recipe.ingredients,
        byproducts: recipe.byproducts,
        maxYield,
        ingredientCostPerUnit: ingredientCost,
        smithingProgram
      },
      candidate: {
        goodId: recipe.good.i,
        units: actualUnits,
        sellPrice: sellValue,
        ingredientCost,
        cultureModifier: modifier,
        demandCategory: demandEffect.category,
        demandMultiplier: demandEffect.multiplier,
        score,
        ingredients: recipe.ingredients,
        byproducts: recipe.byproducts,
        goalGoodId
      }
    };
  }

  private planGoodAction(
    index: ProductionIndex,
    state: BurgProductionState,
    good: Good,
    targetUnits: number,
    stepUnits: number,
    workersLeft: number,
    demandEffect: DemandEffect,
    path: boolean[] = [],
    constraints?: Set<ProductionConstraint>
  ): GoalActionPlan | null {
    if (workersLeft <= 0 || targetUnits <= 0) {
      constraints?.add(workersLeft <= 0 ? "labor" : "outputTarget");
      return null;
    }
    if (path[good.i]) {
      constraints?.add("recipeCycle");
      return null;
    }
    // Neither for its own sake nor for a rope's missing tar: the market's kilns burn it (forest-tar-kilns.md §3.4).
    if (good.name === "Tar" && hasForestTarKilns(state.market)) {
      constraints?.add("forestSupplied");
      return null;
    }

    const physicalTextile = hasPhysicalTextileRecipe(good.name);
    const calibratedTextile = physicalTextile && getEconomyCalibrationState().applyCalibration;
    const laborFor = (input: Good, lots: number): number =>
      calibratedTextile && hasPhysicalTextileRecipe(input.name)
        ? laborPointsForLots(input.name, lots, Math.max(0, this.worldContext.populationRate ?? 0) || 1)
        : lots;
    const targetLabor = laborFor(good, targetUnits);
    path[good.i] = true;

    const modifier = getModifiers(good, state.burg.cell);
    const smithingProgram = state.smithingProgramByGood.get(good.name) ?? null;
    const sellQuote = Markets.quoteMarket(state.market, good.i);
    const sellValuePerUnit =
      (sellQuote.sellPrice || good.value) *
      (hasPhysicalWoodRecipe(good.name) || hasPhysicalTextileRecipe(good.name)
        ? 1
        : modifier * (smithingProgram?.outputMultiplier ?? 1));
    const totalProjectedGain = sellValuePerUnit * targetUnits * demandEffect.multiplier;

    const recipeList = index.recipesByOutput[good.i];
    if (!recipeList?.length) {
      constraints?.add("recipeUnavailable");
      path[good.i] = false;
      return null;
    }

    let bestPlan: GoalActionPlan | null = null;

    for (const recipe of recipeList) {
      if (
        recipe.requiredTechnology &&
        !isTechnologyStageAtLeast(getTechnologyStage(recipe.requiredTechnology, state.burg.state || 0), "adopted")
      ) {
        constraints?.add("technology");
        continue;
      }
      const immediate = this.buildImmediateManufactureCandidate(
        state,
        recipe,
        demandEffect,
        Math.min(stepUnits, targetUnits),
        good.i,
        constraints
      );
      if (immediate && targetLabor <= workersLeft + 0.001) {
        const perUnitNetGain = immediate.candidate.score;
        const immediateMarketCost = immediate.candidate.ingredientCost * immediate.candidate.units;
        const plan: GoalActionPlan = {
          goalGoodId: good.i,
          workersNeeded: targetLabor,
          marketCost: immediateMarketCost,
          projectedGain: perUnitNetGain * targetUnits,
          normalizedGain: perUnitNetGain,
          action: immediate.action,
          candidate: immediate.candidate
        };
        if (!bestPlan || plan.normalizedGain > bestPlan.normalizedGain + 0.001) bestPlan = plan;
        continue;
      }

      if (targetLabor > workersLeft + 0.001) constraints?.add("labor");
      let workersNeeded = targetLabor;
      let marketCost = 0;
      let feasible = true;
      let nextActionPlan: GoalActionPlan | null = null;

      for (const ingredient of recipe.ingredients) {
        const amountNeeded = targetUnits * ingredient.amount;
        let remaining = amountNeeded;

        const quote = Markets.quoteMarket(state.market, ingredient.goodId);
        const fromInventory = Math.min(remaining, state.inventory[ingredient.goodId] || 0);
        remaining -= fromInventory;

        const fromMarket = Math.min(remaining, quote.stock);
        remaining -= fromMarket;
        marketCost += fromMarket * quote.buyPrice;

        if (remaining <= 0.001) continue;

        const ingredientGood = Goods.get(ingredient.goodId);
        if (!ingredientGood) {
          constraints?.add("recipeUnavailable");
          feasible = false;
          break;
        }

        const lowerBoundWorkers =
          calibratedTextile && hasPhysicalTextileRecipe(ingredientGood.name)
            ? laborFor(ingredientGood, remaining)
            : remaining * (index.minWorkersByGood[ingredient.goodId] ?? Infinity);
        if (workersNeeded + lowerBoundWorkers > workersLeft + 0.001) {
          constraints?.add("labor");
          feasible = false;
          break;
        }

        const subPlan = this.planGoodAction(
          index,
          state,
          ingredientGood,
          remaining,
          stepUnits,
          physicalTextile ? workersLeft - workersNeeded : workersLeft - targetUnits,
          demandEffect,
          path,
          constraints
        );

        if (!subPlan) {
          feasible = false;
          break;
        }

        workersNeeded += physicalTextile ? subPlan.workersNeeded : lowerBoundWorkers;
        marketCost += subPlan.marketCost;

        if (!nextActionPlan || subPlan.normalizedGain > nextActionPlan.normalizedGain + 0.001) {
          nextActionPlan = subPlan;
        }
      }

      if (!feasible || !nextActionPlan || workersNeeded > workersLeft + 0.001) {
        if (feasible && !nextActionPlan) constraints?.add("noPreparationAction");
        if (workersNeeded > workersLeft + 0.001) constraints?.add("labor");
        continue;
      }

      const projectedGain = totalProjectedGain - marketCost;
      // Textile feasibility uses calibrated work, but ranking remains profit per output lot (§23).
      const normalizedGain = physicalTextile
        ? projectedGain / targetUnits
        : workersNeeded > 0
          ? projectedGain / workersNeeded
          : projectedGain;
      const action = nextActionPlan.action;
      const candidate: ProductionCandidate = {
        ...nextActionPlan.candidate,
        score: normalizedGain * Math.min(stepUnits, targetUnits),
        goalGoodId: good.i,
        isPreparation: nextActionPlan.goalGoodId !== good.i,
        gainPerWorker: normalizedGain,
        workersNeeded
      };

      const plan: GoalActionPlan = {
        goalGoodId: good.i,
        workersNeeded,
        marketCost,
        projectedGain,
        normalizedGain,
        action,
        candidate
      };
      if (!bestPlan || plan.normalizedGain > bestPlan.normalizedGain + 0.001) bestPlan = plan;
    }

    path[good.i] = false;
    return bestPlan;
  }

  /** Plans one decision; the market does not change while it is planned, so its textile orders are reckoned once. */
  private makeProductionDecision(
    index: ProductionIndex,
    state: BurgProductionState,
    demandTargets: number[],
    demandCoverage: number[],
    activeGoalGoodId: number | null,
    workersLeft: number,
    fraction: number,
    candidateGoods: Good[] = index.productiveGoods
  ): ProductionDecision | null {
    return withTextileOrdersCache(() =>
      this.planProductionDecision(
        index,
        state,
        demandTargets,
        demandCoverage,
        activeGoalGoodId,
        workersLeft,
        fraction,
        candidateGoods
      )
    );
  }

  private planProductionDecision(
    index: ProductionIndex,
    state: BurgProductionState,
    demandTargets: number[],
    demandCoverage: number[],
    activeGoalGoodId: number | null,
    workersLeft: number,
    fraction: number,
    candidateGoods: Good[]
  ): ProductionDecision | null {
    // Candidate list is only attached to production records when debug.production is on.
    const collectCandidates = Boolean(DEBUG.production);
    const candidates: ProductionCandidate[] = [];
    const demandFocus = this.getDemandFocus(demandTargets, demandCoverage);
    const luxuryWeights = isLuxuryValueDemandEnabled() ? luxuryTierWeights(state.burg) : null;

    // A merchant's order is made beyond the market's own demand (merchant-production-orders.md §2.3).
    const merchantOrderLots = (good: Good) =>
      state.market.merchantOrderLots?.[good.i] ? (state.orderedCalibratedLots.get(good.i) ?? 0) : 0;
    const planGoal = (
      good: Good,
      effect: DemandEffect,
      constraints?: Set<ProductionConstraint>
    ): GoalActionPlan | null => {
      let units = fraction;
      if (hasPhysicalTextileRecipe(good.name)) {
        if (getEconomyCalibrationState().applyCalibration) {
          const perLot = Math.max(
            1e-9,
            laborPointsForLots(good.name, 1, Math.max(0, this.worldContext.populationRate ?? 0) || 1)
          );
          units = Math.min(fraction / perLot, state.remainingCalibratedLots.get(good.i) ?? Infinity);
        }
        if (HOUSEHOLD_GARMENT_NAMES.has(good.name))
          units = Math.min(
            units,
            getGarmentProductionHeadroom(state.market, getHouseholdGarmentInventory(state.inventory)) +
              merchantOrderLots(good)
          );
      }
      if (good.name === "Wool Blankets")
        units = Math.min(
          units,
          getBlanketProductionHeadroom(state.market, state.inventory[good.i] || 0) + merchantOrderLots(good)
        );
      if (units <= 0 && (HOUSEHOLD_GARMENT_NAMES.has(good.name) || good.name === "Wool Blankets")) {
        const blankets = good.name === "Wool Blankets";
        const demand = blankets
          ? getMarketBlanketDemandProfile(state.market.i)
          : getMarketTextileDemandProfile(state.market.i);
        const headroom = blankets
          ? getBlanketProductionHeadroom(state.market, state.inventory[good.i] || 0)
          : getGarmentProductionHeadroom(state.market, getHouseholdGarmentInventory(state.inventory));
        if (headroom <= 0)
          constraints?.add(
            demand.monthlyDemand <= 0
              ? "noDemand"
              : getAffordableTextileDemand(state.market, blankets) <= 0
                ? "householdBudget"
                : "excessStock"
          );
      }
      return this.planGoodAction(index, state, good, units, units, workersLeft, effect, [], constraints);
    };
    let chosenGoal: GoalActionPlan | null = null;
    let activeGoal: GoalActionPlan | null = null;
    const feasibleGoodIds: number[] = [];
    const observed: RankedGoal[] | null = rankingObserver ? [] : null;
    for (const good of candidateGoods) {
      if (!isGoodManufacturableInState(good, state.burg.state || 0)) {
        recordProductionDiagnostic(state.productionDiagnostics, "planning", good.i, ["technology"]);
        continue;
      }
      const populationDemandEffect = this.getDemandEffect(good, demandFocus, index.demandCoverageByGood, luxuryWeights);
      const strategicDemandMultiplier = getStrategicDemandMultiplier(
        state.strategicDemandByGood.get(good.i),
        demandFocus !== null
      );
      // Phase 5 (§9.4): 1 (no-op) for every good except Wine/Raisins — see viticultureAllocation.ts.
      const viticultureAllocationMultiplier = getViticultureAllocationMultiplier(good, state.burg.i ?? 0);
      const demandEffect: DemandEffect = {
        multiplier: populationDemandEffect.multiplier * strategicDemandMultiplier * viticultureAllocationMultiplier,
        category: populationDemandEffect.category
      };
      const constraints = new Set<ProductionConstraint>();
      const goalPlan = planGoal(good, demandEffect, constraints);
      if (!goalPlan || goalPlan.projectedGain <= 0) {
        if (goalPlan) {
          constraints.clear();
          constraints.add("profitability");
        }
        if (!constraints.size) constraints.add("unknown");
        recordProductionDiagnostic(state.productionDiagnostics, "planning", good.i, constraints);
        continue;
      }
      feasibleGoodIds.push(good.i);
      observed?.push(rankedGoal(good.i, goalPlan));
      if (collectCandidates) candidates.push(goalPlan.candidate);
      if (good.i === activeGoalGoodId) activeGoal = goalPlan;
      if (!chosenGoal || goalPlan.normalizedGain > chosenGoal.normalizedGain + 0.001) chosenGoal = goalPlan;
    }

    if (activeGoalGoodId !== null && chosenGoal && !activeGoal) {
      const activeGood = Goods.get(activeGoalGoodId);
      if (activeGood) {
        const populationDemandEffect = this.getDemandEffect(
          activeGood,
          demandFocus,
          index.demandCoverageByGood,
          luxuryWeights
        );
        const activeDemand: DemandEffect = {
          multiplier:
            populationDemandEffect.multiplier *
            getStrategicDemandMultiplier(state.strategicDemandByGood.get(activeGood.i), demandFocus !== null) *
            getViticultureAllocationMultiplier(activeGood, state.burg.i ?? 0),
          category: populationDemandEffect.category
        };
        activeGoal = planGoal(activeGood, activeDemand);
      }
    }

    if (activeGoal && chosenGoal && activeGoal.normalizedGain >= chosenGoal.normalizedGain) chosenGoal = activeGoal;
    if (observed && rankingObserver)
      rankingObserver({
        burgId: state.burg.i ?? 0,
        phase: rankingPhase,
        phaseStartStep: rankingPhaseStartStep,
        workersLeft,
        goals: observed,
        chosen: chosenGoal?.goalGoodId ?? null
      });
    for (const goodId of feasibleGoodIds)
      recordProductionDiagnostic(
        state.productionDiagnostics,
        "planning",
        goodId,
        goodId === chosenGoal?.goalGoodId ? [] : ["ranking"]
      );
    if (!chosenGoal) return null;

    const goalGood = Goods.get(chosenGoal.goalGoodId);
    const appliesStrategicLabor = goalGood && state.strategicDemandByGood.has(goalGood.i);
    const laborProductivity = appliesStrategicLabor
      ? getStrategicLaborProductivity(state.strategicLaborMarket, getStrategicOccupation(goalGood))
      : 1;

    return { action: chosenGoal.action, candidates, goalGoodId: chosenGoal.goalGoodId, laborProductivity };
  }

  private buildRecipesArray(goods: Good[]): Recipe[] {
    const recipes: Recipe[] = [];
    for (const good of goods) {
      if (!good.recipes?.length) continue;
      for (const [recipeIndex, recipe] of good.recipes.entries()) {
        const entries = Object.entries(recipe).map(([goodId, amount]) => ({
          goodId: +goodId,
          amount
        }));
        // Experimental carcasses have one joint material balance, never a second live-input recipe.
        if (
          isWinterSlaughterExperimentEnabled() &&
          entries.some(entry => {
            const ingredient = Goods.get(entry.goodId);
            return ingredient?.tags.includes("liveAnimal") && ingredient.tags.includes("food");
          })
        )
          continue;
        if (
          !entries.length ||
          entries.some(entry => {
            const ingredient = Goods.get(entry.goodId);
            return !ingredient || !isGoodEnabled(ingredient);
          })
        ) {
          continue;
        }
        // Unscaled (multiplier 1): executeManufacture multiplies by actualYield at execution time,
        // same as it does for `entries` above.
        const byproducts = expandRecipeByproducts(good.byproducts, recipeIndex)
          .filter(entry => {
            const byproduct = Goods.get(entry.goodId);
            return Boolean(byproduct && isGoodEnabled(byproduct));
          })
          .map(entry => ({ goodId: entry.goodId, amount: entry.units }));
        recipes.push({
          good,
          ingredients: entries,
          byproducts,
          requiredTechnology: good.recipeTechnologies?.[recipeIndex]
        });
      }
    }
    return recipes;
  }

  // Urban production for a single burg
  getBurgProduction(burg: Burg): Record<number, number> {
    const produced: Record<number, number> = {};
    for (const record of getBurgProductionRecords(burg)) {
      if (isDealRecord(record)) continue;
      produced[record.goodId] = rn((produced[record.goodId] || 0) + record.units, 2);
      // Byproducts (e.g. Ash from a Brick/Liquor kiln, Pomace from Wine pressing) are real output
      // credited to state.inventory in executeManufacture() alongside the primary good — without
      // this, every reader of getBurgProduction() (tooltips, burg economy summary, world production
      // totals in economyTotals.ts, the Goods map layer, the Goods editor's top-producers list)
      // silently reports zero for a byproduct-only producer.
      if (isMfgRecord(record) && record.byproducts) {
        for (const byproduct of record.byproducts) {
          produced[byproduct.goodId] = rn((produced[byproduct.goodId] || 0) + byproduct.units, 2);
        }
      }
    }
    return produced;
  }
}

export const isDealRecord = (record: ProductionRecord): record is DealRecord => "dealId" in record;
export const isMfgRecord = (record: ProductionRecord): record is MfgRecord => "recipe" in record;

type PlannedAction = {
  good: Good;
  ingredients: Ingredient[];
  byproducts: Ingredient[];
  maxYield: number;
  /** Estimated market cost per unit yielded, used to cap actualYield by the Burg's treasury at execution time. */
  ingredientCostPerUnit: number;
  /** Direct master supervision for the initial forged-goods vertical slice. */
  smithingProgram: SmithingProductProgram | null;
};

type Recipe = { good: Good; ingredients: Ingredient[]; byproducts: Ingredient[]; requiredTechnology?: string };

type ProductionIndex = {
  goods: Good[];
  demandCoverageByGood: number[][];
  demandGoodsByCategory: DemandGoodCandidate[][];
  /** buildDemandTargetScale: the part of each category's per-head target the category purchases fill. */
  demandTargetScale: number[];
  recipesByOutput: Recipe[][];
  productiveGoods: Good[];
  /**
   * Food-tagged productiveGoods whose recipe consumes at least one `freshFood`-tagged ingredient
   * (Fish/Game/Milk/Shellfish/Grapes) — Wine, Preserved food, Cheese, Stockfish, Raisins as of
   * 2026-08-07 (docs/plan/fauna-biome-realism.md §3 Phase M) — plus, as of 2026-08-08
   * (docs/temp/0807-alcoholic.md), any other productiveGood that is a *hard* dependency of one of
   * those: an ingredient appearing in *every* recipe alternative of that preservation good, not merely
   * some of them (e.g. Barrels, the only recipe Wine has). A good used in only some alternatives
   * (Cheese's Rennet/Ash/Vinegar/Salt coagulant choices) is deliberately excluded — Cheese was designed
   * so no single one of those bottlenecks it, and giving one first-claim priority anyway let it win
   * every Phase-1 ranking step against Cheese itself with nothing capping its output to what Cheese
   * actually consumes (see buildProductionIndex()'s inline correction note for the observed effect).
   * Given first claim on craft labour in runWorkerLoop() ahead of the normal profit-ranked loop — see
   * that function's doc-comment for why.
   */
  priorityGoods: Good[];
  minWorkersByGood: number[];
};

type ProductionCycle = {
  index: ProductionIndex;
  craftObservationsByBurg: Map<
    number,
    {
      priorTotal: number;
      observedTotal: number;
      priorByDomain: Map<CraftKnowledgeDomain, number>;
      observedByDomain: Map<CraftKnowledgeDomain, number>;
    }
  >;
  sortedBurgs: Burg[];
  strategicLaborMarketById: ReadonlyMap<number, LaborMarket>;
  constructionOperationByBurg: ReadonlyMap<number, ConstructionOperation>;
  /** Smoothed craft/manufacturing worker figure per Burg (docs/plan/urban-employment-demand.md §3.7), mutated in place as each Burg is produced and persisted once the cycle finishes. */
  craftWorkersByBurg: Map<number, number>;
  /** Same as craftWorkersByBurg, but keyed by `craftDomainKey(burgId, domain)` (docs/plan/knowledge-guild-system.md §9 Phase 2). */
  craftDomainWorkersByKey: Map<string, number>;
  /** Market cash reserved for each Burg's own sales before production order begins. */
  saleBudgetByBurg: ReadonlyMap<number, number>;
  /** Population points each Burg gives to its basic industries (craftWorkforce.ts). */
  basicWorkersByBurg: ReadonlyMap<number, number>;
  /** Current-cycle salt crews already charged against the same craft workforce. */
  saltWorkersByBurg: ReadonlyMap<number, number>;
  /** A child's work as a share of an adult's in this map's historical period. */
  childLabourEquivalent: number;
};

/** `${burgId}:${domain}` key into craftDomainWorkersByKey / craftDomainEmploymentRecords. */
function craftDomainKey(burgId: number, domain: CraftDomainEmploymentRecord["domain"]): string {
  return `${burgId}:${domain}`;
}

function parseCraftDomainKey(key: string): [number, CraftDomainEmploymentRecord["domain"]] {
  const [burgIdStr, domain] = key.split(":");
  return [+burgIdStr, domain as CraftDomainEmploymentRecord["domain"]];
}

type CraftWorkerUsage = {
  total: number;
  byDomain: Map<CraftDomainEmploymentRecord["domain"], number>;
  /** The village shoemakers' labour points, outside the town's workforce. */
  village: number;
};

type IncrementalProductionOptions = {
  isCancelled?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
  frameBudgetMs?: number;
  /**
   * Skips global trade matching and caravan spawning for this cycle (Markets.runGlobalTrade /
   * Caravans.spawnFromDeals — the data the Trade layer/animation draws from). Used only by the
   * initial "Preparing economy" Map Ready task when the user has opted to defer trade-route
   * generation until requested; the "economy.production.settle" / regenerate commands never set
   * this, so Advance Time and manual regeneration always compute trade normally.
   */
  skipGlobalTrade?: boolean;
};

type BurgProductionState = {
  burg: Burg;
  market: Market;
  /** All the Burg's people, children and elders too: what its households buy and its trades number. */
  population: number;
  /**
   * Population points its workshops can employ: adults, and children at their period's share,
   * less its basic industries (craftWorkforce.ts, docs/plan/child-labour-history.md §5).
   */
  workforce: number;
  demandTargets: number[];
  inventory: number[];
  demandCoverage: number[];
  records: ProductionRecord[];
  ingredientCosts: number;
  productionDiagnostics?: ProductionCycleDiagnostic;
  activeGoalGoodId: number | null;
  /** Resolved once per Burg so production candidate ranking does not repeatedly scan characters. */
  smithingProgramByGood: ReadonlyMap<string, SmithingProductProgram>;
  /** Phase 1b drops a good once this cycle's work has covered its backlog. */
  strategicDemandByGood: Map<number, StrategicProductionDemand>;
  strategicLaborMarket: LaborMarket | undefined;
  /**
   * This cycle's remaining calibrated monthly lot target, by goodId, for every good with a
   * demand calibration row (craftDemandCalibration.ts). Empty when applyCalibration is off.
   * A good absent from this map has no calibrated cap — runWorkerLoop() falls back to its
   * pre-PR-3 behavior for it (docs/plan/craft-demand-calibration.md §3.5).
   */
  remainingCalibratedLots: Map<number, number>;
  /** The part of remainingCalibratedLots' seed that is ordered work on top of the authored floor. */
  orderedCalibratedLots: ReadonlyMap<number, number>;
  /** Observation only (setBurgProductionEndObserver): good id → [floor lots before the reserve, reserve factor]. */
  calibratedTargetTrace?: ReadonlyMap<number, readonly [number, number]>;
};

type DemandEffect = { multiplier: number; category: DemandCategory | null };

type DemandFocus = { category: DemandCategory; categoryIndex: number; shortage: number };

type DemandGoodCandidate = { good: Good; goodId: number; coverageWeight: number };

type ProductionDecision = {
  action: PlannedAction;
  candidates: ProductionCandidate[];
  goalGoodId: number | null;
  laborProductivity: number;
};

type GoalActionPlan = {
  goalGoodId: number;
  workersNeeded: number;
  marketCost: number;
  projectedGain: number;
  normalizedGain: number;
  action: PlannedAction;
  candidate: ProductionCandidate;
};

/** One feasible goal of a ranking step, as the ranking saw it (measurement only). */
export interface RankedGoal {
  goodId: number;
  /** Projected gain of the step less its market cost. */
  projectedGain: number;
  /** The ranking key: gain per output lot for physical textiles, per worker point otherwise. */
  normalizedGain: number;
  workersNeeded: number;
  marketCost: number;
}
export type ProductionRankingObserver = (step: {
  burgId: number;
  phase: RankingPhase;
  /** The Burg's steps already spent when this phase began. */
  phaseStartStep: number;
  workersLeft: number;
  goals: RankedGoal[];
  chosen: number | null;
}) => void;
let rankingObserver: ProductionRankingObserver | null = null;
/** The worker-loop phase now ranking, for the observer only. */
let rankingPhase: RankingPhase = "profit";
let rankingPhaseStartStep = 0;
export type RankingPhase = "priority" | "local" | "strategic" | "profit";

/** Read-only measurement seam for audits; never set by the simulation itself. */
export function setProductionRankingObserver(observer: ProductionRankingObserver | null): void {
  rankingObserver = observer;
}

function rankedGoal(goodId: number, plan: GoalActionPlan): RankedGoal {
  return {
    goodId,
    projectedGain: rn(plan.projectedGain, 4),
    normalizedGain: rn(plan.normalizedGain, 4),
    workersNeeded: rn(plan.workersNeeded, 4),
    marketCost: rn(plan.marketCost, 4)
  };
}

/** What PRODUCTION_CYCLE_STEPS share: the module running the cycle, and what the start steps build. */
type ProductionCycleContext = SettlementRunContext & {
  readonly production: ProductionModule;
  readonly isCancelled: () => boolean;
  readonly onProgress: (completed: number, total: number) => void;
  readonly frameBudgetMs: number;
  readonly skipGlobalTrade: boolean;
  /** Filled by the start steps; every field is set before the burg loop reads it. */
  readonly cycle: Partial<ProductionCycle> & {
    craftObservationsByBurg: ProductionCycle["craftObservationsByBurg"];
    nonStapleGoods?: Good[];
    strategicLaborMarkets?: LaborMarket[];
  };
  slaughter?: SlaughterResult;
};

function newProductionCycleContext(
  production: ProductionModule,
  options: Partial<
    Pick<
      ProductionCycleContext,
      "trace" | "isCancelled" | "onProgress" | "frameBudgetMs" | "skipGlobalTrade" | "aroundSyncStep"
    >
  > = {}
): ProductionCycleContext {
  return {
    production,
    trace: options.trace ?? false,
    isCancelled: options.isCancelled ?? (() => false),
    onProgress: options.onProgress ?? (() => undefined),
    frameBudgetMs: options.frameBudgetMs ?? 8,
    skipGlobalTrade: options.skipGlobalTrade ?? false,
    aroundSyncStep: options.aroundSyncStep,
    cycle: { craftObservationsByBurg: new Map() }
  };
}

const built = (context: ProductionCycleContext): ProductionCycle => context.cycle as ProductionCycle;

type CycleEntry = SettlementEntry<ProductionCycleContext>;

/** The burg loop for the Preparing economy pass: yields to the host between batches of burgs. */
async function runBurgLoopIncrementally(c: ProductionCycleContext): Promise<boolean> {
  const cycle = built(c);
  const total = cycle.sortedBurgs.length;
  let completed = 0;
  c.onProgress(0, total);
  const startedAt = performance.now();
  let lastLogAt = startedAt;
  const log = () =>
    console.log(
      `[Preparing economy] produceForBurg ${completed}/${total}: ${Math.round(performance.now() - startedAt)} ms`
    );
  while (completed < total) {
    if (c.isCancelled()) {
      log();
      return false;
    }
    const frameStart = performance.now();
    // produce() holds the textile demand aggregates for the whole cycle; here they and the climate caches'
    // validation are held for one synchronous batch only, since the map may change while the batch yields. The
    // textile orders stay held for the whole loop (runAsync's scope), as in the synchronous path, so both paths
    // plan the same production; a regeneration during a yield cancels the loop instead.
    withFrozenClimateInputs(() =>
      withTextileDemandCycleCache(() => {
        do {
          c.production.produceForBurg(cycle.sortedBurgs[completed], cycle);
          completed++;
        } while (completed < total && performance.now() - frameStart < c.frameBudgetMs);
      })
    );
    c.onProgress(completed, total);
    if (completed < total && performance.now() - lastLogAt >= 1000) {
      log();
      lastLogAt = performance.now();
    }
    if (completed < total) await yieldToHost();
  }
  log();
  return !c.isCancelled();
}

/**
 * One production cycle, in order: start (rural output, mines, salt, ledgers, prices, the production index and the
 * budgets the burg loop reads), the burg loop, then finish (slaughter, global trade, household demand, ledgers).
 * Production.produce() runs it synchronously; Production.produceIncrementally() runs the same list for the
 * Preparing economy pass, yielding in the burg loop, global trade and caravan spawning.
 */
export const PRODUCTION_CYCLE_STEPS: readonly CycleEntry[] = [
  {
    id: "startCycle",
    tick: "production:startCycle",
    steps: [
      { id: "resetCycleCaches", run: c => c.production.resetCycleCaches() },
      { id: "scheduleLivestockFeedPeriods", run: () => scheduleLivestockFeedPeriods(0) },
      // Cleared here (start of cycle) rather than after Taxes.collectTaxes() so the previous
      // cycle's deals stay visible to transaction-history UI (markets-overview.ts,
      // market-deals-overview.ts, production-overview.ts) for the whole ~30-day interval between
      // cycles, instead of for ~0ms (docs/temp/profits.md decision #1).
      { id: "setDeals", run: () => setDeals([]) },
      // Loaded maps restore goods/markets before the singleton lookup caches are rebuilt.
      // Rural Wood and mine supply both write through those caches.
      { id: "Goods.sync", run: () => Goods.sync() },
      { id: "Markets.syncForProductionCycle", run: () => Markets.syncForProductionCycle() },
      // A0 flow diagnostics: retail stock before rural/burg production this cycle.
      { id: "beginFlowCycleCapture", run: () => beginFlowCycleCapture() },
      {
        id: "SmithingWorkshopAccounting.beginProductionCycle",
        run: () => SmithingWorkshopAccounting.beginProductionCycle()
      },
      {
        id: "Markets.collectRuralProduction",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:rural",
        run: () => Markets.collectRuralProduction()
      },
      {
        id: "harvestLivestockForage",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:forageHarvest",
        run: () => withGrazingAllocationCache(() => harvestLivestockForage())
      },
      {
        id: "settleCropResiduePreparation",
        tick: "production:cropResidues",
        run: () => settleCropResiduePreparation()
      },
      {
        id: "minesSmelters",
        tick: "production:minesSmelters",
        steps: [
          {
            id: "MineOperations.reanchorOperations",
            run: () => {
              if (MineOperations.reanchorOperations()) SmelterOperations.generate();
            }
          },
          {
            // Monthly, not with the year: a mine that cut its crew for a glut hired again a year late
            // (docs/plan/iron-distribution.md §5 J-1.6 step 2).
            id: "reviewExtractionCrews",
            run: () => reviewExtractionCrews(getSimulationYear() * 12 + getSimulationMonth())
          },
          {
            id: "MineOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => MineOperations.produceMonth()
          },
          {
            id: "SmelterOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => SmelterOperations.produceMonth()
          }
        ]
      },
      {
        id: "quarryAshConstruction",
        tick: "production:quarryAshConstruction",
        steps: [
          { id: "reanchorBurgWorks", run: () => reanchorBurgWorks() },
          {
            id: "QuarryOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => QuarryOperations.produceMonth()
          },
          {
            id: "VolcanicOperations.produceMonth",
            moves: ["goods", "market", "urbanHousehold", ...RIGHT_HOLDERS],
            run: () => VolcanicOperations.produceMonth()
          },
          {
            id: "ConstructionOperations.produceMonth",
            // The town's households buy the materials: firewood from the farms, the rest from the market.
            // The town treasury pays the builders' wages into its households.
            moves: ["goods", "market", "burg", "urbanHousehold", "ruralHousehold"],
            // Its own tick, so the money-flow audits count the builders' wages apart (gdpAccounts.ts).
            tick: "production:construction",
            run: () => ConstructionOperations.produceMonth()
          }
        ]
      },
      // Salt is neither generic rural output nor a discretionary utilities demand. State saltworks
      // produce, wholesale-dispatch, and retail household supply it before processors price recipes.
      {
        id: "SaltLogistics.settleMonth",
        moves: ["goods", "market", "urbanHousehold", "ruralHousehold", ...RIGHT_HOLDERS],
        tick: "production:saltLogistics",
        run: c => {
          c.cycle.saltWorkersByBurg = SaltLogistics.settleMonth();
        }
      },
      {
        id: "settleWinterSlaughter",
        moves: ["goods", "market", "ruralHousehold"],
        tick: "production:winterSlaughter",
        run: () => settleWinterSlaughter()
      },
      {
        id: "monthlyLedgers",
        tick: "production:monthlyLedgers",
        steps: [
          {
            id: "Minting.settleMonthly",
            moves: ["goods", "market", "state", "urbanHousehold", "ruralHousehold"],
            run: () => Minting.settleMonthly()
          },
          {
            id: "MilitaryResources.settleMonthly",
            // The State buys the supplies: firewood and consigned hay from the farms, the rest from the market.
            moves: ["goods", "market", "state", "ruralHousehold"],
            run: () => MilitaryResources.settleMonthly()
          },
          { id: "TradeSecurity.settleMonthly", moves: ["state"], run: () => TradeSecurity.settleMonthly() },
          {
            id: "OverseasRelations.settleMonthly",
            moves: ["state", "goods"],
            run: () => OverseasRelations.settleMonthly()
          }
        ]
      },
      {
        id: "MetallurgWork.stageStateMilitaryMaterials",
        moves: ["goods"],
        tick: "production:militaryMaterialStaging",
        run: () => MetallurgWork.stageStateMilitaryMaterials()
      },
      {
        id: "pricesAndLabor",
        tick: "production:pricesAndLabor",
        steps: [
          // goods: the first pricing of a new world fills the start-line stock (startLineStock.ts).
          {
            id: "Markets.initializeMarketPrices",
            moves: ["goods"],
            run: () => Markets.initializeMarketPrices()
          },
          // The month's wool price, for the flocks' target (woolHerdBalance.ts).
          { id: "recordWoolHerdPrices", run: () => recordWoolHerdPrices() },
          // Idle hulls move to waiting cargo before hull orders read the sea shortfall.
          {
            id: "beginPortProductionCycle",
            moves: ["tradeCapital", "urbanHousehold"],
            run: () => beginPortProductionCycle(PORT_CYCLE_DAYS)
          },
          {
            id: "TransportAssetOrders.beginProductionCycle",
            moves: ["goods", "market", "tradeCapital", "urbanHousehold", "ruralHousehold"],
            run: () => TransportAssetOrders.beginProductionCycle()
          },
          { id: "refreshAleHouseholdDemand", run: () => refreshAleHouseholdDemand() }
        ]
      },
      // stapleFood (Grain) production and Burg demand are owned by the Food Ledger's own
      // quarterly/monthly pipeline (foodProduction.ts / foodLedgerConsumption.ts), not by the
      // generic worker-production / demand-fulfillment loops built from this index.
      {
        id: "filterNonStapleGoods",
        run: c => {
          c.cycle.nonStapleGoods = getGoods().filter(good => isGoodEnabled(good) && !good.tags.includes("stapleFood"));
        }
      },
      {
        id: "buildProductionIndex",
        tick: "production:buildIndex",
        run: c => {
          c.cycle.index = c.production.buildProductionIndex(c.cycle.nonStapleGoods!);
        }
      },
      {
        id: "reconcileStrategicLaborMarkets",
        tick: "production:strategicLabor",
        run: c => {
          c.cycle.strategicLaborMarkets = reconcileStrategicLaborMarkets(
            {
              markets: getMarkets(),
              burgs: getWorldContext().pack.burgs,
              goods: c.cycle.index!.goods,
              orders: getStrategicProcurementOrders()
            },
            getStrategicLaborMarkets()
          );
        }
      },
      { id: "setStrategicLaborMarkets", run: c => setStrategicLaborMarkets(c.cycle.strategicLaborMarkets!) },
      {
        id: "indexStrategicLaborMarkets",
        run: c => {
          c.cycle.strategicLaborMarketById = new Map(
            c.cycle.strategicLaborMarkets!.map(laborMarket => [laborMarket.marketId, laborMarket])
          );
        }
      },
      {
        id: "sortBurgs",
        run: c => {
          c.cycle.sortedBurgs = getWorldContext()
            .pack.burgs.filter(burg => burg.i && !burg.removed)
            .sort((a, b) => a.population! - b.population!);
        }
      },
      {
        id: "indexConstructionOperations",
        run: c => {
          c.cycle.constructionOperationByBurg = new Map(
            getConstructionOperations().map(operation => [operation.burgId, operation])
          );
        }
      },
      {
        id: "indexCraftEmployment",
        run: c => {
          c.cycle.craftWorkersByBurg = new Map(
            getCraftEmploymentRecords().map(record => [record.burgId, record.workers])
          );
        }
      },
      {
        id: "getBasicWorkersByBurg",
        run: c => {
          c.cycle.basicWorkersByBurg = getBasicWorkersByBurg(getWorldContext().pack.burgs);
        }
      },
      {
        id: "getChildLabourEquivalent",
        run: c => {
          c.cycle.childLabourEquivalent = getChildLabourEquivalent();
        }
      },
      {
        id: "indexCraftDomainEmployment",
        run: c => {
          c.cycle.craftDomainWorkersByKey = new Map(
            getCraftDomainEmploymentRecords().map(record => [
              craftDomainKey(record.burgId, record.domain),
              record.workers
            ])
          );
        }
      },
      // Purchase budgets must exist before the Burg loop; otherwise first-cycle production
      // would still depend on whichever Burg happens to run first after a legacy load.
      {
        id: "MerchantTradeCapital.ensureAllMarkets",
        moves: ["market", "tradeCapital", "burg"],
        tick: "production:merchantPurchaseCapital",
        run: () => MerchantTradeCapital.ensureAllMarkets()
      },
      // What a market owes its towns for consigned goods that have sold comes before new purchases,
      // shared pro-rata with rural payables due this month so carryover craft payables never drain
      // quarter-day grain or farm-good repayments ahead of payOutMarketSurplus(). The second
      // settlement of the month runs after household demand (monthlySettlement.ts).
      {
        id: "Markets.settleCraftConsignments",
        moves: ["market", "burg"],
        tick: "production:craftConsignments",
        run: () => Markets.settleCraftConsignments({ shareCashWithRuralPayables: true })
      },
      {
        id: "allocateMarketProcurementBudgets",
        run: c => {
          c.cycle.saleBudgetByBurg = allocateMarketProcurementBudgets(c.cycle.sortedBurgs!, getMarkets());
        }
      },
      // Flour has to exist before the burg loop bakes Bread. The draw is the tradeable
      // surplus only, so this month's household grain reserve is still in the ledger.
      {
        id: "settleMilling",
        moves: ["granary", "goods", "market", ...RIGHT_HOLDERS],
        tick: "production:milling",
        // The mills follow the settings and the years before they grind (grain-milling-methods.md §20).
        run: () => {
          refreshMillPlans();
          settleMilling();
        }
      },
      // Lords' households buy at their seat towns before the towns' own demand (docs/plan/lords-share.md §2.3).
      // Rent and tithe reach the lords and the church before the lords' households spend (lords-share.md §2.2).
      {
        id: "settleLordsDues",
        moves: ["ruralHousehold", ...RIGHT_HOLDERS],
        tick: "production:lordsDues",
        run: () => settleLordsDues()
      },
      {
        id: "spendLordPurses",
        moves: ["lordPurse", "urbanHousehold", "market", "goods", "granary"],
        tick: "production:lordHouseholds",
        run: () => withGrazingAllocationCache(() => spendLordPurses())
      }
    ]
  },
  {
    id: "burgLoop",
    moves: ["burg", "market", "state", "guild", "character", "urbanHousehold", "goods", "granary"],
    tick: "production:burgLoop",
    // Each market's textile orders are planned once for the whole loop (withTextileOrdersCache), in both paths.
    run: c => {
      const cycle = built(c);
      withTextileOrdersCache(() => {
        for (const burg of cycle.sortedBurgs) c.production.produceForBurg(burg, cycle);
      });
    },
    runAsync: c => withTextileOrdersCacheAsync(() => runBurgLoopIncrementally(c))
  },
  {
    id: "finishCycle",
    tick: "production:finishCycle",
    steps: [
      // Craft has had its turn at live animals (rennet, preserved food, the old tallow legs).
      // What is still walking is slaughtered before households buy it as a live head.
      {
        id: "settleSlaughter",
        moves: ["goods", "market", "urbanHousehold", "ruralHousehold"],
        tick: "production:slaughter",
        run: c => {
          c.slaughter = settleSlaughter();
        }
      },
      // Phase D: ensure merchant trade capital, then once per map seed inherited export-warehouse
      // stock (pre-start merchant inventory) before this cycle's global trade books more lots.
      // ensureAllMarkets ran in startCycle too; it only seeds a market that has no treasury yet, so
      // this second call covers a market that got none during the Burg loop (a no-op otherwise).
      {
        id: "merchantPrep",
        tick: "production:merchantPrep",
        steps: [
          {
            id: "MerchantTradeCapital.ensureAllMarkets",
            moves: ["market", "tradeCapital", "burg"],
            run: () => MerchantTradeCapital.ensureAllMarkets()
          },
          {
            id: "ExportStaging.seedInheritedExportWarehouseIfNeeded",
            moves: ["goods", "market", "tradeCapital"],
            // Seeding moves stock and capital only, so the routes are validated once for the whole pass.
            run: () =>
              Markets.withFrozenTradeRoutes(() =>
                ExportStaging.seedInheritedExportWarehouseIfNeeded((from, to, good) =>
                  Markets.getShippableTradeRoute(from, to, good)
                )
              )
          }
        ]
      },
      {
        id: "settlePomaceWineMarketProcessing",
        moves: ["goods"],
        tick: "production:pomaceWine",
        run: () => {
          for (const market of getMarkets()) settlePomaceWineMarketProcessing(market);
        }
      },
      // skipGlobalTrade: only the Preparing economy pass, when the user defers trade-route generation.
      {
        id: "Markets.runGlobalTrade",
        moves: ["market", "tradeCapital", "tradeEscrow", "urbanHousehold", "goods"],
        tick: "production:globalTrade",
        when: c => !c.skipGlobalTrade,
        run: () => Markets.runGlobalTrade(),
        runAsync: c =>
          Markets.runGlobalTradeIncrementally({ isCancelled: c.isCancelled, frameBudgetMs: c.frameBudgetMs })
      },
      {
        id: "Caravans.spawnFromDeals",
        // Departing cargo pays its carriers: towns and importing or exporting markets (carrier-freight-payment.md F2).
        moves: ["granary", "goods", "tradeCapital", "urbanHousehold", "market", "burg"],
        tick: "production:spawnCaravans",
        when: c => !c.skipGlobalTrade,
        run: () => Caravans.spawnFromDeals(getDeals()),
        runAsync: c =>
          Caravans.spawnFromDealsIncrementally(getDeals(), {
            isCancelled: c.isCancelled,
            frameBudgetMs: c.frameBudgetMs
          })
      },
      {
        id: "settleByproductExport",
        moves: ["goods", "market"],
        tick: "production:byproductExport",
        cancelCheckBefore: true,
        run: () => settleByproductExport()
      },
      {
        id: "settleSaltpeterImport",
        moves: ["goods"],
        tick: "production:saltpeterImport",
        run: () => settleSaltpeterImport()
      },
      {
        id: "settleLivestockFeed",
        moves: ["goods", "granary", "market", "ruralHousehold"],
        tick: "production:livestockFeed",
        run: () => settleLivestockFeed()
      },
      {
        id: "fillBurgsDemand",
        moves: ["goods", "market", "burg", "ruralHousehold"],
        tick: "production:fillDemand",
        run: c => c.production.fillBurgsDemand(built(c).sortedBurgs, built(c).index)
      },
      {
        id: "settleMarketMaintenance",
        moves: ["market", "urbanHousehold"],
        tick: "production:marketMaintenance",
        run: () => settleMarketMaintenance()
      },
      { id: "settleArmsTheft", moves: ["goods"], tick: "production:armsTheft", run: () => settleArmsTheft() },
      {
        id: "syncLedgers",
        tick: "production:syncLedgers",
        steps: [
          { id: "syncBurgMarketLedgers", run: () => syncBurgMarketLedgers() },
          // Garments are durable household purchases, not an ordinary Burg utility input. Settle their
          // market-wide (urban + rural) replacement demand after this cycle's production and trade.
          {
            id: "settleTextileHouseholdDemand",
            moves: ["goods", "market", "urbanHousehold", "ruralHousehold"],
            tick: "production:householdTextiles",
            run: c =>
              settleTextileHouseholdDemand((burgId, points) =>
                c.production.recordServiceEmployment(built(c), burgId, "textiles", points)
              )
          },
          // The farm families pay for their part (`householdGoodsPayment` countryside), the towns too with "pay";
          // otherwise the towns' treasuries may pay for the consigned goods their households took (`freeGoodsTownPayment`).
          {
            id: "settleFoodProcessingHouseholds",
            moves: ["goods", "market", "burg", "urbanHousehold", "ruralHousehold"],
            run: () => settleFoodProcessingHouseholds()
          },
          // Households replace their cauldrons and hearth iron from the rural wallet (docs/plan/iron-uses-1300.md §7.5).
          // The town and the state buy the nails and horseshoes their works wear out (same §7.5).
          // The parishes buy their village churches' lead from the tithe (mineral-earth-composition.md §13).
          {
            id: "settleIronwareHouseholds",
            moves: ["goods", "market", "urbanHousehold", "ruralHousehold", "lordPurse"],
            run: () => settleIronwareHouseholds()
          },
          {
            id: "settleIronwareBuyers",
            moves: ["goods", "market", "burg", "ruralHousehold", "state"],
            run: () => settleIronwareBuyers()
          },
          {
            id: "recordCarcassAndBreadWork",
            run: c => c.production.recordCarcassAndBreadWork(built(c), c.slaughter!)
          },
          // A0: record market×good demand / production estimate / trade / end stock for the year rollup.
          { id: "recordFlowCycleEnd", run: () => recordFlowCycleEnd() },
          // After enough flow samples, grow land fleets toward measured annual export slots.
          {
            id: "MerchantTransportAssets.topUpFleetsFromExportDemand",
            run: () => MerchantTransportAssets.topUpFleetsFromExportDemand()
          },
          {
            id: "setCraftEmploymentRecords",
            run: c =>
              setCraftEmploymentRecords(
                Array.from(built(c).craftWorkersByBurg.entries())
                  .filter(([, workers]) => workers > 0)
                  .map(([burgId, workers]) => ({ burgId, workers }))
              )
          },
          {
            id: "setCraftDomainEmploymentRecords",
            run: c => {
              const records: CraftDomainEmploymentRecord[] = [];
              for (const [key, workers] of built(c).craftDomainWorkersByKey) {
                if (workers <= 0) continue;
                const [burgId, domain] = parseCraftDomainKey(key);
                records.push({ burgId, domain, workers });
              }
              setCraftDomainEmploymentRecords(records);
            }
          }
        ]
      }
    ]
  }
];

export const Production = new ProductionModule();
