import { registerContextFallbackReset } from "@/extensions/economy/context/economyApi";
import {
  getEconomicMonth,
  getGoods,
  getMarkets,
  getUrbanWaterSystems,
  getWorldContext,
  recordCumulativeCellFoodProcessing
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHouseholdHoneyKilograms } from "@/simulation/householdHoneySettings";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getRaisinStorageLoss } from "@/simulation/raisinStorageSettings";
import { getBlendedTownAleLiters, getTreelessTownAleWoodland } from "@/simulation/townAleSettings";
import { getTownMeadLiters } from "@/simulation/townMeadSettings";
import { getSeasonalTemperatureOffset } from "@/utils/seasonUtils";
import { postBurgCash, postMarketCash } from "./accounts";
import { WORKABLE_DAYS_PER_ADULT_PER_MONTH } from "./agriculturalLandUse";
import {
  getAleDemandMultiplier,
  getAleSanitationFallbackRisk,
  getAleWaterRisk,
  getDrinkPlentyMultiplier,
  getTownAleLitersPerAdultYear
} from "./aleDemand";
import {
  type BrewedDrink,
  getDrunkBrewedDrinks,
  getLaterDrinkLiters,
  getMainBrewedDrink,
  isBrewedDrink
} from "./brewedDrinks";
import { closeTownIncomeMonth, debitHouseholdWealth, getMeanTownMonthlyIncome } from "./burgMarketLedgers";
import { getLastMonthUse, getMeanMonthlyUse } from "./clothUse";
import { claimConsignedSold, releaseConsignedUnpaid } from "./craftConsignment";
import { getMarketPriceLevel } from "./currencySufficiency";
import { type DairyDemandPerHead, getDairyDemandPerHead, updateDairyTradition } from "./dairyDemand";
import {
  GRAIN_LOTS_PER_BEER_LOT,
  getAleTargets,
  getGrainLotsPerBeerLot,
  getGrapeTargets,
  getOrchardTargets,
  getWineTargets,
  isCellPressedDrink,
  isOrchardDrink,
  isReturnedCaskDrink,
  KILOGRAMS_PER_CHEESE_LOT,
  KILOGRAMS_PER_GRAPES_LOT,
  KILOGRAMS_PER_ORCHARD_FRUIT_LOT,
  KILOGRAMS_PER_RAISINS_LOT,
  LITERS_PER_BEER_LOT,
  LITERS_PER_MEAD_LOT,
  LITERS_PER_MILK_LOT,
  LITERS_PER_ORCHARD_DRINK_LOT,
  LITERS_PER_WINE_LOT,
  MEAD_TARGETS,
  MILK_LOTS_PER_CHEESE_LOT
} from "./foodLots";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import { isFreshFoodGood } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getStorageClimateLossMultiplier } from "./grainStorage";
import {
  closeRuralIncomeMonth,
  getMeanRuralMonthlyIncome,
  getUrbanHouseholdSpendable,
  openRuralTownBudget,
  peekRuralTownGoodsBudget,
  recordRuralTownGoodsPaid
} from "./householdWealth";
import { HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR } from "./livestockHerdTargetPolicy";
import { addRuralGoodsReceivable, addTownGoodsReceivable, claimsBy, readClaim } from "./marketClaims";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import { getMarketRuralPopulation, getMarketWoodlandShares } from "./marketPopulation";
import type { FoodProcessingGoodLedger, Market, ReturnableContainerLedger } from "./marketTypes";
import { getPayableShare, recordPayableShare } from "./payableDemand";
import { settlePayables } from "./payables";
import {
  type ContainerCirculation,
  DRINK_CONTAINERS,
  type DrinkContainer,
  emptyCirculation,
  getContainerSetPerLot,
  getFilledMix,
  isDrinkContainer,
  isReturnableDrink,
  RETURNABLE_DRINKS,
  returnDrunkContainers,
  rollContainerFillRate
} from "./returnableContainers";
import { debitRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { postStock, setStock } from "./stockMoves";
import { getSubsistenceWage } from "./subsistenceWage";
import { getMonthlyTownSoapDemand, isTownSoapGood, SOFT_SOAP, WHITE_SOAP } from "./townSoap";

const TRACKED_GOODS = new Set([
  "Milk",
  "Cheese",
  "Grapes",
  "Raisins",
  "Wine",
  "Beer",
  "Sake",
  "Apples",
  "Pears",
  "Cider",
  "Perry",
  "Honey",
  "Mead",
  // The towns' soap (townSoap.ts, docs/plan/town-soap.md).
  "Soap",
  "Castile Soap"
]);
const BEER_RESERVE_MONTHS = 1;

export type AleDemandSnapshot = {
  baselineDemand: number;
  waterSafetyDemand: number;
  monthlyDemand: number;
  drinkingWaterRisk: number;
};

const aleDemandByMarket = new Map<number, AleDemandSnapshot>();
// A world's ale demand must not reach the next world loaded in the same process.
registerContextFallbackReset(() => aleDemandByMarket.clear());

/** Cheese can hold for a year, unlike the same-month Milk/Grapes retail pools. */
export const CHEESE_RESERVE_MONTHS = 12;
/**
 * A bounded share of locally surplus Milk is worth preserving as Cheese. The stock ceiling below
 * prevents this from inventing an unlimited export sink when a dairy market has no buyers.
 */
export const CHEESE_SURPLUS_MILK_CONVERSION_SHARE = 0.25;

function emptyGoodLedger(): FoodProcessingGoodLedger {
  return {
    marketIntake: 0,
    householdConsumption: 0,
    localHouseholdConsumptionThisCycle: 0,
    processingConsumption: 0,
    spoilage: 0,
    deliveredExport: 0,
    unmetDemand: 0
  };
}

function getGoodLedger(market: Market, goodName: string): FoodProcessingGoodLedger | null {
  if (!TRACKED_GOODS.has(goodName)) return null;
  if (!market.foodProcessingLedger) market.foodProcessingLedger = {};
  const ledger = market.foodProcessingLedger[goodName as keyof NonNullable<typeof market.foodProcessingLedger>];
  if (ledger) return ledger;
  const next = emptyGoodLedger();
  market.foodProcessingLedger[goodName as keyof NonNullable<typeof market.foodProcessingLedger>] = next;
  return next;
}

export function recordFoodMarketIntake(market: Market, goodName: string, units: number): void {
  const ledger = getGoodLedger(market, goodName);
  if (ledger && units > 0) ledger.marketIntake += units;
}

/** Records cargo that physically arrived from another market; it is also market intake, not a sale. */
export function recordFoodDeliveredExport(market: Market, goodName: string, units: number): void {
  const ledger = getGoodLedger(market, goodName);
  if (!ledger || units <= 0) return;
  ledger.deliveredExport += units;
  ledger.marketIntake += units;
}

/** Called by the manufacturing path after recipe ingredients have actually been acquired. */
export function recordFoodProcessingConsumption(market: Market, goodName: string, units: number): void {
  const ledger = getGoodLedger(market, goodName);
  if (!Number.isFinite(units) || units <= 0) return;
  if (ledger) ledger.processingConsumption += units;
  const good = getGoods().find(candidate => candidate.name === goodName);
  // Source-cell preservation also handles Fish/Game/Shellfish outside the retail ledger.
  // Keep their raw inputs visible without creating a new retail demand or duplicating tracked inputs.
  if (good && (ledger || isFreshFoodGood(good))) recordCumulativeCellFoodProcessing(good.i, units);
}

/**
 * Fresh food is now consumed at its source cell before it can enter a Market. Keep that physical
 * household use visible in the existing market-level diagnostics without putting raw stock into
 * the market pool.
 */
/** The market's own cells harvested this much of the good (eaten, preserved, pressed or sent on). */
export function recordCellFoodHarvest(market: Market, goodName: string, units: number): void {
  const ledger = getGoodLedger(market, goodName);
  if (!ledger || units <= 0) return;
  ledger.cellHarvest = (ledger.cellHarvest ?? 0) + units;
  ledger.cellHarvestThisCycle = (ledger.cellHarvestThisCycle ?? 0) + units;
}

/**
 * Wine country is a market whose own vines bear: grapes are eaten, pressed or dried in their cells and
 * rarely reach the market, so their intake alone missed it (docs/plan/grape-season-and-wine-country.md).
 */
export function isWineCountry(market: Market): boolean {
  const ledger = getGoodLedger(market, "Grapes");
  return (ledger?.marketIntake ?? 0) + (ledger?.cellHarvest ?? 0) > 0;
}

/** Wine the wine country's townsfolk want in a year, casks. */
function getWineCountryTownYear(market: Market): number {
  const { adultShare, regionalLitersPerAdultYear } = getWineTargets();
  return (getMarketTownPeople(market) * adultShare * regionalLitersPerAdultYear) / LITERS_PER_WINE_LOT;
}

/**
 * The towns' wine a month (docs/plan/wine-buyers.md §3.1). In the wine country every townsman drinks it; elsewhere it
 * is imported and dear, and only the richer households (`wineBuyerShare`) buy it. Country people buy none: those of
 * the vineyard cells drink their own (cellFreshFood.ts), and the lords' households buy theirs (lordHouseholds.ts).
 */
function getTownWineDemand(market: Market): number {
  if (isWineCountry(market)) return getWineCountryTownYear(market) / 12;
  const { adultShare, regionalLitersPerAdultYear } = getWineTargets();
  // A region that does not drink wine at all (NOT_USED) has no buyers either.
  if (!(regionalLitersPerAdultYear > 0)) return 0;
  const { wineBuyerShare, wineBuyerLiters } = getMarketSettings();
  return (getMarketTownPeople(market) * adultShare * wineBuyerShare * wineBuyerLiters) / 12 / LITERS_PER_WINE_LOT;
}

/**
 * How far the market's towns live as wine country, drinking wine in place of ale and mead: the wine they paid for over
 * the last 12 cycles against a year of wine-country drinking. Counted by the wine made, it took their ale away for
 * wine nobody bought (docs/analytics/wine-buyers-20261228.md §2).
 */
export function getWineCountryShare(market: Market): number {
  if (!isWineCountry(market)) return 0;
  const bought = (getGoodLedger(market, "Wine")?.townBoughtMonths ?? []).reduce((sum, units) => sum + units, 0);
  const year = getWineCountryTownYear(market);
  return year > 0 ? Math.min(1, bought / year) : 0;
}

/** The towns' people of the market. */
function getMarketTownPeople(market: Market): number {
  let people = 0;
  for (const burg of getWorldContext().pack.burgs) {
    if (burg.i && !burg.removed && burg.market === market.i) people += getBurgPeople(burg.population);
  }
  return people;
}

export function recordCellFoodHouseholdConsumption(market: Market, goodName: string, units: number): void {
  const ledger = getGoodLedger(market, goodName);
  if (!ledger || units <= 0) return;
  ledger.householdConsumption += units;
  ledger.localHouseholdConsumptionThisCycle = (ledger.localHouseholdConsumptionThisCycle ?? 0) + units;
}

export function recordWineCaskFilling(market: Market, wineLots: number, replacementCasks: number): void {
  if (wineLots <= 0) return;
  const containers = market.returnableContainerLedger ?? {
    wineCasksInService: 0,
    cumulativeWineCaskReturns: 0,
    cumulativeWineCaskReplacement: 0,
    beerCasksInService: 0,
    cumulativeBeerCaskReturns: 0,
    cumulativeBeerCaskReplacement: 0
  };
  // Saved maps created before Beer joined this ledger have only the wine fields.
  containers.beerCasksInService ??= 0;
  containers.cumulativeBeerCaskReturns ??= 0;
  containers.cumulativeBeerCaskReplacement ??= 0;
  containers.wineCasksInService += wineLots;
  containers.cumulativeWineCaskReplacement += Math.max(0, replacementCasks);
  market.returnableContainerLedger = containers;
}

export function recordBeerCaskFilling(market: Market, beerLots: number, replacementCasks: number): void {
  if (beerLots <= 0) return;
  const containers = market.returnableContainerLedger ?? {
    wineCasksInService: 0,
    cumulativeWineCaskReturns: 0,
    cumulativeWineCaskReplacement: 0,
    beerCasksInService: 0,
    cumulativeBeerCaskReturns: 0,
    cumulativeBeerCaskReplacement: 0
  };
  // Saves created before this contract lack Beer fields, while a Beer-only market may lack Wine fields.
  containers.wineCasksInService ??= 0;
  containers.cumulativeWineCaskReturns ??= 0;
  containers.cumulativeWineCaskReplacement ??= 0;
  containers.beerCasksInService ??= 0;
  containers.cumulativeBeerCaskReturns ??= 0;
  containers.cumulativeBeerCaskReplacement ??= 0;
  containers.beerCasksInService += beerLots;
  containers.cumulativeBeerCaskReplacement += Math.max(0, replacementCasks);
  market.returnableContainerLedger = containers;
}

export function recordOrchardCaskFilling(
  market: Market,
  name: keyof NonNullable<ReturnableContainerLedger["orchardCasks"]>,
  lots: number,
  replacements: number
): void {
  if (!(lots > 0)) return;
  // Initialize the shared legacy-compatible ledger without recording a fictitious Beer lot.
  if (!market.returnableContainerLedger) {
    market.returnableContainerLedger = {
      wineCasksInService: 0,
      cumulativeWineCaskReturns: 0,
      cumulativeWineCaskReplacement: 0,
      beerCasksInService: 0,
      cumulativeBeerCaskReturns: 0,
      cumulativeBeerCaskReplacement: 0
    };
  }
  market.returnableContainerLedger.orchardCasks ??= {};
  const orchard = market.returnableContainerLedger.orchardCasks;
  orchard[name] ??= { inService: 0, returns: 0, replacement: 0 };
  const row = orchard[name];
  row.inService += lots;
  row.replacement += Math.max(0, replacements);
}

// Each market's people while the scope is open (withMarketPeopleCache). Counting them walks every town and cell,
// and the rural collection asked once per good and cell (advance-time-speed-20261212.md §9).
let marketPeopleScopeDepth = 0;
let scopedMarketPeople: Map<number, number> | null = null;

/** Runs `fn` with each market's people counted once; no town or cell population may change inside. */
export function withMarketPeopleCache<T>(fn: () => T): T {
  if (marketPeopleScopeDepth++ === 0) scopedMarketPeople = new Map();
  try {
    return fn();
  } finally {
    if (--marketPeopleScopeDepth === 0) scopedMarketPeople = null;
  }
}

export function getMarketPeople(market: Market): number {
  if (!scopedMarketPeople) return countMarketPeople(market);
  let people = scopedMarketPeople.get(market.i);
  if (people === undefined) {
    people = countMarketPeople(market);
    scopedMarketPeople.set(market.i, people);
  }
  return people;
}

function countMarketPeople(market: Market): number {
  const world = getWorldContext();
  const urban = world.pack.burgs.reduce((total, burg) => {
    if (!burg.i || burg.removed || burg.market !== market.i) return total;
    return total + (burg.population ?? 0) * Math.max(1, world.populationRate || 1) * (world.urbanization ?? 1);
  }, 0);
  return urban + getMarketRuralPopulation(world, market.i);
}

function getBurgPeople(population: number | undefined): number {
  const world = getWorldContext();
  return (population ?? 0) * Math.max(1, world.populationRate || 1) * (world.urbanization ?? 1);
}

/**
 * The market's ale is the towns' alone. Country households brewed their own from their own grain
 * (Bennett 1996), within the food they already eat, so they buy no ale, no casks and no malt
 * (urban-craft-staffing.md §10.10, §10.11).
 */
function calculateAleDemand(
  market: Market,
  woodlandShare = getMarketWoodlandShares(getWorldContext()).get(market.i) ?? 0
): AleDemandSnapshot {
  const world = getWorldContext();
  const systemsByBurgId = new Map(getUrbanWaterSystems().map(system => [system.burgId, system]));
  let urbanPeople = 0;
  let baselineDemand = 0;
  let waterSafetyDemand = 0;
  let riskWeightedPeople = 0;
  // Wine-country towns drink wine in place of ale, as far as they buy it (getWineCountryShare).
  const urbanLiters = getTownAleLitersPerAdultYear(
    getWineCountryShare(market),
    woodlandShare,
    getTreelessTownAleWoodland(),
    {
      baseline: getAleTargets().baselineLitersPerAdultYear,
      // The taxed households drink the full town ale, the poor about the country level.
      urban: getBlendedTownAleLiters(getAleTargets().urbanLitersPerAdultYear)
    }
  );

  const grain = getGoods().find(good => good.tags.includes("stapleFood"));
  const plenty = getDrinkPlentyMultiplier(
    grain && market.goods[grain.i]?.price,
    market.foodLedger?.staplePriceTerms?.base
  );

  for (const burg of world.pack.burgs) {
    if (!burg.i || burg.removed || burg.market !== market.i) continue;
    const people = getBurgPeople(burg.population);
    if (people <= 0) continue;
    const burgBaseline = ((people * getAleTargets().adultShare * urbanLiters) / 12 / LITERS_PER_BEER_LOT) * plenty;
    const system = systemsByBurgId.get(burg.i);
    const waterRisk = system ? getAleWaterRisk(system) : getAleSanitationFallbackRisk(burg.sanitation);
    urbanPeople += people;
    baselineDemand += burgBaseline;
    waterSafetyDemand += burgBaseline * (getAleDemandMultiplier(waterRisk) - 1);
    riskWeightedPeople += people * waterRisk;
  }

  return {
    baselineDemand,
    waterSafetyDemand,
    monthlyDemand: baselineDemand + waterSafetyDemand,
    drinkingWaterRisk: urbanPeople > 0 ? riskWeightedPeople / urbanPeople : 0
  };
}

/** Rebuilt once before the Burg production loop, avoiding repeated water-system scans per recipe candidate. */
export function refreshAleHouseholdDemand(): void {
  aleDemandByMarket.clear();
  const woodland = getMarketWoodlandShares(getWorldContext());
  for (const market of getMarkets())
    aleDemandByMarket.set(market.i, calculateAleDemand(market, woodland.get(market.i) ?? 0));
}

export function getAleDemandSnapshot(market: Market): AleDemandSnapshot {
  return aleDemandByMarket.get(market.i) ?? calculateAleDemand(market);
}

/** A brewed drink's lots a month: the ale demand's for the region's main one, its own litres for a later one. */
function getBrewedDrinkDemand(market: Market, name: BrewedDrink): number {
  if (name === getMainBrewedDrink()) return getAleDemandSnapshot(market).monthlyDemand;
  const liters = getLaterDrinkLiters(name);
  return liters > 0
    ? (getMarketTownPeople(market) * getAleTargets().adultShare * liters) / 12 / LITERS_PER_BEER_LOT
    : 0;
}

/** Wains of grain the market's brewers take a year, for every drink they brew. */
export function getAnnualBrewingGrain(market: Market): number {
  return getDrunkBrewedDrinks().reduce(
    (sum, name) =>
      sum +
      getBrewedDrinkDemand(market, name) *
        12 *
        (name === getMainBrewedDrink() ? getGrainLotsPerBeerLot() : GRAIN_LOTS_PER_BEER_LOT),
    0
  );
}

/**
 * The towns' mead: their adults' litres a year, brewed from the market's honey. Country people made
 * theirs at home within the household honey, and the wine country drinks wine (docs/plan/mead.md §3).
 */
function getTownMeadDemand(market: Market): number {
  const liters = getTownMeadLiters() * (1 - getWineCountryShare(market));
  if (!(liters > 0)) return 0;
  let people = 0;
  for (const burg of getWorldContext().pack.burgs) {
    if (burg.i && !burg.removed && burg.market === market.i) people += getBurgPeople(burg.population);
  }
  return (people * MEAD_TARGETS.adultShare * liters) / 12 / LITERS_PER_MEAD_LOT;
}

/** The towns' raisins a month, the year's mean (docs/plan/raisin-trade.md §3.3). */
export function getMeanMonthlyRaisinDemand(market: Market): number {
  return (
    (getMarketTownPeople(market) * getGrapeTargets().raisinsKilogramsPerPersonYear) / 12 / KILOGRAMS_PER_RAISINS_LOT
  );
}

type MarketClimate = { latitude: number; annualTemperature: number; precipitation: number };

/** The market's central burg climate; undefined where the map lacks coordinates (test fixtures). */
export function getMarketClimate(market: Market): MarketClimate | undefined {
  const world = getWorldContext();
  const burg = world.pack?.burgs?.[market.centerBurgId];
  if (!burg) return undefined;
  const gridCell = world.pack?.cells?.g?.[burg.cell] ?? burg.cell;
  const annualTemperature = world.grid?.cells?.temp?.[gridCell];
  const precipitation = world.grid?.cells?.prec?.[gridCell] ?? Number.NaN;
  const point = world.pack?.cells?.p?.[burg.cell];
  const { latN, latT } = world.mapCoordinates ?? {};
  if (
    annualTemperature === undefined ||
    !Number.isFinite(annualTemperature) ||
    !point ||
    !Number.isFinite(latN) ||
    !Number.isFinite(latT) ||
    !world.graphHeight
  )
    return undefined;
  return { latitude: latN! - (point[1] / world.graphHeight) * latT!, annualTemperature, precipitation };
}

/** Months of the raisin season, October to March, counted in the market's own hemisphere. */
function isRaisinSeasonMonth(month: number, latitude: number): boolean {
  const northernMonth = latitude >= 0 ? month : ((month + 5) % 12) + 1;
  return northernMonth >= 10 || northernMonth <= 3;
}

function getRaisinSeasonWeight(market: Market): number {
  const latitude = getMarketClimate(market)?.latitude ?? 1;
  const winter = getGrapeTargets().raisinsWinterWeight;
  return isRaisinSeasonMonth(getEconomicMonth(), latitude) ? winter : 2 - winter;
}

/** This month's store climate factor for a market (getStorageClimateLossMultiplier). */
export function getMarketStoreClimateFactor(market: Market): number {
  const climate = getMarketClimate(market);
  const world = getWorldContext();
  const temperature = climate
    ? climate.annualTemperature +
      getSeasonalTemperatureOffset(
        climate.latitude,
        1,
        getEconomicMonth(),
        15,
        {
          temperatureEquator: world.options?.temperatureEquator,
          temperatureNorthPole: world.options?.temperatureNorthPole,
          temperatureSouthPole: world.options?.temperatureSouthPole
        },
        world.options?.axialTilt
      )
    : Number.NaN;
  return getStorageClimateLossMultiplier(temperature, climate?.precipitation ?? Number.NaN);
}

/**
 * Stored cheese loses a share each month to drying, mites, mould and rats, more in warm damp
 * months (docs/plan/dairy-demand.md §3.5). A hard cheese keeps past a year, so there is no age cap.
 */
function spoilStoredCheese(market: Market): void {
  const good = getGoods().find(candidate => candidate.name === "Cheese");
  const ledger = getGoodLedger(market, "Cheese");
  if (!good || !ledger) return;
  const stock = Math.max(0, market.goods[good.i]?.stock ?? 0);
  if (stock <= 0) return;
  const rate = Math.min(1, getMarketSettings().cheeseStorageLossPerMonth * getMarketStoreClimateFactor(market));
  const lost = stock * rate;
  if (!(lost > 0)) return;
  setStock(market.goods[good.i], good.i, stock - lost, "food.cheeseSpoilage");
  ledger.spoilage += lost;
  recordGoodFlow({ direction: "sink", category: "spoilage", goodId: good.i, units: lost, marketId: market.i });
}

/**
 * Stored raisins lose a share each month, more in warm damp months; stock above a year of the towns'
 * raisins is old fruit past the next vintage and spoils (docs/plan/raisin-trade.md §3.2).
 */
function spoilStoredRaisins(market: Market): void {
  const good = getGoods().find(candidate => candidate.name === "Raisins");
  const ledger = getGoodLedger(market, "Raisins");
  if (!good || !ledger) return;
  const stock = Math.max(0, market.goods[good.i]?.stock ?? 0);
  if (stock <= 0) return;
  const rate = Math.min(1, getRaisinStorageLoss() * getMarketStoreClimateFactor(market));
  const kept = stock * (1 - rate);
  const cap = getMeanMonthlyRaisinDemand(market) * getGrapeTargets().raisinsReserveMonths;
  const lost = stock - Math.min(kept, cap);
  if (!(lost > 0)) return;
  setStock(market.goods[good.i], good.i, stock - lost, "food.raisinSpoilage");
  ledger.spoilage += lost;
  recordGoodFlow({ direction: "sink", category: "spoilage", goodId: good.i, units: lost, marketId: market.i });
}

const CHEESE_SALT_BAGS_PER_LOT = 0.25;
/** A labor point is 1,000 person-months (`laborPointsForLots`). */
const PERSON_MONTHS_PER_LABOR_POINT = 1_000;

/**
 * What a cheese lot costs to make in this market: its milk at the local price, the salt, and the
 * cheese-makers' wages (docs/plan/dairy-demand.md §3.2). Falls back to the good's value.
 */
export function getCheeseReferencePrice(market: Market, cheeseValue: number): number {
  if (getMarketSettings().cheeseReferencePrice !== "productionCost") return cheeseValue;
  const goods = getGoods();
  const priceOf = (name: string): number => {
    const good = goods.find(candidate => candidate.name === name);
    if (!good) return 0;
    const price = market.goods[good.i]?.price;
    return typeof price === "number" && price > 0 ? price : good.value;
  };
  // Milk is not carted to town, so its market price only shows the towns' unmet fresh-milk wish
  // and sits at the ceiling. The dairy values it at the good's value in this market's money.
  const milk = goods.find(candidate => candidate.name === "Milk");
  const milkFarmValue = milk ? milk.value * getMarketPriceLevel(market) : 0;
  const workDays = getMarketSettings().cheeseMakingDaysPerMilkLot * MILK_LOTS_PER_CHEESE_LOT;
  const wages =
    (workDays / WORKABLE_DAYS_PER_ADULT_PER_MONTH) * (getSubsistenceWage(market) / PERSON_MONTHS_PER_LABOR_POINT);
  const cost = milkFarmValue * MILK_LOTS_PER_CHEESE_LOT + priceOf("Salt") * CHEESE_SALT_BAGS_PER_LOT + wages;
  return cost > 0 ? cost : cheeseValue;
}

/** Milk and cheese a person wants in this market (docs/plan/dairy-demand.md). */
export function getMarketDairyDemandPerHead(market: Market, people = getMarketPeople(market)): DairyDemandPerHead {
  const cheese = getGoods().find(candidate => candidate.name === "Cheese");
  return getDairyDemandPerHead(
    market,
    people,
    getWorldContext().pack.cells?.i ?? [],
    cheese ? market.goods[cheese.i]?.price : undefined,
    cheese ? getCheeseReferencePrice(market, cheese.value) : 0
  );
}

/** Goods used in the month they are made, priced against last month's use as well as their stock (getPricedSupply). */
const SOLD_AS_MADE_GOODS: ReadonlySet<string> = new Set(["Ceramics", "Linen", "Nails", "Ramie Cloth", "Tools"]);

/**
 * What a month's demand for a good is weighed against when it is priced: its stock, and for a brewed drink what the
 * households took last month too. Ale and sake are brewed to the month's demand and drunk within it, so their stock
 * alone is near nothing however well the towns are served, and their markup stood at its ceiling for good
 * (docs/analytics/sake-price-20261225.md). Before the first month they count as served. The towns' pottery sells in the
 * month it is fired just so (docs/analytics/ceramics-buyers-20261229.md), and the linen and the ramie cloth go to the
 * tailors in the month they are woven: by its stock alone linen grew dearer the more of it was sold
 * (docs/analytics/linen-rebalance-20261229.md). The smiths make the month's tools and the town and farms buy them all:
 * as dear where they were served as where they were not, they were carried off from farms still short of them
 * (docs/analytics/tools-supply-20270102.md).
 */
export function getPricedSupply(market: Market, goodName: string, stock: number, monthlyDemand: number): number {
  if (SOLD_AS_MADE_GOODS.has(goodName)) {
    const good = getGoods().find(candidate => candidate.name === goodName);
    return stock + ((good && getLastMonthUse(market, good.i)) ?? monthlyDemand);
  }
  if (!isBrewedDrink(goodName)) return stock;
  return stock + (getGoodLedger(market, goodName)?.lastMonthDrawn ?? monthlyDemand);
}

export function getMonthlyHouseholdDemand(market: Market, goodName: string): number {
  const people = getMarketPeople(market);
  switch (goodName) {
    case "Apples":
      return (people * getOrchardTargets().freshAppleKilogramsPerPersonYear) / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT;
    case "Pears":
      return (people * getOrchardTargets().freshPearKilogramsPerPersonYear) / 12 / KILOGRAMS_PER_ORCHARD_FRUIT_LOT;
    case "Cider":
    case "Perry":
      // The orchard cells' people drink their own (cellFreshFood.ts), and other country people none: the English
      // households of 1299 bought none (docs/plan/wine-buyers.md §8).
      return (
        (getMarketTownPeople(market) *
          getOrchardTargets().adultShare *
          (goodName === "Cider"
            ? getOrchardTargets().ciderLitersPerAdultYear
            : getOrchardTargets().perryLitersPerAdultYear)) /
        12 /
        LITERS_PER_ORCHARD_DRINK_LOT
      );
    case "Milk":
      return (people * getMarketDairyDemandPerHead(market, people).milkLiters) / 12 / LITERS_PER_MILK_LOT;
    case "Cheese":
      return (people * getMarketDairyDemandPerHead(market, people).cheeseKilograms) / 12 / KILOGRAMS_PER_CHEESE_LOT;
    case "Grapes": {
      // Fresh grapes do not travel or keep: the wine country's towns eat theirs in the vintage, and
      // the country people theirs in the vineyard cells (docs/plan/grape-season-and-wine-country.md).
      if (!((getGoodLedger(market, "Grapes")?.cellHarvestThisCycle ?? 0) > 0)) return 0;
      return (
        (getMarketTownPeople(market) * getGrapeTargets().freshKilogramsPerPersonYear) /
        getGrapeTargets().harvestMonths /
        KILOGRAMS_PER_GRAPES_LOT
      );
    }
    case "Raisins":
      return getMeanMonthlyRaisinDemand(market) * getRaisinSeasonWeight(market);
    case "Wine":
      return getTownWineDemand(market);
    case "Beer":
    case "Sake":
      return getBrewedDrinkDemand(market, goodName);
    case "Honey":
      // Country people eat their own hives' (keepHomeHoney).
      return (getMarketTownPeople(market) * getHouseholdHoneyKilograms()) / 12 / GOOD_MEASURES.Honey.kg;
    case "Mead":
      return getTownMeadDemand(market);
    case "Soap":
    case "Castile Soap":
      return getMonthlyTownSoapDemand(market, goodName);
    default:
      return 0;
  }
}

/** Months of filling the market keeps in clean empties; it puts back in stock what is past twice this. */
export const CONTAINER_EMPTIES_TARGET_MONTHS = 1;
/** A shortfall of empties is made up over this many months of new containers. */
const CONTAINER_DEFICIT_MONTHS = 3;

/**
 * Empties of `container` a month's filling takes: each returnable drink's household demand, in the
 * share of its lots that go out in this container.
 */
function getMonthlyContainerFillNeed(
  market: Market,
  container: DrinkContainer,
  circulation: ContainerCirculation | undefined
): number {
  let units = 0;
  for (const drink of RETURNABLE_DRINKS) {
    const demand = getMonthlyHouseholdDemand(market, drink);
    if (!(demand > 0)) continue;
    units += demand * getFilledMix(circulation, drink)[container] * getContainerSetPerLot(drink, container);
  }
  return units;
}

/**
 * The market's casks, pots and bottles in circulation (returnableContainers.ts). A market that has
 * never kept them starts as if it had been brewing: a month of empty casks, and its drink stock in
 * casks.
 */
export function ensureContainerCirculation(market: Market): ContainerCirculation {
  if (!market.returnableContainerLedger) {
    market.returnableContainerLedger = {
      wineCasksInService: 0,
      cumulativeWineCaskReturns: 0,
      cumulativeWineCaskReplacement: 0,
      beerCasksInService: 0,
      cumulativeBeerCaskReturns: 0,
      cumulativeBeerCaskReplacement: 0
    };
  }
  const ledger = market.returnableContainerLedger;
  if (ledger.circulation) return ledger.circulation;
  const circulation = emptyCirculation();
  for (const drink of RETURNABLE_DRINKS) {
    const good = getGoods().find(candidate => candidate.name === drink);
    const stock = good ? Math.max(0, market.goods[good.i]?.stock ?? 0) : 0;
    if (stock > 0) circulation.filled[drink] = { Barrels: stock };
    const demand = getMonthlyHouseholdDemand(market, drink);
    if (demand > 0) circulation.fillRate[drink] = { Barrels: demand };
  }
  circulation.empties.Barrels =
    getMonthlyContainerFillNeed(market, "Barrels", circulation) * CONTAINER_EMPTIES_TARGET_MONTHS;
  ledger.circulation = circulation;
  return circulation;
}

/**
 * Units of `container` the market's household drinks wear out in a month: each drink's monthly
 * demand, ale with its water-safety share, times the container its recipes take per unit, in the
 * share of its lots that go out in it. A shortfall of empties adds new containers, spread over
 * CONTAINER_DEFICIT_MONTHS. A per-head floor counted only the towns' ordinary ale
 * (urban-craft-staffing.md §12 item 20).
 */
export function getMonthlyHouseholdContainerDemand(market: Market, container: { i: number }): number {
  const containerName = getGoods().find(good => good.i === container.i)?.name ?? "";
  const circulation = market.returnableContainerLedger?.circulation;
  let units = 0;
  for (const good of getGoods()) {
    const amounts = (good.recipes ?? []).map(recipe => recipe[container.i] ?? 0).filter(amount => amount > 0);
    if (!amounts.length) continue;
    const demand = getMonthlyHouseholdDemand(market, good.name);
    if (!(demand > 0)) continue;
    const share =
      isReturnableDrink(good.name) && isDrinkContainer(containerName)
        ? getFilledMix(circulation, good.name)[containerName]
        : 1;
    units += (demand * share * amounts.reduce((sum, amount) => sum + amount, 0)) / amounts.length;
  }
  if (isDrinkContainer(containerName) && circulation) {
    const target = getMonthlyContainerFillNeed(market, containerName, circulation) * CONTAINER_EMPTIES_TARGET_MONTHS;
    // New containers already in the market's stock fill as well as empties: the next filling takes them.
    const onHand = (circulation.empties[containerName] ?? 0) + Math.max(0, market.goods[container.i]?.stock ?? 0);
    units += Math.max(0, target - onHand) / CONTAINER_DEFICIT_MONTHS;
  }
  return units;
}

/**
 * Empties past twice what a month's filling takes go back into the market's stock, to be sold
 * as any other container (a drink no longer wanted, a market that took in more than it drinks).
 */
function releaseSurplusContainers(market: Market): void {
  const circulation = market.returnableContainerLedger?.circulation;
  if (!circulation) return;
  for (const container of DRINK_CONTAINERS) {
    const empties = circulation.empties[container] ?? 0;
    const target = getMonthlyContainerFillNeed(market, container, circulation) * CONTAINER_EMPTIES_TARGET_MONTHS;
    if (!(empties > 2 * target + 1e-6)) continue;
    const good = getGoods().find(candidate => candidate.name === container);
    const row = good ? market.goods[good.i] : undefined;
    if (!good || !row) continue;
    const surplus = empties - target;
    circulation.empties[container] = target;
    circulation.released[container] = (circulation.released[container] ?? 0) + surplus;
    postStock(row, good.i, surplus, "food.containerRelease", null);
    recordGoodFlow({
      direction: "source",
      category: "containerReturn",
      goodId: good.i,
      units: surplus,
      marketId: market.i
    });
  }
}

/**
 * Processing must not create an unbounded stockpile merely because a recipe is profitable.
 * Raisins are held to a year of demand, and wine, cider and perry, pressed once a year, to a year of what the market sells: what was
 * used and shipped from it, or what its towns can pay for where that is more (a market short of them sells little).
 * Beer is a short-turnover daily beverage
 * held to one month. Cheese is a cheap, durable protein: a
 * one-year reserve may absorb a bounded share of local Milk that would otherwise spoil.
 */
export function getFoodProcessingProductionHeadroom(
  market: Market,
  goodName: string,
  privateInventory: number
): number {
  if (
    !isBrewedDrink(goodName) &&
    goodName !== "Cheese" &&
    goodName !== "Raisins" &&
    goodName !== "Wine" &&
    !isReturnedCaskDrink(goodName)
  ) {
    return Number.POSITIVE_INFINITY;
  }
  const good = getGoods().find(candidate => candidate.name === goodName);
  if (!good) return 0;
  const marketStock = Math.max(0, market.goods[good.i]?.stock ?? 0);
  const heldStock = marketStock + Math.max(0, privateInventory);
  const reserveMonths = isOrchardDrink(goodName)
    ? getOrchardTargets().reserveMonths
    : goodName === "Mead"
      ? MEAD_TARGETS.reserveMonths
      : isBrewedDrink(goodName)
        ? BEER_RESERVE_MONTHS
        : goodName === "Wine"
          ? getWineTargets().reserveMonths
          : goodName === "Raisins"
            ? getGrapeTargets().raisinsReserveMonths
            : 3;
  const monthlyDemand =
    goodName === "Raisins"
      ? getMeanMonthlyRaisinDemand(market)
      : isCellPressedDrink(goodName)
        ? Math.max(getMeanMonthlyUse(market, good.i), getMonthlyHouseholdMarketDemand(market, goodName))
        : getMonthlyHouseholdDemand(market, goodName);
  const householdHeadroom = Math.max(0, monthlyDemand * reserveMonths - heldStock);
  if (goodName !== "Cheese") return householdHeadroom;

  const milk = getGoods().find(candidate => candidate.name === "Milk");
  const milkStock = milk ? Math.max(0, market.goods[milk.i]?.stock ?? 0) : 0;
  const milkHouseholdDemand = getMonthlyHouseholdDemand(market, "Milk");
  const surplusMilk = Math.max(0, milkStock - milkHouseholdDemand);
  const surplusCheeseHeadroom = (surplusMilk * CHEESE_SURPLUS_MILK_CONVERSION_SHARE) / MILK_LOTS_PER_CHEESE_LOT;
  const reserveHeadroom = Math.max(0, getMonthlyHouseholdDemand(market, "Cheese") * CHEESE_RESERVE_MONTHS - heldStock);

  return Math.max(householdHeadroom, Math.min(surplusCheeseHeadroom, reserveHeadroom));
}

/**
 * What a market's households may spend this month on the drinks and foods they take from its stock:
 * each town its cash above the buffer it keeps for food and rent, and the countryside the share of
 * its purse it spends in town each month. Bread comes first; these never eat into it
 * (docs/plan/market-goods-settlement.md §2.1).
 */
export type HouseholdGoodsPurses = {
  towns: { id: number; people: number; spendable: number }[];
  rural: number;
  ruralPeople: number;
};

/**
 * `known` passes the market's towns and farm people when the caller has counted them for all the markets at
 * once (ironwareHouseholds.ts), instead of walking every town and cell for each market.
 */
export function getHouseholdGoodsPurses(
  market: Market,
  known?: { towns: readonly Burg[]; ruralPeople: number },
  /** For an iron good: with what the farm families hold back for those (farmIronwareBudget.ts). */
  ironware = false
): HouseholdGoodsPurses {
  const world = getWorldContext();
  const towns = (
    known?.towns ?? world.pack.burgs.filter(burg => burg.i && !burg.removed && burg.market === market.i)
  ).map(burg => ({
    id: burg.i!,
    people: getBurgPeople(burg.population),
    spendable: getUrbanHouseholdSpendable(burg)
  }));
  return {
    towns,
    rural: openRuralTownBudget(market, ironware),
    ruralPeople: known ? known.ruralPeople : getMarketRuralPopulation(world, market.i)
  };
}

/**
 * What the market's farm families have left this month for the goods they buy in town (HouseholdGoodsPurses.rural),
 * without opening the month's budget: for an estimate made before they buy, such as their tools in the smiths' floor
 * (farmToolsOrder.ts, docs/plan/iron-distribution.md §5 J-1.7).
 */
export function getRuralGoodsBudgetLeft(market: Market): number {
  return peekRuralTownGoodsBudget(market, true);
}

/**
 * The market's people pay for `units` at `price`, each by their share of the buyers: the towns by
 * their people and, unless only the towns buy (ale, mead), the countryside by its people, each as far as
 * its purse for these goods holds. The cash goes into the market treasury; returns the units they
 * paid for.
 */
export function payForHouseholdGoods(
  market: Market,
  purses: HouseholdGoodsPurses,
  units: number,
  price: number,
  townsOnly: boolean,
  /** The good taken, for the market's per-good money tap (marketGoodMoney.ts). */
  goodId?: number
): number {
  if (!(units > 0) || !(price > 0)) return units;
  const rural = townsOnly ? 0 : purses.ruralPeople;
  const people = purses.towns.reduce((total, town) => total + town.people, rural);
  if (!(people > 0)) return 0;
  const bill = units * price;
  let paid = 0;
  let short = false;
  const charge = (amount: number, budget: number, debit: (amount: number) => number): number => {
    const got = debit(rn(Math.min(amount, Math.max(0, budget)), 2));
    paid += got;
    if (got + 1e-9 < amount) short = true;
    return got;
  };
  for (const town of purses.towns) {
    if (!(town.people > 0)) continue;
    town.spendable -= charge(rn((bill * town.people) / people, 2), town.spendable, amount =>
      debitHouseholdWealth(town.id, amount, "foodProcessing.householdBuy")
    );
  }
  if (rural > 0)
    purses.rural -= charge(rn((bill * rural) / people, 2), purses.rural, amount => {
      const debited = debitRuralHouseholdWealth(market, amount, "foodProcessing.householdBuy");
      recordRuralTownGoodsPaid(market, debited);
      return debited;
    });
  if (paid > 0) {
    market.marketTreasury ??= { balance: 0 };
    postMarketCash(market.marketTreasury, paid, "foodProcessing.ruralPurchase");
  }
  // Every purse paid its share (to the cent): they take it all.
  const taken = short ? Math.min(units, paid / price) : units;
  observeMarketGoodMoney({
    marketId: market.i,
    goodId,
    channel: "foodProcessing.householdBuy",
    amount: paid,
    units: taken
  });
  return taken;
}

/**
 * The towns' households took `units` of a good from the market's stock without paying (`householdGoodsPayment`
 * countryside, their part). Consigned
 * goods leave stock first. With `freeGoodsTownPayment` townTreasury, the treasuries of the market's towns pay the
 * market for the consigned units taken, at the market's price, shared by their people (`townsOnly`: by the towns'
 * people alone, as the ale is theirs; otherwise the rural share is not paid), each as far as it holds the money. The
 * households' other spending goes into their own town's treasury (spendUrbanHouseholdSurplus), so without this the
 * towns that brewed were never paid for the ale the others drank, and middling brewing towns ran dry
 * (docs/plan/town-purse-intra-month.md §5 P3, P4). The paid units become what the market owes the consigning towns;
 * the rest leaves the consignment unpaid.
 */
function settleFreeConsignedTaken(market: Market, goodId: number, units: number, price: number, townsOnly: boolean) {
  let paidUnits = 0;
  let townsPaid = 0;
  if (getMarketSettings().freeGoodsTownPayment === "townTreasury" && price > 0) {
    const consigned = Object.values(market.marketTreasury?.craftConsigned?.[goodId] ?? {}).reduce(
      (total, row) => total + row[0],
      0
    );
    const taken = Math.min(units, consigned);
    const towns =
      taken > 0 ? getWorldContext().pack.burgs.filter(burg => burg.i && !burg.removed && burg.market === market.i) : [];
    const townPeople = towns.reduce((total, burg) => total + getBurgPeople(burg.population), 0);
    const people = townsOnly ? townPeople : getMarketPeople(market);
    if (taken > 0 && people > 0) {
      let paid = 0;
      for (const burg of towns) {
        const bill = rn((taken * price * getBurgPeople(burg.population)) / people, 2);
        const amount = rn(Math.min(bill, Math.max(0, burg.treasury ?? 0)), 2);
        if (!(amount > 0)) continue;
        postBurgCash(burg, -amount, "household.freeGoodsTown");
        paid += amount;
      }
      if (paid > 0) {
        market.marketTreasury ??= { balance: 0 };
        postMarketCash(market.marketTreasury, rn(paid, 2), "household.freeGoodsTown");
        paidUnits = claimConsignedSold(market, goodId, Math.min(taken, paid / price));
        townsPaid = paid;
      }
    }
  }
  if (units > paidUnits) releaseConsignedUnpaid(market, goodId, units - paidUnits);
  // What the towns paid for the consigned units, and the units the households took for nothing.
  observeMarketGoodMoney({
    marketId: market.i,
    goodId,
    channel: "household.freeGoodsTown",
    amount: townsPaid,
    units: paidUnits
  });
  observeMarketGoodMoney({
    marketId: market.i,
    goodId,
    channel: "household.freeTake",
    amount: 0,
    units: units - paidUnits
  });
}

/**
 * How the households pay for what they take from the market's stock this month (`householdGoodsPayment`): null, nobody
 * pays (only in tests that call the draws directly); `all`, towns and countryside pay (`pay`); `countryside`, the farm
 * families pay for their part and the towns take theirs as before (`countryside`, docs/plan/labor-per-good.md §10.29).
 */
type HouseholdTakePayment = {
  readonly purses: HouseholdGoodsPurses;
  readonly who: "all" | "countryside";
  /** What the farm families may still take on account this month (`ruralGoodsCreditMonths`, §10.32). */
  readonly credit?: { left: number };
  /** What each town's households may still take on account this month, by burg id (`townGoodsCreditMonths`, §10.33). */
  readonly townCredit?: Map<number, number>;
} | null;

/**
 * Takes `units` of a good from the market's stock for the households and settles them; returns the units taken.
 * `ruralShare` is the countryside's part of the take, by its demand on the market. With `countryside`, the farm
 * families pay for their part from their month's town budget and take only what they pay for; the towns' part is taken
 * without payment, and their treasuries pay for the consigned units in it (settleFreeConsignedTaken). Before, both
 * took for nothing, and the market, which had paid the farms for the cheese, wine and honey, was never paid
 * (docs/analytics/market-cash-20261219.md §6, §7).
 */
function takeHouseholdGoods(
  market: Market,
  goodId: number,
  units: number,
  price: number,
  townsOnly: boolean,
  ruralShare: number,
  payment: HouseholdTakePayment,
  /** The towns leave what they can pay for neither in cash nor on account, instead of taking it for nothing. */
  paidOnly = false
): number {
  if (!(units > 0)) return 0;
  if (!payment) {
    settleFreeConsignedTaken(market, goodId, units, price, townsOnly);
    return units;
  }
  if (payment.who === "all") return payForHouseholdGoods(market, payment.purses, units, price, townsOnly, goodId);
  const share = townsOnly ? 0 : Math.min(1, Math.max(0, ruralShare));
  const ruralUnits = units * share;
  const townUnits = units - ruralUnits;
  let taken = 0;
  if (ruralUnits > 0) {
    // The farm families' purse alone pays for their part; its month's budget is shared by every good they take.
    const rural: HouseholdGoodsPurses = {
      towns: [],
      rural: payment.purses.rural,
      ruralPeople: payment.purses.ruralPeople
    };
    const paid = payForHouseholdGoods(market, rural, ruralUnits, price, false, goodId);
    payment.purses.rural = rural.rural;
    taken += paid;
    // What the cash did not cover they take on account, as far as their credit goes, and owe the market for it
    // (docs/plan/labor-per-good.md §10.32): the market's debts to the farms and towns are met by debts owed to it.
    const short = ruralUnits - paid;
    const credit = payment.credit;
    if (short > 1e-9 && price > 0 && credit && credit.left > 0) {
      const owed = rn(Math.min(short * price, credit.left), 2);
      if (owed > 0) {
        credit.left -= owed;
        addRuralGoodsReceivable(market, owed);
        taken += owed / price;
        observeMarketGoodMoney({
          marketId: market.i,
          goodId,
          channel: "household.ruralCredit",
          amount: owed,
          units: owed / price
        });
      }
    }
  }
  if (townUnits > 0) {
    const free = payment.townCredit ? takeTownPart(market, goodId, townUnits, price, payment) : townUnits;
    if (paidOnly) return taken + townUnits - free;
    taken += townUnits;
    if (free > 0) settleFreeConsignedTaken(market, goodId, free, price, true);
  }
  return taken;
}

/**
 * The towns' part of a take (docs/plan/labor-per-good.md §10.33): each town's households pay their share, by their
 * people, from their purse above its buffer, take what that does not cover on account as far as their credit goes,
 * and take the rest without paying, as before. Returns the units taken without paying.
 */
function takeTownPart(
  market: Market,
  goodId: number,
  units: number,
  price: number,
  payment: NonNullable<HouseholdTakePayment>
): number {
  const towns = payment.purses.towns.filter(town => town.people > 0);
  const people = towns.reduce((total, town) => total + town.people, 0);
  if (!(people > 0) || !(price > 0)) return units;
  let free = 0;
  let paidTotal = 0;
  let paidUnits = 0;
  for (const town of towns) {
    const share = (units * town.people) / people;
    const bill = share * price;
    const paid = debitHouseholdWealth(
      town.id,
      rn(Math.min(bill, Math.max(0, town.spendable)), 2),
      "foodProcessing.townBuy"
    );
    town.spendable -= paid;
    paidTotal += paid;
    paidUnits += paid / price;
    const left = payment.townCredit?.get(town.id) ?? 0;
    const owed = rn(Math.min(Math.max(0, bill - paid), left), 2);
    if (owed > 0) {
      payment.townCredit?.set(town.id, left - owed);
      addTownGoodsReceivable(market, town.id, owed);
      observeMarketGoodMoney({
        marketId: market.i,
        goodId,
        channel: "household.townCredit",
        amount: owed,
        units: owed / price
      });
    }
    free += Math.max(0, share - (paid + owed) / price);
  }
  if (paidTotal > 0) {
    market.marketTreasury ??= { balance: 0 };
    postMarketCash(market.marketTreasury, paidTotal, "foodProcessing.townBuy");
    observeMarketGoodMoney({
      marketId: market.i,
      goodId,
      channel: "foodProcessing.townBuy",
      amount: paidTotal,
      units: paidUnits
    });
  }
  return free;
}

/**
 * What the producing cells' households ate of a good this cycle, outside the market's stock. The market's fresh
 * grapes are the towns' alone; the vineyard cells' own eating is outside their demand.
 */
function getLocalHouseholdUse(market: Market, goodName: string): number {
  if (goodName === "Grapes") return 0;
  const ledgers = market.foodProcessingLedger as Record<string, FoodProcessingGoodLedger | undefined> | undefined;
  return ledgers?.[goodName]?.localHouseholdConsumptionThisCycle ?? 0;
}

/**
 * The month's household demand left for the market's stock, for its price: the need of all the market's people
 * less what the producing cells already ate, as drawHouseholdDemand buys it. The cells' harvest is settled before
 * the prices. Priced from the whole need, half the cheese it asked for never came to the market
 * (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A4).
 */
export function getMonthlyHouseholdMarketDemand(market: Market, goodName: string): number {
  const wanted = Math.max(0, getMonthlyHouseholdDemand(market, goodName) - getLocalHouseholdUse(market, goodName));
  if (!(wanted > 0) || !PRICED_BY_PAYABLE_DEMAND.has(goodName)) return wanted;
  const good = getGoods().find(candidate => candidate.name === goodName);
  return good ? wanted * getPayableShare(market, good.i) : wanted;
}

/** Foods bought last from the month's budget, or only as far as they are paid for, priced from what is paid for. */
const PRICED_BY_PAYABLE_DEMAND: ReadonlySet<string> = new Set(["Cider", "Perry", "Raisins", "Honey", "Wine"]);

/** Goods the towns can live without, taken only as far as they pay for them (docs/plan/wine-buyers.md §3.2, §8). */
const PAID_ONLY_GOODS: ReadonlySet<string> = new Set(["Wine", "Cider", "Perry", "Honey"]);

/** Draws the market's household demand for a good from its stock; returns the demand left unmet. */
function drawHouseholdDemand(market: Market, goodName: string, demand: number, payment: HouseholdTakePayment): number {
  const good = getGoods().find(candidate => candidate.name === goodName);
  const ledger = getGoodLedger(market, goodName);
  if (!good || !ledger || demand <= 0) return Math.max(0, demand);
  const marketGood = market.goods[good.i];
  // Source-cell household use has already been recorded before the production cycle reaches this
  // market-level settlement. Only the remaining demand may draw from Market stock.
  const localUse = getLocalHouseholdUse(market, goodName);
  const remainingDemand = Math.max(0, demand - localUse);
  const available = Math.max(0, marketGood?.stock ?? 0);
  let consumed = Math.min(available, remainingDemand);
  // Ale, mead, the goods taken only for pay and town soap are the towns' alone, and so are the fresh grapes sent to the market.
  const townsOnly =
    isBrewedDrink(goodName) ||
    goodName === "Mead" ||
    goodName === "Grapes" ||
    PAID_ONLY_GOODS.has(goodName) ||
    isTownSoapGood(goodName);
  // The countryside's part of the take: its share of the people's demand, less what the producing cells already ate.
  let ruralShare = 0;
  if (!townsOnly && consumed > 0) {
    const people = getMarketPeople(market);
    const townDemand = people > 0 ? (demand * getMarketTownPeople(market)) / people : demand;
    const ruralDemand = Math.max(0, demand - townDemand - localUse);
    ruralShare = townDemand + ruralDemand > 0 ? ruralDemand / (townDemand + ruralDemand) : 0;
  }
  const offered = consumed;
  consumed = takeHouseholdGoods(
    market,
    good.i,
    consumed,
    marketGood?.price ?? 0,
    townsOnly,
    ruralShare,
    payment,
    PAID_ONLY_GOODS.has(goodName)
  );
  if (goodName === "Wine") ledger.townBoughtMonths = [...(ledger.townBoughtMonths ?? []), rn(consumed, 4)].slice(-12);
  if (PRICED_BY_PAYABLE_DEMAND.has(goodName)) recordPayableShare(market, good.i, offered, consumed);
  if (marketGood) setStock(marketGood, good.i, Math.max(0, marketGood.stock - consumed), "food.householdDraw");
  if (consumed > 0) {
    recordGoodFlow({
      direction: "sink",
      category: "householdFood",
      goodId: good.i,
      units: consumed,
      marketId: market.i
    });
  }
  ledger.householdConsumption += consumed;
  if (isBrewedDrink(goodName)) ledger.lastMonthDrawn = rn(consumed, 4);
  const unmet = Math.max(0, remainingDemand - consumed);
  ledger.unmetDemand += unmet;
  if (isReturnedCaskDrink(goodName) && consumed > 0) {
    const row = market.returnableContainerLedger?.orchardCasks?.[goodName];
    if (row) {
      const returned = Math.min(row.inService, consumed);
      row.inService -= returned;
      row.returns += returned;
    }
  }
  if (isReturnableDrink(goodName) && consumed > 0)
    returnDrunkContainers(ensureContainerCirculation(market), goodName, consumed);
  if (goodName === "Wine" && consumed > 0 && market.returnableContainerLedger) {
    const containers = market.returnableContainerLedger;
    const returned = Math.min(containers.wineCasksInService, consumed);
    containers.wineCasksInService -= returned;
    containers.cumulativeWineCaskReturns += returned;
  }
  if (isBrewedDrink(goodName) && consumed > 0 && market.returnableContainerLedger) {
    const containers = market.returnableContainerLedger;
    const returned = Math.min(containers.beerCasksInService ?? 0, consumed);
    containers.beerCasksInService = (containers.beerCasksInService ?? 0) - returned;
    containers.cumulativeBeerCaskReturns = (containers.cumulativeBeerCaskReturns ?? 0) + returned;
  }
  return unmet;
}

/**
 * Towns buy yard birds (e.g. Chicken) delivered to market up to their monthly per-townsperson
 * share, matching the market intake cap in `MarketsModule.collectRuralProduction()`.
 */
function drawTownYardBirdDemand(market: Market, payment: HouseholdTakePayment): void {
  const townPeople = payment
    ? payment.purses.towns.reduce((total, town) => total + town.people, 0)
    : getWorldContext()
        .pack.burgs.filter(burg => burg.i && !burg.removed && burg.market === market.i)
        .reduce((total, burg) => total + getBurgPeople(burg.population), 0);
  if (!(townPeople > 0)) return;
  for (const [goodName, perTownspersonYear] of Object.entries(HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR)) {
    const good = getGoods().find(candidate => candidate.name === goodName);
    if (!good) continue;
    const marketGood = market.goods[good.i];
    const available = Math.max(0, marketGood?.stock ?? 0);
    const demand = (townPeople * perTownspersonYear) / 12;
    let consumed = Math.min(available, demand);
    if (!(consumed > 0)) continue;
    consumed = takeHouseholdGoods(market, good.i, consumed, marketGood?.price ?? 0, true, 0, payment);
    if (!(consumed > 0)) continue;
    if (marketGood) setStock(marketGood, good.i, Math.max(0, marketGood.stock - consumed), "food.yardBirds");
    recordGoodFlow({
      direction: "sink",
      category: "householdFood",
      goodId: good.i,
      units: consumed,
      marketId: market.i
    });
  }
}

/** Piquette (Pomace Wine) household cap: ~1.5 L/person/year in 150 L casks. */
export const POMACE_WINE_ANNUAL_LOTS_PER_PERSON = 0.01;

/**
 * Secondary preserved foods (Pomace Wine / piquette and Dried Fruits) do not have dedicated
 * per-good ledgers, so households buy available market stock up to modest per-capita caps.
 */
function drawSecondaryPreservedFoodDemand(market: Market, payment: HouseholdTakePayment): void {
  const people = payment
    ? payment.purses.towns.reduce((total, town) => total + town.people, payment.purses.ruralPeople)
    : getMarketPeople(market);
  if (!(people > 0)) return;
  const ruralShare = payment ? payment.purses.ruralPeople / people : 0;
  const caps: readonly { name: string; annualLotsPerPerson: number }[] = [
    { name: "Pomace Wine", annualLotsPerPerson: POMACE_WINE_ANNUAL_LOTS_PER_PERSON },
    // Dried orchard fruit (apples/plums/figs): modest winter fruit supplement (~0.5 kg/person/yr in 400 kg wains).
    { name: "Dried Fruits", annualLotsPerPerson: 0.5 / 400 }
  ];
  for (const { name, annualLotsPerPerson } of caps) {
    const good = getGoods().find(candidate => candidate.name === name);
    if (!good) continue;
    const marketGood = market.goods[good.i];
    const available = Math.max(0, marketGood?.stock ?? 0);
    const demand = (people * annualLotsPerPerson) / 12;
    let consumed = Math.min(available, demand);
    if (!(consumed > 0)) continue;
    consumed = takeHouseholdGoods(market, good.i, consumed, marketGood?.price ?? 0, false, ruralShare, payment);
    if (!(consumed > 0)) continue;
    if (marketGood) setStock(marketGood, good.i, Math.max(0, marketGood.stock - consumed), "food.secondaryPreserved");
    recordGoodFlow({
      direction: "sink",
      category: "householdFood",
      goodId: good.i,
      units: consumed,
      marketId: market.i
    });
  }
}

/**
 * Settles food households after all local processing has claimed its inputs. Milk and Grapes have
 * no cold-chain: stock remaining after same-month household purchases is recorded as spoilage and
 * removed. Cheese, Raisins, and Wine remain market stock for later months.
 */
export function settleFoodProcessingHouseholds(): void {
  const { householdGoodsPayment: mode, ruralGoodsCreditMonths, townGoodsCreditMonths } = getMarketSettings();
  for (const market of getMarkets()) {
    const purses = getHouseholdGoodsPurses(market);
    // The farm families first repay what they took on account, from this month's town goods budget, then may take
    // on account up to their months of mean income (docs/plan/labor-per-good.md §10.32).
    closeRuralIncomeMonth(market);
    const repaid = settlePayables(market, { phase: "ruralGoodsReceivable", allowance: Math.max(0, purses.rural) });
    if (repaid > 0) {
      purses.rural -= repaid;
      recordRuralTownGoodsPaid(market, repaid);
    }
    const owed = readClaim(market.marketTreasury, "ruralGoodsReceivable") ?? 0;
    const credit =
      mode === "countryside" && ruralGoodsCreditMonths > 0
        ? { left: Math.max(0, ruralGoodsCreditMonths * getMeanRuralMonthlyIncome(market) - owed) }
        : undefined;
    // Each town's households likewise repay first from their purse above its buffer, then may take on account up to
    // their months of mean income (docs/plan/labor-per-good.md §10.33).
    let townCredit: Map<number, number> | undefined;
    if (mode === "countryside" && townGoodsCreditMonths > 0) {
      townCredit = new Map();
      for (const town of purses.towns) {
        closeTownIncomeMonth(town.id);
        const repaidTown = settlePayables(market, {
          phase: "townGoodsReceivable",
          burgId: town.id,
          allowance: Math.max(0, town.spendable)
        });
        town.spendable -= repaidTown;
        const due = claimsBy(market.marketTreasury, "townGoods")?.[town.id] ?? 0;
        townCredit.set(town.id, Math.max(0, townGoodsCreditMonths * getMeanTownMonthlyIncome(town.id) - due));
      }
    }
    const payment: HouseholdTakePayment = { purses, who: mode === "pay" ? "all" : "countryside", credit, townCredit };
    ensureContainerCirculation(market);
    drawHouseholdDemand(market, "Milk", getMonthlyHouseholdDemand(market, "Milk"), payment);
    drawHouseholdDemand(market, "Cheese", getMonthlyHouseholdDemand(market, "Cheese"), payment);
    drawHouseholdDemand(market, "Grapes", getMonthlyHouseholdDemand(market, "Grapes"), payment);
    drawHouseholdDemand(market, "Raisins", getMonthlyHouseholdDemand(market, "Raisins"), payment);
    drawHouseholdDemand(market, "Wine", getMonthlyHouseholdDemand(market, "Wine"), payment);
    drawHouseholdDemand(market, "Honey", getMonthlyHouseholdDemand(market, "Honey"), payment);
    for (const name of ["Apples", "Pears", "Cider", "Perry", "Mead"] as const)
      drawHouseholdDemand(market, name, getMonthlyHouseholdDemand(market, name), payment);
    // White soap the market lacks is made up with soft soap (docs/plan/town-soap.md §3.2).
    const whiteUnmet = drawHouseholdDemand(market, WHITE_SOAP, getMonthlyHouseholdDemand(market, WHITE_SOAP), payment);
    drawHouseholdDemand(market, SOFT_SOAP, getMonthlyHouseholdDemand(market, SOFT_SOAP) + whiteUnmet, payment);
    const aleDemand = getAleDemandSnapshot(market);
    const beerLedger = getGoodLedger(market, getMainBrewedDrink());
    if (beerLedger) {
      beerLedger.baselineHouseholdDemand = aleDemand.baselineDemand;
      beerLedger.waterSafetyDemand = aleDemand.waterSafetyDemand;
      beerLedger.drinkingWaterRisk = aleDemand.drinkingWaterRisk;
    }
    for (const name of getDrunkBrewedDrinks())
      drawHouseholdDemand(market, name, getBrewedDrinkDemand(market, name), payment);
    drawTownYardBirdDemand(market, payment);
    drawSecondaryPreservedFoodDemand(market, payment);
    rollContainerFillRate(ensureContainerCirculation(market));
    releaseSurplusContainers(market);

    for (const name of ["Milk", "Grapes"] as const) {
      const good = getGoods().find(candidate => candidate.name === name);
      const ledger = getGoodLedger(market, name);
      if (!good || !ledger) continue;
      const remaining = Math.max(0, market.goods[good.i]?.stock ?? 0);
      if (remaining <= 0) continue;
      setStock(market.goods[good.i], good.i, 0, "food.freshSpoilage");
      ledger.spoilage += remaining;
      recordGoodFlow({ direction: "sink", category: "spoilage", goodId: good.i, units: remaining, marketId: market.i });
    }

    spoilStoredRaisins(market);
    spoilStoredCheese(market);

    // Raw fish/meat/shellfish shares the no-cold-chain lifecycle even though these goods do not
    // have the specialised Milk/Grapes household ledger. Preserve this tag-driven path so future
    // fresh goods cannot silently become permanent market stock.
    for (const good of getGoods()) {
      if (!isFreshFoodGood(good) || good.name === "Milk" || good.name === "Grapes") continue;
      const remaining = Math.max(0, market.goods[good.i]?.stock ?? 0);
      if (remaining <= 0) continue;
      setStock(market.goods[good.i], good.i, 0, "food.freshSpoilage");
      recordGoodFlow({ direction: "sink", category: "spoilage", goodId: good.i, units: remaining, marketId: market.i });
    }

    updateDairyTradition(market, getMarketPeople(market), getWorldContext().pack.cells?.i ?? []);
    // This field coordinates the source-cell phase with this cycle's Market demand draw. The
    // cumulative householdConsumption field is intentionally retained for diagnostics, but must
    // never suppress household demand in later cycles.
    for (const ledger of Object.values(market.foodProcessingLedger ?? {})) {
      ledger.localHouseholdConsumptionThisCycle = 0;
      ledger.cellHarvestThisCycle = 0;
    }
  }
}
