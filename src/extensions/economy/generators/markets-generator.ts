import Alea from "alea";
import { quadtree } from "d3-quadtree";
import FlatQueue from "flatqueue";
import { getLivestockDispatchTable } from "@/extensions/economy/context/cellTables";
import {
  getColdStorageDepots,
  getDeals,
  getEconomicMonth,
  getGoodCellColumn,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getMetallurgWorkOrders,
  getOrCreateCellFoodReserves,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getRailwayLinks,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext,
  recordCumulativeCellFoodHarvest,
  recordCumulativeCellFoodReserveOutput,
  setDeals,
  setMarketCellColumn,
  setMarkets,
  setStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { mapSetting } from "@/extensions/hostCore";
import type { Burg, ShipGoodName, ShipGoodStock } from "@/extensions/hostTypes";
import {
  SHIPBUILDING_MATERIAL_IDS,
  type ShipbuildingMaterialRequestResult,
  type ShipbuildingMaterialShortage,
  type ShipbuildingMaterials,
  type ShipbuildingOwner
} from "@/extensions/hostTypes";
import { getColors, getRandomColor, minmax, rn, TIME } from "@/extensions/hostUtils";
import { deliverConversionTimber } from "@/generators/landUse";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getMarketGenerationSpacing, getMarketSettings } from "@/simulation/marketSettings";
import { postMarketCash, postStateCash, setBurgCash, setMarketCash } from "./accounts";
import { WORKABLE_DAYS_PER_ADULT_PER_MONTH } from "./agriculturalLandUse";
import {
  creditHouseholdWealth,
  debitHouseholdWealth,
  getBurgMarketLedger,
  getHouseholdWealth,
  syncBurgMarketLedgers
} from "./burgMarketLedgers";
import { getWoolBarterExportDemand, getWoolBarterPortRoom } from "./byproductExport";
import { CaravanMovement } from "./caravanMovement";
import { getChilledFreshFoodExportUnits, planCellFoodRescue } from "./cellFoodRescue";
import type { CellFreshFoodInput } from "./cellFoodRescueTypes";
import { supplyRuralClay } from "./clayPits";
import { recordCraftIncome } from "./craftCredit";
import {
  calibratedReserveFactor,
  consumerCoverageForCategory,
  getCalibratedMonthlyLots,
  getGoodDemandCalibration,
  getTownStoneMonthlyTonnes,
  laborPointsForLots,
  recipesForIndustrialDemand
} from "./craftDemandCalibration";
import { observeCraftMoney } from "./craftMoneyObserver";
import { laborPeople } from "./craftScale";
import { getMarketPriceLevel, getMoneyPriceLevelForMarket } from "./currencySufficiency";
import { ExportStaging } from "./exportStaging";
import { getFarmToolsDemandByMarket } from "./farmToolsOrder";
import { withRegionalDemandShareCache } from "./faunaPopulation";
import type { FaunaCohorts } from "./faunaPopulationTypes";
import {
  CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT,
  isCellPressedDrink,
  isOrchardDrink,
  KILOGRAMS_PER_CHEESE_LOT
} from "./foodLots";
import { getRecipeCostChoice, hasViableFoodProcessingMargin } from "./foodProcessingEconomics";
import {
  ensureContainerCirculation,
  getFoodProcessingProductionHeadroom,
  getMarketDairyDemandPerHead,
  getMonthlyHouseholdDemand,
  getPricedSupply,
  recordCellFoodHarvest,
  recordCellFoodHouseholdConsumption,
  recordFoodMarketIntake,
  recordFoodProcessingConsumption,
  recordOrchardCaskFilling,
  recordWineCaskFilling,
  withMarketPeopleCache
} from "./foodProcessingLedger";
import { FARMGATE_PRICE_SHARE } from "./foodProduction";
import { getFellableWood, harvestWood, woodUnitsForCoverage } from "./forestStock";
import type { DemandCategory, Good } from "./goods-generator";
import {
  DEMAND_PRIORITY,
  DEMAND_TARGET_FACTORS,
  expandRecipeByproducts,
  GOODS_DATA,
  Goods,
  getCellFreshFoodHouseholdDemand,
  getFreshFoodProfile,
  isGoodEnabled,
  isMineOrFurnaceGood,
  isPreservedFoodGood
} from "./goods-generator";
import {
  recordAnnualCellStoreFlow,
  recordAnnualDemand,
  recordAnnualKeptWool,
  recordAnnualUnsold
} from "./goodsAnnualBalance";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { floorToRetailLot, getMarketTradeMinimumUnits, getRetailLotSize } from "./goodsTradeLots";
import { type GrainArbitrageFlow, type GrainTradeQuote, settleGrainArbitrage } from "./grainArbitrage";
import { getCraftDomainForGood } from "./guildKnowledgeTypes";
import { getMonthlyHouseholdFuelDemands, getWoodSupplyMonthKey } from "./heating";
import { applyFodderValue, applyHouseholdGoodValues } from "./householdGoodValues";
import {
  creditRuralHouseholdWealth,
  debitRuralHouseholdWealth,
  getRuralPopulationByMarket,
  moveFarmHoldings
} from "./householdWealth";
import { getHouseTimberShare, getHousingRecipe } from "./housingRecipes";
import { withGrazingAllocationCache } from "./husbandry";
import { type IncrementalBatchOptions, runBatchedYielding } from "./incrementalBatching";
import { getIronwareTradeDemandByMarket, getParishLeadDemandByMarket } from "./ironwareTradeDemand";
import { getFodderSeasonDemandLots } from "./livestockFeed";
import { HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR } from "./livestockHerdTargetPolicy";
import { isLuxuryValueDemandEnabled, luxuryBudgetByMarketTier, luxuryStockTarget } from "./luxuryDemand";
import { isLuxuryDemandGood, type LuxuryTier } from "./luxuryTiers";
import {
  absorbMarketHoldings,
  handOverLocalDeliveries,
  handOverTrade,
  hasMarketTrafficInFlight,
  marketTrafficInFlight,
  updateLowRuralWealthMonths
} from "./marketDissolution";
import {
  computeMarketGoodFlowBudget,
  TRADE_RESERVE_FACTOR as FLOW_TRADE_RESERVE_FACTOR,
  getDefaultMonthsOfCover
} from "./marketFlowBudget";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import { liquidateMarket, releaseMarketlessTowns } from "./marketLiquidation";
import { syncMarketManagers } from "./marketManagers";
import {
  applyMarketPressure,
  CUSTOMER_PRICE_DIGITS,
  customerBuyPrice,
  getPriceFloor,
  getRawGoodTargetPrice,
  getWarPriceModifier,
  HARVEST_BYPRODUCTS,
  hasSettledPrice,
  isPricedByHouseholdDemand,
  isStockPricedByproduct,
  LAPLACE_PRICE_SMOOTHING,
  MARKET_MARGIN,
  NARROW_MARGIN_MARKUP_SHARE,
  NARROW_MARGIN_MATERIAL_SHARE,
  NARROW_MARGIN_TOLL_BUFFER,
  PRICE_CEILING_FACTOR,
  PRICE_FLOOR_FACTOR,
  QUARRY_STOCK_MONTHS,
  SLAUGHTER_BYPRODUCTS
} from "./marketPricing";
import { buyMarketGoods, getMarketGood, type MarketPurchaseOptions } from "./marketPurchases";
import { consumeForSmelting } from "./marketStockConsumption";
import type { Deal, Market, TradeRouteSegment } from "./marketTypes";
import {
  forgetLapsedRumours,
  hearPriceGapRumour,
  housesPresentIn,
  knownPrice,
  recordMarketPriceSnapshot,
  seedForeignFactories,
  seedMerchantBranches
} from "./merchantIntelligence";
import {
  explainMarketTradeRefusal,
  getOrganizationMaxTradeDays,
  getTradeCargo,
  HIGH_VALUE_MAX_TRADE_DAYS,
  isMarketTradePermitted
} from "./merchantOrganizations";
import {
  getImporterPurchaseRoom,
  getUncommittedTradeCapital,
  isLongDistanceTradeEnabled,
  MerchantTradeCapital
} from "./merchantTradeCapital";
import { LAND_HIRE_FREIGHT_MULTIPLIER, MerchantTransportAssets } from "./merchantTransportAssets";
import { MerchantYardMaterials } from "./merchantYardMaterials";
import { getMercurialTherapyTradeDemand } from "./mercurialTherapySupply";
import { getOreAndIngotWorksByMarket } from "./mineralResources";
import { moveProvisionsToNewMarkets } from "./newMarketProvisions";
import { noWriteOffs, payRemovedTown, reportWriteOffs } from "./orphanedAssets";
import { addCraftClaim, craftClaims, ensureCraftClaims, readClaim, settlePayables, writeClaim } from "./payables";
import { getPeatGood } from "./peatFuel";
import { supplyRuralPeat } from "./peatSupply";
import { recordPortHullWait } from "./portHullWaits";
import { expectedPortStorageUnitCost } from "./portWarehouses";
import { applyPriceElasticity, relaxMarketPrice, roundMarketPrice } from "./priceElasticity";
import {
  getRuralCellPopulation,
  getRuralLiveAnimalContributions,
  getRuralProductionContributions,
  getSeasonalFoodProductionMultiplier
} from "./production-utils";
import { addWholesaleGoodStock, getRetailLocalityMultiplier } from "./retailInventory";
import {
  cheapestContainerChoiceCosts,
  getContainerSetPerLot,
  getContainerYieldCap,
  isDrinkContainer,
  isReturnableDrink,
  planContainerDraw,
  recordContainerFilling
} from "./returnableContainers";
import { seaDeparturePortBurgId } from "./seaRoutePorts";
import {
  getShipwrightWagePerPersonMonth,
  noteShipwrightWagePayment,
  SHIPWRIGHT_WAGES_CHANNEL
} from "./shipwrightWages";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";
import { SmelterOreDemand } from "./smelterOreDemand";
import { START_LINE_STOCK_GOODS, seedStartLineStock, takeStartLineStockPending } from "./startLineStock";
import { creditStockOwner, payForDrawnStock, payForStockDraw, type StockDrawPayer } from "./stockDrawPayment";
import { postStock, setStock } from "./stockMoves";
import {
  getMarketTextileDemandProfile,
  getTextileMarketOrders,
  invalidateTextileDemandCache,
  type TextileMarketOrders
} from "./textileDemand";
import {
  getMonthlyTownSoapDemand,
  isTownSoapDemandGood,
  isTownSoapEnabled,
  isTownSoapGood,
  type TownSoapGood
} from "./townSoap";
import { getGoodCargoSlotsPerUnit, getRouteCargoSlotsPerUnit } from "./tradeCargo";
import { TradeLogisticsSettings } from "./tradeLogisticsSettings";
import {
  estimateSpeculativeTrade,
  getCaravanMaintenanceCost,
  getNetTradeProfit,
  getRouteMaxTemperatureC,
  getSeaFreightShare,
  getTradeAccountingPeriodDays,
  getTransportCost,
  isGoodTradePermittedForShipment,
  MIN_TRADE_PROFIT
} from "./tradeOpportunityEstimator";
import { choosePaymentTerms } from "./tradePaymentTerms";
import { getInboundTradeUnits, getPipelineExtraDays, TRADE_CYCLE_DAYS } from "./tradePipeline";
import { calculateRouteDurationDays, getRouteDistanceKm, getRouteDistanceMapUnits } from "./tradeRouteDuration";
import { TradeRoutePlanner } from "./tradeRoutePlanner";
import { maxWaitDaysForRoute } from "./tradeSailSchedule";
import { getSeaFreightObserver, getTradeReserveObserver, getTradeStageObserver } from "./tradeStageObserver";
import {
  buildTransportRoom,
  ownLandRoomSlots,
  seaClosedForBooking,
  seaRoomSlots,
  type TransportRoom,
  takeTransportRoom,
  transportRoomSlots
} from "./tradeTransportRoom";
import { TransportAssetOrders } from "./transportAssetOrders";
import { getUrbanCraftCapacityRecords } from "./urbanCraftCapacity";
import { getWoolExportPortIds, getWoolExportPrice, isWoolCoinSettlementEnabled } from "./woolExport";
import { setWoolPortReach } from "./woolHerdBalance";

/** A cask, pot or bottle a drink goes out in (returnableContainers.ts). */
function isDrinkContainerId(goodId: number): boolean {
  return isDrinkContainer(Goods.get(goodId)?.name ?? "");
}

/**
 * Rural woodcutters sell what the market draws down, not what the forest could give: they keep
 * this many months of the market's smoothed Wood draw in stock (docs/plan/farm-labour-calibration.md §19).
 */
export const WOOD_STOCK_COVER_MONTHS = 6;
/** EWMA weight of one month's measured Wood draw. */
export const WOOD_DRAW_SMOOTHING = 1 / 6;
/**
 * Most of a market territory's standing forest its rural people can fell in one month (1%, up to
 * 12% a year): the forest near the villages goes first, and demand beyond it is short or imported
 * (docs/plan/farm-labour-calibration.md §22).
 */
export const RURAL_MONTHLY_FELLING_SHARE = 0.01;
/**
 * Wood a year per 1,000 rural residents of all-timber houses to repair and rebuild their houses
 * and barns (0.25 m³ a head: a farmstead of 40–60 m³ rebuilt every 20–50 years for five people)
 * and their fences, poles and hurdles (0.15 m³), cut by themselves: 0.4 m³ = 0.04 units a head
 * (docs/plan/farm-labour-calibration.md §21.2, §22).
 */
export const RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL = 40;

/** Extra import-reserve share per point of burg warIntensity for military/essential goods. */
export const WARTIME_TRADE_RESERVE_PER_INTENSITY = 0.5;

/** Military and essential goods are hoarded in wartime; luxury/strategic are not. */
export function isWartimeImportDemandGood(good: Pick<Good, "warEconomyType" | "name" | "tags">): boolean {
  const warType = good.warEconomyType ?? GOODS_DATA.find(candidate => candidate.name === good.name)?.warEconomyType;
  return warType === "military" || warType === "essential" || Boolean(good.tags?.includes("military"));
}

export function wartimeTradeReserveMultiplier(
  intensity: number,
  good: Pick<Good, "warEconomyType" | "name" | "tags">
): number {
  if (!(intensity > 0) || !isWartimeImportDemandGood(good)) return 1;
  return 1 + intensity * WARTIME_TRADE_RESERVE_PER_INTENSITY;
}

/** Returns the outputs accompanying a cell-local recipe conversion. */
export function getCommercialRecipeByproducts(
  outputGood: Pick<Good, "recipes" | "byproducts">,
  sourceGoodId: number,
  sourceInputPerOutput: number,
  outputUnits: number
): { goodId: number; units: number }[] {
  if (outputUnits <= 0 || !outputGood.recipes?.length || !outputGood.byproducts?.length) return [];
  const recipeIndex = outputGood.recipes.findIndex(recipe => recipe[sourceGoodId] === sourceInputPerOutput);
  if (recipeIndex < 0) return [];
  return expandRecipeByproducts(outputGood.byproducts, recipeIndex, outputUnits);
}

interface MarketTradeRoute {
  /** Octile distance between the market centres, map units and km: speculation premium, dispatch and loading wait. */
  distance: number;
  distanceKm: number;
  /** Length of the route's legs in km: what freight is charged on (docs/plan/freight-per-km.md §3). */
  freightKm: number;
  durationDays: number;
  segments: TradeRouteSegment[];
  /** Hottest cell temperature (°C) the route passes through; see getRouteMaxTemperatureC. */
  maxTemperatureC: number | undefined;
}

type MarketTradeRoutes = Record<number, Record<number, MarketTradeRoute>>;

type MarketGoodTotals = Map<number, number>;
/** Market → collection Burg (0 when none exists) → Good → units. */
type RuralTotalsByMarket = Map<number, Map<number, MarketGoodTotals>>;
/** State → collection Burg (0 when none exists) → Good → monthly units. */
type FoodTotalsByState = Map<number, Map<number, Map<number, number[]>>>;
type WoodContribution = { marketId: number; collectionBurgId: number; goodId: number; amount: number };
type FreshFoodContribution = {
  cellId: number;
  marketId: number;
  collectionBurgId: number;
  goodId: number;
  monthlyUnits: number[];
};
type RuralWoodPlan = {
  market: Market;
  potential: number;
  ruralFuelDemand: number;
  ruralBuildingDemand: number;
  fuelLeft: number;
  saleLeft: number;
  ruralFuelWood: number;
  marketWood: number;
  clearanceBurned: number;
  smoothedDraw: number;
};
type RuralProductionIndex = {
  populationSnapshotPeriod: string;
  standard: RuralTotalsByMarket;
  food: Map<number, FoodTotalsByState>;
  woodByCell: Map<number, WoodContribution[]>;
  /** Annual rural building timber by market (RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL). */
  buildingTimberByMarket: Map<number, number>;
  freshFood: FreshFoodContribution[];
};

function getMarketDistanceMapUnits(source: Pick<Burg, "x" | "y">, target: Pick<Burg, "x" | "y">): number {
  const dx = Math.abs(source.x - target.x);
  const dy = Math.abs(source.y - target.y);
  return dx > dy ? dx + 0.414 * dy : dy + 0.414 * dx;
}

interface MarketTradeOpportunity {
  exporter: Market;
  importer: Market;
  reserveExporter: number;
  reserveImporter: number;
  transportCost: number;
  /** Warehouse rent a unit is expected to pay in port before it sails; not freight (§10.20). */
  portStorageCost: number;
  exporterTaxPerUnit: number;
  importerDutyPerUnit: number;
  units: number;
  unitProfit: number;
  /** Quoted prices the trading house believes from its letters (merchantIntelligence.ts). */
  knownExporterPrice?: number;
  knownImporterPrice?: number;
  /** Net of the route's shared maintenanceCost (see routeKey/isRouteViable below). */
  totalProfit: number;
  distance: number;
  distanceKm: number;
  durationDays: number;
  maintenanceCost: number;
  routeSegments: TradeRouteSegment[];
  /** A State Metallurg order funds this route even when its commercial margin is small. */
  stateProcurement: boolean;
  targetSalePrice?: number;
}

/**
 * Same exporter/importer market pair shares one caravan and pays `maintenanceCost` once,
 * regardless of how many distinct goods ride along (see runGlobalTrade's route-viability pass).
 */
/**
 * Goods a market without works for them buys in, and whose price is held at what bringing them costs
 * (docs/plan/arms-stockpile.md §9.13 H15): the iron ingots, and the copper, tin and lead ingots, whose market's
 * monthly demand is a fraction of the price ratio's smoothing (`LAPLACE_PRICE_SMOOTHING`, 5 t), so an empty market
 * priced them at their value and no trade carried them (docs/plan/mineral-earth-composition.md §14, Decision 17A).
 * Not silver and gold: the mint takes them at their value.
 */
const LANDED_COST_FLOOR_GOODS: ReadonlySet<string> = new Set(["Iron Ingot", "Copper Ingot", "Tin Ingot", "Lead Ingot"]);

/**
 * Whether a market's exports of a mine or furnace good count in its next pricing demand (docs/plan/iron-supply.md
 * §16.5 option J): for an ore or ingot only where the market has a mine or furnace for it
 * (`getOreAndIngotWorksByMarket()`, docs/plan/iron-distribution.md §5 J1); other minerals (salt, coal, clay...) have
 * other makers and keep the rule as it was.
 */
function isExportDemandCounted(good: Pick<Good, "name" | "tags">, works: ReadonlySet<string> | undefined): boolean {
  if (!good.tags.some(tag => tag === "ore" || tag === "ingot")) return true;
  return works?.has(good.name.toLowerCase()) ?? false;
}

function tradeRouteKey(exporterId: number, importerId: number): string {
  return `${exporterId}-${importerId}`;
}

/** Freight per cargo slot on a route, and its sea legs' share, for the sea-freight observer. */
function seaFreightOf(freightPerSlot: number, routeSegments: readonly TradeRouteSegment[]) {
  return { freightPerSlot, seaFreightPerSlot: freightPerSlot * getSeaFreightShare(routeSegments) };
}

/** Shared setup computed once per runGlobalTrade()/runGlobalTradeIncrementally() pass. */
interface GlobalTradeContext {
  goods: Good[];
  consumerDemandFactors: number[];
  industrialDemandFactors: number[];
  /** Unfinished State armory orders, indexed by destination market then finished Good. */
  strategicDemandByMarket: Map<number, Map<number, number>>;
  populationByMarket: number[];
  textilePopulationByMarket: number[];
  textileOrdersByMarket: Map<number, TextileMarketOrders>;
  mapDiagonal: number;
  tradeReserveFactor: number;
  travelRoutes: MarketTradeRoutes;
  /**
   * Luxury budget per market and price tier when the value demand is on
   * (docs/plan/luxury-value-demand.md §3.5); null keeps the unit-count luxury demand.
   */
  luxuryBudgets: Map<number, Record<LuxuryTier, number>> | null;
  /**
   * Cash each importing market can still pay for cargo when it is paid for
   * (docs/plan/long-distance-merchant-reach-capital.md §5.1); null when cargo is not paid for.
   */
  importerPurchaseRoom: Map<number, number> | null;
  /** Long-distance reach rules (long-distance-merchant-reach-capital.md §4) are on. */
  longDistanceTrade: boolean;
  /** What each exporter's fleet can still carry this cycle (long-distance-merchant-reach-capital.md §17). */
  transportRoom: TransportRoom;
  /**
   * Units already on the way to each market, by market and good id (`getInboundTradeUnits()`): an importer orders
   * its target less its stock and these (docs/plan/iron-distribution.md §5 J-1.6 step 3, option R1).
   */
  inboundTrade: Map<number, Map<number, number>>;
  /** Days of demand beyond the reserve an importer holds for cargo on each route (`getPipelineExtraDays()`), by route key. */
  pipelineExtraDays: Map<string, number>;
  /**
   * The wool stock each port market takes in for the foreign buyers: its own months of demand and the wool the buyers
   * take this month and the inland keep (`getWoolBarterPortRoom`), Infinity where they take all offered. The inland
   * markets' surplus goes there by the ordinary trade (docs/plan/labor-per-good.md §10.23 の3).
   */
  woolPortStockTargets: Map<number, number>;
  /**
   * Merchant production orders (docs/plan/merchant-production-orders.md), null when off: the spare
   * town workshop labour each market's orders may still take, and the goods' average recipe cost.
   */
  merchantOrders: { spareLabor: Map<number, number>; avgBaseCost: number[]; populationRate: number } | null;
}

/** Goods the merchants order from towns with spare hands for short markets (merchant-production-orders.md §2.4). */
const MERCHANT_ORDER_GOODS: ReadonlySet<string> = new Set([
  "Wool Cloth",
  "Wool Garments",
  "Undyed Wool Cloth",
  "Undyed Wool Garments",
  "Garments",
  "Linen Garments",
  "Ramie Garments",
  "Wool Blankets"
]);

export type { Deal, Market } from "./marketTypes";

/** The age split of the part of a dispatch that went to market; the household ate the rest. */
function shareCohorts(cohorts: FaunaCohorts | null | undefined, share: number): FaunaCohorts | undefined {
  if (!cohorts) return undefined;
  if (share === 1) return cohorts;
  return { young: cohorts.young * share, breeding: cohorts.breeding * share, old: cohorts.old * share };
}

/**
 * Labour, in population points, to process one lot of a fresh food in its cell. The vine and orchard
 * fruits take their adult work days a lot (CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT) over a month of
 * workable days; the rest keep the catalogue value.
 */
export function getCellFoodProcessingLabourPerUnit(
  goodName: string,
  catalogueLabourPerUnit: number,
  populationRate: number
): number {
  // Milk's catalogue labour (0.08 population points a lot) was 80 person-months for 1,000 L, so a cell
  // could handle a fifth of its milk; cheese-making days a lot come from settings (dairy-supply-use.md §7).
  const days =
    goodName === "Milk"
      ? getMarketSettings().cheeseMakingDaysPerMilkLot
      : CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT[goodName];
  if (days === undefined) return catalogueLabourPerUnit;
  return days / (WORKABLE_DAYS_PER_ADULT_PER_MONTH * Math.max(1, populationRate || 1));
}

export class MarketsModule {
  private get worldContext() {
    return getWorldContext();
  }

  /** Worst-case commercial loading wait, included in fresh cargo's shelf-life check. */
  /**
   * The route between two markets when `good` survives the trip and the wait for a sailing on it
   * (the cargo rule of global trade), else null. Used to stock the start-of-map export warehouse.
   */
  getShippableTradeRoute(
    sourceMarketId: number,
    targetMarketId: number,
    good: Good
  ): { durationDays: number; distanceKm: number } | null {
    const route = this.getCachedMarketTradeRoutes()[sourceMarketId]?.[targetMarketId];
    if (!route || !Number.isFinite(route.durationDays)) return null;
    const permitted = isGoodTradePermittedForShipment(
      good,
      route.durationDays,
      this.getExpectedLoadingWaitDays(route),
      route.segments,
      route.maxTemperatureC
    );
    return permitted ? { durationDays: route.durationDays, distanceKm: route.distanceKm } : null;
  }

  private getExpectedLoadingWaitDays(route: Pick<MarketTradeRoute, "segments" | "distanceKm">): number {
    const logistics = TradeLogisticsSettings.getOptions();
    return maxWaitDaysForRoute(route.segments, route.distanceKm, {
      maxWaitDaysLand: logistics.maxWaitDaysLand,
      maxWaitDaysSea: logistics.maxWaitDaysSea,
      maxWaitDaysShortSea: logistics.maxWaitDaysShortSea,
      shortSeaDistanceKm: logistics.shortSeaDistanceKm
    });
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

  /**
   * The exporter's tax on a trade between two markets, as a share of its price. Within one state the
   * cargo pays the tolls of the towns and bridges on the way (`domesticTradeToll`), not the state's sales
   * tax: c.1300 market tolls, murage and pontage seldom came to more than about 1% of the goods' value
   * each (docs/plan/wool-domestic-trade.md §2). Across a border the exporter's state charges its sales tax.
   */
  private getTradeExportTax(
    exporterCenter: { state?: number } | undefined,
    importerCenter: { state?: number } | undefined
  ): number {
    const exporterStateId = exporterCenter?.state || 0;
    if (!exporterStateId) return 0;
    if (exporterStateId === (importerCenter?.state || 0))
      return Math.min(getMarketSettings().domesticTradeToll, this.getSalesTax(exporterCenter!));
    return this.getSalesTax(exporterCenter!);
  }

  /**
   * Import duty the importer's state charges on this trade — 0 whenever the trade is domestic
   * (both center burgs belong to the same state, including both neutral/unclaimed). Unlike
   * `getSalesTax`, which taxes every sale regardless of who the buyer is, a duty only exists at
   * a border: taxing a state's own internal inter-market trade as if it were foreign would be
   * backwards. docs/plan/economy-coupling-audit.md L10.
   */
  private getImportDuty(
    exporterCenter: { state?: number } | undefined,
    importerCenter: { state?: number } | undefined
  ): number {
    const exporterStateId = exporterCenter?.state || 0;
    const importerStateId = importerCenter?.state || 0;
    if (!importerStateId || importerStateId === exporterStateId) return 0;
    return this.worldContext.pack.states?.[importerStateId]?.importDuty ?? 0;
  }

  private marketById: Market[] = [];
  private tradeRouteCache: { key: string; durationKey: string; routes: MarketTradeRoutes } | null = null;
  /** Routes held by withFrozenTradeRoutes; their inputs cannot change inside its callback. */
  private frozenTradeRoutes: MarketTradeRoutes | null = null;
  private ruralProductionIndex: RuralProductionIndex | null = null;
  /** Wool the dealers may buy this month for other markets' families, by market (wardrobe-fibre-mix.md §8). */
  private woolDealerRoom = new Map<number, number>();
  /** Port markets whose wool the foreign buyers take (docs/plan/wool-export.md). */
  /** Wool each port market holds beyond its own months of demand for the barter and the inland keep (getWoolBarterPortRoom). */
  private woolPortRoom = new Map<number, number>();
  /** The most each market pays the farms for a lot of wool this month (getWoolIntakeCaps). */
  private woolIntakeCaps = new Map<number, number>();
  /**
   * Port markets whose wool this pricing set at the foreign buyers' export ceiling: the local trade bias leaves
   * them there (labor-per-good.md §10.16).
   */

  /** Returns the current market stock for the three ship-class Goods. */
  getShipGoodStock(marketId: number): ShipGoodStock | undefined {
    const market = this.get(marketId);
    if (!market) return undefined;

    const stock = {} as Record<ShipGoodName, number>;
    for (const name of ["Sloop", "Caravel", "Galleon"] as const) {
      const good = getGoods().find(candidate => candidate.name === name);
      if (!good || !isGoodEnabled(good)) return undefined;
      stock[name] = market.goods[good.i]?.stock ?? 0;
    }
    return stock;
  }

  /**
   * Adds a finished generic hull to the local market's ship-class Good stock. The market buys her at
   * its price of the yard town's households, who paid for her materials; without the cash for her
   * she stays at the yard (docs/plan/unpaid-payments.md §3.5).
   */
  addSurplusShipStock(
    marketId: number,
    shipClassId: string,
    yardBurgId?: number
  ): "fulfilled" | "noMarket" | "missingGood" | "insufficientFunds" {
    const market = this.get(marketId);
    if (!market) return "noMarket";

    const goodName = { sloop: "Sloop", caravel: "Caravel", galleon: "Galleon" }[shipClassId];
    if (!goodName) return "missingGood";
    const good = getGoods().find(candidate => candidate.name === goodName);
    const marketGood = good ? market.goods[good.i] : undefined;
    if (!good || !marketGood || !isGoodEnabled(good)) return "missingGood";
    const price = rn(Math.max(0, marketGood.price), 2);
    if (yardBurgId !== undefined && price > 0) {
      market.marketTreasury ??= { balance: 0 };
      if (market.marketTreasury.balance + 0.000001 < price) return "insufficientFunds";
      postMarketCash(market.marketTreasury, -price, "shipbuilding.surplusSale");
      creditHouseholdWealth(yardBurgId, price, "shipbuilding.surplusSale");
    }

    postStock(marketGood, good.i, 1, "shipbuilding.surplusHull", 2);
    recordGoodFlow({ direction: "source", category: "burgCraft", goodId: good.i, units: 1, marketId });
    return "fulfilled";
  }

  /** Adds material extracted by a mine before monthly market-price calculation. */
  addMineSupply(
    marketId: number,
    goodId: number,
    amount: number,
    category: "mineSupply" | "smelterSupply" | "clearanceSupply" = "mineSupply"
  ): number {
    const market = this.get(marketId);
    const good = Goods.get(goodId);
    if (!market || !good || !isGoodEnabled(good) || amount <= 0) return 0;
    const supplied = rn(amount, 4);
    const marketGood = this.getMarketGood(market, good);
    postStock(marketGood, goodId, supplied, "mine.supply", 4);
    recordGoodFlow({ direction: "source", category, goodId, units: supplied, marketId });
    return supplied;
  }

  /** Adds refined material from a smelter before monthly market-price calculation. */
  addSmelterSupply(marketId: number, goodId: number, amount: number): number {
    return this.addMineSupply(marketId, goodId, amount, "smelterSupply");
  }

  /**
   * Smelters consume a bounded share of local Ore stock so markets keep material
   * available for trade while refining capacity is developing.
   */
  consumeForSmelting(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    stockShare: number,
    category: "smelting" | "construction" = "smelting",
    payer?: StockDrawPayer
  ): number {
    return consumeForSmelting(marketId, goodId, requestedUnits, stockShare, category, payer);
  }

  /**
   * Masons/carpenters draw a bounded share of local Stone/Wood stock, mirroring
   * consumeForSmelting (docs/plan/urban-construction-industry.md §3.3). The town's households pay the
   * market's buying price for what is drawn, and only what they can afford is drawn
   * (docs/plan/market-stock-draw-payments.md §3.1).
   */
  consumeForConstruction(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    stockShare: number,
    payerBurgId: number
  ): number {
    return this.consumeForSmelting(marketId, goodId, requestedUnits, stockShare, "construction", {
      kind: "burg",
      burgId: payerBurgId
    });
  }

  /**
   * Removes no more than one fifth of a metal's local stock for state minting.
   * The cap leaves a market reserve for private trade and production; the caller
   * records the resulting currency in its own ledger rather than creating Coins Good stock.
   */
  consumeForMint(marketId: number, goodId: number, requestedUnits: number): number {
    const market = this.get(marketId);
    const marketGood = market?.goods[goodId];
    if (!marketGood || requestedUnits <= 0) return 0;
    const consumed = rn(Math.min(requestedUnits, marketGood.stock * 0.2), 4);
    if (consumed <= 0) return 0;
    setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), "mint.draw");
    recordGoodFlow({ direction: "sink", category: "minting", goodId, units: consumed, marketId });
    return consumed;
  }

  /**
   * State armories may draw from a market, but retain two thirds of each stock
   * for civilian workshops and trade. The caller records any shortage in its
   * military-resource ledger. With a `payer` (the State) the draw is bought at the market's buying
   * price, as far as the treasury goes (docs/plan/market-stock-draw-payments.md §3.4).
   */
  consumeForMilitary(marketId: number, goodId: number, requestedUnits: number, payer?: StockDrawPayer): number {
    const market = this.get(marketId);
    const marketGood = market?.goods[goodId];
    const good = Goods.get(goodId);
    if (!market || !marketGood || !good || requestedUnits <= 0) return 0;
    let consumed = rn(Math.min(requestedUnits, marketGood.stock / 3), 4);
    if (consumed <= 0) return 0;
    if (payer) consumed = payForStockDraw(market, good, consumed, payer, "military.supplies");
    if (consumed <= 0) return 0;
    setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), "military.draw");
    recordGoodFlow({ direction: "sink", category: "military", goodId, units: consumed, marketId });
    return consumed;
  }

  /**
   * Delivers finished Goods to an accepted Metallurg work order. It shares the armory's
   * conservative stock cap so an order cannot drain the market before civilian demand and trade.
   * The caller selects the accounting category: state armories are military; urban Tool work is
   * ordinary Burg demand. The order's owner (the State, or the town's households) buys what it draws
   * at the market's buying price, as far as its money goes (docs/plan/market-stock-draw-payments.md §3.3).
   */
  consumeForMetallurg(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    category: "military" | "burgDemand",
    payer?: StockDrawPayer
  ): number {
    const market = this.get(marketId);
    const marketGood = market?.goods[goodId];
    const good = Goods.get(goodId);
    if (!market || !marketGood || !good || requestedUnits <= 0) return 0;
    let consumed = rn(Math.min(requestedUnits, marketGood.stock / 3), 4);
    if (consumed <= 0) return 0;
    if (payer) consumed = payForStockDraw(market, good, consumed, payer, "metallurg.purchase");
    if (consumed <= 0) return 0;
    setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - consumed), 4), "metallurg.draw");
    recordGoodFlow({ direction: "sink", category, goodId, units: consumed, marketId });
    return consumed;
  }

  /**
   * Buys up to `requestedUnits` of a Good from local market stock at the going customer price,
   * capped by available stock, `budget`, and (optionally) `maxStockShare`. Unlike
   * consumeForSmelting/consumeForMilitary (free draws recorded elsewhere), this spends real money
   * and reports the cost so the caller can debit its own account (e.g. MarketTreasury.balance in
   * AgTechInvestment.settleAnnual — docs/plan/rural-agtech-investment.md §3.3). Charges no
   * Deal/tax; this is capital investment by the market itself, not a Burg purchase.
   *
   * `maxStockShare` (0..1, default 1 — every existing caller predates this parameter and keeps its
   * exact prior behavior by omitting it) caps the draw to that fraction of CURRENT stock, the same
   * "leave the rest for other consumers" idea consumeForConstruction/consumeForMint/
   * consumeForMilitary/consumeForMetallurg already apply to their own free draws below. Pass it
   * whenever this Good already has another, more established consumer sharing the same market
   * stock with no coordination between the two — e.g. urbanWaterModernTreatment.ts's Alum/Lime
   * purchases, which would otherwise be able to exhaust a market's entire Lime stock ahead of
   * constructionEmployment.ts's Roman Concrete manufacturing (or vice versa) purely by which one's
   * settle step happens to run first in a given cycle.
   */
  consumeForMarketInvestment(
    marketId: number,
    goodId: number,
    requestedUnits: number,
    budget: number,
    maxStockShare: number = 1
  ): { units: number; cost: number } {
    const market = this.get(marketId);
    const marketGood = market?.goods[goodId];
    const good = Goods.get(goodId);
    if (!market || !marketGood || !good || !isGoodEnabled(good) || requestedUnits <= 0 || budget <= 0) {
      return { units: 0, cost: 0 };
    }

    const price = this.customerBuyPrice(marketGood.price, market.centerBurgId, goodId);
    if (price <= 0) return { units: 0, cost: 0 };

    const affordableUnits = budget / price;
    const stockCap = marketGood.stock * Math.min(1, Math.max(0, maxStockShare));
    const units = rn(Math.min(requestedUnits, stockCap, affordableUnits), 4);
    if (units <= 0) return { units: 0, cost: 0 };

    const cost = rn(units * price, 2);
    setStock(marketGood, goodId, rn(Math.max(0, marketGood.stock - units), 4), "market.investment");
    recordGoodFlow({ direction: "sink", category: "marketInvestment", goodId, units, marketId });
    // The market sold the goods: the buyer's money reaches its cash (docs/plan/money-supply-mint.md §4.2).
    const treasury = market.marketTreasury ?? { balance: 0 };
    postMarketCash(treasury, cost, "market.investmentSale");
    market.marketTreasury = treasury;
    return { units, cost };
  }

  generate(regenerate: boolean = false): Market[] {
    TIME && console.time("generateMarkets");
    this.invalidateTradeRouteCache();
    this.invalidateRuralProductionCache();
    if (!regenerate) Math.random = Alea(this.worldContext.seed);
    const markets = this.createMarkets();
    this.expandMarkets(markets);

    setMarkets(markets);
    setDeals([]);
    MerchantTransportAssets.clear();
    TransportAssetOrders.clear();
    MerchantYardMaterials.clear();
    SmelterOreDemand.clear();
    ShipyardPriceDemand.clear();
    // Market ids are regenerated together with territories, so a cohort tied to a
    // previous market map must not be reused for a different settlement network.
    setStrategicLaborMarkets([]);
    syncMarketManagers(markets);
    syncBurgMarketLedgers(markets);

    TIME && console.timeEnd("generateMarkets");
    return markets;
  }

  /**
   * Frontier-style maps keep political control on small homelands. The merchants
   * who opened those homelands stay with the polity: one market per state, and
   * the market's catchment is exactly the state's governed land.
   */
  usesStateBoundedTerritories(): boolean {
    const pattern = this.worldContext.options?.initialSettlementPattern;
    return pattern === "frontier" || pattern === "marches" || pattern === "scattered";
  }

  /**
   * Frontier merchants stay with their polity. A missing or foreign state id is
   * not a domestic pair, even when a river happens to connect two capitals.
   */
  isDomesticTradePair(source: Pick<Burg, "state" | "cell">, target: Pick<Burg, "state" | "cell">): boolean {
    if (!this.usesStateBoundedTerritories()) return true;
    const states = this.worldContext.pack.cells.state;
    const sourceState = source.state || states?.[source.cell] || 0;
    const targetState = target.state || states?.[target.cell] || 0;
    return sourceState > 0 && sourceState === targetState;
  }

  /**
   * Re-stamps every claimed cell onto its state's market. Returns true when any
   * cell or burg assignment changed, so callers can rebuild rural caches.
   */
  syncStateBoundedTerritories(): boolean {
    if (!this.usesStateBoundedTerritories()) return false;
    const markets = getMarkets();
    if (!markets.length) return false;

    const previous = getMarketCellColumn();
    this.indexMarkets(markets);
    const next = this.assignMarketsToStateTerritories(markets);
    const changed = previous.length !== next.length || previous.some((marketId, cellId) => marketId !== next[cellId]);
    if (changed) {
      moveFarmHoldings(previous, next);
      moveProvisionsToNewMarkets(previous, next);
      this.invalidateRuralProductionCache();
    }
    return changed;
  }

  private createMarkets(): Market[] {
    this.marketById = [];
    const markets = this.planMarketCenters().map((burgId, index) => this.makeEmptyMarket(index + 1, burgId));
    for (const market of markets) this.marketById[market.i] = market;
    const colors = getColors(markets.length);
    markets.forEach((m, i) => {
      m.color = colors[i];
    });
    return markets;
  }

  /**
   * The centre towns of a new market network, in the order their markets are numbered: one per State, or the
   * towns spaced by score (drawing on Math.random). Writes nothing.
   */
  planMarketCenters(): number[] {
    return this.usesStateBoundedTerritories() ? this.planOneCenterPerState() : this.planSpacedCenters();
  }

  private planOneCenterPerState(): number[] {
    const { burgs, states } = this.worldContext.pack;
    const centers: number[] = [];

    for (const state of states ?? []) {
      if (!state?.i || state.removed) continue;
      const capital = burgs[state.capital];
      const center =
        capital?.i && !capital.removed
          ? capital
          : burgs.find(burg => burg.i && !burg.removed && burg.state === state.i);
      if (!center?.i) continue;
      centers.push(center.i);
    }

    return centers;
  }

  private planSpacedCenters(): number[] {
    // Score each burg by population; capitals and ports are weighted higher
    const scored = this.worldContext.pack.burgs
      .map(burg => {
        let score = burg.population || 0;
        if (burg.capital) score *= 2.5;
        if (burg.port) score *= 1.2;
        score *= Math.random() * 2 + 0.5; // add some noise
        return { burg, score };
      })
      .sort((a, b) => b.score - a.score);

    // minSpacing scales with map size relative to burg count
    let minSpacing =
      getMarketGenerationSpacing(
        this.worldContext.graphWidth,
        this.worldContext.graphHeight,
        this.worldContext.pack.burgs.length
      ) | 0;

    const centers: number[] = [];
    const tree = quadtree<[number, number, number]>(
      [],
      d => d[0],
      d => d[1]
    );

    for (const { burg } of scored) {
      if (!burg.i || burg.removed) continue;
      const { x, y } = burg;
      const nearest = tree.find(x, y, minSpacing);
      if (!nearest) {
        centers.push(burg.i);
        tree.add([x, y, centers.length]);
        minSpacing += 1;
      }
    }

    return centers;
  }

  /** A market of the network not yet listed, with a colour of its own. */
  newMarket(marketId: number, centerBurgId: number): Market {
    const market = this.makeEmptyMarket(marketId, centerBurgId);
    market.color = getRandomColor();
    return market;
  }

  /** The cell column `markets` would have as the whole network, without writing it or the towns' markets. */
  previewTerritories(markets: Market[]): Uint16Array {
    return this.expandMarkets(markets, false);
  }

  /**
   * Lists `markets` as the network and draws their territories (the cell column and each town's market). `leaving` stay
   * listed, without territory, until their holdings are moved (marketRegeneration.ts); the rural purses, provisions
   * and holdings are the caller's to move.
   */
  drawNetwork(markets: Market[], leaving: Market[] = []): Uint16Array {
    const listed = [...markets, ...leaving].sort((a, b) => a.i - b.i);
    setMarkets(listed);
    this.indexMarkets(listed);
    return this.expandMarkets(markets);
  }

  /** After the network changed: the deals, the caches, the managers and the towns' ledgers follow it. */
  settleNetworkChange(): void {
    setDeals([]);
    this.invalidateTradeRouteCache();
    this.invalidateRuralProductionCache();
    this.indexMarkets();
    syncMarketManagers(getMarkets());
    syncBurgMarketLedgers();
  }

  private makeEmptyMarket(marketId: number, centerBurgId: number): Market {
    return {
      i: marketId,
      centerBurgId,
      color: "",
      goods: {},
      warehouseSecurity: 50,
      warehouseSanitation: 50
    };
  }

  expandTerritories(markets: Market[] = getMarkets()): Uint16Array {
    this.indexMarkets(markets);
    const previous = getMarketCellColumn();
    const territories = this.expandMarkets(markets);
    moveFarmHoldings(previous, territories);
    moveProvisionsToNewMarkets(previous, territories);
    this.invalidateRuralProductionCache();
    return territories;
  }

  private indexMarkets(markets: Market[] = getMarkets()): void {
    this.marketById = [];
    for (const market of markets) if (market) this.marketById[market.i] = market;
  }

  public sync(): void {
    // A loaded map replaces route and market objects in place. Drop any routes
    // retained from the previous map before its first trade settlement.
    this.invalidateTradeRouteCache();
    this.syncForProductionCycle();
  }

  /**
   * Per-cycle refresh. Keeps the market-to-market paths: their cache key tracks every input,
   * and rebuilding them was a third of each monthly settlement on large maps.
   */
  public syncForProductionCycle(): void {
    this.indexMarkets();
    this.invalidateRuralProductionCache();
  }

  private expandMarkets(markets: Market[], commit = true): Uint16Array {
    return this.usesStateBoundedTerritories()
      ? this.assignMarketsToStateTerritories(markets, commit)
      : this.floodFillMarketTerritories(markets, commit);
  }

  private findMarketForState(stateId: number, markets: Market[] = getMarkets()): Market | undefined {
    if (!stateId) return undefined;
    const { burgs, states } = this.worldContext.pack;
    const capitalId = states?.[stateId]?.capital;
    if (capitalId) {
      const capitalMarket = markets.find(market => market.centerBurgId === capitalId);
      if (capitalMarket) return capitalMarket;
    }
    return markets.find(market => burgs[market.centerBurgId]?.state === stateId);
  }

  /**
   * One market per polity: every governed land cell belongs to that state's
   * merchants. Wilderness stays unassigned so a three-cell opening does not
   * swallow the continent.
   */
  private assignMarketsToStateTerritories(markets: Market[], commit = true): Uint16Array {
    const cells = this.worldContext.pack.cells;
    const burgs = this.worldContext.pack.burgs;
    const goodCellColumn = getGoodCellColumn();
    const cellMarket = new Uint16Array(cells.i.length);
    const marketByState = new Map<number, number>();
    const tradeCenters = {} as Record<number, boolean>;

    for (const market of markets) {
      const centerBurg = burgs[market.centerBurgId];
      if (!centerBurg) continue;
      tradeCenters[centerBurg.i!] = true;
      const stateId = centerBurg.state || cells.state?.[centerBurg.cell] || 0;
      if (stateId && !marketByState.has(stateId)) marketByState.set(stateId, market.i);
      cellMarket[centerBurg.cell] = market.i;
    }

    for (const cellId of cells.i) {
      const stateId = cells.state?.[cellId] ?? 0;
      const marketId = marketByState.get(stateId);
      if (!marketId) continue;
      if (cells.h[cellId] < 20 && !goodCellColumn[cellId]) continue;
      cellMarket[cellId] = marketId;
    }

    // Coastal water goods belong to the adjacent homeland, not a void market.
    for (const cellId of cells.i) {
      if (cellMarket[cellId] || cells.h[cellId] >= 20 || !goodCellColumn[cellId]) continue;
      for (const neighborId of cells.c[cellId] ?? []) {
        const neighborMarket = cellMarket[neighborId];
        if (neighborMarket) {
          cellMarket[cellId] = neighborMarket;
          break;
        }
      }
    }

    if (!commit) return cellMarket;
    setMarketCellColumn(cellMarket);

    for (const burg of burgs) {
      if (!burg.i || burg.removed) continue;
      burg.market = cellMarket[burg.cell] || 0;
      burg.plaza = burg.plaza || tradeCenters[burg.i] ? 1 : 0;
    }

    return cellMarket;
  }

  private floodFillMarketTerritories(markets: Market[], commit = true): Uint16Array {
    const cells = this.worldContext.pack.cells;
    const goodCellColumn = getGoodCellColumn();
    const cellMarket = new Uint16Array(cells.i.length);
    const costs: number[] = [];
    type QueueEntry = { cellId: number; marketId: number; burg: Burg; priority: number };
    const queue = new FlatQueue<QueueEntry>();

    const MIN_COST = 1;
    const BASE_COST = 10;
    const DIFFERENT_STATE_COST = 100;
    const WATER_COST = 50;
    const WATER_COST_FOR_NON_PORTS = 50;
    const ISLAND_CHANGE_COST = 100;

    const tradeCenters = {} as Record<number, boolean>;
    for (const market of markets) {
      const centerBurg = this.worldContext.pack.burgs[market.centerBurgId];
      if (!centerBurg) continue;
      tradeCenters[centerBurg.i!] = true;

      const startCell = centerBurg.cell;
      cellMarket[startCell] = market.i;
      costs[startCell] = MIN_COST;

      queue.push({ cellId: startCell, marketId: market.i, burg: centerBurg, priority: 0 }, 0);
    }

    while (queue.length) {
      const { cellId, marketId, burg, priority } = queue.pop()!;

      for (const neighborId of cells.c[cellId]) {
        const isWater = cells.h[neighborId] < 20;
        let cost = BASE_COST;
        if (isWater) {
          cost += WATER_COST;
          if (burg.port !== cells.f[neighborId]) cost += WATER_COST_FOR_NON_PORTS;
        } else {
          if (cells.f[burg.cell] !== cells.f[neighborId]) cost += ISLAND_CHANGE_COST;
          if (cells.state[neighborId] && burg.state !== cells.state[neighborId]) cost += DIFFERENT_STATE_COST;
        }

        const totalCost = priority + cost;
        if (!costs[neighborId] || totalCost < costs[neighborId]) {
          costs[neighborId] = totalCost;
          queue.push({ cellId: neighborId, marketId, burg, priority: totalCost }, totalCost);

          const hasGood = Boolean(goodCellColumn[neighborId]);
          if (isWater && !hasGood) continue; // exclude water cells without goods

          cellMarket[neighborId] = marketId;
        }
      }
    }

    if (!commit) return cellMarket;
    setMarketCellColumn(cellMarket);

    for (const burg of this.worldContext.pack.burgs) {
      if (!burg.i || burg.removed) continue;
      burg.market = cellMarket[burg.cell] || 0;
      burg.plaza = burg.plaza || tradeCenters[burg.i] ? 1 : 0;
    }

    return cellMarket;
  }

  /** Real townspeople of the market's burgs. */
  private getTownPeople(marketId: number): number {
    const world = this.worldContext;
    const rate = Math.max(1, world.populationRate ?? 1);
    const urbanization = Math.max(1, world.urbanization ?? 1);
    let people = 0;
    for (const burg of world.pack.burgs)
      if (burg.i && !burg.removed && burg.market === marketId) people += (burg.population ?? 0) * rate * urbanization;
    return people;
  }

  collectRuralProduction(): void {
    withMarketPeopleCache(() => withGrazingAllocationCache(() => this.collectRuralProductionWithin()));
  }

  private collectRuralProductionWithin(): void {
    const populationSnapshotPeriod = this.getRuralPopulationSnapshotPeriod();
    const index =
      this.ruralProductionIndex?.populationSnapshotPeriod === populationSnapshotPeriod
        ? this.ruralProductionIndex
        : this.buildRuralProductionIndex(populationSnapshotPeriod);
    // Reuse topology/rate forecasts only for non-live output. Each real dispatch
    // must debit its source herd once, including repeated cycles in one quarter.
    const cells = this.worldContext.pack.cells;
    const marketIds = new Set(getMarkets().map(market => market.i));
    this.woolDealerRoom = getWoolDealerRoom(getMarkets());
    this.woolPortRoom = getWoolBarterPortRoom();
    this.woolIntakeCaps = this.getWoolIntakeCaps();
    // What the farms keep over the purchase cap is counted per month of intake.
    for (const market of getMarkets()) market.unsoldRuralGoods = {};
    const collectionBurgs = this.getCollectionBurgsByMarket();
    const biomeProduction = Goods.getBiomesProduction();
    // Home-eaten yard birds: the flock's increase leaves the herd in full, but only the market's room
    // under a month of town purchases is sold; the household eats the rest.
    const homeEaten = new Map<
      number,
      Map<number, { marketId: number; collection: number; cellId: number; amount: number }[]>
    >();
    withRegionalDemandShareCache(() => {
      for (const cellId of cells.i) {
        const marketId = getMarketCellColumn()[cellId];
        if (!marketId || !marketIds.has(marketId)) continue;
        const collection = this.getCollectionBurgId(cellId, marketId, collectionBurgs);
        for (const contribution of getRuralLiveAnimalContributions(cellId, biomeProduction)) {
          const good = Goods.get(contribution.goodId);
          if (good && good.name in HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR) {
            const byMarket = homeEaten.get(good.i) ?? new Map();
            homeEaten.set(good.i, byMarket);
            const entries = byMarket.get(marketId) ?? [];
            byMarket.set(marketId, entries);
            entries.push({ marketId, collection, cellId, amount: contribution.amount });
            continue;
          }
          this.addRuralOutput(marketId, collection, contribution.goodId, contribution.amount, cellId);
        }
      }
    });
    for (const [goodId, byMarket] of homeEaten) {
      const good = Goods.get(goodId)!;
      const perTownsperson = HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR[good.name];
      for (const [marketId, entries] of byMarket) {
        const market = this.get(marketId);
        if (!market) continue;
        const room = Math.max(
          0,
          (this.getTownPeople(marketId) * perTownsperson) / 12 - (market.goods[goodId]?.stock ?? 0)
        );
        const offered = entries.reduce((total, entry) => total + entry.amount, 0);
        const sold = offered > 0 ? Math.min(1, room / offered) : 0;
        if (!(sold > 0)) continue;
        for (const entry of entries)
          this.addRuralOutput(entry.marketId, entry.collection, goodId, entry.amount * sold, entry.cellId, sold);
      }
    }
    const monthIndex = Math.max(0, Math.min(11, getEconomicMonth() - 1));

    const wood = getGoods().find(g => g.name === "Wood");
    if (wood && isGoodEnabled(wood)) this.supplyRuralWood(wood, index);
    if (getPeatGood())
      supplyRuralPeat(
        new Map([...getMonthlyHouseholdFuelDemands()].map(([marketId, demand]) => [marketId, demand.ruralDemand])),
        getWoodSupplyMonthKey(),
        (marketId, burgId, goodId, units) => this.addRuralOutput(marketId, burgId, goodId, units)
      );

    this.applyRuralTotals(index.standard);
    // After the gathered clay is in, the farms dig what the stock still lacks (clayPits.ts).
    supplyRuralClay(
      (cellId, marketId) => this.getCollectionBurgId(cellId, marketId, collectionBurgs),
      (marketId, burgId, goodId, units) => this.addRuralOutput(marketId, burgId, goodId, units)
    );

    this.settleCellFreshFood(index.freshFood, monthIndex);

    for (const [marketId, totalsByState] of index.food) {
      for (const totalsByCollectionBurg of totalsByState.values()) {
        for (const [collectionBurgId, totals] of totalsByCollectionBurg) {
          for (const [goodId, monthlyTotals] of totals) {
            this.addRuralOutput(marketId, collectionBurgId, goodId, monthlyTotals[monthIndex]);
          }
        }
      }
    }
  }

  /**
   * Rural Wood (docs/plan/farm-labour-calibration.md §19). Rural households cut their own heating
   * and cooking fuel first; clearance timber serves that fuel before standing forest is cut. Wood
   * for sale is cut only up to the stock the market draws down; unneeded clearance timber is
   * burned where it fell and unneeded standing forest is left standing.
   */
  private supplyRuralWood(wood: Good, index: RuralProductionIndex): void {
    const fuelDemands = getMonthlyHouseholdFuelDemands();
    // What each inhabited forest cell could give this month, split among the collection towns
    // that gather from it in proportion to their share of its wood.
    const cellPotentials: { cellId: number; marketId: number; collectionBurgId: number; units: number }[] = [];
    const potentialByMarket = new Map<number, number>();
    for (const [cellId, contributions] of index.woodByCell) {
      const woodContributions = contributions.filter(contribution => contribution.goodId === wood.i);
      const weight = woodContributions.reduce((sum, contribution) => sum + contribution.amount, 0);
      if (!(weight > 0)) continue;
      const fellable = getFellableWood(cellId) * RURAL_MONTHLY_FELLING_SHARE;
      if (!(fellable > 0)) continue;
      for (const contribution of woodContributions) {
        const units = (fellable * contribution.amount) / weight;
        cellPotentials.push({ cellId, ...contribution, units });
        potentialByMarket.set(contribution.marketId, (potentialByMarket.get(contribution.marketId) ?? 0) + units);
      }
    }

    const plans = new Map<number, RuralWoodPlan>();
    for (const market of getMarkets()) {
      const potential = potentialByMarket.get(market.i) ?? 0;
      const demand = fuelDemands.get(market.i);
      const ruralFuelDemand = demand?.ruralDemand ?? 0;
      const ruralBuildingDemand = (index.buildingTimberByMarket.get(market.i) ?? 0) / 12;
      const urbanDemand = demand?.urbanDemand ?? 0;
      const stock = market.goods[wood.i]?.stock ?? 0;
      const previous = market.woodSupply;
      // Town households always buy; rural ones buy what their own forest cannot give.
      const knownDraw = urbanDemand + Math.max(0, ruralFuelDemand - potential);
      const smoothedDraw = previous
        ? previous.smoothedDraw +
          (Math.max(0, previous.stockAfterSupply - stock) - previous.smoothedDraw) * WOOD_DRAW_SMOOTHING
        : knownDraw;
      const targetStock = WOOD_STOCK_COVER_MONTHS * Math.max(smoothedDraw, knownDraw);
      plans.set(market.i, {
        market,
        potential,
        ruralFuelDemand,
        ruralBuildingDemand,
        // Fuel and building timber are cut together; heating takes its share first.
        fuelLeft: ruralFuelDemand + ruralBuildingDemand,
        saleLeft: Math.max(0, targetStock - stock),
        ruralFuelWood: 0,
        marketWood: 0,
        clearanceBurned: 0,
        smoothedDraw
      });
    }

    // Clearance timber is already felled: it serves rural fuel, then sale, and the rest is burned
    // on the spot, so every pending receipt is settled this month.
    deliverConversionTimber(this.worldContext, (cellId, coverage) => {
      const plan = plans.get(getMarketCellColumn()[cellId]);
      if (!plan) return 0;
      const units = woodUnitsForCoverage(cellId, coverage);
      const fuel = Math.min(units, plan.fuelLeft);
      plan.fuelLeft -= fuel;
      plan.ruralFuelWood += fuel;
      const sale = Math.min(units - fuel, plan.saleLeft);
      const sold = sale > 0 ? this.addMineSupply(plan.market.i, wood.i, sale, "clearanceSupply") : 0;
      plan.saleLeft -= sold;
      plan.marketWood += sold;
      plan.clearanceBurned += units - fuel - sold;
      return coverage;
    });

    const cutShares = new Map<number, number>();
    for (const plan of plans.values()) {
      if (plan.potential > 0)
        cutShares.set(plan.market.i, Math.min(1, (plan.fuelLeft + plan.saleLeft) / plan.potential));
    }
    const harvestByMarket = new Map<number, Map<number, number>>();
    for (const contribution of cellPotentials) {
      const share = cutShares.get(contribution.marketId) ?? 0;
      if (share <= 0) continue;
      const harvested = harvestWood(contribution.cellId, contribution.units * share);
      if (harvested <= 0) continue;
      const byBurg = harvestByMarket.get(contribution.marketId) ?? new Map<number, number>();
      byBurg.set(contribution.collectionBurgId, (byBurg.get(contribution.collectionBurgId) ?? 0) + harvested);
      harvestByMarket.set(contribution.marketId, byBurg);
    }

    const monthKey = getWoodSupplyMonthKey();
    for (const plan of plans.values()) {
      const byBurg = harvestByMarket.get(plan.market.i);
      const harvested = byBurg ? [...byBurg.values()].reduce((sum, units) => sum + units, 0) : 0;
      const fuel = Math.min(harvested, plan.fuelLeft);
      plan.ruralFuelWood += fuel;
      const saleShare = harvested > 0 ? (harvested - fuel) / harvested : 0;
      if (byBurg && saleShare > 0) {
        for (const [collectionBurgId, units] of byBurg) {
          this.addRuralOutput(plan.market.i, collectionBurgId, wood.i, units * saleShare);
        }
        plan.marketWood += harvested - fuel;
      }
      plan.market.woodSupply = {
        monthKey,
        ruralFuelDemand: rn(plan.ruralFuelDemand, 4),
        ruralBuildingDemand: rn(plan.ruralBuildingDemand, 4),
        ruralFuelWood: rn(plan.ruralFuelWood, 4),
        marketWood: rn(plan.marketWood, 4),
        clearanceBurned: rn(plan.clearanceBurned, 4),
        stockAfterSupply: rn(plan.market.goods[wood.i]?.stock ?? 0, 4),
        smoothedDraw: rn(plan.smoothedDraw, 4)
      };
    }
  }

  /** Rebuild rural market totals after an editor changes market territories or source data. */
  invalidateRuralProductionCache(): void {
    this.ruralProductionIndex = null;
    invalidateTextileDemandCache();
  }

  private getMarketGood(market: Market, good: Good): Market["goods"][number] {
    return getMarketGood(market, good);
  }

  // getRuralProductionContributions() bakes in getModifiers(), which can key off
  // state/religion/culture/zone (not just cultureType/biome). Those only change via
  // conquest, conversion, migration, or zone edits, none of which call
  // invalidateRuralProductionCache() today, so such a multiplier would stay stale
  // until the next quarterly rebuild. Harmless while every good's multipliers key
  // only on cultureType/biome (static per cell) — revisit if that changes.
  private buildRuralProductionIndex(populationSnapshotPeriod: string): RuralProductionIndex {
    const index: RuralProductionIndex = {
      populationSnapshotPeriod,
      standard: new Map(),
      food: new Map(),
      woodByCell: new Map(),
      buildingTimberByMarket: new Map(),
      freshFood: []
    };
    const { cells } = this.worldContext.pack;
    const markets = getMarkets();
    const marketCellColumn = getMarketCellColumn();
    const marketIds = new Set(markets.map(market => market.i));
    const collectionBurgsByMarket = this.getCollectionBurgsByMarket();
    const biomeProduction = Goods.getBiomesProduction();
    const populationRate = Math.max(1, this.worldContext.populationRate ?? 1);

    for (const cellId of cells.i) {
      const marketId = marketCellColumn[cellId];
      if (!marketId || !marketIds.has(marketId)) continue;
      const collectionBurgId = this.getCollectionBurgId(cellId, marketId, collectionBurgsByMarket);
      if ((cells.h?.[cellId] ?? 0) >= 20 && (cells.pop?.[cellId] ?? 0) > 0) {
        const recipe = getHousingRecipe({
          cultureType: this.worldContext.pack.cultures?.[cells.culture?.[cellId] ?? 0]?.type,
          hasQuarryAccess: true,
          highFantasy: false,
          brickAvailable: true
        });
        const timber =
          ((cells.pop[cellId] * populationRate) / 1000) *
          RURAL_BUILDING_TIMBER_PER_1000_RESIDENTS_ANNUAL *
          getHouseTimberShare(recipe);
        index.buildingTimberByMarket.set(marketId, (index.buildingTimberByMarket.get(marketId) ?? 0) + timber);
      }

      for (const contribution of getRuralProductionContributions(cellId, biomeProduction, {
        excludeLiveAnimals: true
      })) {
        const good = Goods.get(contribution.goodId);
        if (!good || !isGoodEnabled(good) || contribution.amount <= 0) continue;
        // stapleFood (Grain in v1) is produced/consumed by the Food Ledger's own quarterly/monthly
        // pipeline (foodProduction.ts / foodLedgerConsumption.ts) instead of this generic path.
        if (good.tags.includes("stapleFood")) continue;

        if (good.name === "Wood") {
          const entries = index.woodByCell.get(cellId) ?? [];
          entries.push({ marketId, collectionBurgId, goodId: good.i, amount: contribution.amount });
          index.woodByCell.set(cellId, entries);
          continue;
        }

        if (getFreshFoodProfile(good)) {
          index.freshFood.push({
            cellId,
            marketId,
            collectionBurgId,
            goodId: good.i,
            monthlyUnits: Array.from(
              { length: 12 },
              (_, monthIndex) => contribution.amount * getSeasonalFoodProductionMultiplier(good, cellId, monthIndex + 1)
            )
          });
          continue;
        }

        if (good.tags.includes("food")) {
          const stateId = cells.state?.[cellId] ?? 0;
          const totalsByState = index.food.get(marketId) ?? new Map<number, Map<number, Map<number, number[]>>>();
          const totalsByCollectionBurg = totalsByState.get(stateId) ?? new Map<number, Map<number, number[]>>();
          const totals = totalsByCollectionBurg.get(collectionBurgId) ?? new Map<number, number[]>();
          const monthlyTotals = totals.get(good.i) ?? Array.from({ length: 12 }, () => 0);
          for (let month = 1; month <= 12; month++) {
            monthlyTotals[month - 1] += contribution.amount * getSeasonalFoodProductionMultiplier(good, cellId, month);
          }
          totals.set(good.i, monthlyTotals);
          totalsByCollectionBurg.set(collectionBurgId, totals);
          totalsByState.set(stateId, totalsByCollectionBurg);
          index.food.set(marketId, totalsByState);
          continue;
        }

        this.addRuralGoodTotal(index.standard, marketId, collectionBurgId, good.i, contribution.amount);
      }
    }

    this.ruralProductionIndex = index;
    return index;
  }

  /**
   * Rural population changes continuously under the demographics simulation, so a
   * topology cache cannot be permanent. Refreshing at the quarterly food-ledger
   * cadence bounds that drift while reducing the normal 12 monthly cell scans to
   * four snapshots per simulated year.
   */
  private getRuralPopulationSnapshotPeriod(): string {
    const month = getSimulationMonth();
    const year = getSimulationYear();
    return `${year}:${Math.floor((month - 1) / 3)}`;
  }

  private applyRuralTotals(totalsByMarket: RuralTotalsByMarket): void {
    for (const [marketId, totalsByCollectionBurg] of totalsByMarket) {
      for (const [collectionBurgId, totals] of totalsByCollectionBurg) {
        for (const [goodId, amount] of totals) this.addRuralOutput(marketId, collectionBurgId, goodId, amount);
      }
    }
  }

  /**
   * Fresh food is a cell-local activity. It is consumed or preserved before reaching the Market;
   * only shelf-stable output above the cell's own reserve becomes normal commercial stock.
   */
  private settleCellFreshFood(entries: readonly FreshFoodContribution[], monthIndex: number): void {
    const entriesByCell = new Map<number, FreshFoodContribution[]>();
    for (const entry of entries) {
      const units = entry.monthlyUnits[monthIndex] ?? 0;
      if (units <= 0) continue;
      const group = entriesByCell.get(entry.cellId) ?? [];
      group.push(entry);
      entriesByCell.set(entry.cellId, group);
    }

    // State-wide cold-chain pool (docs/plan/mechanical-refrigeration-and-cold-chain.md §3.5
    // decision 1 — no two-stage local/State-wide split like powerGrid). Annual storageCapacity is
    // month-sliced here and shared across every cell in the same state processed by this call;
    // an un-adopted State's depots simply do not exist, so its pool is naturally 0 — no separate
    // technology-stage check is needed (§3.7).
    const cellStates = this.worldContext.pack.cells.state;
    const coldStorageCapacityByState = new Map<number, number>();
    for (const depot of getColdStorageDepots()) {
      if (!depot.active) continue;
      const monthly = depot.storageCapacity / 12;
      coldStorageCapacityByState.set(depot.stateId, (coldStorageCapacityByState.get(depot.stateId) ?? 0) + monthly);
    }

    // Paths depend only on the catalogue and known technology, which this call does not change.
    type FoodPath = { outputGoodId: number; inputPerOutput: number } | null;
    const pathsBySourceGood = new Map<number, { reservePath: FoodPath; commercialPath: FoodPath }>();
    const getPaths = (sourceGood: Good) => {
      let paths = pathsBySourceGood.get(sourceGood.i);
      if (!paths) {
        const reservePath = this.getCellFoodReservePath(sourceGood);
        paths = { reservePath, commercialPath: this.getCellFoodCommercialPath(sourceGood, reservePath) };
        pathsBySourceGood.set(sourceGood.i, paths);
      }
      return paths;
    };

    // Once per market and month: the market's people are counted over every cell.
    const cheesePerHeadByMarket = new Map<number, number>();
    const cheeseKilogramsPerHead = (market: Market): number => {
      let value = cheesePerHeadByMarket.get(market.i);
      if (value === undefined) {
        value = getMarketDairyDemandPerHead(market).cheeseKilograms;
        cheesePerHeadByMarket.set(market.i, value);
      }
      return value;
    };
    const reserves = getOrCreateCellFoodReserves();
    const freshGrapesSentByMarket = new Map<number, number>();
    const raisinsDriedByMarket = new Map<number, number>();
    for (const [cellId, cellEntries] of entriesByCell) {
      const residentWorkforce = getRuralCellPopulation(cellId);
      const inputs: CellFreshFoodInput[] = [];
      const marketBySourceGood = new Map<number, FreshFoodContribution>();
      const harvestedBySourceGood = new Map<number, number>();

      for (const entry of cellEntries) {
        const sourceGood = Goods.get(entry.goodId);
        const freshFoodProfile = sourceGood ? getFreshFoodProfile(sourceGood) : null;
        if (!sourceGood || !freshFoodProfile) continue;
        const { reservePath, commercialPath } = getPaths(sourceGood);
        const market = this.marketById[entry.marketId];
        if (!market) continue;
        const commercialGood = commercialPath ? Goods.get(commercialPath.outputGoodId) : undefined;
        const dairySettings = getMarketSettings();
        const exportDemandUnits =
          commercialGood?.name === "Cheese" && dairySettings.cellCheeseSale === "demandGap"
            ? getFoodProcessingProductionHeadroom(market, "Cheese", 0)
            : commercialGood?.name === "Cheese" && dairySettings.cellCheeseSale === "allMilk" && commercialPath
              ? // Milk sours within a day and is not carted to town: what the house does not drink becomes cheese.
                (entry.monthlyUnits[monthIndex] ?? 0) / commercialPath.inputPerOutput
              : commercialPath && commercialGood && isCellPressedDrink(commercialGood.name)
                ? Math.min(
                    getFoodProcessingProductionHeadroom(market, commercialGood.name, 0),
                    this.getOrchardMaterialCapacity(market, commercialGood, sourceGood.i)
                  )
                : commercialPath
                  ? this.getCellPreservedFoodExportDemand(market, commercialPath.outputGoodId, residentWorkforce)
                  : 0;
        const householdDemandUnits = getCellFreshFoodHouseholdDemand(
          sourceGood,
          residentWorkforce,
          this.worldContext.populationRate
        );
        // The vintage dries the towns' raisins for the market before it presses the rest
        // (docs/plan/raisin-trade.md §3.1).
        const reserveGood = reservePath ? Goods.get(reservePath.outputGoodId) : undefined;
        const marketDriedPath =
          reservePath && reserveGood?.name === "Raisins" && commercialPath !== reservePath ? reservePath : null;
        const marketDriedDemandUnits = marketDriedPath
          ? Math.max(
              0,
              getFoodProcessingProductionHeadroom(market, "Raisins", 0) - (raisinsDriedByMarket.get(market.i) ?? 0)
            )
          : 0;
        inputs.push({
          sourceGoodId: sourceGood.i,
          harvestedUnits: entry.monthlyUnits[monthIndex] ?? 0,
          householdDemandUnits,
          maxFreshHouseholdShare: freshFoodProfile.maxFreshHouseholdShare,
          emergencyReserveDemandUnits: (market.foodLedger?.ruralFoodStressQuarters ?? 0) > 0 ? householdDemandUnits : 0,
          preservationLaborPerUnit: getCellFoodProcessingLabourPerUnit(
            sourceGood.name,
            freshFoodProfile.preservationLaborPerUnit,
            this.worldContext.populationRate
          ),
          reservePath,
          commercialPath,
          exportDemandUnits,
          marketDriedPath,
          marketDriedDemandUnits,
          // Food-preservation supplies are reserved ahead of all non-food work. A future local
          // disaster/siege system may set this false; the planner then records the sole valid spoilage path.
          preservationSuppliesAvailable: reservePath !== null && commercialPath !== null,
          // Farm families eat cheese of their own milk every month (docs/plan/dairy-supply-use.md §3.2).
          ownPreservedDemandUnits:
            reserveGood?.name === "Cheese" && dairySettings.ruralDairyUse === "eat" && reservePath
              ? Math.min(
                  (Math.max(0, residentWorkforce) *
                    Math.max(1, this.worldContext.populationRate || 1) *
                    cheeseKilogramsPerHead(market)) /
                    12 /
                    KILOGRAMS_PER_CHEESE_LOT,
                  // They sell the rest: the manors sold most of their cheese (dairy-supply-use.md §8).
                  ((entry.monthlyUnits[monthIndex] ?? 0) * dairySettings.ruralCheeseEatShare) /
                    reservePath.inputPerOutput
                )
              : 0
        });
        marketBySourceGood.set(sourceGood.i, entry);
        harvestedBySourceGood.set(sourceGood.i, entry.monthlyUnits[monthIndex] ?? 0);
      }

      if (!inputs.length) continue;
      const plan = planCellFoodRescue(inputs, reserves?.[cellId] ?? {}, residentWorkforce);
      if (reserves) reserves[cellId] = plan.nextReserve;

      for (const outcome of plan.outcomes) {
        const entry = marketBySourceGood.get(outcome.sourceGoodId);
        const sourceGood = Goods.get(outcome.sourceGoodId);
        const market = entry ? this.marketById[entry.marketId] : undefined;
        if (!entry || !sourceGood || !market) continue;

        // The planner deliberately leaves unhandled potential unproduced. H therefore records
        // only the actual harvest that was eaten, preserved, sold, or (only when supplies fail) spoiled.
        recordCumulativeCellFoodHarvest(sourceGood.i, outcome.producedUnits);
        const harvestedHere = harvestedBySourceGood.get(outcome.sourceGoodId) ?? 0;
        recordCellFoodHarvest(market, sourceGood.name, harvestedHere);
        // The cell's own food never enters the market pool; book what it harvested and ate, and what
        // it processed, so the annual balance closes (the reserve is read as a farm store).
        recordAnnualCellStoreFlow(cellId, sourceGood.i, "source", "ruralHarvest", outcome.producedUnits);
        recordAnnualCellStoreFlow(cellId, sourceGood.i, "sink", "householdFood", outcome.eatenFreshUnits);
        recordAnnualCellStoreFlow(
          cellId,
          sourceGood.i,
          "sink",
          "recipeInput",
          outcome.marketDriedInputUnits +
            outcome.exportOutputUnits * (getPaths(sourceGood).commercialPath?.inputPerOutput ?? 0)
        );
        // The vintage's fresh grapes the cell did not eat or press go to the market's towns, up to
        // their demand this month; what they leave spoils there (docs/plan/grape-season-and-wine-country.md).
        if (sourceGood.name === "Grapes") {
          const left = Math.max(0, harvestedHere - outcome.producedUnits);
          const wanted = Math.max(
            0,
            getMonthlyHouseholdDemand(market, "Grapes") - (freshGrapesSentByMarket.get(market.i) ?? 0)
          );
          const sent = Math.min(left, wanted);
          if (sent > 0) {
            freshGrapesSentByMarket.set(market.i, (freshGrapesSentByMarket.get(market.i) ?? 0) + sent);
            recordCumulativeCellFoodHarvest(sourceGood.i, sent);
            this.addRuralOutput(entry.marketId, entry.collectionBurgId, sourceGood.i, sent);
          }
        }
        recordCellFoodHouseholdConsumption(market, sourceGood.name, outcome.eatenFreshUnits);
        const ownEaten = outcome.ownPreservedEatenUnits ?? 0;
        const ownPath = ownEaten > 0 ? getPaths(sourceGood).reservePath : null;
        if (ownPath) {
          const ownGood = Goods.get(ownPath.outputGoodId);
          recordFoodProcessingConsumption(market, sourceGood.name, ownEaten * ownPath.inputPerOutput);
          if (ownGood) recordCellFoodHouseholdConsumption(market, ownGood.name, ownEaten);
          recordAnnualCellStoreFlow(cellId, sourceGood.i, "sink", "recipeInput", ownEaten * ownPath.inputPerOutput);
          recordAnnualCellStoreFlow(cellId, ownGood?.i, "source", "ruralCraft", ownEaten);
          recordAnnualCellStoreFlow(cellId, ownGood?.i, "sink", "householdFood", ownEaten);
        }
        if (outcome.reserveInputUnits > 0) {
          recordFoodProcessingConsumption(market, sourceGood.name, outcome.reserveInputUnits);
        }
        const { reservePath, commercialPath } = getPaths(sourceGood);
        if (reservePath && outcome.reserveOutputUnits > 0) {
          recordCumulativeCellFoodReserveOutput(reservePath.outputGoodId, outcome.reserveOutputUnits);
        }
        if (outcome.spoiledForMissingSuppliesUnits > 0) {
          recordGoodFlow({
            direction: "sink",
            category: "spoilage",
            goodId: sourceGood.i,
            units: outcome.spoiledForMissingSuppliesUnits,
            marketId: market.i,
            burgId: entry.collectionBurgId || undefined
          });
        }

        // Cold-chain export: rescues the gap the planner otherwise leaves unrecorded
        // (harvestedUnits - producedUnits) as the raw sourceGood itself, no conversion recipe —
        // independent of whether a commercial (preserved-good) path/demand exists this month.
        // docs/plan/mechanical-refrigeration-and-cold-chain.md §3.6-3.7.
        const stateId = cellStates?.[cellId] ?? 0;
        const availableColdStorage = coldStorageCapacityByState.get(stateId) ?? 0;
        if (availableColdStorage > 0) {
          const harvested = harvestedBySourceGood.get(outcome.sourceGoodId) ?? 0;
          const chilled = getChilledFreshFoodExportUnits(harvested, outcome.producedUnits, availableColdStorage);
          if (chilled > 0) {
            this.addRuralOutput(entry.marketId, entry.collectionBurgId, sourceGood.i, chilled);
            coldStorageCapacityByState.set(stateId, availableColdStorage - chilled);
          }
        }

        if (reservePath && outcome.marketDriedOutputUnits > 0) {
          raisinsDriedByMarket.set(
            market.i,
            (raisinsDriedByMarket.get(market.i) ?? 0) + outcome.marketDriedOutputUnits
          );
          recordFoodProcessingConsumption(market, sourceGood.name, outcome.marketDriedInputUnits);
          this.addRuralOutput(
            entry.marketId,
            entry.collectionBurgId,
            reservePath.outputGoodId,
            outcome.marketDriedOutputUnits
          );
        }

        if (!commercialPath || outcome.exportOutputUnits <= 0) continue;
        recordFoodProcessingConsumption(
          market,
          sourceGood.name,
          outcome.exportOutputUnits * commercialPath.inputPerOutput
        );
        const commercialGood = Goods.get(commercialPath.outputGoodId);
        if (commercialGood && isCellPressedDrink(commercialGood.name)) {
          const recipe = commercialGood.recipes?.find(recipe => recipe[sourceGood.i] > 0);
          let replacementCasks = 0;
          const drawnInputs = new Map<Good, number>();
          for (const [id, amount] of Object.entries(recipe ?? {})) {
            const ingredient = Goods.get(+id);
            if (!ingredient || ingredient.i === sourceGood.i) continue;
            const units = amount * outcome.exportOutputUnits;
            // The plan was bounded by this shared market stock. Debit it immediately, before
            // another source cell or urban processor can claim the same repair material.
            setStock(
              market.goods[ingredient.i],
              ingredient.i,
              Math.max(0, market.goods[ingredient.i].stock - units),
              "processing.recipeInput"
            );
            recordGoodFlow({
              direction: "sink",
              category: "recipeInput",
              goodId: ingredient.i,
              units,
              marketId: market.i,
              relatedGoodId: commercialGood.i
            });
            drawnInputs.set(ingredient, (drawnInputs.get(ingredient) ?? 0) + units);
            if (ingredient.name === "Barrels") replacementCasks += units;
            // The pressing fills the market's empties first, and new casks for the rest.
            if (isReturnableDrink(commercialGood.name) && isDrinkContainer(ingredient.name)) {
              const circulation = ensureContainerCirculation(market);
              const draw = planContainerDraw(
                circulation,
                commercialGood.name,
                ingredient.name,
                outcome.exportOutputUnits,
                units
              );
              const extra = Math.min(draw.extra, Math.max(0, market.goods[ingredient.i].stock));
              if (extra > 0) {
                postStock(market.goods[ingredient.i], ingredient.i, -extra, "processing.recipeInput", null);
                drawnInputs.set(ingredient, (drawnInputs.get(ingredient) ?? 0) + extra);
                recordGoodFlow({
                  direction: "sink",
                  category: "recipeInput",
                  goodId: ingredient.i,
                  units: extra,
                  marketId: market.i,
                  relatedGoodId: commercialGood.i
                });
              }
              recordContainerFilling(circulation, commercialGood.name, ingredient.name, outcome.exportOutputUnits, {
                reused: draw.reused,
                extra
              });
            }
          }
          if (commercialGood.name === "Wine")
            recordWineCaskFilling(market, outcome.exportOutputUnits, replacementCasks);
          else if (isOrchardDrink(commercialGood.name))
            recordOrchardCaskFilling(market, commercialGood.name, outcome.exportOutputUnits, replacementCasks);
          this.addRuralOutput(
            entry.marketId,
            entry.collectionBurgId,
            commercialPath.outputGoodId,
            outcome.exportOutputUnits
          );
          // The pressers buy the casks they filled, out of what the market paid them for the drink
          // (docs/plan/market-stock-draw-payments.md §3.5).
          for (const [ingredient, units] of drawnInputs)
            payForDrawnStock(market, ingredient, units, { kind: "rural", market }, "processing.recipeInput");
        } else
          this.addRuralOutput(
            entry.marketId,
            entry.collectionBurgId,
            commercialPath.outputGoodId,
            outcome.exportOutputUnits
          );
        this.addCommercialRecipeByproducts(
          entry.marketId,
          entry.collectionBurgId,
          sourceGood,
          commercialPath.outputGoodId,
          commercialPath.inputPerOutput,
          outcome.exportOutputUnits
        );
      }
    }
  }

  /**
   * Cell-local preservation can place recipe outputs (notably Grapes → Wine) directly into a
   * market. Mirror the generic manufacturing engine's m:n contract here so those direct outputs
   * also retain their residue instead of silently discarding it.
   */
  private addCommercialRecipeByproducts(
    marketId: number,
    collectionBurgId: number,
    sourceGood: Good,
    outputGoodId: number,
    sourceInputPerOutput: number,
    outputUnits: number
  ): void {
    const outputGood = Goods.get(outputGoodId);
    if (!outputGood) return;
    for (const byproduct of getCommercialRecipeByproducts(
      outputGood,
      sourceGood.i,
      sourceInputPerOutput,
      outputUnits
    )) {
      this.addRuralOutput(marketId, collectionBurgId, byproduct.goodId, byproduct.units);
    }
  }

  private getCellFoodReservePath(sourceGood: Good): { outputGoodId: number; inputPerOutput: number } | null {
    return this.getCellFoodPath(sourceGood, outputGood => isPreservedFoodGood(outputGood));
  }

  private getCellFoodCommercialPath(
    sourceGood: Good,
    reservePath: { outputGoodId: number; inputPerOutput: number } | null
  ): { outputGoodId: number; inputPerOutput: number } | null {
    // Grapes exist primarily for wine. Raisins remain the source-cell reserve, while this tagged
    // commercial path sends every post-reserve grape lot toward Wine instead of treating raisins
    // as an unlimited export sink.
    const grapeWinePath = this.getCellFoodPath(sourceGood, outputGood => outputGood.tags.includes("grapeWine"));
    const orchardDrinkPath = this.getCellFoodPath(sourceGood, outputGood => outputGood.tags.includes("orchardDrink"));
    return grapeWinePath ?? orchardDrinkPath ?? reservePath;
  }

  private getOrchardMaterialCapacity(market: Market, drink: Good, fruitId: number): number {
    const recipe = drink.recipes?.find(recipe => recipe[fruitId] > 0);
    if (!recipe) return 0;
    const inputCost = Object.entries(recipe).reduce((total, [id, amount]) => {
      const ingredient = Goods.get(+id);
      return total + amount * (market.goods[+id]?.price ?? ingredient?.value ?? 0);
    }, 0);
    if (!hasViableFoodProcessingMargin(drink.name, market.goods[drink.i]?.price ?? drink.value, inputCost, 0)) return 0;
    let capacity = Number.POSITIVE_INFINITY;
    for (const [id, amount] of Object.entries(recipe)) {
      if (+id === fruitId || !(amount > 0)) continue;
      const ingredient = Goods.get(+id);
      if (!ingredient || !isGoodEnabled(ingredient)) return 0;
      capacity = Math.min(capacity, Math.max(0, market.goods[+id]?.stock ?? 0) / amount);
      // The casks must come back to be filled again: the market's empties and its casks cap it.
      if (isReturnableDrink(drink.name) && isDrinkContainer(ingredient.name)) {
        capacity = Math.min(
          capacity,
          getContainerYieldCap(
            ensureContainerCirculation(market).empties[ingredient.name] ?? 0,
            Math.max(0, market.goods[+id]?.stock ?? 0),
            getContainerSetPerLot(drink.name, ingredient.name),
            amount,
            1
          )
        );
      }
    }
    return capacity;
  }

  private getCellFoodPath(
    sourceGood: Good,
    acceptsOutput: (outputGood: Good) => boolean
  ): { outputGoodId: number; inputPerOutput: number } | null {
    let selected: { outputGoodId: number; inputPerOutput: number; value: number } | null = null;
    for (const outputGood of getGoods()) {
      if (!isGoodEnabled(outputGood) || !acceptsOutput(outputGood)) continue;
      for (const recipe of outputGood.recipes ?? []) {
        const inputPerOutput = recipe[sourceGood.i];
        if (!inputPerOutput || inputPerOutput <= 0) continue;
        if (!selected || outputGood.value > selected.value) {
          selected = { outputGoodId: outputGood.i, inputPerOutput, value: outputGood.value };
        }
      }
    }
    return selected ? { outputGoodId: selected.outputGoodId, inputPerOutput: selected.inputPerOutput } : null;
  }

  /**
   * Commercial food is deliberately modest: safety reserves are filled first, then a price signal
   * may request a small export batch. This prevents a cell from assigning its whole population to
   * preservation while still allowing Cheese, Raisins and preserved meat/fish into the market.
   */
  private getCellPreservedFoodExportDemand(market: Market, goodId: number, residentWorkforce: number): number {
    const good = Goods.get(goodId);
    if (!good || residentWorkforce <= 0) return 0;
    const marketGood = this.getMarketGood(market, good);
    const pricePressure = Math.max(0, (marketGood.price || good.value) / Math.max(good.value, 0.001) - 0.75);
    return residentWorkforce * 0.1 * Math.min(1, pricePressure);
  }

  private addRuralOutput(
    marketId: number,
    collectionBurgId: number,
    goodId: number,
    amount: number,
    sourceCellId?: number,
    dispatchedShare = 1
  ): void {
    if (amount <= 0) return;
    const market = this.get(marketId);
    const good = Goods.get(goodId);
    if (!market || !good || !isGoodEnabled(good)) return;

    const marketGood = this.getMarketGood(market, good);
    // Live arrivals have already been selected and debited in real animals at source. Other rural
    // goods are bought from the farms up to what the market can sell and paid for at the farmgate;
    // the rest stays with the farms (docs/plan/rural-goods-farmgate-payment.md §3).
    const offered = good.name === "Wool" ? keepHomeWool(market, amount) : amount;
    if (offered <= 0) return;
    const resolvedAmount = isFarmgatePaidRuralGood(good)
      ? this.buyRuralGood(market, good, marketGood, offered)
      : isUneatenLiveAnimal(good)
        ? this.takeUneatenLiveAnimals(market, good, marketGood, amount)
        : amount;
    if (resolvedAmount <= 0) return;

    postStock(
      marketGood,
      good.i,
      resolvedAmount,
      "rural.harvest",
      isOrchardDrink(good.name) || good.tags.includes("liveAnimal") ? null : 2
    );
    recordGoodFlow({
      direction: "source",
      category: "ruralHarvest",
      livestockSourceCellId: good.tags.includes("liveAnimal") ? sourceCellId : undefined,
      livestockCohorts:
        sourceCellId === undefined
          ? undefined
          : shareCohorts(
              getLivestockDispatchTable()?.[`${sourceCellId}:${good.name}`]?.observation?.cohortHeads,
              // The ages of the animals the market took, when it took fewer than were offered.
              (dispatchedShare * resolvedAmount) / amount
            ),
      goodId,
      units: resolvedAmount,
      marketId,
      burgId: collectionBurgId || undefined
    });
    recordFoodMarketIntake(market, good.name, resolvedAmount);
    if (collectionBurgId) addWholesaleGoodStock(collectionBurgId, marketId, goodId, resolvedAmount);

    // 2026-08-08 (docs/temp/0807-alcoholic.md): rural/biome-produced goods (Grapes, Milk, Fish, Game,
    // Wood, ...) enter a market's stock through this path, never through sell() below — they're not
    // burg-manufactured, so no Deal/craft-sale event exists for them. Left unrecorded, the Goods
    // Editor's cumulative-sales counter (added earlier this session) only ever moved for craft goods
    // (Wine, Cheese), while their own raw ingredients — produced and consumed just as continuously —
    // sat at ~0, reading as though those goods were never actually reaching the market. Count a rural
    // harvest reaching the market as "sold" too, symmetric with sell()'s own event, and with how
    // getProduction() (economyTotals.ts) already folds rural cell output and burg output into one
    // "Produced" figure.
    const salesTable = getOrCreateCumulativeGoodsSales();
    if (salesTable)
      salesTable[good.i] = isOrchardDrink(good.name)
        ? (salesTable[good.i] ?? 0) + resolvedAmount
        : rn((salesTable[good.i] ?? 0) + resolvedAmount, 2);

    // Market-scoped counterpart — see the matching call site in sell() above.
    const marketProductionTable = getOrCreateMarketGoodProductionTotals();
    if (marketProductionTable) {
      const key = `${marketId}:${goodId}`;
      marketProductionTable[key] = isOrchardDrink(good.name)
        ? (marketProductionTable[key] ?? 0) + resolvedAmount
        : rn((marketProductionTable[key] ?? 0) + resolvedAmount, 2);
    }
  }

  /**
   * Buys up to the market's purchase room for a rural good and pays the farms for it at the farmgate,
   * on credit for what the cash does not cover. Returns the units bought.
   */
  private buyRuralGood(market: Market, good: Good, marketGood: Market["goods"][number], offered: number): number {
    const demandRecord = market.rawGoodDemand;
    const baseValue = good.value * getMarketPriceLevel(market);
    let bought = offered;
    // Dealers buy all that is offered while the good fetches its value or more, so a market whose
    // stock ran out (and whose recorded use fell to nothing) buys again. Below the value the market
    // holds back to the months of demand it can sell. Before the first raw-good pricing there is no
    // demand to cap by, so the start buys everything.
    // At a port the market also holds the wool the foreign buyers take this month for the return goods and
    // the inland markets' keep, and no more (docs/plan/wool-closed-market.md §2.2 の3).
    const portRoom = good.name === "Wool" ? (this.woolPortRoom.get(market.i) ?? 0) : 0;
    if (demandRecord && marketGood.price < baseValue) {
      // Recipes and the modelled demand are in the record; the households' own table (honey) is not.
      // The families' spinning wheels want the wool their clothes and blankets went without; their
      // own draws are in the record, so a short month must not hold the next month's buying short.
      const homeShort = good.name === "Wool" ? Math.max(0, market.ruralTextileProduction?.woolShortLots ?? 0) : 0;
      const demand = (demandRecord[good.i] ?? 0) + getMonthlyHouseholdDemand(market, good.name) + homeShort;
      // Cheese, wine, cider and raisins are made once a year and held to their year's reserve; the
      // pressing is already held to it, and the market buys what the pressing may make.
      const reserveRoom = getFoodProcessingProductionHeadroom(market, good.name, 0);
      const room = Math.max(
        0,
        demand * getMarketSettings().ruralGoodsStockMonths + portRoom - Math.max(0, marketGood.stock),
        Number.isFinite(reserveRoom) ? reserveRoom : 0
      );
      const dealer = good.name === "Wool" ? (this.woolDealerRoom.get(market.i) ?? 0) : 0;
      bought = Math.min(offered, room + dealer);
      if (dealer > 0) this.woolDealerRoom.set(market.i, Math.max(0, dealer - Math.max(0, bought - room)));
      if (bought < offered) {
        market.unsoldRuralGoods ??= {};
        market.unsoldRuralGoods[good.i] = rn((market.unsoldRuralGoods[good.i] ?? 0) + offered - bought, 4);
        recordAnnualUnsold(market, good.i, offered - bought);
      }
    }
    if (!(bought > 0)) return 0;
    // The farms are paid the new crop's price, the one the market's last pricing gives with the bought
    // lots in stock. The month before a vintage or a shearing, the old stock is short and dear; paying
    // that for the whole year's crop gave the wine farms twice its value.
    const intakePrice = getFarmgateIntakePrice(market, good, marketGood, Math.max(0, marketGood.stock) + bought);
    const cap = good.name === "Wool" ? this.woolIntakeCaps.get(market.i) : undefined;
    const price = cap === undefined ? intakePrice : Math.min(intakePrice, cap);
    payFarmsForRuralGoods(market, bought * price, "rural.goodsPurchase");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "rural.goodsPurchase",
      amount: -bought * price * FARMGATE_PRICE_SHARE,
      units: bought
    });
    return bought;
  }

  /**
   * Horses and the other live animals nobody eats are taken up to the months of demand the market can
   * sell, at any price: taking every horse once the price reached the value filled the stock for the
   * next month to send back. Their keepers bred no more foals than were wanted, so
   * the rest are counted as unsold and never reach the market: herd sales had put 13 times the horses
   * used into the stocks, holding the price at its floor (docs/plan/livestock-values-1300.md §7).
   */
  private takeUneatenLiveAnimals(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    offered: number
  ): number {
    const demand = market.rawGoodDemand?.[good.i];
    if (demand === undefined) return offered;
    const keep = demand * getMarketSettings().ruralGoodsStockMonths;
    // Dealers keep no more than they can sell; the rest, years of unused horses in a save from before
    // this rule, go back to the farms' work. The farms buy them back at the farmgate price of the
    // overfull stock, and only as many as they can pay for (docs/plan/uneaten-live-animal-payment.md).
    if (marketGood.stock > keep) {
      const returned = this.returnUneatenLiveAnimals(market, good, marketGood, marketGood.stock - keep);
      if (returned > 0) {
        recordGoodFlow({
          direction: "sink",
          category: "farmReturn",
          goodId: good.i,
          units: returned,
          marketId: market.i
        });
        setStock(marketGood, good.i, marketGood.stock - returned, "rural.farmReturn");
      }
    }
    const room = Math.max(0, keep - Math.max(0, marketGood.stock));
    const taken = Math.min(offered, room);
    if (taken < offered) {
      market.unsoldRuralGoods ??= {};
      market.unsoldRuralGoods[good.i] = rn((market.unsoldRuralGoods[good.i] ?? 0) + offered - taken, 4);
      recordAnnualUnsold(market, good.i, offered - taken);
    }
    if (taken > 0) this.payForUneatenLiveAnimals(market, good, marketGood, taken);
    return taken;
  }

  /** The market pays the farms for the live animals it took, at the farmgate price of the other rural goods. */
  private payForUneatenLiveAnimals(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    taken: number
  ): void {
    const price = getFarmgateIntakePrice(market, good, marketGood, Math.max(0, marketGood.stock) + taken);
    payFarmsForRuralGoods(market, taken * price, "rural.liveAnimalPurchase");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "rural.liveAnimalPurchase",
      amount: -taken * price * FARMGATE_PRICE_SHARE,
      units: taken
    });
  }

  /**
   * The farms buy back the live animals above the market's keep at the farmgate price of the stock as
   * it stands, low with the surplus, as many as their purse pays for. Returns the heads sent back. A market without a
   * cash ledger or a farm purse sends all back unpaid, as it took them unpaid.
   */
  private returnUneatenLiveAnimals(
    market: Market,
    good: Good,
    marketGood: Market["goods"][number],
    excess: number
  ): number {
    const treasury = market.marketTreasury;
    if (!treasury || !market.foodLedger) return excess;
    const unitPrice = getFarmgateIntakePrice(market, good, marketGood, marketGood.stock) * FARMGATE_PRICE_SHARE;
    if (!(unitPrice > 0)) return excess;
    const bill = rn(excess * unitPrice, 2);
    if (!(bill > 0)) return excess;
    const paid = debitRuralHouseholdWealth(market, bill, "rural.liveAnimalReturn");
    if (paid > 0) postMarketCash(treasury, paid, "rural.liveAnimalReturn");
    return paid >= bill ? excess : (excess * paid) / bill;
  }

  private addRuralGoodTotal(
    totalsByMarket: RuralTotalsByMarket,
    marketId: number,
    collectionBurgId: number,
    goodId: number,
    amount: number
  ): void {
    const totalsByCollectionBurg = totalsByMarket.get(marketId) ?? new Map<number, MarketGoodTotals>();
    const totals = totalsByCollectionBurg.get(collectionBurgId) ?? new Map<number, number>();
    totals.set(goodId, (totals.get(goodId) ?? 0) + amount);
    totalsByCollectionBurg.set(collectionBurgId, totals);
    totalsByMarket.set(marketId, totalsByCollectionBurg);
  }

  /** Valid Burg depots grouped by the market they physically serve. */
  private getCollectionBurgsByMarket(): Map<number, Burg[]> {
    const byMarket = new Map<number, Burg[]>();
    for (const burg of this.worldContext.pack.burgs) {
      if (!burg.i || burg.removed || !burg.market) continue;
      const burgs = byMarket.get(burg.market) ?? [];
      burgs.push(burg);
      byMarket.set(burg.market, burgs);
    }
    return byMarket;
  }

  /**
   * Rural output is collected at the closest active Burg in the same market.
   * A missing depot deliberately returns 0: the canonical market stock still increases and
   * reconciliation later places it at the market center once the topology has a Burg again.
   */
  private getCollectionBurgId(cellId: number, marketId: number, burgsByMarket: ReadonlyMap<number, Burg[]>): number {
    const burgs = burgsByMarket.get(marketId);
    if (!burgs?.length) return 0;

    const point = this.worldContext.pack.cells.p?.[cellId];
    if (!point) {
      const market = this.marketById[marketId];
      return burgs.find(burg => burg.i === market?.centerBurgId)?.i ?? burgs[0].i!;
    }

    let closest = burgs[0];
    let closestDistance = Math.hypot((closest.x ?? 0) - point[0], (closest.y ?? 0) - point[1]);
    for (const burg of burgs.slice(1)) {
      const distance = Math.hypot((burg.x ?? 0) - point[0], (burg.y ?? 0) - point[1]);
      if (distance < closestDistance || (distance === closestDistance && burg.i! < closest.i!)) {
        closest = burg;
        closestDistance = distance;
      }
    }
    return closest.i!;
  }

  initializeMarketPrices(): void {
    applyHouseholdGoodValues();
    applyFodderValue();
    // stapleFood (Grain) pricing is owned by foodLedgerConsumption.ts's monthly settlement.
    const goods = getGoods()
      .filter(isGoodEnabled)
      .filter(good => !good.tags.includes("stapleFood") && !hasSettledPrice(good));
    const consumerDemandFactors = this.collectConsumerDemand(goods);
    const industrialDemandFactors = this.collectIndustrialDemand(goods, consumerDemandFactors);
    const { average: avgIngredientsCostByGood, byRecipe: recipeBaseCostsByGood } =
      this.calculateAverageBaseCostByGood(goods);
    const populationByMarket = this.calculatePopulationByMarket();
    const textilePopulationByMarket = this.calculateTextilePopulationByMarket();
    // Ore and Ingots have no cell distribution and no recipe, so neither pass priced them: their
    // price only moved when a sale or a failed purchase pushed it, and a town that never saw an
    // Ingot kept the stale price that made nobody carry one there (docs/plan/farm-labour-calibration.md §17).
    const metalDemandByMarket = this.collectOutstandingStateMetallurgDemand(goods);
    this.addCalibratedMetalInputDemand(goods, metalDemandByMarket);
    this.addSmelterOreDemand(goods, metalDemandByMarket);
    // The village churches' lead is bought by the parish, not by a craft (mineral-earth-composition.md §13).
    for (const [marketId, byGood] of getParishLeadDemandByMarket()) {
      const demandByGood = metalDemandByMarket.get(marketId) ?? new Map<number, number>();
      for (const [goodId, units] of byGood) demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
      metalDemandByMarket.set(marketId, demandByGood);
    }
    // The first pricing after world birth opens these goods at their settled stock (startLineStock.ts).
    // Slaughter by-products and the goods the towns buy to a target, priced from the towns'
    // targets against stock (docs/plan/byproduct-prices.md §3).
    const townTargets =
      getMarketSettings().byproductPricing === "stockAndDemand" ? this.collectTownTargetDemand(goods) : undefined;
    const seedStartLine = takeStartLineStockPending();
    const startLine = (good: Good) => seedStartLine && START_LINE_STOCK_GOODS.has(good.name);
    const woolExportDemand = getWoolBarterExportDemand();
    const withWoolCoin = isWoolCoinSettlementEnabled();
    // The month of iron goods the towns and farm families buy (docs/plan/iron-supply.md §25.10 option P1): no per-head
    // factor asks for them, so an empty market's Nails stayed at their value and a market with a month of them fell to
    // a third of it. Not the horseshoes and harness: bought with a set purse, a price they raised bought half as many
    // shoes (§25.12, §25.13).
    const ironwareDemand = getIronwareTradeDemandByMarket({ horseGoods: false });
    // The towns' Charcoal floor, the sacks their smiths' floors burn: the per-head factor asked about 1% of it, so the
    // price sat at the Wood it is burned from and the towns without a furnace burned a third of their floor
    // (docs/plan/arms-stockpile.md §9.13 H11, docs/analytics/price-signal-20261221.md).
    const townCharcoalFloor = this.collectTownFloorDemand(goods, "Charcoal");
    // The towns' Tools floor, the farms' tools in it: the price asked only for the towns' own, so where ingots were dear
    // the markup sat at its floor and the smiths' floor plans failed for want of a profit (docs/plan/arms-stockpile.md
    // §9.13 H38, H40). The price asks at least the floor.
    const townToolsFloor = this.collectTownFloorDemand(goods, "Tools");
    // The Stone and Brick the builders lay and the Clay: no per-head factor asks for them.
    const townMasonryDemand = new Map<number, Map<number, number>>();
    this.addTownMasonryDemand(goods, townMasonryDemand);
    // Ore and ingots shipped out count as demand only where a mine or furnace works them (docs/plan/
    // iron-distribution.md §5 J1): in a market without one, the ore the speculative trade brought in and carried on
    // read as demand, held its price near the value and drew the next month's ore there again.
    const oreAndIngotWorks = getOreAndIngotWorksByMarket();
    // What bringing an ingot costs where no works make it, from last month's prices (docs/plan/arms-stockpile.md
    // §9.13 H15).
    const landedCostFloors = this.collectLandedCostFloors(goods, oreAndIngotWorks);

    for (const market of getMarkets()) {
      const population = populationByMarket[market.i] || 0;
      const textileOrders = getTextileMarketOrders(market);
      // Money-supply price level (docs/plan/money-supply-mint.md §4.3): the value every price and
      // price band is reckoned from. 1 when the setting is off.
      const priceLevel = getMarketPriceLevel(market);

      // Raw goods are priced from at least what recipes drew last cycle: the modelled demand left
      // out the town workshops' wool, so wool sat at 0.3 of its value on a month's stock
      // (docs/plan/raw-good-processing-demand.md).
      const processingUse =
        getMarketSettings().rawGoodDemand === "withProcessingUse" ? (market.rawProcessingUse ?? {}) : undefined;
      market.rawProcessingUse = {};
      // Ore and ingots the trade took from here since the last pass: a mining or smelting market is
      // priced right after the month's output is put in, and without its exports it looked glutted
      // and fell to 0.3 of the value while its stock went out (docs/plan/iron-supply.md §16.5 option J).
      const mineralExports = market.mineralExports ?? {};
      market.mineralExports = {};
      market.rawGoodDemand = {};
      market.ruralPriceTerms = {};

      // First pass: raw goods - price from demand/supply ratio
      for (const good of goods) {
        const mineOrFurnaceGood = isMineOrFurnaceGood(good);
        // Milk, like orchard fruit, is made into cheese where it is drawn and never stands in a town's
        // stock, so the towns' unmet fresh-milk wish would hold it at the ceiling (milk-value-20261117.md).
        const farmgateReferenceGood = good.name === "Apples" || good.name === "Pears" || good.name === "Milk";
        if (townTargets && isStockPricedByproduct(good)) {
          const marketGood = this.getMarketGood(market, good);
          const baseValue = good.value * priceLevel;
          // A slaughter by-product keeps months of use in stock before it spoils or ships, so its price
          // compares the stock with that many months (docs/plan/tallow-supply-and-farm-uses.md §7).
          const months = SLAUGHTER_BYPRODUCTS.has(good.name) ? getMarketSettings().byproductPriceStockMonths : 1;
          const monthly = townTargets.get(market.i)?.get(good.i) ?? 0;
          const demand = monthly * months;
          // The farms' wax is bought up to the months of this demand (buyRuralGood): without it the record
          // read 0, and a market whose wax was below its value bought none of it (trade-direction-20261130.md §3.1).
          const monthlyDemand = Math.max(monthly, processingUse?.[good.i] ?? 0);
          market.rawGoodDemand[good.i] = rn(monthlyDemand, 4);
          recordAnnualDemand(market, good.i, monthlyDemand);
          market.ruralPriceTerms[good.i] = [0, baseValue, demand];
          const targetPrice = getRawGoodTargetPrice(good, baseValue, demand, marketGood.stock);
          const prevPrice = marketGood.price > 0 ? marketGood.price : baseValue;
          marketGood.price = relaxMarketPrice(
            prevPrice,
            targetPrice,
            getPriceFloor(good, baseValue),
            baseValue * PRICE_CEILING_FACTOR
          );
          continue;
        }
        // Wool is shorn from the standing flock, with no cell distribution or recipe, so no pass priced
        // it and only sales pressure moved it, to 0.3 of its value (docs/plan/raw-good-processing-demand.md).
        const shornGood = processingUse !== undefined && good.name === "Wool";
        if (!good.distribution && !mineOrFurnaceGood && !farmgateReferenceGood && !shornGood) {
          // A raw good the farms grow with no cell distribution (olives, dates, chestnuts) is priced
          // elsewhere, but the market still buys the farms' crop up to the months of its demand
          // (buyRuralGood). Without a record a market whose olives were below their value bought none, and
          // its oil presses went without (docs/analytics/trade-direction-20261130.md §3.1).
          if (!good.recipes?.length && isFarmgatePaidRuralGood(good)) {
            const demand = Math.max(
              this.calculateGoodDemand(
                good,
                population,
                textilePopulationByMarket[market.i] || population,
                consumerDemandFactors[good.i] || 0,
                industrialDemandFactors[good.i] || 0,
                market.goods[good.i]?.price,
                market.i,
                textileOrders
              ),
              processingUse?.[good.i] ?? 0
            );
            market.rawGoodDemand[good.i] = rn(demand, 4);
            recordAnnualDemand(market, good.i, demand);
          }
          continue;
        }
        const marketGood = this.getMarketGood(market, good);
        if (farmgateReferenceGood) {
          // Source-cell fruit and milk never form a normal raw Market stock. Empty pooled stock is not
          // evidence of farmgate scarcity. Use the explicit bulk reference, including money level.
          const reference = good.value * priceLevel;
          marketGood.price = relaxMarketPrice(
            marketGood.price || reference,
            reference,
            reference * PRICE_FLOOR_FACTOR,
            reference * PRICE_CEILING_FACTOR
          );
          continue;
        }
        const consumerDemand = consumerDemandFactors[good.i] || 0;
        const industrialDemand = industrialDemandFactors[good.i] || 0;
        const modelledDemand =
          this.calculateGoodDemand(
            good,
            population,
            textilePopulationByMarket[market.i] || population,
            consumerDemand,
            industrialDemand,
            marketGood.price,
            market.i,
            textileOrders
          ) +
          (mineOrFurnaceGood
            ? (metalDemandByMarket.get(market.i)?.get(good.i) ?? 0) +
              (isExportDemandCounted(good, oreAndIngotWorks.get(market.i)) ? (mineralExports[good.i] ?? 0) : 0)
            : 0) +
          (townMasonryDemand.get(market.i)?.get(good.i) ?? 0);
        // Wood is priced from the draw the woodcutters cut to, against the months of it they keep in
        // stock: the per-head factors were 3-4% of what heating, building and ships took, so the six
        // months' stock held Wood at its floor (docs/plan/firewood-pricing.md).
        const woodDraw = good.name === "Wood" ? market.woodSupply?.smoothedDraw : undefined;
        const yardBirdDemand =
          good.name in HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR
            ? (this.getTownPeople(market.i) * HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR[good.name]) / 12
            : 0;
        // The larger, not the sum: the modelled demand already holds the rural weaving orders.
        const demand = woodDraw ?? Math.max(modelledDemand, processingUse?.[good.i] ?? 0, yardBirdDemand);
        market.rawGoodDemand[good.i] = rn(demand, 4);
        recordAnnualDemand(market, good.i, demand);
        // Include foreign export demand in port wool pricing (without inflating domestic rawGoodDemand keep).
        // initializeMarketPrices() runs after collectRuralProduction() and before settleByproductExport(),
        // so marketGood.stock already contains this cycle's wool awaiting export; adding only unsoldRuralGoods
        // represents total supply entering the port without double-counting shipped lots (sheep-target-setting.md §21–§22).
        const exportDemand = good.name === "Wool" ? (woolExportDemand.get(market.i) ?? 0) : 0;
        const pricingDemand = demand + exportDemand;
        const baseValue = good.value * priceLevel;
        market.ruralPriceTerms[good.i] = [0, baseValue, pricingDemand];
        // Foreign buyers bid only up to the export ceiling, so export demand lifts the target price at most
        // to that ceiling while genuine domestic scarcity can still lift it above the ceiling and pause export.
        // Where they also pay in silver they take every lot the port does not keep at that ceiling, so a port
        // with wool to ship is priced at it: priced from last month's shipments against this month's clip, the
        // price sat at 0.6 of the value (docs/analytics/wool-price-20261218.md, labor-per-good.md §10.16).
        const floor = getPriceFloor(good, baseValue);
        if (startLine(good)) seedStartLineStock(marketGood, good.i, demand);
        const unsoldWool = exportDemand > 0 ? Math.max(0, market.unsoldRuralGoods?.[good.i] ?? 0) : 0;
        // Stone too is priced against the months of it the quarries keep cut.
        const coverMonths =
          woodDraw !== undefined
            ? WOOD_STOCK_COVER_MONTHS
            : good.name === "Stone" && getEconomyCalibrationState().applyCalibration
              ? QUARRY_STOCK_MONTHS
              : 1;
        const pricedStock = (marketGood.stock + unsoldWool) / coverMonths;
        const domesticTarget = getRawGoodTargetPrice(good, baseValue, demand, pricedStock);
        let targetPrice = domesticTarget;
        if (exportDemand > 0) {
          const exportCeiling = baseValue * getMarketSettings().woolExportPriceShare;
          const combinedTarget = getRawGoodTargetPrice(good, baseValue, pricingDemand, pricedStock);
          targetPrice =
            domesticTarget >= exportCeiling
              ? domesticTarget
              : withWoolCoin
                ? exportCeiling
                : Math.min(combinedTarget, exportCeiling);
        }
        // A market that buys its ingots in is priced no lower than what bringing them costs: priced by its stock
        // alone, a lot that came in fell to the iron town's price, and the next lot never paid its carriage
        // (docs/plan/arms-stockpile.md §9.13 H15).
        // The floor is the trade's break-even, so a margin over it lets the lot that keeps the market stocked pay
        // (H23: at break-even the ingots piled up at the works while the markets held at the floor went short).
        const landedCost = landedCostFloors.get(market.i)?.get(good.i);
        if (landedCost !== undefined)
          targetPrice = Math.max(
            targetPrice,
            Math.min(landedCost * (1 + getMarketSettings().landedCostFloorMargin), baseValue * PRICE_CEILING_FACTOR)
          );
        const prevPrice = marketGood.price > 0 ? marketGood.price : baseValue;
        marketGood.price = relaxMarketPrice(prevPrice, targetPrice, floor, baseValue * PRICE_CEILING_FACTOR);
      }

      // Second pass: manufactured goods - average local ingredient cost + demand-scaled value-added.
      // The value-added slice (not the ingredient-cost slice, which stays cost-reflective) shrinks
      // toward zero once a market is oversupplied relative to modeled demand for that specific good
      // and grows when scarce, using the same demand/stock ratio shape as the raw-goods pass above.
      // Without this, a manufactured good's price — and thus its guild's margin-based income
      // (guildTreasury.ts) and the production-decision algorithm's projected gain for it
      // (production-generator.ts) — never responded to how much of it had already piled up unsold,
      // so a handful of high-markup/cheap-input goods (e.g. Paper, Cloth) stayed the most profitable
      // thing to manufacture forever, in every burg, regardless of realistic demand.
      for (const good of goods) {
        if (!good.recipes?.length) continue;
        const marketGood = this.getMarketGood(market, good);
        const ingredientRows = new Map<number, Market["goods"][number]>();
        const makeable: boolean[] = [];
        const recipeEntries = good.recipes.map((recipe, index) => {
          makeable[index] = true;
          return Object.entries(recipe).flatMap(([ingIdStr, amount]) => {
            const ing = Goods.get(+ingIdStr);
            if (!ing || !isGoodEnabled(ing)) {
              makeable[index] = false;
              return [];
            }
            ingredientRows.set(ing.i, this.getMarketGood(market, ing));
            return [{ goodId: ing.i, amount }];
          });
        });
        const costChoice = getRecipeCostChoice(
          good.name,
          recipeEntries,
          goodId => ingredientRows.get(goodId)?.price ?? 0,
          goodId => ingredientRows.get(goodId)?.stock ?? 0,
          isReturnableDrink(good.name) ? isDrinkContainerId : undefined,
          makeable
        );
        const avgMarketCost = costChoice.cost;
        marketGood.costBasis = rn(avgMarketCost, 2);

        // The value added is read from the same recipe as the cost: a Tools price over its iron, with the iron
        // route's markup, not the mean of the iron and bronze routes (docs/plan/charcoal-value-1300.md Decision 21A).
        const avgBaseCost =
          (costChoice.recipeIndex === undefined
            ? undefined
            : recipeBaseCostsByGood[good.i]?.[costChoice.recipeIndex]) ??
          avgIngredientsCostByGood[good.i] ??
          0;
        const baseMarkup = Math.max(0, good.value - avgBaseCost) * priceLevel;

        const consumerDemand = consumerDemandFactors[good.i] || 0;
        const industrialDemand = industrialDemandFactors[good.i] || 0;
        const householdDemand =
          townTargets && getGoodDemandCalibration(good.name)?.householdPurchase
            ? (townTargets.get(market.i)?.get(good.i) ?? 0)
            : isOrchardDrink(good.name) || isPricedByHouseholdDemand(good)
              ? getMonthlyHouseholdDemand(market, good.name)
              : this.calculateGoodDemand(
                  good,
                  population,
                  textilePopulationByMarket[market.i] || population,
                  consumerDemand,
                  industrialDemand,
                  marketGood.price,
                  market.i,
                  textileOrders
                );
        // The yards' coming month of sails, ropes and tar: no household asks for them, so without it
        // their price stayed at cost on an empty stock (shipyard-material-pricing.md).
        const demand = Math.max(
          householdDemand +
            (ShipyardPriceDemand.getMonthlyDrawByGood(market.i).get(good.i) ?? 0) +
            (ironwareDemand.get(market.i)?.get(good.i) ?? 0) +
            (townCharcoalFloor?.goodId === good.i ? (townCharcoalFloor.lots.get(market.i) ?? 0) : 0) +
            (townMasonryDemand.get(market.i)?.get(good.i) ?? 0),
          townToolsFloor?.goodId === good.i ? (townToolsFloor.lots.get(market.i) ?? 0) : 0
        );
        recordAnnualDemand(market, good.i, demand);
        if (startLine(good)) seedStartLineStock(marketGood, good.i, demand);
        if (
          market.ruralPriceTerms &&
          isFarmgatePaidRuralGood(good) &&
          (isOrchardDrink(good.name) || isPricedByHouseholdDemand(good))
        )
          market.ruralPriceTerms[good.i] = [avgMarketCost, baseMarkup, demand];
        const supply = getPricedSupply(market, good.name, marketGood.stock, demand);
        const supplyRatio = (demand + LAPLACE_PRICE_SMOOTHING) / (supply + LAPLACE_PRICE_SMOOTHING);
        const demandMarkup = baseMarkup * minmax(supplyRatio, PRICE_FLOOR_FACTOR, PRICE_CEILING_FACTOR);

        // Narrow-margin crafts (avgBaseCost / value >= NARROW_MARGIN_MATERIAL_SHARE, e.g. Leather
        // Goods and Tallow Candles) can deadlock below the market round-trip spread + sales toll
        // when stock is short. Lift targetPrice only while stock < demand, keeping the standard
        // ceiling and relaxMarketPrice smoothing intact.
        const isNarrowMarginShortage =
          avgMarketCost > 0 &&
          good.value > 0 &&
          avgBaseCost / good.value >= NARROW_MARGIN_MATERIAL_SHARE &&
          demand > 0 &&
          supply < demand;
        const roundTripBreakEven = isNarrowMarginShortage
          ? avgMarketCost * ((1 + MARKET_MARGIN) / Math.max(0.1, 1 - MARKET_MARGIN)) * NARROW_MARGIN_TOLL_BUFFER
          : 0;
        const demandPrice = isNarrowMarginShortage
          ? Math.max(avgMarketCost + demandMarkup, roundTripBreakEven + demandMarkup * NARROW_MARGIN_MARKUP_SHARE)
          : avgMarketCost + demandMarkup;
        const baseValue = good.value * priceLevel;
        const targetPrice = minmax(demandPrice, baseValue * PRICE_FLOOR_FACTOR, baseValue * PRICE_CEILING_FACTOR);
        const prevPrice = marketGood.price > 0 ? marketGood.price : baseValue;
        marketGood.price = relaxMarketPrice(
          prevPrice,
          targetPrice,
          baseValue * PRICE_FLOOR_FACTOR,
          baseValue * PRICE_CEILING_FACTOR
        );
      }
    }
    // No town multiplier after the pass: laid on the price every month, it compounded and held a stocked market's
    // price at about two thirds of its target (docs/plan/arms-stockpile.md §9.13 H13).
    this.applyMoneySupplyPriceLevel();
  }

  public get(marketId: number | undefined): Market | undefined {
    if (!marketId) return undefined;
    const indexed = this.marketById[marketId];
    if (indexed) return indexed;
    // Loaded maps restore the market array before this in-memory index is rebuilt.
    const market = getMarkets().find(candidate => candidate.i === marketId);
    if (market) this.marketById[marketId] = market;
    return market;
  }

  /**
   * L7: scale every non-staple mid-price by the state's mint sufficiency. Missing ledgers and
   * the 6–12 month band are a no-op (`getMoneyPriceLevel` = 1), so existing tests and a healthy
   * mint do not move. stapleFood stays on the food-ledger grain price. Under the money-supply
   * model the level is already in each good's base value above, so this is a no-op.
   */
  private applyMoneySupplyPriceLevel(): void {
    for (const market of getMarkets()) {
      const multiplier = getMoneyPriceLevelForMarket(market);
      if (multiplier === 1) continue;
      for (const good of getGoods().filter(isGoodEnabled)) {
        if (good.tags.includes("stapleFood") || good.tags.includes("stapleCrop") || hasSettledPrice(good)) continue;
        const marketGood = this.getMarketGood(market, good);
        marketGood.price = roundMarketPrice(
          minmax(marketGood.price * multiplier, good.value * PRICE_FLOOR_FACTOR, good.value * PRICE_CEILING_FACTOR)
        );
      }
    }
  }

  // Display name: the custom name if set, otherwise derived from the center burg.
  public getName(market: Market): string {
    return market.name || this.worldContext.pack.burgs[market.centerBurgId]?.name || `Market ${market.i}`;
  }

  /**
   * Distance a town promoted during the run must keep from every market centre to open its own
   * market: the generation spacing for the current burg count, times the world's setting.
   */
  getFoundingSpacing(): number {
    const { graphWidth, graphHeight, pack } = this.worldContext;
    return (
      getMarketGenerationSpacing(graphWidth, graphHeight, pack.burgs.length) * getMarketSettings().foundingSpacingFactor
    );
  }

  /**
   * `spaced`: a town promoted during the run (world birth included) opens a market only as far
   * from every centre as markets are spaced at generation; nearer, it stays in the market whose
   * catchment already holds it (docs/plan/market-founding-viability.md §3.1). The player's own
   * Add market is not limited.
   */
  addMarket(burgId: number, { spaced = false }: { spaced?: boolean } = {}): Market | null {
    const burg = (this.worldContext.pack.burgs as Burg[])[burgId];
    if (!burg || burg.removed) return null;

    const markets = getMarkets();
    if (markets.some(m => m.centerBurgId === burgId)) {
      return null;
    }

    if (spaced && !this.usesStateBoundedTerritories()) {
      const spacing = this.getFoundingSpacing();
      const burgs = this.worldContext.pack.burgs as Burg[];
      const crowded = markets.some(market => {
        const center = burgs[market.centerBurgId];
        return center && !center.removed && Math.hypot(center.x - burg.x, center.y - burg.y) < spacing;
      });
      if (crowded) {
        const column = getMarketCellColumn();
        if (burg.cell >= 0 && burg.cell < column.length) burg.market = column[burg.cell] || 0;
        return null;
      }
    }

    // A new frontier village is supplied by the merchants who already serve
    // that polity. Do not plant a second market inside the same state.
    if (this.usesStateBoundedTerritories()) {
      const stateId = burg.state || this.worldContext.pack.cells.state?.[burg.cell] || 0;
      const existing = this.findMarketForState(stateId, markets);
      if (existing) {
        const column = getMarketCellColumn();
        if (burg.cell >= 0 && burg.cell < column.length) column[burg.cell] = existing.i;
        burg.market = existing.i;
        burg.plaza = burg.plaza || 1;
        return null;
      }
    }

    const maxId = markets.reduce((max, m) => Math.max(max, m.i), 0);
    const marketId = maxId + 1;
    const market: Market = {
      i: marketId,
      centerBurgId: burgId,
      color: getRandomColor(),
      goods: {},
      warehouseSecurity: 50,
      warehouseSanitation: 50
    };
    markets.push(market);
    setDeals([]);
    this.invalidateTradeRouteCache();
    this.invalidateRuralProductionCache();

    this.indexMarkets();
    getMarketCellColumn()[burg.cell] = marketId;
    burg.market = marketId;
    burg.plaza = 1;
    syncMarketManagers([market]);
    syncBurgMarketLedgers();

    return market;
  }

  /**
   * Removes a market in the editor. Its holdings are handed over as a dissolved market's are, cargo included, to the
   * market that takes its centre or most of its land; with none left to take them it is wound up
   * (marketLiquidation.ts; docs/plan/economy/orphaned-asset-attribution.md §3.1).
   */
  removeMarket(marketId: number): boolean {
    const markets = getMarkets();
    const marketIndex = markets.findIndex(m => m.i === marketId);
    if (marketIndex === -1) return false;

    const market = markets[marketIndex];
    if (markets.length > 1 && this.dissolveMarket(market, true)) {
      // A town of its land that no market reaches any more keeps no ledger.
      const writeOffs = noWriteOffs();
      releaseMarketlessTowns(writeOffs);
      reportWriteOffs(writeOffs, "market");
      syncBurgMarketLedgers();
      return true;
    }
    const centerBurg = (this.worldContext.pack.burgs as Burg[])[market.centerBurgId];

    const writeOffs = noWriteOffs();
    liquidateMarket(market, writeOffs);
    if (centerBurg) centerBurg.plaza = 0;
    markets.splice(marketIndex, 1);
    setDeals([]);
    this.invalidateTradeRouteCache();
    this.invalidateRuralProductionCache();

    if (markets.length) {
      this.expandTerritories();
    } else {
      getMarketCellColumn().fill(0);
      for (const burg of this.worldContext.pack.burgs as Burg[]) {
        if (!burg.i || burg.removed) continue;
        burg.market = 0;
        burg.plaza = 0;
      }
    }

    releaseMarketlessTowns(writeOffs);
    reportWriteOffs(writeOffs, "market");
    syncBurgMarketLedgers();

    return true;
  }

  /**
   * Monthly: dissolves each market whose rural purse per head stayed below the world setting's
   * share of the median market's for its months (docs/plan/market-founding-viability.md §3.2).
   * `windDown` first stops new trade with it and waits for the cargo between markets on the way
   * (its towns' caravans are handed over); `handOver` dissolves it at once. Returns the dissolved market ids.
   */
  dissolveUnviableMarkets(): number[] {
    if (this.usesStateBoundedTerritories()) return [];
    const { dissolveWealthShare, dissolveMonths, dissolveCargo } = getMarketSettings();
    if (!(dissolveWealthShare > 0) || getMarkets().length < 2) {
      for (const market of getMarkets()) delete market.dissolving;
      return [];
    }
    const due = updateLowRuralWealthMonths(
      getRuralPopulationByMarket(getMarketCellColumn()),
      dissolveWealthShare,
      dissolveMonths
    );
    const dissolved: number[] = [];
    for (const market of due) {
      if (getMarkets().length < 2) break;
      if (dissolveCargo === "windDown") {
        market.dissolving = true;
        if (hasMarketTrafficInFlight(market)) continue;
      } else if (marketTrafficInFlight(market) === "merchantShips") continue;
      if (this.dissolveMarket(market, dissolveCargo === "handOver")) dissolved.push(market.i);
    }
    return dissolved;
  }

  /** Redraws the catchments without `market` and hands its holdings to the market that takes its centre. */
  private dissolveMarket(market: Market, handOverCargo: boolean): boolean {
    const markets = getMarkets();
    const index = markets.indexOf(market);
    if (index === -1) return false;
    const burgs = this.worldContext.pack.burgs as Burg[];
    const center = burgs[market.centerBurgId];
    const previous = getMarketCellColumn().slice();
    const remaining = markets.filter(other => other !== market);
    if (center) center.plaza = 0;
    this.indexMarkets(remaining);
    const next = this.expandMarkets(remaining);

    let into = center ? this.get(next[center.cell]) : undefined;
    if (!into || into === market) {
      const taken = new Map<number, number>();
      previous.forEach((owner, cellId) => {
        if (owner === market.i && next[cellId]) taken.set(next[cellId], (taken.get(next[cellId]) ?? 0) + 1);
      });
      const [best] = [...taken.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      into = best ? this.get(best[0]) : undefined;
    }
    if (!into) {
      // Nowhere to go: restore the market's catchment.
      this.indexMarkets(markets);
      this.expandMarkets(markets);
      if (center) center.plaza = 1;
      return false;
    }

    // The rural purses follow their farms while the market is still listed.
    moveFarmHoldings(previous, next);
    absorbMarketHoldings(market, into);
    handOverLocalDeliveries(market, into);
    // `windDown` waited for the trade with other markets: what is left is the towns' caravans.
    handOverTrade(market, into);
    if (handOverCargo) ExportStaging.returnSelfAddressedLots();
    markets.splice(index, 1);
    setDeals([]);
    this.invalidateTradeRouteCache();
    this.invalidateRuralProductionCache();
    this.indexMarkets();
    syncBurgMarketLedgers();
    return true;
  }

  quoteMarket(
    market: Market,
    goodId: number,
    customerBurgId = market.centerBurgId
  ): { stock: number; buyPrice: number; sellPrice: number } {
    const good = Goods.get(goodId);
    if (!good || !isGoodEnabled(good)) return { stock: 0, buyPrice: 0, sellPrice: 0 };
    const row = this.getMarketGood(market, good);
    return {
      stock: row.stock,
      buyPrice: this.customerBuyPrice(row.price, customerBurgId, goodId),
      sellPrice: this.customerSellPrice(row.price, customerBurgId, goodId)
    };
  }

  buy(options: MarketPurchaseOptions): Deal | null {
    return buyMarketGoods(options, this.get(options.burg.market));
  }

  sell({
    burg,
    good,
    units,
    taxRate,
    budget = Infinity,
    exactUnits = false
  }: {
    burg: Burg;
    good: Good;
    units: number;
    taxRate: number;
    /** Producer-purchase cash reserved for this Burg in the current production cycle. */
    budget?: number;
    exactUnits?: boolean;
  }): Deal | null {
    if (!isGoodEnabled(good)) return null;
    const market = this.get(burg.market);
    if (!market || units <= 0) return null;

    const marketGood = this.getMarketGood(market, good);
    const price = this.customerSellPrice(marketGood.price, burg.i, good.i);
    // A price of nothing buys nothing: dividing an empty budget by it made the market's cash NaN (docs/analytics/bulk-building-materials-20261222.md).
    if (!(price > 0)) return null;
    const treasury = market.marketTreasury ?? { balance: 0 };
    // General-goods sales are actual wholesale purchases. A Market cannot create a
    // producer's revenue merely by accepting inventory: it needs cash on hand first.
    // `budget` additionally prevents an earlier Burg from consuming another Burg's
    // population-weighted share of that cash.
    const maintenanceReach = 0.25 + 0.75 * (market.maintenanceCondition ?? 1);
    const available = Math.min(units, budget / price, (treasury.balance * maintenanceReach) / price);
    const actualUnits = exactUnits ? available : rn(available, 2);
    if (actualUnits < (exactUnits ? 1e-12 : 0.01)) return null;
    const grossRevenue = exactUnits ? actualUnits * price : rn(actualUnits * price, 2);
    const tax = exactUnits ? actualUnits * price * taxRate : rn(actualUnits * price * taxRate, 2);
    setMarketCash(
      treasury,
      exactUnits ? Math.max(0, treasury.balance - grossRevenue) : rn(Math.max(0, treasury.balance - grossRevenue), 2),
      "market.burgSale"
    );
    market.marketTreasury = treasury;
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "market.burgSale",
      amount: -grossRevenue,
      units: actualUnits
    });
    const deals = getDeals();
    const deal: Deal = {
      i: deals.length,
      seller: burg.i!,
      sellerType: "burg",
      buyer: market.i,
      buyerType: "market",
      good: good.i,
      units: actualUnits,
      price,
      tax
    };
    deals.push(deal);
    this.receiveBurgGoods(market, marketGood, burg, good, actualUnits, exactUnits);

    return deal;
  }

  /**
   * Takes a town's units into the market's stock, sold or consigned: the stock and its depot, the
   * flow and food records, the price pressure and the sales counters.
   */
  private receiveBurgGoods(
    market: Market,
    marketGood: Market["goods"][number],
    burg: Burg,
    good: Good,
    actualUnits: number,
    exactUnits: boolean
  ): void {
    setStock(
      marketGood,
      good.i,
      exactUnits ? marketGood.stock + actualUnits : rn(marketGood.stock + actualUnits, 2),
      "burg.receive"
    );
    recordGoodFlow({
      direction: "source",
      category: "burgCraft",
      goodId: good.i,
      units: actualUnits,
      marketId: market.i,
      burgId: burg.i,
      guildDomain: getCraftDomainForGood(good.name) ?? undefined
    });
    recordFoodMarketIntake(market, good.name, actualUnits);
    // A burg's automatic production reaches its own collection/wholesale depot first.
    // Market.goods remains the canonical market-wide total; this records its physical location.
    addWholesaleGoodStock(burg.i!, market.i, good.i, actualUnits);

    if (!isPricedByHouseholdDemand(good) && !hasSettledPrice(good))
      marketGood.price = roundMarketPrice(this.applyMarketPressure(good.value, marketGood.price, -actualUnits));

    // Cumulative-sales counter for the Goods Editor (docs/temp/0807-alcoholic.md's Balance History
    // investigation surfaced the need for a session-long "units sold" figure distinct from the
    // per-cycle `production` snapshot and the deals list, which is wiped every cycle). Persists until
    // explicitly reset. addRuralOutput() below records the same counter for rural/biome-produced goods,
    // which never reach the market through this burg-manufacture path.
    const salesTable = getOrCreateCumulativeGoodsSales();
    if (salesTable) salesTable[good.i] = rn((salesTable[good.i] ?? 0) + actualUnits, 2);

    // Market-scoped counterpart of the above, keyed "marketId:goodId" — see
    // getOrCreateMarketGoodProductionTotals()'s doc-comment for the consumer (faunaPopulation.ts's
    // §4.5 demand sampling) that needs per-market granularity the world-wide table above can't give.
    const marketProductionTable = getOrCreateMarketGoodProductionTotals();
    if (marketProductionTable) {
      const key = `${market.i}:${good.i}`;
      marketProductionTable[key] = rn((marketProductionTable[key] ?? 0) + actualUnits, 2);
    }
  }

  /**
   * Holds town goods the market's cash could not buy on consignment (Simulation settings
   * `craftSalePayment`, docs/plan/market-goods-settlement.md §2.2): they join the stock now, and
   * the town is paid what they were worth once they have sold (`settleCraftConsignments`). Returns
   * the units taken.
   */
  consign({
    burg,
    good,
    units,
    exactUnits = false
  }: {
    burg: Burg;
    good: Good;
    units: number;
    exactUnits?: boolean;
  }): number {
    if (!isGoodEnabled(good) || !burg.i) return 0;
    const market = this.get(burg.market);
    if (!market || !(units > 0)) return 0;
    const marketGood = this.getMarketGood(market, good);
    const price = this.customerSellPrice(marketGood.price, burg.i, good.i);
    const actualUnits = exactUnits ? units : rn(units, 2);
    if (!(price > 0) || actualUnits < (exactUnits ? 1e-12 : 0.01)) return 0;
    market.marketTreasury ??= { balance: 0 };
    const treasury = market.marketTreasury;
    treasury.craftConsigned ??= {};
    const byBurg = treasury.craftConsigned[good.i] ?? {};
    treasury.craftConsigned[good.i] = byBurg;
    const held = byBurg[burg.i] ?? [0, 0];
    byBurg[burg.i] = [held[0] + actualUnits, rn(held[1] + actualUnits * price, 2)];
    // Owed to the town once sold, at this price: counted as the market's cost when it takes the goods.
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: good.i,
      channel: "craft.consign",
      amount: -actualUnits * price,
      units: actualUnits
    });
    this.receiveBurgGoods(market, marketGood, burg, good, actualUnits, exactUnits);
    return actualUnits;
  }

  /**
   * Consigned goods sell first. What of each good's consigned units is no longer in stock has
   * sold, and its worth is owed to the towns; the market pays what it owes from its cash as a sale
   * with its sales tax. Runs twice per cycle: at cycle start (before procurement budgets) and
   * after demand/household steps (before craft-credit settlement and market surplus payout). When
   * `shareCashWithRuralPayables` is set, limited cash is split pro-rata with rural payables due
   * this month.
   */
  settleCraftConsignments(options?: { shareCashWithRuralPayables?: boolean }): void {
    const burgs = this.worldContext.pack.burgs;
    const shareWithRural = Boolean(options?.shareCashWithRuralPayables);
    for (const market of getMarkets()) {
      const treasury = market.marketTreasury;
      if (!treasury || (!treasury.craftConsigned && !craftClaims(treasury))) continue;
      ensureCraftClaims(treasury);
      for (const [goodIdStr, byBurg] of Object.entries(treasury.craftConsigned ?? {})) {
        const goodId = +goodIdStr;
        const rows = Object.entries(byBurg);
        const consigned = rows.reduce((total, [, row]) => total + row[0], 0);
        if (!(consigned > 1e-9)) {
          delete treasury.craftConsigned![goodId];
          continue;
        }
        const sold = consigned - Math.min(consigned, Math.max(0, market.goods[goodId]?.stock ?? 0));
        if (!(sold > 0)) continue;
        const share = sold / consigned;
        for (const [burgIdStr, row] of rows) {
          addCraftClaim(treasury, +burgIdStr, goodId, row[0] * share, row[1] * share);
          row[0] -= row[0] * share;
          row[1] = rn(row[1] * (1 - share), 2);
          if (!(row[0] > 1e-9)) delete byBurg[+burgIdStr];
        }
        if (!Object.keys(byBurg).length) delete treasury.craftConsigned![goodId];
      }

      const deals = getDeals();
      settlePayables(market, {
        phase: "craftConsignment",
        shareWithRural,
        burgs,
        payTown: (burg, goodId, pay, units) => {
          if (burg.removed) {
            // A removed town's money goes back to whoever chartered it (orphaned-asset-attribution.md §3.4).
            setMarketCash(treasury, rn(Math.max(0, treasury.balance - pay), 2), "craft.consignmentSettle");
            payRemovedTown(burg, pay, "craft.consignmentSettle");
            return;
          }
          const tax = rn(pay * this.getCraftSaleToll(burg), 2);
          setMarketCash(treasury, rn(Math.max(0, treasury.balance - pay), 2), "craft.consignmentSettle");
          setBurgCash(burg, rn((burg.treasury ?? 0) + pay - tax, 2), "craft.consignmentSettle");
          recordCraftIncome(burg.i, pay - tax);
          observeCraftMoney({ kind: "consignmentPay", burgId: burg.i ?? 0, goodId, units, revenue: pay - tax });
          deals.push({
            i: deals.length,
            seller: burg.i!,
            sellerType: "burg",
            buyer: market.i,
            buyerType: "market",
            good: goodId,
            units: rn(units, 2),
            price: rn(pay / units, CUSTOMER_PRICE_DIGITS),
            tax
          });
        }
      });
    }
  }

  /**
   * Credits a hull's material bill to the owners of the stock it came from: the farms for firewood, the
   * market for the rest (docs/plan/market-stock-draw-payments.md §3.7). `paid` is shared by each
   * material's share of the bill.
   */
  private creditShipbuildingMaterials(
    market: Market,
    required: ReadonlyArray<{ good: Good; amount: number; stock: { price: number } }>,
    paid: number,
    payerBurgId: number | undefined
  ): void {
    const costs = required.map(
      ({ good, amount, stock }) => amount * this.customerBuyPrice(stock.price, payerBurgId, good.i)
    );
    const total = costs.reduce((sum, cost) => sum + cost, 0);
    if (!(total > 0) || !(paid > 0)) return;
    let left = paid;
    required.forEach(({ good, amount }, index) => {
      const share = index === required.length - 1 ? left : rn((paid * costs[index]) / total, 2);
      left = rn(left - share, 2);
      creditStockOwner(market, good, amount, share, "shipbuilding.materials");
    });
  }

  /**
   * Atomically consumes construction materials from one market for Shipbuilding. No Deal is made.
   * `timberCellId` is the woodland the shipyard fells for its own timber: Wood is cut there first
   * and only the rest is bought from the market (docs/plan/farm-labour-calibration.md §21).
   * `payerBurgId` is the town whose households own the hull, `payerStateId` the State that owns it:
   * either pays the market its buying price for what is bought, or nothing is drawn
   * (docs/plan/carrier-freight-payment.md §8.3, unpaid-payments.md §3.4). The same payer pays the
   * shipwrights of `shipwright.personMonths` into the households of the yard's town `shipwright.yardBurgId`
   * (docs/plan/ship-value.md §6.4): when it cannot pay both, it pays neither.
   */
  tryConsumeShipbuildingMaterials(
    marketId: number,
    materials: ShipbuildingMaterials,
    timberCellId?: number,
    payerBurgId?: number,
    payerStateId?: number,
    shipwright?: { yardBurgId: number; owner: ShipbuildingOwner; personMonths: number }
  ): ShipbuildingMaterialRequestResult {
    // `marketById` is populated during generation; saved maps can reach this path
    // before an explicit `Markets.sync()`, so retain a canonical pack fallback.
    const market = this.get(marketId) ?? getMarkets().find(candidate => candidate.i === marketId);
    if (!market) return { status: "noMarket" };

    const required: Array<{ good: Good; amount: number; stock: { stock: number; price: number } }> = [];
    const missing: ShipbuildingMaterialShortage = {};

    const fellable = timberCellId !== undefined ? getFellableWood(timberCellId) : 0;
    let felled = 0;
    for (const material of SHIPBUILDING_MATERIAL_IDS) {
      let amount = materials[material] ?? 0;
      // A material the hull does not take needs no good (a steamship's nails).
      if (amount <= 0.000001) continue;
      const good = getGoods().find(candidate => candidate.name === material);
      if (!good || !isGoodEnabled(good)) return { status: "missingGood" };
      if (material === "Wood") {
        felled = Math.min(amount, fellable);
        amount -= felled;
      }
      if (amount <= 0.000001) continue;

      // Do not call getMarketGood() while validating: creating an empty stock row
      // would itself violate the all-or-nothing contract on a failed request.
      const stock = market.goods[good.i];
      if (!stock || stock.stock + 0.000001 < amount) {
        missing[material] = rn(Math.max(0, amount - (stock?.stock ?? 0)), 2);
        continue;
      }
      required.push({ good, amount, stock });
    }

    // Validate every material before touching a single stock row.
    if (Object.keys(missing).length) return { status: "insufficientMaterials", missing };
    const bill = rn(
      required.reduce(
        (sum, { good, amount, stock }) => sum + amount * this.customerBuyPrice(stock.price, payerBurgId, good.i),
        0
      ),
      2
    );
    const wages =
      shipwright && shipwright.personMonths > 0
        ? rn(shipwright.personMonths * getShipwrightWagePerPersonMonth(market), 2)
        : 0;
    const due = rn(bill + wages, 2);
    const payerState = payerStateId ? getWorldContext().pack.states[payerStateId] : undefined;
    let payer: StockDrawPayer | undefined;
    if (payerBurgId !== undefined && due > 0) {
      if (getHouseholdWealth(payerBurgId) + 0.000001 < due) return { status: "insufficientFunds" };
      payer = { kind: "burg", burgId: payerBurgId };
      if (bill > 0) {
        const paid = debitHouseholdWealth(payerBurgId, bill, "shipbuilding.materials");
        this.creditShipbuildingMaterials(market, required, paid, payerBurgId);
      }
      if (wages > 0 && shipwright) {
        const paid = debitHouseholdWealth(payerBurgId, wages, SHIPWRIGHT_WAGES_CHANNEL);
        creditHouseholdWealth(shipwright.yardBurgId, paid, SHIPWRIGHT_WAGES_CHANNEL);
        noteShipwrightWagePayment({
          yardBurgId: shipwright.yardBurgId,
          marketId,
          owner: shipwright.owner,
          payer: "burg",
          amount: paid
        });
      }
    } else if (payerState && !payerState.removed && due > 0) {
      if ((payerState.treasury ?? 0) + 0.000001 < due) return { status: "insufficientFunds" };
      payer = { kind: "state", state: payerState };
      if (bill > 0) {
        postStateCash(payerState, -bill, "shipbuilding.materials");
        this.creditShipbuildingMaterials(market, required, bill, payerBurgId);
      }
      if (wages > 0 && shipwright) {
        postStateCash(payerState, -wages, SHIPWRIGHT_WAGES_CHANNEL);
        creditHouseholdWealth(shipwright.yardBurgId, wages, SHIPWRIGHT_WAGES_CHANNEL);
        noteShipwrightWagePayment({
          yardBurgId: shipwright.yardBurgId,
          marketId,
          owner: shipwright.owner,
          payer: "state",
          amount: wages
        });
      }
    }

    if (felled > 0 && timberCellId !== undefined) harvestWood(timberCellId, felled);
    let tarUsed = 0;
    for (const { good, amount, stock } of required) {
      setStock(stock, good.i, rn(Math.max(0, stock.stock - amount), 2), "shipbuilding.materials");
      if (!isPricedByHouseholdDemand(good) && !hasSettledPrice(good))
        stock.price = roundMarketPrice(this.applyMarketPressure(good.value, stock.price, amount));
      recordGoodFlow({ direction: "sink", category: "shipbuilding", goodId: good.i, units: amount, marketId });
      if (good.name === "Tar") tarUsed += amount;
    }
    // Historical graving / hull-tallowing and launchway grease (Exchequer K.R. shipbuilding accounts):
    // consumes available market Tallow alongside Tar without ever blocking shipyard progress.
    const tallowPerTar = getMarketSettings().shipbuildingTallowPerTar;
    if (tarUsed > 0 && tallowPerTar > 0) {
      const tallowGood = getGoods().find(candidate => candidate.name === "Tallow" && isGoodEnabled(candidate));
      const tallowRow = tallowGood ? market.goods[tallowGood.i] : undefined;
      const tallowWanted = rn(tarUsed * tallowPerTar, 2);
      let tallowUsed =
        tallowGood && tallowRow && tallowRow.stock > 0 ? rn(Math.min(tallowRow.stock, tallowWanted), 2) : 0;
      // The hull's payer buys the tallow too, as far as its money goes (docs/plan/market-stock-draw-payments.md §3.6).
      if (tallowGood && tallowUsed > 0 && payer)
        tallowUsed = rn(payForStockDraw(market, tallowGood, tallowUsed, payer, "shipbuilding.materials"), 2);
      if (tallowGood && tallowRow && tallowUsed > 0) {
        setStock(tallowRow, tallowGood.i, rn(Math.max(0, tallowRow.stock - tallowUsed), 2), "shipbuilding.tallow");
        if (!isPricedByHouseholdDemand(tallowGood) && !hasSettledPrice(tallowGood))
          tallowRow.price = roundMarketPrice(this.applyMarketPressure(tallowGood.value, tallowRow.price, tallowUsed));
        recordGoodFlow({
          direction: "sink",
          category: "shipbuilding",
          goodId: tallowGood.i,
          units: tallowUsed,
          marketId
        });
      }
    }

    return { status: "fulfilled" };
  }

  private buildGlobalTradeContext(): GlobalTradeContext {
    // Named crops travel between Food Ledgers with the staple (foodImportNetwork.ts); their market
    // rows are only views of those lots (foodCoLoad.ts syncStapleCropMarketRows), and a generic deal
    // would move a view without the grain (docs/plan/urban-craft-staffing.md §10.6).
    // The staple food's row (Grain) is the same kind of view, of the part of the granary that may leave it: a generic
    // deal shipped it without the grain (settlement-baseline-20261202 §24.1).
    const goods = getGoods().filter(
      good => isGoodEnabled(good) && !good.tags.includes("stapleCrop") && !good.tags.includes("stapleFood")
    );
    const luxuryValueDemand = isLuxuryValueDemandEnabled();
    const fullConsumerDemandFactors = this.collectConsumerDemand(goods);
    // With the value demand on, luxuries are asked for by the towns' budgets instead of per head.
    // Their ingredients keep the per-head derivation so the crafts that make them still source inputs.
    const consumerDemandFactors = luxuryValueDemand
      ? this.collectConsumerDemand(goods, true)
      : fullConsumerDemandFactors;
    const industrialDemandFactors = this.collectIndustrialDemand(goods, fullConsumerDemandFactors);
    const strategicDemandByMarket = this.collectOutstandingStateMetallurgDemand(goods);
    this.addCalibratedMetalInputDemand(goods, strategicDemandByMarket);
    this.addSmelterOreDemand(goods, strategicDemandByMarket);
    this.addFarmToolsDemand(goods, strategicDemandByMarket);
    this.addIronwareBuyerDemand(goods, strategicDemandByMarket);
    this.addTownSoapDemand(goods, strategicDemandByMarket);
    this.addTownMasonryDemand(goods, strategicDemandByMarket);
    this.addMercurialTherapyDemand(goods, strategicDemandByMarket);
    this.addMerchantYardMaterialDemand(goods, strategicDemandByMarket);
    for (const market of getMarkets()) {
      for (const good of goods.filter(good => isOrchardDrink(good.name))) {
        const demand = strategicDemandByMarket.get(market.i) ?? new Map<number, number>();
        demand.set(good.i, (demand.get(good.i) ?? 0) + getMonthlyHouseholdDemand(market, good.name));
        strategicDemandByMarket.set(market.i, demand);
      }
    }
    const populationByMarket = this.calculatePopulationByMarket();
    const textilePopulationByMarket = this.calculateTextilePopulationByMarket();
    const mapDiagonal = Math.hypot(this.worldContext.graphWidth, this.worldContext.graphHeight) || 1;
    const travelRoutes = this.getCachedMarketTradeRoutes();
    const daysBetween = (from: number, to: number) => travelRoutes[from]?.[to]?.durationDays ?? null;
    seedMerchantBranches(daysBetween, getOrganizationMaxTradeDays("major"));
    const longDistanceTrade = isLongDistanceTradeEnabled();
    if (longDistanceTrade) {
      seedForeignFactories(daysBetween, HIGH_VALUE_MAX_TRADE_DAYS);
      forgetLapsedRumours();
    }

    return {
      merchantOrders: this.openMerchantOrders(goods),
      goods,
      consumerDemandFactors,
      industrialDemandFactors,
      strategicDemandByMarket,
      populationByMarket,
      textilePopulationByMarket,
      textileOrdersByMarket: new Map(getMarkets().map(market => [market.i, getTextileMarketOrders(market)])),
      mapDiagonal,
      tradeReserveFactor: FLOW_TRADE_RESERVE_FACTOR,
      travelRoutes,
      luxuryBudgets: luxuryValueDemand ? luxuryBudgetByMarketTier(this.worldContext.pack.burgs) : null,
      importerPurchaseRoom: longDistanceTrade ? getImporterPurchaseRoom() : null,
      longDistanceTrade,
      transportRoom: buildTransportRoom(
        getMarkets().map(market => market.i),
        (from, to) => travelRoutes[from]?.[to]?.segments,
        segments => calculateRouteDurationDays(segments, this.worldContext.distanceScale)
      ),
      inboundTrade: getInboundTradeUnits(),
      pipelineExtraDays: new Map(),
      woolPortStockTargets: this.getWoolPortStockTargets()
    };
  }

  /**
   * The port markets and every market with a trade route to one that wool may travel and a house may trade
   * (woolHerdBalance.ts getWoolOpenMarketIds, docs/plan/labor-per-good.md §10.23 の4).
   */
  getWoolPortReachableMarketIds(portIds: ReadonlySet<number>): Set<number> {
    const reach = new Set(portIds);
    const wool = getGoods().find(good => good.name === "Wool");
    if (!wool || !portIds.size) return reach;
    const ports = [...portIds].map(id => this.get(id)).filter((port): port is Market => Boolean(port));
    for (const market of getMarkets()) {
      if (!market || reach.has(market.i)) continue;
      if (this.getOpenWoolPortRoutes(market, ports, wool).length) reach.add(market.i);
    }
    return reach;
  }

  /** The routes from `market` to the `ports` that wool may travel and a house may trade on. */
  private getOpenWoolPortRoutes(
    market: Market,
    ports: readonly Market[],
    wool: Good
  ): { port: Market; route: MarketTradeRoute }[] {
    const routes = this.getCachedMarketTradeRoutes();
    const cargo = getTradeCargo(wool);
    const open: { port: Market; route: MarketTradeRoute }[] = [];
    for (const port of ports) {
      const route = routes[market.i]?.[port.i];
      if (
        route !== undefined &&
        isGoodTradePermittedForShipment(
          wool,
          route.durationDays,
          this.getExpectedLoadingWaitDays(route),
          route.segments,
          route.maxTemperatureC
        ) &&
        isMarketTradePermitted(market, port, route.durationDays, cargo)
      )
        open.push({ port, route });
    }
    return open;
  }

  /**
   * The most a market pays the farms for a lot of wool: what the wool fetches (docs/plan/labor-per-good.md §10.35).
   * The intake price was priced against last month's exports with this month's stock, and paid the farms up to
   * twice the value while the foreign buyers paid the port's price. At a port the foreign buyers pay the market's
   * price up to the export ceiling and the towns pay its price, so a port pays no more than its price (the export
   * price before the first pricing). A market whose wool may go to a port pays no more than the better of its own
   * price and the best port's price less the carriage there. Markets with no port in reach, and maps that sell no
   * wool abroad, are not capped.
   */
  private getWoolIntakeCaps(): Map<number, number> {
    const caps = new Map<number, number>();
    const portIds = getWoolExportPortIds();
    const wool = getGoods().find(good => good.name === "Wool");
    if (!wool || !portIds.size) return caps;
    const ports = [...portIds].map(id => this.get(id)).filter((port): port is Market => Boolean(port));
    const portPrice = new Map<number, number>();
    for (const port of ports) {
      const price = port.goods[wool.i]?.price ?? 0;
      portPrice.set(port.i, price > 0 ? price : getWoolExportPrice(port, wool));
      caps.set(port.i, portPrice.get(port.i) ?? 0);
    }
    for (const market of getMarkets()) {
      if (!market || portIds.has(market.i)) continue;
      let best = Number.NEGATIVE_INFINITY;
      for (const { port, route } of this.getOpenWoolPortRoutes(market, ports, wool)) {
        const carriage = getTransportCost(route.freightKm, wool, route.segments);
        best = Math.max(best, (portPrice.get(port.i) ?? 0) - carriage);
      }
      if (Number.isFinite(best)) caps.set(market.i, Math.max(0, market.goods[wool.i]?.price ?? 0, best));
    }
    return caps;
  }

  /** The wool stock each port market takes in for the foreign buyers (GlobalTradeContext.woolPortStockTargets). */
  private getWoolPortStockTargets(): Map<number, number> {
    const targets = new Map<number, number>();
    const wool = getGoods().find(good => good.name === "Wool");
    if (!wool) return targets;
    const months = getMarketSettings().ruralGoodsStockMonths;
    for (const [marketId, room] of getWoolBarterPortRoom()) {
      if (!(room > 0)) continue;
      const own = Math.max(0, this.get(marketId)?.rawGoodDemand?.[wool.i] ?? 0) * months;
      targets.set(marketId, own + room);
    }
    return targets;
  }

  /**
   * Days of demand beyond the cycle's reserve an importer holds for cargo from an exporter: the journey, the wait to
   * load and a sea closed past the next cycle (`getPipelineExtraDays()`); Infinity with no route. Kept for the pass.
   */
  private getRoutePipelineExtraDays(ctx: GlobalTradeContext, exporterId: number, importerId: number): number {
    const key = tradeRouteKey(exporterId, importerId);
    const cached = ctx.pipelineExtraDays.get(key);
    if (cached !== undefined) return cached;
    const route = ctx.travelRoutes[exporterId]?.[importerId];
    const days = route ? getPipelineExtraDays(route, this.getExpectedLoadingWaitDays(route)) : Number.POSITIVE_INFINITY;
    ctx.pipelineExtraDays.set(key, days);
    return days;
  }

  /**
   * State armories place their equipment orders through MetallurgWork rather than population
   * demand. Treat an open order as finished-Good demand at its destination market so a surplus
   * produced elsewhere can reach the armory instead of remaining stranded at its source. Every
   * open forge order (the town smiths' Tools as well as the State's) also asks for its materials
   * — Ingots, Bronze, Charcoal — at its destination, so a furnace's Ingots can travel to the towns
   * that forge them (docs/plan/farm-labour-calibration.md §17).
   */
  private collectOutstandingStateMetallurgDemand(goods: readonly Good[]): Map<number, Map<number, number>> {
    const enabledGoodIds = new Set(goods.map(good => good.i));
    const demandByMarket = new Map<number, Map<number, number>>();
    const add = (marketId: number, goodId: number, units: number): void => {
      if (!(units > 0) || !enabledGoodIds.has(goodId)) return;
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
      demandByMarket.set(marketId, demandByGood);
    };

    for (const order of getMetallurgWorkOrders()) {
      if (order.status === "completed") continue;
      const outstandingUnits = Math.max(0, order.requestedUnits - order.completedUnits);
      if (outstandingUnits <= 0) continue;

      if (order.ownerKind === "state") add(order.destinationMarketId, order.productGoodId, outstandingUnits);
      const requestedUnits = Math.max(0.001, order.requestedUnits);
      for (const material of order.materials) {
        add(order.destinationMarketId, material.goodId, material.units * (outstandingUnits / requestedUnits));
      }
    }

    return demandByMarket;
  }

  /**
   * The town smiths forge Tools and the other household metal goods to a per-head lot target
   * (craftDemandCalibration.ts), not to market demand, so their Ingots never showed up as demand
   * anywhere a furnace's surplus could be sent. Adds each market's monthly Ore and Ingot need for
   * its towns' calibrated lots, through each good's typical recipe (docs/plan/farm-labour-calibration.md §17).
   */
  private addCalibratedMetalInputDemand(
    goods: readonly Good[],
    demandByMarket: Map<number, Map<number, number>>
  ): void {
    if (!getEconomyCalibrationState().applyCalibration) return;
    const goodsById = new Map(goods.map(good => [good.i, good]));
    const recipeCost = (recipe: Record<string, number>): number =>
      Object.entries(recipe).reduce((sum, [id, amount]) => sum + amount * (goodsById.get(+id)?.value ?? 0), 0);
    const metalRecipes = goods.flatMap(good => {
      if (!getGoodDemandCalibration(good.name)) return [];
      const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
      const inputs = Object.entries(recipe ?? {}).flatMap(([id, amount]) => {
        const ingredient = goodsById.get(+id);
        return ingredient && isMineOrFurnaceGood(ingredient) ? [{ goodId: ingredient.i, amount }] : [];
      });
      return inputs.length ? [{ good, inputs }] : [];
    });
    if (!metalRecipes.length) return;

    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    for (const burg of this.worldContext.pack.burgs) {
      const population = burg?.population ?? 0;
      if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
      const laborPeopleBurg = laborPeople(population, populationRate);
      for (const { good, inputs } of metalRecipes) {
        // The market's own buyers: its horses' shoes and harness, its countryside's cauldrons and militia arms
        // (docs/plan/arms-stockpile.md §4.4).
        const lots = getCalibratedMonthlyLots({
          goodName: good.name,
          laborPeopleBurg,
          port: Boolean(burg.port),
          capital: Boolean(burg.capital),
          market: { i: burg.market }
        });
        if (!(lots > 0)) continue;
        const demandByGood = demandByMarket.get(burg.market) ?? new Map<number, number>();
        for (const { goodId, amount } of inputs)
          demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + lots * amount);
        demandByMarket.set(burg.market, demandByGood);
      }
    }
  }

  /**
   * For each market without works for a good in `LANDED_COST_FLOOR_GOODS`, the least a unit costs to bring there from
   * a market whose works make it and that has a trade lot of it: its price and export tax, the freight, the port
   * storage and the import duty, as the trade reckons a deal (docs/plan/arms-stockpile.md §9.13 H15). Only routes a
   * house may trade the good on count. Read before the pass, so the order of the markets does not matter.
   */
  collectLandedCostFloors(
    goods: readonly Good[],
    works: ReadonlyMap<number, ReadonlySet<string>> = getOreAndIngotWorksByMarket()
  ): Map<number, Map<number, number>> {
    const floors = new Map<number, Map<number, number>>();
    const floorGoods = goods.filter(good => LANDED_COST_FLOOR_GOODS.has(good.name));
    if (!floorGoods.length) return floors;
    const markets = getMarkets();
    const routes = this.getCachedMarketTradeRoutes();
    const burgs = this.worldContext.pack.burgs;
    for (const good of floorGoods) {
      const worksName = good.name.toLowerCase();
      const minUnit = getMarketTradeMinimumUnits(good);
      const cargo = getTradeCargo(good);
      const slots = getGoodCargoSlotsPerUnit(good);
      const sources = markets.filter(market => {
        const row = market.goods[good.i];
        return works.get(market.i)?.has(worksName) && row && row.stock >= minUnit && row.price > 0;
      });
      for (const importer of markets) {
        if (works.get(importer.i)?.has(worksName)) continue;
        const importerCenter = burgs[importer.centerBurgId];
        let least = Number.POSITIVE_INFINITY;
        for (const exporter of sources) {
          const route = routes[exporter.i]?.[importer.i];
          if (!route) continue;
          const waitDays = this.getExpectedLoadingWaitDays(route);
          if (
            !isGoodTradePermittedForShipment(
              good,
              route.durationDays,
              waitDays,
              route.segments,
              route.maxTemperatureC,
              false
            ) ||
            !isMarketTradePermitted(exporter, importer, route.durationDays, cargo)
          )
            continue;
          const exporterCenter = burgs[exporter.centerBurgId];
          const beforeDuty =
            exporter.goods[good.i].price * (1 + this.getTradeExportTax(exporterCenter, importerCenter)) +
            getTransportCost(route.freightKm, good, route.segments) +
            expectedPortStorageUnitCost(route.segments, slots, waitDays);
          // The duty is a share of the price it is sold at here, so the floor is reckoned to pay it too.
          const duty = Math.min(0.9, Math.max(0, this.getImportDuty(exporterCenter, importerCenter)));
          least = Math.min(least, beforeDuty / (1 - duty));
        }
        if (!Number.isFinite(least)) continue;
        const byGood = floors.get(importer.i) ?? new Map<number, number>();
        byGood.set(good.i, least);
        floors.set(importer.i, byGood);
      }
    }
    return floors;
  }

  /**
   * Each market's monthly floor of a good its towns make to a calibrated target (craftDemandCalibration.ts): the
   * Charcoal sacks their forged goods' floors burn, for the Charcoal price (docs/plan/arms-stockpile.md §9.13 H11; the
   * furnaces burn their own kilns' Charcoal and are not counted), and the Tools the towns and their farms wear out, for
   * the Tools price (H40).
   */
  private collectTownFloorDemand(
    goods: readonly Good[],
    goodName: string
  ): { goodId: number; lots: Map<number, number> } | undefined {
    if (!getEconomyCalibrationState().applyCalibration) return undefined;
    const floorGood = goods.find(good => good.name === goodName);
    if (!floorGood) return undefined;
    const lots = new Map<number, number>();
    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    for (const burg of this.worldContext.pack.burgs) {
      const population = burg?.population ?? 0;
      if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
      const monthly = getCalibratedMonthlyLots({
        goodName: floorGood.name,
        laborPeopleBurg: laborPeople(population, populationRate),
        port: Boolean(burg.port),
        capital: Boolean(burg.capital),
        market: { i: burg.market }
      });
      if (monthly > 0) lots.set(burg.market, (lots.get(burg.market) ?? 0) + monthly);
    }
    return { goodId: floorGood.i, lots };
  }

  /**
   * Adds the Stone and the Brick each market's builders lay a month (townBrickFloor.ts), and the Clay of it and of the towns' pottery,
   * for the prices, the farms' digging (clayPits.ts) and the trade (docs/plan/bulk-building-materials-1300.md §9,
   * Decisions 8A, 11A and 12A). The firing Wood is in the woodcutters' draw once it is burned.
   */
  private addTownMasonryDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
    if (!getEconomyCalibrationState().applyCalibration) return;
    const stone = goods.find(good => good.name === "Stone");
    for (const market of stone ? getMarkets() : []) {
      const tonnes = getTownStoneMonthlyTonnes(market.i);
      if (!stone || !(tonnes > 0)) continue;
      const demandByGood = demandByMarket.get(market.i) ?? new Map<number, number>();
      demandByGood.set(stone.i, (demandByGood.get(stone.i) ?? 0) + tonnes);
      demandByMarket.set(market.i, demandByGood);
    }
    const floor = this.collectTownFloorDemand(goods, "Brick");
    const brick = floor && goods.find(good => good.i === floor.goodId);
    if (!floor || !brick) return;
    const clay = goods.find(good => good.name === "Clay");
    const clayPerWain = clay ? (brick.recipes?.[0]?.[clay.i] ?? 0) : 0;
    const pottery = clay && this.collectTownFloorDemand(goods, "Ceramics");
    const clayPerPotteryLot = (clay && goods.find(good => good.i === pottery?.goodId)?.recipes?.[0]?.[clay.i]) || 0;
    if (clay && pottery && clayPerPotteryLot > 0) {
      for (const [marketId, lots] of pottery.lots) {
        // The potters stop at months of ware in stock, and so does their Clay.
        const made = lots * calibratedReserveFactor(this.get(marketId)?.goods[pottery.goodId]?.stock ?? 0, lots);
        const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
        demandByGood.set(clay.i, (demandByGood.get(clay.i) ?? 0) + made * clayPerPotteryLot);
        demandByMarket.set(marketId, demandByGood);
      }
    }
    for (const [marketId, wains] of floor.lots) {
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(brick.i, (demandByGood.get(brick.i) ?? 0) + wains);
      if (clay && clayPerWain > 0) demandByGood.set(clay.i, (demandByGood.get(clay.i) ?? 0) + wains * clayPerWain);
      demandByMarket.set(marketId, demandByGood);
    }
  }

  /**
   * Each market's monthly town targets of the goods its towns buy to a target (`householdPurchase`),
   * and the slaughter by-products those targets and the other calibrated floors take as inputs
   * (docs/plan/byproduct-prices.md §3).
   */
  private collectTownTargetDemand(goods: readonly Good[]): Map<number, Map<number, number>> {
    const demandByMarket = new Map<number, Map<number, number>>();
    const goodsById = new Map(goods.map(good => [good.i, good]));
    const recipeCost = (recipe: Record<string, number>): number =>
      Object.entries(recipe).reduce((sum, [id, amount]) => sum + amount * (goodsById.get(+id)?.value ?? 0), 0);
    const rows = goods.flatMap(good => {
      const row = getGoodDemandCalibration(good.name);
      if (!row) return [];
      const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
      const inputs = Object.entries(recipe ?? {}).flatMap(([id, amount]) => {
        const ingredient = goodsById.get(+id);
        return ingredient && SLAUGHTER_BYPRODUCTS.has(ingredient.name) ? [{ goodId: ingredient.i, amount }] : [];
      });
      // The parish and great-house lights were wax whatever the typical recipe: count the wax of the
      // recipe that takes it (docs/plan/wax-pricing.md §3.1).
      for (const other of good.recipes ?? []) {
        for (const [id, amount] of Object.entries(other)) {
          const ingredient = goodsById.get(+id);
          if (!ingredient || !HARVEST_BYPRODUCTS.has(ingredient.name) || !isStockPricedByproduct(ingredient)) continue;
          if (!inputs.some(input => input.goodId === ingredient.i)) inputs.push({ goodId: ingredient.i, amount });
        }
      }
      return row.householdPurchase || inputs.length ? [{ good, own: Boolean(row.householdPurchase), inputs }] : [];
    });
    if (!rows.length) return demandByMarket;
    const populationRate = Math.max(0, this.worldContext.populationRate ?? 0) || 1;
    for (const burg of this.worldContext.pack.burgs) {
      const population = burg?.population ?? 0;
      if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
      const market = this.get(burg.market);
      const laborPeopleBurg = laborPeople(population, populationRate);
      const demandByGood = demandByMarket.get(burg.market) ?? new Map<number, number>();
      for (const { good, own, inputs } of rows) {
        const lots = getCalibratedMonthlyLots({
          goodName: good.name,
          laborPeopleBurg,
          port: Boolean(burg.port),
          capital: Boolean(burg.capital),
          market
        });
        if (!(lots > 0)) continue;
        if (own) demandByGood.set(good.i, (demandByGood.get(good.i) || 0) + lots);
        for (const { goodId, amount } of inputs)
          demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + lots * amount);
      }
      demandByMarket.set(burg.market, demandByGood);
    }
    return demandByMarket;
  }

  /**
   * Farms buy Tools once a year through their market (agTechInvestment.ts), but Tools carry no
   * household demand (`residualWeight: 0`), so no market asked for them and they stayed where they
   * were forged. Adds the Tools each market's farms will buy (docs/plan/farm-labour-calibration.md §19).
   */
  private addFarmToolsDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
    const tools = goods.find(good => good.name === "Tools");
    if (!tools) return;
    for (const [marketId, units] of getFarmToolsDemandByMarket(tools)) {
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(tools.i, (demandByGood.get(tools.i) || 0) + units);
      demandByMarket.set(marketId, demandByGood);
    }
  }

  /**
   * The iron goods the towns, farm families and states buy each month (ironwareTradeDemand.ts, docs/plan/iron-supply.md
   * §25.4 option N5). Bought from the market stock but asked of no market: Nails, Cauldrons and Horseshoes had no trade
   * demand where no yard stood, and a market whose smiths made none stayed empty beside a market piled with them.
   */
  private addIronwareBuyerDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
    const traded = new Set(goods.map(good => good.i));
    for (const [marketId, byGood] of getIronwareTradeDemandByMarket()) {
      for (const [goodId, units] of byGood) {
        if (!traded.has(goodId) || !(units > 0)) continue;
        const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
        demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
        demandByMarket.set(marketId, demandByGood);
      }
    }
  }

  /**
   * The materials of the hulls the State does not own, three months of each yard's work
   * (docs/plan/merchant-yard-material-supply.md §4). The total, not net of the stock: the trade
   * keeps its own reserve above the demand, and a net shortfall would put the yard's market up as
   * an exporter of the very materials it waits for.
   */
  /**
   * The Ore stock each market's furnaces need for a full month (SmelterOreDemand,
   * docs/plan/iron-supply.md §11.5 option F): without it the Ore a furnace drew was demand nowhere, its
   * price sat at the floor, the mines laid off and no market bought Ore from a treeless district.
   * Capped at what the furnaces can pay (§12.4 option H): uncapped, the Ore rose to twice its value and
   * above what its Ingot fetched. The furnaces' Wood bids come the same way (docs/plan/iron-distribution.md §5
   * J-1.6 step 2, option L2a).
   */
  private addSmelterOreDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
    const goodsById = new Map(goods.map(good => [good.i, good]));
    for (const marketId of SmelterOreDemand.getMarketIds()) {
      const market = this.get(marketId);
      if (!market) continue;
      const priceLevel = getMarketPriceLevel(market);
      for (const goodId of SmelterOreDemand.getGoodIds(marketId)) {
        const good = goodsById.get(goodId);
        if (!good) continue;
        // Only as much as the furnaces would buy at the price it brings (§12.4 option H).
        const units = SmelterOreDemand.getAffordableDemand(
          marketId,
          goodId,
          market.goods[goodId]?.stock ?? 0,
          good.value * priceLevel
        );
        if (!(units > 0)) continue;
        const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
        demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
        demandByMarket.set(marketId, demandByGood);
      }
    }
  }

  private addMerchantYardMaterialDemand(
    goods: readonly Good[],
    demandByMarket: Map<number, Map<number, number>>
  ): void {
    const traded = new Set(goods.map(good => good.i));
    for (const marketId of MerchantYardMaterials.getMarketIds()) {
      for (const [goodId, units] of MerchantYardMaterials.getDemandByGood(marketId)) {
        if (!traded.has(goodId) || !(units > 0)) continue;
        const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
        demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
        demandByMarket.set(marketId, demandByGood);
      }
    }
  }

  /**
   * Mercury or Cinnabar the apothecaries of each market treated the great pox with last year
   * (docs/plan/technology-tree-and-erroneous-knowledge.md §6.3 Phase 4), so trade carries it from
   * the mining districts. Empty while erroneous knowledge is off.
   */
  private addMercurialTherapyDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
    for (const [marketId, byName] of getMercurialTherapyTradeDemand()) {
      for (const [name, units] of byName) {
        const good = goods.find(candidate => candidate.name === name);
        if (!good || !(units > 0)) continue;
        const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
        demandByGood.set(good.i, (demandByGood.get(good.i) || 0) + units);
        demandByMarket.set(marketId, demandByGood);
      }
    }
  }

  /**
   * The towns' soap need of each market and the ingredients of its typical recipe
   * (docs/plan/town-soap.md §3.3). An ingredient is asked for only where the market holds the
   * recipe's other ingredients: a market without oil buys its white soap made, not barilla.
   */
  private addTownSoapDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
    if (!isTownSoapEnabled()) return;
    const goodsById = new Map(goods.map(good => [good.i, good]));
    const soaps = goods.flatMap(good => {
      if (!isTownSoapGood(good.name)) return [];
      // The cheapest recipe at base value whose ingredients the world knows.
      let best: { id: number; amount: number }[] | null = null;
      let bestCost = Number.POSITIVE_INFINITY;
      for (const recipe of good.recipes ?? []) {
        const inputs = Object.entries(recipe).map(([id, amount]) => ({ id: +id, amount }));
        if (inputs.some(({ id }) => !goodsById.has(id))) continue;
        const cost = inputs.reduce((sum, { id, amount }) => sum + amount * (goodsById.get(id)?.value ?? 0), 0);
        if (cost < bestCost) {
          best = inputs;
          bestCost = cost;
        }
      }
      return [{ good, name: good.name as TownSoapGood, inputs: best ?? [] }];
    });
    for (const market of getMarkets()) {
      const demandByGood = demandByMarket.get(market.i) ?? new Map<number, number>();
      for (const { good, name, inputs } of soaps) {
        const units = getMonthlyTownSoapDemand(market, name);
        if (!(units > 0)) continue;
        demandByGood.set(good.i, (demandByGood.get(good.i) || 0) + units);
        for (const { id, amount } of inputs) {
          const others = inputs.filter(other => other.id !== id);
          if (others.some(other => (market.goods[other.id]?.stock ?? 0) <= 0.01)) continue;
          demandByGood.set(id, (demandByGood.get(id) || 0) + units * amount);
        }
      }
      demandByMarket.set(market.i, demandByGood);
    }
  }

  private getStrategicFinishedGoodDemand(ctx: GlobalTradeContext, marketId: number, goodId: number): number {
    return ctx.strategicDemandByMarket.get(marketId)?.get(goodId) || 0;
  }

  private calculateMarketTradeDemand(
    good: Good,
    marketId: number,
    population: number,
    textilePopulation: number,
    consumerDemandFactor: number,
    industrialDemandFactor: number,
    ctx: GlobalTradeContext
  ): number {
    const market = this.get(marketId);
    const laggedPrice = market?.goods[good.i]?.price;
    // The wool the families' wheels went without last month, as the market's own buying from its farms
    // counts it: without it a market with no sheep and no stock showed no wool demand to the trade
    // (docs/plan/sheep-target-setting.md §8).
    const homeWoolShort = good.name === "Wool" ? Math.max(0, market?.ruralTextileProduction?.woolShortLots ?? 0) : 0;
    return (
      homeWoolShort +
      this.calculateGoodDemand(
        good,
        population,
        textilePopulation,
        consumerDemandFactor,
        industrialDemandFactor,
        laggedPrice,
        marketId,
        ctx.textileOrdersByMarket?.get(marketId)
      ) +
      this.getStrategicFinishedGoodDemand(ctx, marketId, good.i) +
      this.getLuxuryBudgetDemand(ctx, marketId, good)
    );
  }

  /**
   * Units of a luxury the market keeps for its towns: each tier's budget, split by the good's share
   * of the tier's coverage, at the market price, for LUXURY_STOCK_CYCLES cycles
   * (docs/plan/luxury-value-demand.md §3.5). Budget over price already falls as the price rises, so
   * no further elasticity is applied.
   */
  private getLuxuryBudgetDemand(ctx: GlobalTradeContext, marketId: number, good: Good): number {
    if (!ctx.luxuryBudgets || !isLuxuryDemandGood(good)) return 0;
    const price = this.get(marketId)?.goods[good.i]?.price || good.value;
    return luxuryStockTarget(ctx.luxuryBudgets.get(marketId), good, price);
  }

  /**
   * Pass 1 (per good): collect this good's candidate trade opportunities without gating on
   * whether the good alone would justify a dedicated trip — a shared caravan/route only pays
   * maintenanceCost once, so admission is decided per-route (pass 2) after every good sharing
   * that exporter/importer pair is known. A high-value good can fund the trip while cheaper
   * goods ride along for their own positive-but-thin margin. Mutates `opportunitiesByGood` /
   * `routeMarginalProfit` / `routeMaintenanceCost` in place so runGlobalTrade() and
   * runGlobalTradeIncrementally() can share this exact per-good logic while looping over
   * `ctx.goods` either synchronously or in yielded batches.
   */
  private collectGlobalTradeOpportunitiesForGood(
    good: Good,
    ctx: GlobalTradeContext,
    opportunitiesByGood: Map<number, MarketTradeOpportunity[]>,
    routeMarginalProfit: Map<string, number>,
    routeMaintenanceCost: Map<string, number>
  ): void {
    // Mined and smelted Goods have neither a cell distribution nor a recipe — mines and furnaces
    // supply them — and were skipped here, so Ore and Ingots never left their mining district
    // while the towns' smiths stood idle (docs/plan/farm-labour-calibration.md §17).
    // Wool comes from the standing flock, with no cell distribution or recipe, and was never traded, so
    // the sheep country's clip could not reach the weavers elsewhere (docs/plan/wardrobe-fibre-mix.md §9).
    if (!good.distribution && !good.recipes?.length && !isMineOrFurnaceGood(good) && good.name !== "Wool") return;

    const {
      consumerDemandFactors,
      industrialDemandFactors,
      populationByMarket,
      textilePopulationByMarket,
      mapDiagonal,
      tradeReserveFactor,
      travelRoutes
    } = ctx;
    const minUnit = getMarketTradeMinimumUnits(good);
    const observe = getTradeStageObserver();
    const observeReserve = getTradeReserveObserver();
    const cargo = getTradeCargo(good);
    // Houses hear of lasting price gaps in high-value goods where none of them is present at both
    // ends, and send an agent (long-distance-merchant-reach-capital.md §4.3).
    const hearsRumours = ctx.longDistanceTrade && cargo.highValue;

    const exporters: { market: Market; reserve: number }[] = [];
    // `reserve`: the cycle's reserve; `demand`: a cycle's demand, held besides for the days of cargo on the way;
    // `inbound`: the units already on the way (docs/plan/iron-distribution.md §5 J-1.6 step 3, options R1 and R2).
    // `stockTarget`: a port buying wool for the foreign buyers, which takes it from the inland markets only.
    const importers: { market: Market; reserve: number; demand: number; inbound: number; stockTarget?: number }[] = [];

    const rows = getMarkets().map(market => {
      const population = populationByMarket[market.i] || 0;
      const demand = this.calculateMarketTradeDemand(
        good,
        market.i,
        population,
        textilePopulationByMarket[market.i] || population,
        consumerDemandFactors[good.i] || 0,
        industrialDemandFactors[good.i] || 0,
        ctx
      );
      const warIntensity = getBurgMarketLedger(market.centerBurgId)?.warIntensity ?? 0;
      const reserve = demand * (1 + tradeReserveFactor) * wartimeTradeReserveMultiplier(warIntensity, good);
      const stock = this.getMarketGood(market, good).stock;
      const inbound = ctx.inboundTrade.get(market.i)?.get(good.i) ?? 0;
      return { market, demand, reserve, stock, inbound };
    });
    // A market holds, besides the cycle's reserve, a cycle's demand for each day the cargo it may order now is on the
    // way and until it may order again (the sea closing for the winter): its least target counts the shortest such
    // days from a market with stock over its reserve. Below it, stock and cargo on the way, it imports. Over its
    // reserve and holding its least target, it may export: a market that took in cargo together does not sell on what
    // it needs before its next cargo comes.
    const sources = rows.filter(row => row.stock > row.reserve).map(row => row.market.i);
    for (const row of rows) {
      let extraDays = 0;
      if (row.demand > 0) {
        extraDays = Number.POSITIVE_INFINITY;
        for (const sourceId of sources) {
          if (sourceId === row.market.i) continue;
          extraDays = Math.min(extraDays, this.getRoutePipelineExtraDays(ctx, sourceId, row.market.i));
        }
        if (!Number.isFinite(extraDays)) extraDays = 0;
      }
      const leastTarget = row.reserve + (row.demand * extraDays) / TRADE_CYCLE_DAYS;
      const position = row.stock + row.inbound;
      observeReserve?.({
        goodId: good.i,
        marketId: row.market.i,
        reserve: row.reserve,
        stock: row.stock,
        inbound: row.inbound,
        leastTarget
      });
      if (position < leastTarget) {
        importers.push({ market: row.market, reserve: row.reserve, demand: row.demand, inbound: row.inbound });
      } else if (row.stock > row.reserve) {
        exporters.push({ market: row.market, reserve: row.reserve });
      }
    }
    // The foreign buyers at the ports take wool at their price: an inland market's surplus goes to a port while the
    // port's price pays for the carriage. Before, no market was short of wool by its own use, so no ordinary wool
    // trade ran and the inland surplus lay at the price floor (docs/analytics/wool-caravan-speculation-20261219.md).
    const woolPorts = good.name === "Wool" ? ctx.woolPortStockTargets : undefined;
    if (woolPorts?.size) {
      for (const row of rows) {
        const stockTarget = woolPorts.get(row.market.i);
        if (stockTarget === undefined || importers.some(importer => importer.market.i === row.market.i)) continue;
        if (row.stock + row.inbound >= stockTarget) continue;
        importers.push({
          market: row.market,
          reserve: row.reserve,
          demand: row.demand,
          inbound: row.inbound,
          stockTarget
        });
      }
    }

    const opportunities: MarketTradeOpportunity[] = [];

    if (exporters.length && importers.length) {
      for (const exporter of exporters) {
        const routes = travelRoutes[exporter.market.i];
        if (!routes) continue;

        const exporterGood = this.getMarketGood(exporter.market, good);
        const available = Math.max(0, exporterGood.stock - exporter.reserve);
        if (available < minUnit) continue;

        const exporterCenter = this.worldContext.pack.burgs[exporter.market.centerBurgId];
        const refrigeratedTransport = isTechnologyStageAtLeast(
          getTechnologyStage("mechanicalRefrigeration", exporterCenter?.state ?? 0),
          "adopted"
        );

        for (const importer of importers) {
          // A port buys wool for the foreign buyers from the inland markets, not from another port.
          if (importer.stockTarget !== undefined && woolPorts?.has(exporter.market.i)) continue;
          const importerGood = this.getMarketGood(importer.market, good);
          // The target for cargo from this exporter, less what is already on the way.
          const importerReserve =
            (importer.stockTarget ??
              importer.reserve +
                (importer.demand * this.getRoutePipelineExtraDays(ctx, exporter.market.i, importer.market.i)) /
                  TRADE_CYCLE_DAYS) - importer.inbound;
          const needed = Math.max(0, importerReserve - importerGood.stock);
          const units = Math.min(available, needed);
          if (units < minUnit) continue;
          const pair = { goodId: good.i, exporterId: exporter.market.i, importerId: importer.market.i };
          observe?.({ stage: "pair", ...pair });

          const route = routes[importer.market.i];
          if (!route) {
            observe?.({ stage: "noRoute", ...pair });
            continue;
          }
          const leg = { ...pair, durationDays: route.durationDays, distanceKm: route.distanceKm };
          if (
            !isGoodTradePermittedForShipment(
              good,
              route.durationDays,
              this.getExpectedLoadingWaitDays(route),
              route.segments,
              route.maxTemperatureC,
              refrigeratedTransport
            )
          ) {
            observe?.({ stage: "shipmentRule", ...leg });
            continue;
          }
          const importerCenter = this.worldContext.pack.burgs[importer.market.centerBurgId];
          const exporterTaxPerUnit = this.getTradeExportTax(exporterCenter, importerCenter) * exporterGood.price;
          const importerDutyPerUnit = this.getImportDuty(exporterCenter, importerCenter) * importerGood.price;
          const transportCost = getTransportCost(route.freightKm, good, route.segments);
          const hearOfPriceGap = () => {
            const landedCost =
              this.getTradeQuotedPrice(exporter.market, good, exporterGood.price) +
              transportCost +
              exporterTaxPerUnit +
              importerDutyPerUnit;
            if (this.getTradeQuotedPrice(importer.market, good, importerGood.price) <= landedCost) return;
            hearPriceGapRumour(
              exporter.market.i,
              importer.market.i,
              (from, to) => travelRoutes[from]?.[to]?.durationDays ?? null,
              HIGH_VALUE_MAX_TRADE_DAYS
            );
          };
          if (!isMarketTradePermitted(exporter.market, importer.market, route.durationDays, cargo)) {
            const reason = explainMarketTradeRefusal(exporter.market, importer.market, route.durationDays, cargo);
            observe?.({ stage: "orgReach", ...leg, reason: reason ?? undefined });
            // Agents at both ends would lift these gates (merchantOrganizations.ts isInHomeGround,
            // the village limit for high-value cargo).
            if (hearsRumours && (reason === "smallVillage" || reason === "outsideHomeGround")) hearOfPriceGap();
            continue;
          }

          // Only a house with agents in both markets trades between them, and it judges by the
          // prices its letters have brought home, not today's (merchantIntelligence.ts).
          const known = this.knownTradePrices(
            exporter.market,
            importer.market,
            good,
            exporterGood.price,
            importerGood.price,
            travelRoutes
          );
          if (!known) {
            observe?.({ stage: "noHouse", ...leg });
            if (hearsRumours) hearOfPriceGap();
            continue;
          }
          // A house reckons the rent its cargo will pay in port, a winter's for cargo that would
          // miss the last sailing (port-freight-remaining-tasks.md T31).
          const portStorageCost = expectedPortStorageUnitCost(
            route.segments,
            getGoodCargoSlotsPerUnit(good),
            this.getExpectedLoadingWaitDays(route)
          );
          const unitProfit =
            known.importerPrice -
            (known.exporterPrice + transportCost + portStorageCost + exporterTaxPerUnit + importerDutyPerUnit);
          if (unitProfit <= 0) {
            observe?.({
              stage: "unprofitable",
              ...leg,
              unitCosts: {
                exporterPrice: known.exporterPrice,
                importerPrice: known.importerPrice,
                transport: transportCost,
                portStorage: portStorageCost,
                taxAndDuty: exporterTaxPerUnit + importerDutyPerUnit
              }
            });
            continue;
          }
          observe?.({ stage: "candidate", ...leg, units });
          const totalProfit = getNetTradeProfit(unitProfit, units, route.durationDays);

          opportunities.push({
            exporter: exporter.market,
            importer: importer.market,
            reserveExporter: exporter.reserve,
            reserveImporter: importerReserve,
            transportCost,
            portStorageCost,
            exporterTaxPerUnit,
            importerDutyPerUnit,
            units,
            unitProfit,
            totalProfit,
            distance: route.distance,
            distanceKm: route.distanceKm,
            durationDays: route.durationDays,
            maintenanceCost: getCaravanMaintenanceCost(route.durationDays),
            routeSegments: route.segments,
            knownExporterPrice: known.exporterPrice,
            knownImporterPrice: known.importerPrice,
            stateProcurement: this.getStrategicFinishedGoodDemand(ctx, importer.market.i, good.i) > 0
          });
        }
      }
    }

    if (ctx.merchantOrders && MERCHANT_ORDER_GOODS.has(good.name))
      this.placeMerchantOrders(good, ctx, importers, cargo, minUnit);

    // Speculation moves goods by supply alone. Luxuries under the value demand travel only where a
    // town budget asks for them, so stock no buyer wants stops piling up in the import markets.
    // It skips only the importers an ordinary opportunity already serves: judged for the whole good, one
    // small ordinary pair anywhere, often never struck, stopped the good's speculation over the map, and
    // the reserve for cargo on the way (option R2) made such pairs every month, so the wine and silver
    // speculation carried stopped (docs/plan/iron-distribution.md §5 J-1.6 step 3, option S1).
    if (!(ctx.luxuryBudgets && isLuxuryDemandGood(good))) {
      const ordinaryCount = opportunities.length;
      this.addSpeculativeGlobalTradeOpportunities({
        good,
        populationByMarket,
        travelRoutes,
        mapDiagonal,
        opportunities,
        servedImporters: new Set(opportunities.map(opportunity => opportunity.importer.i))
      });
      for (const opportunity of opportunities.slice(ordinaryCount))
        observe?.({
          stage: "speculative",
          goodId: good.i,
          exporterId: opportunity.exporter.i,
          importerId: opportunity.importer.i,
          durationDays: opportunity.durationDays,
          distanceKm: opportunity.distanceKm,
          units: opportunity.units
        });
    }

    opportunities.sort((a, b) => b.totalProfit - a.totalProfit || b.units - a.units);
    opportunitiesByGood.set(good.i, opportunities);

    for (const opportunity of opportunities) {
      const key = tradeRouteKey(opportunity.exporter.i, opportunity.importer.i);
      // totalProfit is already net of this route's maintenanceCost; add it back once per
      // candidate so goods sharing a route can be summed before the fixed cost is deducted.
      const marginalProfit = opportunity.totalProfit + opportunity.maintenanceCost;
      routeMarginalProfit.set(key, (routeMarginalProfit.get(key) || 0) + marginalProfit);
      routeMaintenanceCost.set(key, opportunity.maintenanceCost);
    }
  }

  /**
   * Pass 2: a route "launches" once the combined margin of every good crossing it clears
   * the route's one-time maintenanceCost. Once launched, every candidate on that route rides
   * along regardless of whether its own margin alone would have cleared the bar. Cheap relative
   * to passes 1/3 (bounded by distinct route pairs, not goods × markets), so neither
   * runGlobalTrade() nor runGlobalTradeIncrementally() batches this one.
   */
  private resolveViableGlobalTradeRoutes(
    routeMarginalProfit: Map<string, number>,
    routeMaintenanceCost: Map<string, number>,
    opportunitiesByGood: ReadonlyMap<number, readonly MarketTradeOpportunity[]>
  ): Set<string> {
    const stateProcurementRoutes = new Set<string>();
    for (const opportunities of opportunitiesByGood.values()) {
      for (const opportunity of opportunities) {
        if (opportunity.stateProcurement) {
          stateProcurementRoutes.add(tradeRouteKey(opportunity.exporter.i, opportunity.importer.i));
        }
      }
    }

    const viableRoutes = new Set<string>();
    for (const [key, marginalProfit] of routeMarginalProfit) {
      const maintenanceCost = routeMaintenanceCost.get(key) || 0;
      // A State armory order is a committed procurement, not optional merchant speculation.
      // It underwrites one caravan even when a small initial artillery batch cannot alone cover
      // the commercial maintenance threshold; other goods can still share that same trip.
      if (stateProcurementRoutes.has(key) || marginalProfit - maintenanceCost >= MIN_TRADE_PROFIT) {
        viableRoutes.add(key);
      }
    }
    return viableRoutes;
  }

  /**
   * Pass 3 (per good): emit deals and apply price/stock effects — only the admission gate
   * (route viability instead of per-good totalProfit) differs from a naive per-good cutoff.
   */
  private emitGlobalTradeDealsForGood(
    good: Good,
    ctx: GlobalTradeContext,
    opportunitiesByGood: Map<number, MarketTradeOpportunity[]>,
    viableRoutes: Set<string>
  ): void {
    const opportunities = opportunitiesByGood.get(good.i);
    if (!opportunities?.length) return;

    const { consumerDemandFactors, industrialDemandFactors, populationByMarket, tradeReserveFactor } = ctx;
    const minUnit = getMarketTradeMinimumUnits(good);
    const importerStockAdjustments = new Map<number, number>();
    const observe = getTradeStageObserver();
    const seaFreight = getSeaFreightObserver();

    for (const opportunity of opportunities) {
      const leg = {
        goodId: good.i,
        exporterId: opportunity.exporter.i,
        importerId: opportunity.importer.i,
        durationDays: opportunity.durationDays,
        distanceKm: opportunity.distanceKm
      };
      if (!viableRoutes.has(tradeRouteKey(opportunity.exporter.i, opportunity.importer.i))) {
        observe?.({ stage: "routeNotViable", ...leg });
        continue;
      }

      const exporterGood = this.getMarketGood(opportunity.exporter, good);
      const importerGood = this.getMarketGood(opportunity.importer, good);

      const available = Math.max(0, exporterGood.stock - opportunity.reserveExporter);
      const importerAdj = importerStockAdjustments.get(opportunity.importer.i) || 0;
      const needed = Math.max(0, opportunity.reserveImporter - (importerGood.stock + importerAdj));
      // Soft export budget for natural surplus trades: keep target months-of-cover in retail.
      // Speculative opportunities (targetSalePrice set) keep the classic available/needed clamp —
      // they already use a different reserve definition and would otherwise be zeroed by cover.
      let units = Math.min(available, needed);
      let exportBudget: number | undefined;
      if (opportunity.targetSalePrice === undefined) {
        const population = populationByMarket[opportunity.exporter.i] || 0;
        const cycleDemand =
          population * ((consumerDemandFactors[good.i] || 0) + (industrialDemandFactors[good.i] || 0)) +
          this.getStrategicFinishedGoodDemand(ctx, opportunity.exporter.i, good.i);
        const flowBudget = computeMarketGoodFlowBudget({
          marketId: opportunity.exporter.i,
          goodId: good.i,
          stock: exporterGood.stock,
          cycleDemand,
          monthsOfCover: getDefaultMonthsOfCover(good),
          cargoSlotsPerUnit: getGoodCargoSlotsPerUnit(good),
          tradeReserveFactor
        });
        exportBudget = flowBudget.exportBudget;
        units = Math.min(units, exportBudget);
      }
      // Indivisible units ("head" livestock, ships, etc. — see INDIVISIBLE_UNITS in
      // goodsTradeLots.ts) must not fraction across a caravan trip either: a market can't
      // wholesale 0.4 of a live animal any more than a player can retail-buy one.
      units = floorToRetailLot(units, getRetailLotSize(good));
      if (units < minUnit) {
        observe?.({ stage: "belowFlowBudget", ...leg, flowBudgetUnits: { available, needed, exportBudget } });
        continue;
      }

      // The deal is struck on what the house believes (its letters), not on today's prices.
      const quotedExporterPrice =
        opportunity.knownExporterPrice ?? this.getTradeQuotedPrice(opportunity.exporter, good, exporterGood.price);
      const quotedImporterPrice =
        opportunity.knownImporterPrice ?? this.getTradeQuotedPrice(opportunity.importer, good, importerGood.price);
      // Rent in port is reckoned with the landed cost but paid when the cargo sails, not at booking.
      const quotedLandedCost =
        quotedExporterPrice +
        opportunity.transportCost +
        opportunity.portStorageCost +
        opportunity.exporterTaxPerUnit +
        opportunity.importerDutyPerUnit;
      // A market short of its own need asks for the cargo, at its own price of today, and pays that price on arrival
      // whatever its price does on the way. A speculation is the house's own venture: it reckons on its letters'
      // price and sells at the importer's price on arrival (docs/plan/labor-per-good.md §10.26).
      const orderedByImporter = opportunity.targetSalePrice === undefined;
      const quotedSalePrice = orderedByImporter
        ? this.getTradeQuotedPrice(opportunity.importer, good, importerGood.price)
        : (opportunity.targetSalePrice ?? quotedImporterPrice);
      if (quotedSalePrice - quotedLandedCost <= 0) {
        observe?.({ stage: "quoteUnprofitable", ...leg });
        continue;
      }

      // A house does not ship more than the buyer can pay for: its cash, less what it already owes
      // and what is already on the way to it.
      const purchaseRoom = ctx.importerPurchaseRoom;
      if (purchaseRoom && quotedSalePrice > 0 && !opportunity.stateProcurement) {
        const room = purchaseRoom.get(opportunity.importer.i) ?? 0;
        units = Math.min(units, floorToRetailLot(Math.max(0, room) / quotedSalePrice, getRetailLotSize(good)));
        if (units < minUnit) {
          observe?.({ stage: "noBuyerCash", ...leg });
          continue;
        }
      }

      // A house books no more than its carts and hulls can carry this month (§17). Carts beyond its
      // own are hired at a dearer freight, and hulls of other markets in its ports carry freight
      // (port-freight-queue-and-warehouses.md §3, §4.2). A sea leg no hull can take is asked of the
      // shipyards; until one is built or one comes in, the pair waits.
      // A drove walks overland and takes no cart (goods-physical-units.md §12.4).
      const slotsPerUnit = getRouteCargoSlotsPerUnit(good, opportunity.routeSegments);
      const { transportRoom } = ctx;
      let hireSurcharge = 0;
      const carriable = transportRoomSlots(
        transportRoom,
        opportunity.exporter.i,
        opportunity.routeSegments,
        opportunity.durationDays
      );
      if (Number.isFinite(carriable) && slotsPerUnit > 0) {
        // A port shut for the season wants no more hulls; it waits for the opening (§10.27).
        if (seaClosedForBooking(opportunity.routeSegments)) {
          observe?.({ stage: "noTransport", ...leg, transportLimit: "season" });
          continue;
        }
        const seaSlots = seaRoomSlots(
          transportRoom,
          opportunity.exporter.i,
          opportunity.routeSegments,
          opportunity.durationDays
        );
        if (seaSlots + 0.000001 < units * slotsPerUnit) {
          const cargoSlots = units * slotsPerUnit - seaSlots;
          const portBurgId = seaDeparturePortBurgId(opportunity.routeSegments);
          MerchantTransportAssets.recordSeaHullShortfall(opportunity.exporter.i, cargoSlots, portBurgId);
          const shortfallFreight = seaFreightOf(opportunity.transportCost / slotsPerUnit, opportunity.routeSegments);
          recordPortHullWait("trade", portBurgId, cargoSlots, shortfallFreight.seaFreightPerSlot * cargoSlots);
          seaFreight?.({
            kind: "shortfall",
            ...shortfallFreight,
            goodId: good.i,
            exporterId: opportunity.exporter.i,
            importerId: opportunity.importer.i,
            portBurgId,
            cargoSlots
          });
        }
        units = Math.min(units, floorToRetailLot(carriable / slotsPerUnit, getRetailLotSize(good)));
        if (units < minUnit) {
          observe?.({ stage: "noTransport", ...leg, transportLimit: seaSlots <= carriable ? "sea" : "land" });
          continue;
        }
        const ownSlots = ownLandRoomSlots(
          transportRoom,
          opportunity.exporter.i,
          opportunity.routeSegments,
          opportunity.durationDays
        );
        const slots = units * slotsPerUnit;
        if (slots > ownSlots + 0.000001) {
          const hiredShare = 1 - ownSlots / slots;
          hireSurcharge = opportunity.transportCost * (LAND_HIRE_FREIGHT_MULTIPLIER - 1) * hiredShare;
          if (quotedSalePrice - quotedLandedCost - hireSurcharge <= 0) {
            // Hired carts do not pay on this good: ship only what the house's own carts carry.
            hireSurcharge = 0;
            units = floorToRetailLot(ownSlots / slotsPerUnit, getRetailLotSize(good));
            if (units < minUnit) {
              observe?.({ stage: "noTransport", ...leg, transportLimit: "ownLand" });
              continue;
            }
          }
        }
      }

      const freightUnitCost = opportunity.transportCost + hireSurcharge;
      const landedCost =
        exporterGood.price + freightUnitCost + opportunity.exporterTaxPerUnit + opportunity.importerDutyPerUnit;

      const deals = getDeals();
      const deal: Deal = {
        i: deals.length,
        seller: opportunity.exporter.i,
        sellerType: "market",
        buyer: opportunity.importer.i,
        buyerType: "market",
        good: good.i,
        units,
        remainingUnits: units,
        price: landedCost,
        tax: opportunity.exporterTaxPerUnit * units,
        importTax: opportunity.importerDutyPerUnit * units,
        distance: rn(opportunity.distanceKm, 2),
        durationDays: opportunity.durationDays,
        maintenanceCost: rn(opportunity.maintenanceCost, 2),
        accountingPeriodDays: getTradeAccountingPeriodDays(opportunity.durationDays)
      };

      // Retail → export warehouse (single stock deduct). Caravan load takes from the lot later.
      const stockBeforeBooking = exporterGood.stock;
      const lot = ExportStaging.bookFromRetail({
        marketId: opportunity.exporter.i,
        destinationMarketId: opportunity.importer.i,
        goodId: good.i,
        units,
        unitCost: landedCost,
        dealId: deal.i,
        distance: deal.distance,
        durationDays: deal.durationDays,
        maintenanceCost: deal.maintenanceCost,
        taxPerUnit: opportunity.exporterTaxPerUnit,
        goodsUnitCost: exporterGood.price,
        freightUnitCost,
        // Its sea part goes to the hulls that carry it, when they sail (carrier-freight-payment.md §7 4).
        seaFreightUnitCost: opportunity.transportCost * getSeaFreightShare(opportunity.routeSegments),
        saleUnitPrice: quotedSalePrice,
        orderedByImporter,
        paymentTerms:
          purchaseRoom && !opportunity.stateProcurement
            ? choosePaymentTerms(opportunity.exporter, opportunity.importer, opportunity.durationDays)
            : undefined,
        // State procurement underwrites its own committed shipment; it must not be blocked by
        // the exporting market's optional merchant working-capital pool. Once cargo is paid for,
        // the house pays for it like any other: unpaid cargo would be sold to the importer for
        // nothing (long-distance-merchant-reach-capital.md §15).
        requireCapital: !opportunity.stateProcurement || ctx.longDistanceTrade,
        seaPortBurgId: ctx.longDistanceTrade ? seaDeparturePortBurgId(opportunity.routeSegments) : undefined
      });
      if (!lot) {
        if (observe) {
          const treasury = opportunity.exporter.marketTreasury;
          observe({
            stage: "noCapital",
            ...leg,
            units,
            capitalNeeded: units * landedCost,
            capitalAvailable: MerchantTradeCapital.peekAvailableCapital(opportunity.exporter),
            capitalCash: getUncommittedTradeCapital(treasury)
          });
        }
        continue;
      }
      deal.stagingLotId = lot.id;
      takeTransportRoom(
        transportRoom,
        opportunity.exporter.i,
        opportunity.routeSegments,
        opportunity.durationDays,
        Math.max(0, stockBeforeBooking - exporterGood.stock) * slotsPerUnit
      );
      if (seaFreight && slotsPerUnit > 0) {
        const portBurgId = seaDeparturePortBurgId(opportunity.routeSegments);
        if (portBurgId !== undefined)
          seaFreight({
            kind: "booked",
            ...seaFreightOf(opportunity.transportCost / slotsPerUnit, opportunity.routeSegments),
            goodId: good.i,
            exporterId: opportunity.exporter.i,
            importerId: opportunity.importer.i,
            portBurgId,
            cargoSlots: Math.max(0, stockBeforeBooking - exporterGood.stock) * slotsPerUnit,
            lotId: lot.id
          });
      }
      if (isLongDistanceTradeEnabled()) {
        // Capital may clamp the booking; the deal's taxes are what the house actually paid for.
        const booked = rn(Math.max(0, stockBeforeBooking - exporterGood.stock), 2);
        if (booked + 0.000001 < units && units > 0) {
          const share = booked / units;
          deal.units = booked;
          deal.remainingUnits = booked;
          deal.tax = rn(deal.tax * share, 2);
          if (deal.importTax !== undefined) deal.importTax = rn(deal.importTax * share, 2);
        }
        if (purchaseRoom && !opportunity.stateProcurement) {
          const room = purchaseRoom.get(opportunity.importer.i) ?? 0;
          purchaseRoom.set(opportunity.importer.i, room - booked * quotedSalePrice);
        }
      }
      deals.push(deal);
      observe?.({ stage: "deal", ...leg, units, value: units * landedCost });

      if (!hasSettledPrice(good) && !isPricedByHouseholdDemand(good)) {
        exporterGood.price = roundMarketPrice(this.applyMarketPressure(good.value, exporterGood.price, units));
        importerGood.price = roundMarketPrice(this.applyMarketPressure(good.value, importerGood.price, -units));
      }
      importerStockAdjustments.set(opportunity.importer.i, importerAdj + units);
      // Note: importerGood.stock is NO LONGER instantly increased. Caravans physically transport it.
    }
  }

  runGlobalTrade(): void {
    recordMarketPriceSnapshot();
    const ctx = this.buildGlobalTradeContext();
    const opportunitiesByGood = new Map<number, MarketTradeOpportunity[]>();
    const routeMarginalProfit = new Map<string, number>();
    const routeMaintenanceCost = new Map<string, number>();

    for (const good of ctx.goods) {
      this.collectGlobalTradeOpportunitiesForGood(
        good,
        ctx,
        opportunitiesByGood,
        routeMarginalProfit,
        routeMaintenanceCost
      );
    }

    const viableRoutes = this.resolveViableGlobalTradeRoutes(
      routeMarginalProfit,
      routeMaintenanceCost,
      opportunitiesByGood
    );

    for (const good of ctx.goods) {
      this.emitGlobalTradeDealsForGood(good, ctx, opportunitiesByGood, viableRoutes);
    }
  }

  /**
   * Same trade-matching pass as runGlobalTrade() (identical output — both loop over `ctx.goods`
   * calling the same per-good helpers), but yields to the browser between good-sized batches so
   * a newly generated map's initial trade pass doesn't block the main thread for its whole cost
   * in one block. Used only by the "Preparing economy" Map Ready task (economy/index.tsx) —
   * every other caller (Advance Time, the "regenerate" extension command, tests) keeps using the
   * synchronous runGlobalTrade(). Returns false if cancelled before completion.
   */
  async runGlobalTradeIncrementally(options: IncrementalBatchOptions = {}): Promise<boolean> {
    recordMarketPriceSnapshot();
    const ctx = this.buildGlobalTradeContext();
    const opportunitiesByGood = new Map<number, MarketTradeOpportunity[]>();
    const routeMarginalProfit = new Map<string, number>();
    const routeMaintenanceCost = new Map<string, number>();

    const collected = await runBatchedYielding(
      ctx.goods,
      good =>
        this.collectGlobalTradeOpportunitiesForGood(
          good,
          ctx,
          opportunitiesByGood,
          routeMarginalProfit,
          routeMaintenanceCost
        ),
      options
    );
    if (!collected) return false;

    const viableRoutes = this.resolveViableGlobalTradeRoutes(
      routeMarginalProfit,
      routeMaintenanceCost,
      opportunitiesByGood
    );

    return runBatchedYielding(
      ctx.goods,
      good => this.emitGlobalTradeDealsForGood(good, ctx, opportunitiesByGood, viableRoutes),
      options
    );
  }

  private addSpeculativeGlobalTradeOpportunities({
    good,
    populationByMarket,
    travelRoutes,
    mapDiagonal,
    opportunities,
    servedImporters
  }: {
    good: Good;
    populationByMarket: number[];
    travelRoutes: Record<number, Record<number, MarketTradeRoute>>;
    mapDiagonal: number;
    opportunities: MarketTradeOpportunity[];
    /** Importers an ordinary opportunity of the good already serves: no speculation goes there. */
    servedImporters: ReadonlySet<number>;
  }): void {
    const markets = getMarkets();
    for (const exporter of markets) {
      const routes = travelRoutes[exporter.i];
      if (!routes) continue;

      const exporterGood = this.getMarketGood(exporter, good);
      if (exporterGood.stock < getMarketTradeMinimumUnits(good)) continue;

      const exporterCenter = this.worldContext.pack.burgs[exporter.centerBurgId];
      const refrigeratedTransport = isTechnologyStageAtLeast(
        getTechnologyStage("mechanicalRefrigeration", exporterCenter?.state ?? 0),
        "adopted"
      );

      for (const importer of markets) {
        if (importer.i === exporter.i || servedImporters.has(importer.i)) continue;
        const route = routes[importer.i];
        if (
          !route ||
          !isGoodTradePermittedForShipment(
            good,
            route.durationDays,
            this.getExpectedLoadingWaitDays(route),
            route.segments,
            route.maxTemperatureC,
            refrigeratedTransport
          ) ||
          !isMarketTradePermitted(exporter, importer, route.durationDays, getTradeCargo(good))
        ) {
          continue;
        }

        const importerGood = this.getMarketGood(importer, good);
        // A house speculates on the prices its letters bring home, like its ordinary trade, and sells at the
        // destination's price: none of them carries goods from a dear market to a cheap one
        // (docs/analytics/wool-caravan-speculation-20261219.md).
        const known = this.knownTradePrices(
          exporter,
          importer,
          good,
          exporterGood.price,
          importerGood.price,
          travelRoutes
        );
        if (!known || !(known.importerPrice > known.exporterPrice)) continue;
        const quotedExporterGood = { ...exporterGood, price: known.exporterPrice };
        const quotedImporterGood = { ...importerGood, price: known.importerPrice };
        const importerCenter = this.worldContext.pack.burgs[importer.centerBurgId];
        const exporterTaxPerUnit = this.getTradeExportTax(exporterCenter, importerCenter) * exporterGood.price;
        const importerDutyPerUnit = this.getImportDuty(exporterCenter, importerCenter) * importerGood.price;
        const estimate = estimateSpeculativeTrade({
          good,
          sourceMarketId: exporter.i,
          targetMarketId: importer.i,
          sourceGood: quotedExporterGood,
          targetGood: quotedImporterGood,
          sourcePopulation: populationByMarket[exporter.i] || 0,
          targetPopulation: populationByMarket[importer.i] || 0,
          distance: route.distance,
          distanceKm: route.freightKm,
          mapDiagonal,
          routeSegments: route.segments,
          distanceScale: this.worldContext.distanceScale,
          routeMaxTemperatureC: route.maxTemperatureC
        });
        if (!estimate) continue;

        const portStorageCost = expectedPortStorageUnitCost(
          route.segments,
          getGoodCargoSlotsPerUnit(good),
          this.getExpectedLoadingWaitDays(route)
        );
        const landedCost = quotedExporterGood.price + estimate.transportCost + exporterTaxPerUnit + importerDutyPerUnit;
        const unitProfit = estimate.sellPrice - landedCost - portStorageCost;
        if (unitProfit < estimate.minUnitProfit) continue;
        const totalProfit =
          estimate.totalProfit - (portStorageCost + exporterTaxPerUnit + importerDutyPerUnit) * estimate.maxUnits;

        opportunities.push({
          exporter,
          importer,
          reserveExporter: Math.max(0, exporterGood.stock - estimate.maxUnits),
          reserveImporter: importerGood.stock + estimate.maxUnits,
          transportCost: estimate.transportCost,
          portStorageCost,
          exporterTaxPerUnit,
          importerDutyPerUnit,
          units: estimate.maxUnits,
          unitProfit,
          totalProfit,
          distance: route.distance,
          distanceKm: route.distanceKm,
          durationDays: route.durationDays,
          maintenanceCost: estimate.maintenanceCost,
          routeSegments: route.segments,
          stateProcurement: false,
          knownExporterPrice: known.exporterPrice,
          knownImporterPrice: known.importerPrice,
          targetSalePrice: estimate.sellPrice
        });
      }
    }
  }

  private getMarketTradeRoute(source: Burg, target: Burg): MarketTradeRoute | null {
    if (source.i === target.i) return null;
    if (!this.isDomesticTradePair(source, target)) return null;

    const routePath = this.worldContext.pack.cells?.routes
      ? TradeRoutePlanner.findRoutePath(source.cell, target.cell)
      : null;
    // Frontier homelands have no pilgrimage trails. A missing path means the
    // two markets are not yet connected; do not invent a straight-line deal.
    if (!routePath?.segments?.length && this.usesStateBoundedTerritories()) return null;
    const segments: TradeRouteSegment[] = routePath?.segments?.length
      ? routePath.segments.map(segment => ({
          type: segment.type,
          // Preserve cell ids for grade-aware duration / pathfinding consistency (Phase 1).
          points: segment.points.map((p): TradeRouteSegment["points"][number] =>
            typeof p[2] === "number" ? [p[0], p[1], p[2]] : [p[0], p[1]]
          ),
          pavedShare: segment.pavedShare
        }))
      : [
          {
            type: "land",
            points: [
              [source.x, source.y, source.cell],
              [target.x, target.y, target.cell]
            ]
          }
        ];
    const routeDistance = getRouteDistanceMapUnits(segments);
    if (routeDistance <= 0) return null;

    // The octile distance between the centres still sets the speculation premium, local dispatch
    // and loading waits; freight is charged on the legs' own length (`freightKm`).
    const distance = getMarketDistanceMapUnits(source, target);
    const distanceKm = distance * this.worldContext.distanceScale;
    if (distance <= 0 || distanceKm <= 0) return null;

    return {
      distance,
      distanceKm,
      freightKm: getRouteDistanceKm(segments, this.worldContext.distanceScale),
      durationDays: calculateRouteDurationDays(segments, this.worldContext.distanceScale),
      segments,
      maxTemperatureC: getRouteMaxTemperatureC(
        segments,
        this.worldContext.pack.cells?.g,
        this.worldContext.grid.cells?.temp
      )
    };
  }

  /**
   * Market-to-market paths depend on the market centres, route geometry/link graph,
   * distance scale, and caravan speeds — not on monthly stock or prices. Building
   * them involves one route search per ordered market pair, so retain that immutable
   * topology result across production cycles. The key deliberately includes the
   * mutable route graph contents because route editing mutates pack in place.
   */
  private getCachedMarketTradeRoutes(): MarketTradeRoutes {
    if (this.frozenTradeRoutes) return this.frozenTradeRoutes;
    const key = this.getTradeRouteCacheKey();
    const durationKey = this.getTradeRouteDurationKey();
    const cached = this.tradeRouteCache;
    if (cached?.key === key) {
      if (cached.durationKey === durationKey) return cached.routes;
      // Same paths, but sea legs follow the monthly wind and rail links change ETAs.
      const routes: MarketTradeRoutes = {};
      for (const [sourceId, targets] of Object.entries(cached.routes)) {
        const retimed: Record<number, MarketTradeRoute> = {};
        for (const [targetId, route] of Object.entries(targets))
          retimed[Number(targetId)] = {
            ...route,
            durationDays: calculateRouteDurationDays(route.segments, this.worldContext.distanceScale)
          };
        routes[Number(sourceId)] = retimed;
      }
      this.tradeRouteCache = { key, durationKey, routes };
      return routes;
    }

    const routes: MarketTradeRoutes = {};
    const markets = getMarkets();
    for (const sourceMarket of markets) {
      routes[sourceMarket.i] = {};
      const sourceBurg = this.worldContext.pack.burgs[sourceMarket.centerBurgId];
      if (!sourceBurg) continue;

      for (const targetMarket of markets) {
        const targetBurg = this.worldContext.pack.burgs[targetMarket.centerBurgId];
        if (!targetBurg) continue;
        const route = this.getMarketTradeRoute(sourceBurg, targetBurg);
        if (route) routes[sourceMarket.i][targetMarket.i] = route;
      }
    }

    this.tradeRouteCache = { key, durationKey, routes };
    return routes;
  }

  /**
   * Everything a market-to-market path, its distance and its temperature depend on: market
   * centres and their states (domestic pairs), the route graph, terrain, rivers, climate,
   * movement settings and harbour works (mode-transfer penalties steer the path search).
   */
  private getTradeRouteCacheKey(): string {
    const { pack, grid, distanceScale } = this.worldContext;
    const cells = pack.cells;
    const marketCentres = getMarkets()
      .map(market => {
        const burg = pack.burgs[market.centerBurgId];
        const state = burg ? burg.state || cells?.state?.[burg.cell] || 0 : 0;
        return `${market.i}:${market.centerBurgId}:${burg?.cell}:${burg?.x}:${burg?.y}:${state}`;
      })
      .join("|");
    const routeGeometry = (pack.routes ?? [])
      .map(route => `${route.i}:${route.group}:${route.points.map(point => point.join(",")).join("/")}`)
      .join("|");
    const routeLinks = Object.entries(cells?.routes ?? {})
      .map(
        ([fromCellId, links]) =>
          `${fromCellId}:${Object.entries(links)
            .map(([to, route]) => `${to},${route}`)
            .join("/")}`
      )
      .join("|");
    const harbours = (pack.burgs as Burg[])
      .filter(burg => burg && !burg.removed && (burg.publicWorks?.harbor ?? 0) > 0)
      .map(burg => `${burg.cell}:${burg.publicWorks?.harbor}`)
      .join("|");

    return [
      distanceScale,
      JSON.stringify(CaravanMovement.getOptions()),
      mapSetting("heightExponent"),
      this.usesStateBoundedTerritories(),
      marketCentres,
      routeGeometry,
      routeLinks,
      harbours,
      hashNumbers(cells?.h),
      hashNumbers(cells?.r),
      hashNumbers(cells?.fl),
      hashNumbers(cells?.g),
      hashNumbers(grid?.cells?.temp)
    ].join(";");
  }

  /** Inputs that change a cached path's ETA without changing the path. */
  private getTradeRouteDurationKey(): string {
    return `${getSimulationMonth()};${JSON.stringify(getRailwayLinks())}`;
  }

  private invalidateTradeRouteCache(): void {
    this.tradeRouteCache = null;
    this.frozenTradeRoutes = null;
  }

  /**
   * Drops the cached market-to-market routes (world teardown). Their key does not cover the roads' paving, so routes
   * cached for another world with the same road geometry would carry its paved shares.
   */
  clearTradeRouteCache(): void {
    this.invalidateTradeRouteCache();
  }

  /**
   * Runs `fn` with the market-to-market routes validated once. Building the cache key walks every route's
   * geometry, so a loop of route lookups that cannot move markets, routes, harbours or the month (one
   * synchronous pass over stock and capital) holds them instead of re-validating per lookup.
   */
  withFrozenTradeRoutes<T>(fn: () => T): T {
    if (this.frozenTradeRoutes) return fn();
    this.frozenTradeRoutes = this.getCachedMarketTradeRoutes();
    try {
      return fn();
    } finally {
      this.frozenTradeRoutes = null;
    }
  }

  /** Mid-market price as traders value it, including wartime scarcity — not the retail margin. */
  /**
   * The best (exporter, importer) quoted prices any house with agents in both markets believes,
   * or null when no house is present in both. Home prices are current; branch prices are as old
   * as the journey from that branch to the house's home.
   */
  private knownTradePrices(
    exporter: Market,
    importer: Market,
    good: Good,
    exporterPrice: number,
    importerPrice: number,
    travelRoutes: MarketTradeRoutes
  ): { exporterPrice: number; importerPrice: number } | null {
    let best: { exporterPrice: number; importerPrice: number; margin: number } | null = null;
    for (const home of housesPresentIn(exporter.i, importer.i)) {
      const daysTo = (marketId: number) =>
        marketId === home
          ? 0
          : (travelRoutes[home]?.[marketId]?.durationDays ?? travelRoutes[marketId]?.[home]?.durationDays);
      const exporterDays = daysTo(exporter.i);
      const importerDays = daysTo(importer.i);
      if (exporterDays === undefined || importerDays === undefined) continue;
      const knownExporter = this.getTradeQuotedPrice(
        exporter,
        good,
        knownPrice(home, exporter.i, good.i, exporterDays, exporterPrice)
      );
      const knownImporter = this.getTradeQuotedPrice(
        importer,
        good,
        knownPrice(home, importer.i, good.i, importerDays, importerPrice)
      );
      const margin = knownImporter - knownExporter;
      if (!best || margin > best.margin) best = { exporterPrice: knownExporter, importerPrice: knownImporter, margin };
    }
    return best && { exporterPrice: best.exporterPrice, importerPrice: best.importerPrice };
  }

  /**
   * Freight, port rent, tolls and duties per unit of grain between two markets, and the staple prices
   * a house's letters give for them, on the same terms as the other goods' trade
   * (docs/plan/grain-price-integration.md §9.3). Null without a route or a house trading both.
   */
  getGrainTradeQuote(
    exporter: Market,
    importer: Market,
    cargo: Good,
    staple: Good,
    exporterPrice: number,
    importerPrice: number
  ): GrainTradeQuote | null {
    const routes = this.getCachedMarketTradeRoutes();
    const route = routes[exporter.i]?.[importer.i];
    if (!route || !Number.isFinite(route.durationDays)) return null;
    if (!isMarketTradePermitted(exporter, importer, route.durationDays, { grain: true })) return null;
    const known = this.knownTradePrices(exporter, importer, staple, exporterPrice, importerPrice, routes);
    if (!known) return null;
    const exporterCenter = this.worldContext.pack.burgs[exporter.centerBurgId];
    const importerCenter = this.worldContext.pack.burgs[importer.centerBurgId];
    const costPerUnit =
      getTransportCost(route.freightKm, cargo, route.segments) +
      expectedPortStorageUnitCost(
        route.segments,
        getGoodCargoSlotsPerUnit(cargo),
        this.getExpectedLoadingWaitDays(route)
      ) +
      this.getTradeExportTax(exporterCenter, importerCenter) * exporterPrice +
      this.getImportDuty(exporterCenter, importerCenter) * importerPrice;
    return {
      durationDays: route.durationDays,
      costPerUnit,
      knownExporterPrice: known.exporterPrice,
      knownImporterPrice: known.importerPrice
    };
  }

  /** Town merchants' grain trade on the price gap, once a settled month (grainArbitrage.ts). */
  settleGrainArbitrage(): GrainArbitrageFlow[] {
    return settleGrainArbitrage({
      quote: (...args) => this.getGrainTradeQuote(...args),
      purchaseRoom: getImporterPurchaseRoom
    });
  }

  private getTradeQuotedPrice(market: Market, good: Good, midPrice: number): number {
    return midPrice * this.getWarPriceModifier(market.centerBurgId, good.i);
  }

  getWarPriceModifier(burgId: number | undefined, goodId: number | undefined): number {
    return getWarPriceModifier(burgId, goodId);
  }

  customerBuyPrice(midPrice: number, burgId?: number, goodId?: number): number {
    return customerBuyPrice(midPrice, burgId, goodId);
  }

  customerSellPrice(midPrice: number, burgId?: number, goodId?: number): number {
    const warMod = this.getWarPriceModifier(burgId, goodId);
    return rn(midPrice * warMod * (1 - MARKET_MARGIN), CUSTOMER_PRICE_DIGITS);
  }

  /** Player-facing over-the-counter price, including the delivered shelf's route-cost premium. */
  retailBuyPrice(midPrice: number, burgId: number, marketId: number, goodId: number): number {
    return rn(
      midPrice *
        this.getWarPriceModifier(burgId, goodId) *
        (1 + MARKET_MARGIN) *
        getRetailLocalityMultiplier(burgId, marketId, goodId),
      2
    );
  }

  /** Player-facing purchase offer for goods sold into this Burg's market. */
  retailSellPrice(midPrice: number, burgId: number, marketId: number, goodId: number): number {
    return rn(
      midPrice *
        this.getWarPriceModifier(burgId, goodId) *
        (1 - MARKET_MARGIN) *
        (1 / getRetailLocalityMultiplier(burgId, marketId, goodId)),
      2
    );
  }

  /**
   * Apply supply pressure from a player-facing commerce command without creating an automatic
   * production Deal. Positive units are removed from the market; negative units are supplied.
   */
  applyPlayerTradePressure(market: Market, good: Good, units: number): void {
    const row = market.goods[good.i];
    if (!row || isPricedByHouseholdDemand(good) || hasSettledPrice(good)) return;
    row.price = roundMarketPrice(this.applyMarketPressure(good.value, row.price, units));
  }

  private applyMarketPressure(basePrice: number, currentPrice: number | undefined, units: number): number {
    return applyMarketPressure(basePrice, currentPrice, units);
  }

  private collectConsumerDemand(goods: Good[], excludeLuxury = false): number[] {
    const applyCalibration = getEconomyCalibrationState().applyCalibration;
    const categories = excludeLuxury ? DEMAND_PRIORITY.filter(category => category !== "luxury") : DEMAND_PRIORITY;
    // The towns' soap is asked for by each market's own need (addTownSoapDemand), not per head.
    const coverageOf = (good: Good, category: DemandCategory) =>
      isTownSoapDemandGood(good) ? 0 : consumerCoverageForCategory(good, category, applyCalibration);
    const totalCoverageByCategory = Object.fromEntries(
      categories.map(category => [category, goods.reduce((sum, g) => sum + coverageOf(g, category), 0) || 1])
    ) as Record<DemandCategory, number>;

    const demandFactor: number[] = [];
    for (const good of goods) {
      demandFactor[good.i] = categories.reduce((sum, category) => {
        const share = coverageOf(good, category) / (totalCoverageByCategory[category] || 1);
        return sum + share * DEMAND_TARGET_FACTORS[category];
      }, 0);
    }
    return demandFactor;
  }

  private collectIndustrialDemand(goods: Good[], consumerDemandFactors: number[]): number[] {
    // Per-capita demand for ingredients driven by consumer demand for their manufactured outputs.
    const applyCalibration = getEconomyCalibrationState().applyCalibration;
    // A recipe with an ingredient not yet known to the world is never the typical one: production
    // skips it, and costing the unknown ingredient at nothing made Glass's soda-ash recipe "sand alone"
    // and Soap's caustic-soda recipe "tallow alone", so no Potash was asked for them
    // (docs/plan/barilla-soap.md §3.4).
    const recipeCost = (recipe: Record<string, number>): number => {
      let cost = 0;
      for (const [ingredientIdStr, amount] of Object.entries(recipe)) {
        const ingredient = Goods.get(+ingredientIdStr);
        if (!ingredient) continue;
        if (!isGoodEnabled(ingredient)) return Number.POSITIVE_INFINITY;
        cost += amount * ingredient.value;
      }
      return cost;
    };
    const demandFactor: number[] = [];
    for (const good of goods) {
      if (!good.recipes?.length) continue;
      const outputDemand = consumerDemandFactors[good.i] || 0;
      const recipes = recipesForIndustrialDemand(good, applyCalibration, recipeCost);
      for (const recipe of recipes) {
        for (const [ingredientIdStr, amount] of Object.entries(recipe)) {
          const ingredientId = +ingredientIdStr;
          const ingredient = Goods.get(ingredientId);
          if (!ingredient || !isGoodEnabled(ingredient)) continue;
          demandFactor[ingredientId] = (demandFactor[ingredientId] || 0) + amount * outputDemand;
        }
      }
    }
    return demandFactor;
  }

  /**
   * Clears last month's merchant orders and reads the spare town workshop labour of each market
   * (last cycle's unused points times `merchantOrderLaborShare`), or null when the orders are off.
   */
  private openMerchantOrders(goods: Good[]): GlobalTradeContext["merchantOrders"] {
    for (const market of getMarkets()) if (market.merchantOrderLots) market.merchantOrderLots = {};
    const settings = getMarketSettings();
    if (settings.merchantProductionOrders !== "on" || !(settings.merchantOrderLaborShare > 0)) return null;
    const spareLabor = new Map<number, number>();
    for (const record of getUrbanCraftCapacityRecords()) {
      if (!record.calibrated || !(record.unusedPoints > 0)) continue;
      spareLabor.set(
        record.marketId,
        (spareLabor.get(record.marketId) ?? 0) + record.unusedPoints * settings.merchantOrderLaborShare
      );
    }
    return {
      spareLabor,
      avgBaseCost: this.calculateAverageBaseCostByGood(goods).average,
      populationRate: Math.max(1, this.worldContext.populationRate || 1)
    };
  }

  /**
   * What a lot of a good costs to make in a market: its cheapest recipe at the market's input prices
   * plus the good's value added at the market's price level. The market's own price of the good is not
   * used: a market without stock prices it near the ceiling (merchant-production-orders.md §2.2).
   */
  private getLocalMakeCost(market: Market, good: Good, avgBaseCost: number[]): number | null {
    if (!good.recipes?.length) return null;
    const level = getMarketPriceLevel(market);
    let best = Number.POSITIVE_INFINITY;
    for (const recipe of good.recipes) {
      let cost = 0;
      let usable = true;
      for (const [id, amount] of Object.entries(recipe)) {
        const input = Goods.get(+id);
        if (!input || !isGoodEnabled(input)) {
          usable = false;
          break;
        }
        const price = market.goods[input.i]?.price;
        cost += amount * (price && price > 0 ? price : input.value * level);
      }
      if (usable) best = Math.min(best, cost);
    }
    if (!Number.isFinite(best)) return null;
    return best + Math.max(0, good.value - (avgBaseCost[good.i] ?? 0)) * level;
  }

  /**
   * Merchants order a good for each short importer from the market where making it, carrying it and
   * the taxes leave the widest margin under the importer's price, up to the shortfall and the making
   * market's spare town hands (docs/plan/merchant-production-orders.md §2.1). The order lifts the
   * making towns' caps next cycle; the goods travel by the ordinary trade.
   */
  private placeMerchantOrders(
    good: Good,
    ctx: GlobalTradeContext,
    importers: readonly { market: Market; reserve: number }[],
    cargo: Parameters<typeof isMarketTradePermitted>[3],
    minUnit: number
  ): void {
    const orders = ctx.merchantOrders;
    if (!orders) return;
    const settings = getMarketSettings();
    const laborPerLot = laborPointsForLots(good.name, 1, orders.populationRate);
    if (!(laborPerLot > 0)) return;
    const observe = getTradeStageObserver();
    const burgs = this.worldContext.pack.burgs;
    const costs = new Map<number, number | null>();
    for (const importer of importers) {
      const importerGood = this.getMarketGood(importer.market, good);
      const needed = Math.max(0, importer.reserve - importerGood.stock) * settings.merchantOrderShare;
      if (needed < minUnit) continue;
      const importerCenter = burgs[importer.market.centerBurgId];
      let best: { market: Market; profit: number; capacity: number } | null = null;
      for (const maker of getMarkets()) {
        if (maker.i === importer.market.i) continue;
        const capacity = (orders.spareLabor.get(maker.i) ?? 0) / laborPerLot;
        if (capacity < minUnit) continue;
        const route = ctx.travelRoutes[maker.i]?.[importer.market.i];
        if (!route) continue;
        const makerCenter = burgs[maker.centerBurgId];
        const refrigerated = isTechnologyStageAtLeast(
          getTechnologyStage("mechanicalRefrigeration", makerCenter?.state ?? 0),
          "adopted"
        );
        if (
          !isGoodTradePermittedForShipment(
            good,
            route.durationDays,
            this.getExpectedLoadingWaitDays(route),
            route.segments,
            route.maxTemperatureC,
            refrigerated
          ) ||
          !isMarketTradePermitted(maker, importer.market, route.durationDays, cargo)
        )
          continue;
        if (!costs.has(maker.i)) costs.set(maker.i, this.getLocalMakeCost(maker, good, orders.avgBaseCost));
        const cost = costs.get(maker.i);
        if (cost === null || cost === undefined) continue;
        const known = this.knownTradePrices(maker, importer.market, good, cost, importerGood.price, ctx.travelRoutes);
        if (!known) continue;
        const landed =
          cost +
          getTransportCost(route.freightKm, good, route.segments) +
          expectedPortStorageUnitCost(
            route.segments,
            getGoodCargoSlotsPerUnit(good),
            this.getExpectedLoadingWaitDays(route)
          ) +
          this.getTradeExportTax(makerCenter, importerCenter) * cost +
          this.getImportDuty(makerCenter, importerCenter) * known.importerPrice;
        const profit = known.importerPrice * (1 - settings.merchantOrderMinMargin) - landed;
        if (profit <= 0) continue;
        if (!best || profit > best.profit) best = { market: maker, profit, capacity };
      }
      if (!best) continue;
      const units = rn(Math.min(needed, best.capacity), 4);
      if (units < minUnit) continue;
      best.market.merchantOrderLots ??= {};
      best.market.merchantOrderLots[good.i] = rn((best.market.merchantOrderLots[good.i] ?? 0) + units, 4);
      orders.spareLabor.set(
        best.market.i,
        Math.max(0, (orders.spareLabor.get(best.market.i) ?? 0) - units * laborPerLot)
      );
      observe?.({
        stage: "merchantOrder",
        goodId: good.i,
        exporterId: best.market.i,
        importerId: importer.market.i,
        units
      });
    }
  }

  /** Each good's recipes' ingredients at their values, one by one and averaged (a drink's containers as one choice). */
  private calculateAverageBaseCostByGood(goods: Good[]): { average: number[]; byRecipe: number[][] } {
    const avgBaseCostByGood = new Array(goods.length);
    const byRecipe: number[][] = [];
    for (const good of goods) {
      if (!good.recipes?.length) continue;
      const entries = good.recipes.map(recipe =>
        Object.entries(recipe).flatMap(([ingIdStr, amount]) => {
          const ing = Goods.get(+ingIdStr);
          return ing && isGoodEnabled(ing) ? [{ goodId: ing.i, amount }] : [];
        })
      );
      const costs = entries.map(recipe =>
        recipe.reduce((total, entry) => total + entry.amount * (Goods.get(entry.goodId)?.value ?? 0), 0)
      );
      // A drink's casks, pots and bottles are one choice, at the cheapest container.
      const choices = isReturnableDrink(good.name)
        ? cheapestContainerChoiceCosts(entries, costs, isDrinkContainerId)
        : costs;
      avgBaseCostByGood[good.i] = choices.reduce((total, cost) => total + cost, 0) / choices.length;
      byRecipe[good.i] = costs;
    }
    return { average: avgBaseCostByGood, byRecipe };
  }

  private calculatePopulationByMarket(): number[] {
    const populationByMarket: number[] = [];
    for (const burg of this.worldContext.pack.burgs) {
      if (!burg.i || burg.removed || !burg.market || !burg.population) continue;
      if (!populationByMarket[burg.market]) populationByMarket[burg.market] = 0;
      populationByMarket[burg.market] += burg.population;
    }
    return populationByMarket;
  }

  /** Actual residents in thousand-person wardrobe lots, including every rural market cell. */
  private calculateTextilePopulationByMarket(): number[] {
    const populationByMarket: number[] = [];
    for (const market of getMarkets())
      populationByMarket[market.i] = getMarketTextileDemandProfile(market.i).populationLots;
    return populationByMarket;
  }

  /**
   * Ordinary consumer categories retain the established urban population-point scale. Clothing is
   * the exception: its four-year replacement demand is calculated from real urban and rural people
   * in textileDemand.ts, then normalized back to thousand-person market lots.
   */
  private calculateGoodDemand(
    good: Good,
    urbanPopulation: number,
    textilePopulation: number,
    consumerDemand: number,
    industrialDemand: number,
    laggedPrice?: number,
    marketId?: number,
    textileOrders?: TextileMarketOrders
  ): number {
    const market = marketId === undefined ? undefined : this.get(marketId);
    if (good.name === "Fodder" && market) {
      // Migration removes only legacy defaults; retained custom demand still consumes market stock.
      const customDemand = applyPriceElasticity(
        urbanPopulation * (consumerDemand + industrialDemand),
        good,
        laggedPrice
      );
      const price = laggedPrice && laggedPrice > 0 ? laggedPrice : good.value * getMarketPriceLevel(market);
      return getFodderSeasonDemandLots(market, price) + customDemand;
    }
    const orders = market ? (textileOrders ?? getTextileMarketOrders(market)) : undefined;
    if (good.name === "Wool Blankets") return orders?.blankets ?? 0;
    const ruralInputDemand = orders?.inputs[good.i] ?? 0;
    const calibrated = getEconomyCalibrationState().applyCalibration;
    const clothingCoverage = consumerCoverageForCategory(good, "clothing", calibrated);
    const totalClothingCoverage =
      clothingCoverage > 0
        ? getGoods().reduce((sum, candidate) => sum + consumerCoverageForCategory(candidate, "clothing", calibrated), 0)
        : 0;
    const clothingFactor =
      totalClothingCoverage > 0 ? (DEMAND_TARGET_FACTORS.clothing * clothingCoverage) / totalClothingCoverage : 0;
    const nonClothingConsumerDemand = Math.max(0, consumerDemand - clothingFactor);
    const clothingDemand =
      market && totalClothingCoverage > 0
        ? ((orders?.wardrobes ?? 0) * clothingCoverage) / totalClothingCoverage
        : textilePopulation * clothingFactor;
    const baseDemand = urbanPopulation * (nonClothingConsumerDemand + industrialDemand) + clothingDemand;
    // 1-period lag: this cycle's demand uses last cycle's price (Stewardship-style).
    // docs/plan/economy-coupling-audit.md L1.
    if (market && clothingCoverage > 0) {
      return (
        ruralInputDemand +
        clothingDemand +
        applyPriceElasticity(urbanPopulation * (nonClothingConsumerDemand + industrialDemand), good, laggedPrice)
      );
    }
    // These orders already respond to actual input prices and wallet limits; do not apply elasticity twice.
    return ruralInputDemand + applyPriceElasticity(baseDemand, good, laggedPrice);
  }
}

export const Markets = new MarketsModule();
// A market whose caravans reach a port is no closed wool market (docs/plan/labor-per-good.md §10.23 の4).
setWoolPortReach(portIds => Markets.getWoolPortReachableMarketIds(portIds));

/** FNV-1a over a numeric column, so terrain or climate edits change the trade-route cache key. */
function hashNumbers(values: ArrayLike<number> | undefined): string {
  if (!values) return "";
  let hash = 0x811c9dc5;
  for (let index = 0; index < values.length; index++) {
    hash ^= values[index] | 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return `${values.length}:${hash >>> 0}`;
}

/**
 * Rural goods the market buys from the farms and pays for when they come in. Live animals are paid
 * at slaughter, Wood and Peat when they heat a house, Grain and hay through the food ledger
 * (docs/plan/rural-goods-farmgate-payment.md §3.2).
 */
/**
 * Wool dealers buy in the sheep country for the families elsewhere who went without (wardrobe-fibre-mix.md
 * §8): the other markets' home wool shortfall, shared by last month's wool the farms could not sell.
 */
export function getWoolDealerRoom(markets: readonly Market[]): Map<number, number> {
  const room = new Map<number, number>();
  const wool = getGoods().find(good => good.name === "Wool");
  if (!wool) return room;
  let short = 0;
  let unsold = 0;
  for (const market of markets) {
    short += Math.max(0, market.ruralTextileProduction?.woolShortLots ?? 0);
    unsold += Math.max(0, market.unsoldRuralGoods?.[wool.i] ?? 0);
  }
  if (!(short > 0) || !(unsold > 0)) return room;
  const keepMonths = getMarketSettings().ruralGoodsStockMonths;
  for (const market of markets) {
    const left = Math.max(0, market.unsoldRuralGoods?.[wool.i] ?? 0);
    if (!(left > 0)) continue;
    const others = short - Math.max(0, market.ruralTextileProduction?.woolShortLots ?? 0);
    if (!(others > 0)) continue;
    // The wool the dealers bought here before must have gone on to the families who wanted it: a stock above the
    // market's own months of use is wool that went nowhere, and buying more for others only piled it up, at the
    // price floor (docs/plan/labor-per-good.md §10.22).
    const ownKeep = Math.max(0, market.rawGoodDemand?.[wool.i] ?? 0) * keepMonths;
    const lying = Math.max(0, (market.goods?.[wool.i]?.stock ?? 0) - ownKeep);
    const share = Math.max(0, Math.min(left, (others * left) / unsold) - lying);
    if (share > 0) room.set(market.i, share);
  }
  return room;
}

/**
 * Keeps the farm families' own wool from the clip before any is offered to the market, up to
 * `homeWoolKeepMonths` of their homes' need, and returns the rest (docs/plan/wool-export.md §6). They spun
 * their own sheep's wool; selling it all and buying it back put every rise in its price on the homes'
 * clothes. A year's keep left the market no wool for the towns' weavers (docs/plan/labor-per-good.md §10.13).
 */
export function keepHomeWool(market: Market, amount: number): number {
  const months = Math.max(0, getMarketSettings().homeWoolKeepMonths);
  const need = Math.max(0, market.ruralTextileProduction?.woolNeedLots ?? 0) * months;
  const kept = Math.min(amount, Math.max(0, need - Math.max(0, market.homeWoolStock ?? 0)));
  if (!(kept > 0)) return amount;
  market.homeWoolStock = (market.homeWoolStock ?? 0) + kept;
  recordAnnualKeptWool(market, kept);
  return amount - kept;
}

/** Live animals kept for work, war or company, not for meat (no "food" tag). */
function isUneatenLiveAnimal(good: Good): boolean {
  return good.tags.includes("liveAnimal") && !good.tags.includes("food");
}

function isFarmgatePaidRuralGood(good: Good): boolean {
  if (good.tags.includes("liveAnimal") || good.tags.includes("stapleFood") || good.tags.includes("stapleCrop"))
    return false;
  return !["Wood", "Peat", "Fodder"].includes(good.name);
}

/**
 * The price a market pays the farms for a rural good with `stock` lots in stock: its pricing terms' price
 * when it has them, else its price, else the good's value at the market's price level.
 */
function getFarmgateIntakePrice(
  market: Market,
  good: Good,
  marketGood: Market["goods"][number],
  stock: number
): number {
  const baseValue = good.value * getMarketPriceLevel(market);
  const terms = market.ruralPriceTerms?.[good.i];
  if (terms) return getRuralIntakePrice(good, baseValue, terms, stock);
  return marketGood.price > 0 ? marketGood.price : baseValue;
}

/**
 * The market pays the farms FARMGATE_PRICE_SHARE of `value` out of its cash, owing them the rest
 * (`ruralGoods`). A market without a cash ledger pays nothing.
 */
function payFarmsForRuralGoods(market: Market, value: number, channel: string): void {
  const treasury = market.marketTreasury;
  const owed = rn(value * FARMGATE_PRICE_SHARE, 2);
  if (!treasury || !(owed > 0)) return;
  const cash = rn(Math.min(owed, Math.max(0, treasury.balance)), 2);
  if (cash > 0) {
    postMarketCash(treasury, -cash, channel);
    creditRuralHouseholdWealth(market, cash, channel);
  }
  if (owed > cash) writeClaim(treasury, "ruralGoods", rn((readClaim(treasury, "ruralGoods") ?? 0) + owed - cash, 2));
}

/** The price a market's pricing terms give with `stock` lots in stock, floor to ceiling. */
function getRuralIntakePrice(
  good: Good,
  baseValue: number,
  [fixedCost, markup, demand]: [number, number, number],
  stock: number
): number {
  const ratio = (demand + LAPLACE_PRICE_SMOOTHING) / (stock + LAPLACE_PRICE_SMOOTHING);
  return minmax(
    fixedCost + markup * minmax(ratio, PRICE_FLOOR_FACTOR, PRICE_CEILING_FACTOR),
    getPriceFloor(good, baseValue),
    baseValue * PRICE_CEILING_FACTOR
  );
}
