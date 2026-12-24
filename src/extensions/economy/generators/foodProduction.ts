import { getSimulationMonth, getSimulationYear } from "@/extensions/economy/context/economyApi";
import {
  getCropLaborCoverage,
  getCultivableArea,
  getCultivatedArea,
  getFoodPotential,
  getGoods,
  getHarvestWeatherFactor,
  getMarketCellColumn,
  getMarkets,
  getRuralFoodCapacity,
  getRuralHouseholdFoodStock,
  getWorldContext,
  setRuralHouseholdFoodStock
} from "@/extensions/economy/economyContext";
import { getSeasonalAmplitude, minmax, rn } from "@/extensions/hostUtils";
import { getGrainRation } from "@/generators/grainRation";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postMarketCash, reportMarketTreasuryGone, setBurgCash, setMarketCash, setTradeCapital } from "./accounts";
import { getBrewersGrains } from "./brewedDrinks";
import { getMainStapleGood } from "./cropAcreageShares";
import { recordCropResidueHarvest } from "./cropResidueHarvest";
import { getEconomyStartProfile } from "./economyStartMode";
import { syncStapleCropMarketRows } from "./foodCoLoad";
import { getRuralNeedLots, getTownNeedLots } from "./foodConstants";
import { resolveFoodImportNetwork } from "./foodImportNetwork";
import { getAnnualBrewingGrain, refreshAleHouseholdDemand } from "./foodProcessingLedger";
import type { Good } from "./goods-generator";
import { recordAnnualGranaryFlow, recordAnnualUnsold } from "./goodsAnnualBalance";
import {
  getHarvestBridgeReserve,
  getQuarterlyStorageLoss,
  getStorageClimateLossMultiplier,
  OVERFLOW_QUARTERLY_LOSS
} from "./grainStorage";
import { reportGranary, trackGranary } from "./granaryMoves";
import { recordFarmgateCost } from "./harvestCashReserve";
import { creditRuralHouseholdWealth } from "./householdWealth";
import {
  accrueHarvestTithe,
  creditLandTaxSale,
  creditTitheGrainSale,
  HARVEST_TITHE_SHARE,
  isTitheInKind
} from "./lordsDues";
import { isMarketGoodMoneyObserved, observeMarketGoodMoney } from "./marketGoodMoney";
import type { FoodLedger, Market } from "./marketTypes";
import { accrueFarmgateCredit } from "./payables";
import { getCellHarvestWeights, getCropHarvestWeight, getCurrentCropMix } from "./production-utils";
import { markRetailInventoryDirty } from "./retailInventory";
import { getRuralGrainDietShare } from "./ruralDiet";
import {
  advanceStapleCropInventoryQuarterly,
  applyStapleCropStorageCap,
  creditStapleCropHarvest,
  getStapleCropInventory,
  type QuarterlyStorageLoss,
  refreshLegacyFoodLedgerTotals
} from "./stapleCropInventory";
import { replaceStockRow, setStock } from "./stockMoves";

export { GROSS_FOOD_NEED } from "./foodConstants";

/** Uniform fallback for legacy maps or incomplete World Configurator settings. */
export const DEFAULT_QUARTERLY_WEIGHTS = [0.25, 0.25, 0.25, 0.25] as const;

export type QuarterlyFoodWeights = readonly [number, number, number, number];

type FoodSeasonalitySettings = {
  mapCoordinates?: { latN?: number; latS?: number };
  climate?: {
    temperatureEquator: number;
    temperatureNorthPole: number;
    temperatureSouthPole: number;
  };
};

/**
 * A deliberately mild northern-hemisphere reference harvest profile. It preserves the annual
 * total while putting a little more supply into July–September, without claiming to model a
 * specific crop calendar. Southern maps rotate this profile by half a year.
 */
const NORTHERN_HARVEST_PROFILE: QuarterlyFoodWeights = [0.2, 0.23, 0.34, 0.23];

/** Caps this global foundation below the strength of a future market- or crop-level calendar. */
const MAX_GLOBAL_SEASONAL_BLEND = 0.1;
const REFERENCE_SEASONAL_AMPLITUDE_C = 20;

/** Fraction of the current Grain retail price paid to rural producers at the farm gate. */
export const FARMGATE_PRICE_SHARE = 0.8;
/**
 * Months of annual demand a Market granary holds before the surplus is heaped as overflow: one
 * harvest has to last until the next (docs/plan/grain-storage-life.md §3.3).
 */
const STORAGE_CAP_MONTHS = 12;
/** The parishes' tithe grain this session, for measurement probes: kept in barns, given as alms, lost. */
const parishGrainStats = { stored: 0, alms: 0, lost: 0 };
export function getParishGrainStats(): Readonly<typeof parishGrainStats> {
  return parishGrainStats;
}

/** Unpaid farmgate debt is capped at this many years of the market's urban grain demand. */
const FARMGATE_PAYABLE_YEARS = 1;
/**
 * Least months of annual demand reserved before a Market may export staple food. A market whose
 * harvests are uneven keeps its demand until the next harvest instead (getHarvestBridgeReserve).
 */
const EXPORT_RESERVE_MONTHS = 3;
/** Most months of annual demand a Market fills up to with grain from other markets. */
const IMPORT_TARGET_MONTHS = 6;
/** Least months of demand it wants in stock when its own farmers' next sales are near. */
const IMPORT_GUARD_MONTHS = 1;

/**
 * Stock a Market brings in grain for: what it eats until its own farmers next sell, up to IMPORT_TARGET_MONTHS. It used
 * to be those six months whatever the farms had to sell, more than the market buys of them (getGrainPurchaseCap: the
 * months to the next sales, three at least, and the carry-over). Kinki then bought abroad every month while 97% of what
 * its own farms offered went unsold, and its money left with it (docs/analytics/japan-grain-imports-20261224.md).
 * Until a year of offers is known it wants the export reserve, which the start stock holds.
 *
 * `lastMonthDraw`: after a bad harvest the farm families come to buy in the last months before the next one, several
 * times the year's mean a month, so the guard is never less than what the last month took.
 */
function getImportTarget(
  annualDemand: number,
  offers: readonly number[] | undefined,
  month: number,
  lastMonthDraw: number
): number {
  const known = offers?.length === 12 && offers.every(offer => offer >= 0);
  return Math.min(
    annualDemand * (IMPORT_TARGET_MONTHS / 12),
    Math.max(
      lastMonthDraw * IMPORT_GUARD_MONTHS,
      getHarvestBridgeReserve(annualDemand, offers, month, known ? IMPORT_GUARD_MONTHS : EXPORT_RESERVE_MONTHS)
    )
  );
}
/** Initial-map/first-enable seed: months of annual demand held in Age0 and in Age1 each. */
const INITIAL_STOCK_MONTHS_PER_BUCKET = 3;
/**
 * Grain a market must hold at the start month so that `annualDemand`, eaten evenly, lasts until its
 * harvests (`profile`, by calendar month, summing to 1, each year's total equal to the demand)
 * refill it. A month's harvest reaches the granary after that month's eating and brewing
 * (generateMonthlyLedger), so it feeds the next month on. 0 without a profile.
 */
export function getStartHarvestBridge(
  annualDemand: number,
  profile: readonly number[] | undefined,
  startMonth: number
): number {
  if (profile?.length !== 12 || !(annualDemand > 0)) return 0;
  const monthly = annualDemand / 12;
  let balance = 0;
  let worst = 0;
  for (let ahead = 0; ahead < 12; ahead++) {
    balance -= monthly;
    worst = Math.min(worst, balance);
    balance += annualDemand * (profile[(startMonth - 1 + ahead) % 12] ?? 0);
  }
  return Math.max(0, -worst);
}
/** Days of a burg's own staple-food need kept on hand locally, independent of the Market pool. */
export const BURG_TARGET_RESERVE_DAYS = 10;
/** Rural households retain this many years of their own staple need before selling Grain. */
export const RURAL_HOUSEHOLD_FOOD_RESERVE_YEARS = 1;
/**
 * Harvest the Market does not buy stays in the farmers' barns, up to this many years above the
 * reserve; the rest is fed to animals, brewed or lost (docs/plan/unsold-harvest-household-store.md).
 */
export const RURAL_HOUSEHOLD_SURPLUS_STORE_YEARS = 1;
/**
 * Land tax rice the lords keep in their storehouses to sell later in the year, up to this many months of what the
 * market buys (model value, docs/plan/money-nengu-japan.md §3.1).
 */
const LAND_TAX_STORE_MONTHS = 6;
/** Yearly loss of household grain above the reserve; traditional stores lose 10-20% a year (provisional). */
export const RURAL_HOUSEHOLD_SURPLUS_ANNUAL_LOSS = 0.15;

function isFiniteNumber(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value);
}

function getMapReferenceLatitude(mapCoordinates: FoodSeasonalitySettings["mapCoordinates"]): number | null {
  if (!mapCoordinates) return null;
  const { latN, latS } = mapCoordinates;
  if (isFiniteNumber(latN) && isFiniteNumber(latS)) return (latN + latS) / 2;
  if (isFiniteNumber(latN)) return latN;
  if (isFiniteNumber(latS)) return latS;
  return null;
}

function rotateHalfYear(weights: QuarterlyFoodWeights): QuarterlyFoodWeights {
  return [weights[2], weights[3], weights[0], weights[1]];
}

/**
 * Calculates one harvest-timing profile for the whole map. It intentionally uses the map's
 * reference latitude rather than individual cell locations: this is a subtle common baseline
 * for the food ledger, not a replacement for later producer-level crop calendars.
 */
export function getGlobalQuarterlyFoodWeights({
  mapCoordinates,
  climate
}: FoodSeasonalitySettings): QuarterlyFoodWeights {
  const latitude = getMapReferenceLatitude(mapCoordinates);
  if (
    latitude === null ||
    !climate ||
    !isFiniteNumber(climate.temperatureEquator) ||
    !isFiniteNumber(climate.temperatureNorthPole) ||
    !isFiniteNumber(climate.temperatureSouthPole)
  ) {
    return DEFAULT_QUARTERLY_WEIGHTS;
  }

  const amplitude = getSeasonalAmplitude(latitude, climate);
  const climateStrength = minmax(amplitude / REFERENCE_SEASONAL_AMPLITUDE_C, 0, 1);
  const blend = climateStrength * MAX_GLOBAL_SEASONAL_BLEND;
  if (blend === 0) return DEFAULT_QUARTERLY_WEIGHTS;

  const harvestProfile = latitude < 0 ? rotateHalfYear(NORTHERN_HARVEST_PROFILE) : NORTHERN_HARVEST_PROFILE;
  return [
    DEFAULT_QUARTERLY_WEIGHTS[0] + (harvestProfile[0] - DEFAULT_QUARTERLY_WEIGHTS[0]) * blend,
    DEFAULT_QUARTERLY_WEIGHTS[1] + (harvestProfile[1] - DEFAULT_QUARTERLY_WEIGHTS[1]) * blend,
    DEFAULT_QUARTERLY_WEIGHTS[2] + (harvestProfile[2] - DEFAULT_QUARTERLY_WEIGHTS[2]) * blend,
    DEFAULT_QUARTERLY_WEIGHTS[3] + (harvestProfile[3] - DEFAULT_QUARTERLY_WEIGHTS[3]) * blend
  ];
}

/**
 * The single aggregate commodity that Food Ledger production/consumption/pricing owns. Crop
 * goods carry the local diet and are deliberately not separate ledgers; Grain remains the
 * shared store-of-calories and trade-price representation.
 */
/**
 * Most grain the market holds after this quarter's purchase. Under `harvestBridge` it buys its demand
 * until farmers' next offers restock it, plus the staple carry-over; the staple price weighs stock
 * against the same need (docs/plan/staple-price-harvest-coverage.md §7). Until a year of offers is
 * known it holds a year's demand plus this period's, as under `twelveMonths`; given the market's crop
 * calendar (`harvestProfile`), the months not yet seen expect a year's demand spread by it instead,
 * as the start stock does. The calendar sizes the first year's purchases only: buying to a year's
 * demand bought the first harvests twice over, and the grain carried past the next harvest rotted
 * over the cap (docs/analytics/grain-surplus-20261125.md §3).
 */
function getGrainPurchaseCap(
  ledger: FoodLedger,
  annualPurchaseDemand: number,
  months: readonly number[],
  periodMonths: number,
  harvestProfile?: readonly number[]
): number {
  const twelveMonths = annualPurchaseDemand * (STORAGE_CAP_MONTHS / 12) + (annualPurchaseDemand * periodMonths) / 12;
  const { grainPurchaseCap, stapleCarryoverMonths } = getMarketSettings();
  const seen = ledger.offeredIntakeByMonth?.length === 12 ? ledger.offeredIntakeByMonth : undefined;
  const complete = seen?.every(o => o >= 0) === true;
  const offers =
    complete || harvestProfile?.length !== 12
      ? seen
      : harvestProfile.map((share, index) => (seen && seen[index] >= 0 ? seen[index] : share * annualPurchaseDemand));
  if (grainPurchaseCap !== "harvestBridge" || !months.length || offers?.length !== 12 || offers.some(o => !(o >= 0)))
    return twelveMonths;
  return (
    getHarvestBridgeReserve(annualPurchaseDemand, offers, months[0], EXPORT_RESERVE_MONTHS, months.length) +
    (annualPurchaseDemand / 12) * stapleCarryoverMonths
  );
}

export function getStapleFoodGood(): Good | undefined {
  return (
    getGoods().find(good => good.name === "Grain" && good.tags?.includes("stapleFood")) ??
    getGoods().find(good => good.tags?.includes("stapleFood"))
  );
}

/**
 * Remembers what farmers offered in each calendar month, for the harvest-bridge reserve. Months
 * not yet seen hold -1, so the reserve keeps its floor until a whole year is known.
 */
function recordOfferedIntake(ledger: FoodLedger, months: readonly number[], offered: number): void {
  const history = ledger.offeredIntakeByMonth?.length === 12 ? ledger.offeredIntakeByMonth : new Array(12).fill(-1);
  const perMonth = months.length ? Math.max(0, offered) / months.length : 0;
  for (const month of months) history[(month - 1 + 12) % 12] = rn(perMonth, 2);
  ledger.offeredIntakeByMonth = history;
}

/**
 * Remembers the field harvest of each calendar month, with the year's weather and at normal weather,
 * which the staple price compares as King's law does (docs/plan/staple-price-harvest-coverage.md §10).
 * Months not yet seen hold -1.
 */
function recordFieldHarvest(ledger: FoodLedger, months: readonly number[], harvest: number, normal: number): void {
  const record = (history: number[] | undefined, value: number) => {
    const out = history?.length === 12 ? history : new Array(12).fill(-1);
    const perMonth = months.length ? Math.max(0, value) / months.length : 0;
    for (const month of months) out[(month - 1 + 12) % 12] = rn(perMonth, 2);
    return out;
  };
  // The grain traders moved since the last harvest fades as the new one comes in: each month by
  // that month's normal harvest against what remains of the season from it, so it is gone once the
  // season ends (docs/plan/grain-price-integration.md §9.1).
  if (ledger.tradedGrainNet && ledger.normalHarvestByMonth?.length === 12) {
    const previous = ledger.normalHarvestByMonth;
    for (const month of months) {
      const at = (month - 1 + 12) % 12;
      let remaining = 0;
      for (let k = 0; k < 12; k++) {
        const value = previous[(at + k) % 12];
        if (k > 0 && !(value > 0)) break;
        remaining += Math.max(0, value);
      }
      const share = remaining > 0 ? Math.max(0, previous[at]) / remaining : 0;
      ledger.tradedGrainNet = rn(ledger.tradedGrainNet * (1 - Math.min(1, share)), 2);
    }
    if (Math.abs(ledger.tradedGrainNet) < 0.01) delete ledger.tradedGrainNet;
  }
  ledger.harvestByMonth = record(ledger.harvestByMonth, harvest);
  ledger.normalHarvestByMonth = record(ledger.normalHarvestByMonth, normal);
}

/**
 * Remembers what left the granary in each calendar month other than to the market's own eaters and
 * brewers (exports, spoilage inside the granary). Months not yet seen hold -1 and count as nothing.
 */
function recordGranaryOutflow(ledger: FoodLedger, months: readonly number[], outflow: number): void {
  const history = ledger.outflowByMonth?.length === 12 ? ledger.outflowByMonth : new Array(12).fill(-1);
  const perMonth = months.length ? Math.max(0, outflow) / months.length : 0;
  for (const month of months) history[(month - 1 + 12) % 12] = rn(perMonth, 2);
  ledger.outflowByMonth = history;
}

function getAnnualGranaryOutflow(ledger: FoodLedger | undefined): number {
  return (ledger?.outflowByMonth ?? []).reduce((sum, units) => sum + Math.max(0, units), 0);
}

/** Empty accounting only: no bootstrap food, household provisions or cash. */
export function emptyFoodLedger(): FoodLedger {
  return {
    foodProduced: 0,
    ruralNeed: 0,
    urbanNeed: 0,
    exportable: 0,
    importNeed: 0,
    targetStock: 0,
    satisfiedImport: 0,
    importCapacityBonus: 0,
    foodStockAge0: 0,
    foodStockAge1: 0,
    foodStockAge2: 0,
    foodStockAge3: 0,
    foodStockAge0UnitCost: 0,
    foodStockAge1UnitCost: 0,
    foodStockAge2UnitCost: 0,
    foodStockAge3UnitCost: 0,
    storageOverflow: 0,
    ruralFoodStressQuarters: 0,
    urbanFoodStressQuarters: 0,
    ruralSevereDeficitQuarters: 0,
    urbanSevereDeficitQuarters: 0
  };
}

export class FoodProductionModule {
  private get worldContext() {
    return getWorldContext();
  }

  /**
   * Creates the cell-level aggregate of household larders. This is deliberately
   * not one record per family: all households in a cell share the same food
   * accounting boundary while keeping their provisions outside Market stock.
   */
  private seedRuralHouseholdFoodStock(reset: boolean): void {
    const { cells } = this.worldContext.pack;
    const cellCount = cells?.i?.length ?? 0;
    if (!cellCount) return;

    const existing = getRuralHouseholdFoodStock();
    if (!reset && existing.length === cellCount) return;

    const populationRate = this.worldContext.populationRate ?? 1000;
    const ruralFoodCapacity = getRuralFoodCapacity();
    const stock = new Float32Array(cellCount);
    const ruralNeedLots = getRuralNeedLots(getGrainRation());
    for (const cellId of cells.i) {
      if (cellId < 0 || cellId >= stock.length || cells.h[cellId] < 20) continue;
      const people = Math.max(0, cells.pop[cellId] ?? 0) * populationRate;
      stock[cellId] =
        people *
        ruralNeedLots *
        getRuralGrainDietShare(cells, cellId, ruralFoodCapacity) *
        RURAL_HOUSEHOLD_FOOD_RESERVE_YEARS;
    }
    setRuralHouseholdFoodStock(stock);
  }

  /**
   * Each market's harvest by calendar month (index 0 = January), its cells' crop calendars weighted
   * by their people, summing to 1. Absent where none of its cells grows a crop.
   */
  private getMarketHarvestProfiles(): Map<number, number[]> {
    const { cells } = this.worldContext.pack;
    const marketByCell = getMarketCellColumn();
    const profiles = new Map<number, number[]>();
    for (const cellId of cells.i) {
      const people = cells.pop[cellId] ?? 0;
      if (!(people > 0) || cells.h[cellId] < 20) continue;
      const weights = getCellHarvestWeights(cellId);
      if (!weights) continue;
      const marketId = marketByCell[cellId];
      const profile = profiles.get(marketId) ?? new Array<number>(12).fill(0);
      for (let month = 0; month < 12; month++) profile[month] += people * weights[month];
      profiles.set(marketId, profile);
    }
    for (const profile of profiles.values()) {
      const total = profile.reduce((sum, weight) => sum + weight, 0);
      for (let month = 0; month < 12; month++) profile[month] /= total;
    }
    return profiles;
  }

  /**
   * One-time seed for a market with no Food Ledger yet: initial bucketed stock, initial merchant
   * capital, and each of its burgs' local food reserve. Called from generation-time hooks (fresh
   * map, first economy enable, legacy-save migration) — never inferred from field absence inside
   * the recurring quarterly cycle, which would be a fragile sentinel.
   */
  seedFoodLedgerBootstrap(): void {
    const pack = this.worldContext.pack;
    const markets = getMarkets();
    if (!markets.length || !pack.burgs) return;

    const populationRate = this.worldContext.populationRate ?? 1000;
    const urbanization = this.worldContext.urbanization ?? 1;
    const stapleFoodGood = getStapleFoodGood();
    const mainStaple = getMainStapleGood(getGoods());
    const startingPrice = stapleFoodGood?.value ?? 1;
    const townNeedLots = getTownNeedLots(getGrainRation());
    const dailyNeedPerPerson = townNeedLots / 365.2425;
    const economyProfile = getEconomyStartProfile(this.worldContext.options);
    const harvestProfiles = markets.some(market => !market.foodLedger) ? this.getMarketHarvestProfiles() : null;
    if (harvestProfiles) refreshAleHouseholdDemand();
    const startMonth = getSimulationMonth();

    // A newly generated world gets one year of private rural provisions just
    // like it gets its initial Market stock. Existing saves preserve this
    // mutable stock; old saves without it are migrated once at this boundary.
    this.seedRuralHouseholdFoodStock(markets.every(market => !market.foodLedger));

    for (const market of markets) {
      if (market.foodLedger) continue;

      const marketBurgs = pack.burgs.filter(b => b.i && !b.removed && b.market === market.i);
      const urbanPopulation = marketBurgs.reduce(
        (sum, b) => sum + (b.population ?? 0) * populationRate * urbanization,
        0
      );
      const annualDemand = urbanPopulation * townNeedLots;
      const exportReserve = annualDemand * (EXPORT_RESERVE_MONTHS / 12);
      // Last year's harvest still has to feed the towns and their brewers until this year's comes
      // in, and keep the eaters' reserve after it (start-provisioning.md §6.5).
      const annualBrewingGrain = getAnnualBrewingGrain(market);
      const bridge = getStartHarvestBridge(
        annualDemand + annualBrewingGrain,
        harvestProfiles?.get(market.i),
        startMonth
      );
      const bucketSeed = rn(
        Math.max(annualDemand * (INITIAL_STOCK_MONTHS_PER_BUCKET / 12), (bridge + exportReserve) / 2),
        2
      );
      const farmgateCost = rn(startingPrice * FARMGATE_PRICE_SHARE, 2);
      const initialStock = bucketSeed * 2;
      const importTarget = annualDemand * (IMPORT_TARGET_MONTHS / 12);

      // The granary is set up anew: what an earlier one held leaves, what this one is seeded with arrives.
      reportGranary(market.foodLedger, "start.granarySeed", "gone");
      market.foodLedger = {
        ...emptyFoodLedger(),
        foodStockAge0: bucketSeed,
        foodStockAge1: bucketSeed,
        foodStockAge0UnitCost: farmgateCost,
        foodStockAge1UnitCost: farmgateCost,
        exportable: rn(Math.max(0, initialStock - exportReserve), 2),
        importNeed: rn(Math.max(0, importTarget - initialStock), 2),
        targetStock: rn(importTarget, 2)
      };
      reportGranary(market.foodLedger, "start.granarySeed", "arrived");
      const seeded = market.foodLedger;
      if (mainStaple)
        trackGranary(seeded, "start.granarySeed", () => {
          const staple = getStapleCropInventory(seeded, mainStaple.i);
          staple.age0 = bucketSeed;
          staple.age1 = bucketSeed;
          staple.age0UnitCost = farmgateCost;
          staple.age1UnitCost = farmgateCost;
        });

      // Seed each Burg's own working capital first: burgTreasurySum below would otherwise always be
      // 0 on a fresh map (no production cycle has run yet), collapsing the Market's derived capital
      // to 0 as well.
      for (const burg of marketBurgs) {
        if (!burg.treasury) {
          setBurgCash(burg, rn((burg.population ?? 0) * economyProfile.burgTreasuryPerPopulation, 2), "burg.seed");
        }
      }

      const burgTreasurySum = marketBurgs.reduce((sum, b) => sum + Math.max(0, b.treasury ?? 0), 0);
      const [minimumTreasuryShare, maximumTreasuryShare] = economyProfile.marketTreasuryShare;
      const treasuryShare = minimumTreasuryShare + Math.random() * (maximumTreasuryShare - minimumTreasuryShare);
      // Trade working capital is a separate merchant-company pool (not debited from burg treasuries),
      // seeded as if the house already traded before the map opened (Phase D).
      const [minimumTradeShare, maximumTradeShare] = economyProfile.tradeCapitalShare;
      const tradeShare = minimumTradeShare + Math.random() * (maximumTradeShare - minimumTradeShare);
      // Not drawn from the towns: the start money comes from outside the world (posted as `market.seed`).
      reportMarketTreasuryGone(market.marketTreasury, "market.seed");
      const seededTreasury = { balance: 0, tradeWorkingCapital: 0, tradeCapitalLocked: 0 };
      setMarketCash(seededTreasury, rn(burgTreasurySum * treasuryShare, 2), "market.seed");
      setTradeCapital(seededTreasury, rn(burgTreasurySum * tradeShare, 2), "market.seed");
      market.marketTreasury = seededTreasury;

      for (const burg of marketBurgs) {
        const burgDailyNeed = (burg.population ?? 0) * populationRate * urbanization * dailyNeedPerPerson;
        burg.foodReserve = rn(burgDailyNeed * BURG_TARGET_RESERVE_DAYS, 2);
      }

      if (stapleFoodGood) {
        // Grain remains a Food Ledger summary for overview/price displays. Player-facing
        // trade resolves the named crop lots above instead of this aggregate projection.
        replaceStockRow(
          market.goods,
          stapleFoodGood.i,
          { stock: market.foodLedger.exportable, price: startingPrice },
          "food.granarySync"
        );
      }
    }
  }

  /**
   * Spoils every bucket by its quarterly loss, then shifts buckets one quarter older: Age2 joins the
   * carried-over Age3 (docs/plan/grain-storage-life.md §3.1), and this quarter's production lands in
   * a now-empty Age0. Must run before the cap check, which also overflows oldest-first.
   */
  private advanceQuarterlyStock(
    ledger: FoodLedger,
    producedThisQuarter: number,
    farmgateUnitCost: number,
    loss: QuarterlyStorageLoss
  ): number {
    return trackGranary(ledger, "granary.quarter", () =>
      this.advanceQuarterlyStockNow(ledger, producedThisQuarter, farmgateUnitCost, loss)
    );
  }

  private advanceQuarterlyStockNow(
    ledger: FoodLedger,
    producedThisQuarter: number,
    farmgateUnitCost: number,
    loss: QuarterlyStorageLoss
  ): number {
    const kept = (units: number, share: number) => rn(Math.max(0, units) * (1 - share), 2);
    const before =
      Math.max(0, ledger.storageOverflow) +
      Math.max(0, ledger.foodStockAge3 ?? 0) +
      Math.max(0, ledger.foodStockAge2) +
      Math.max(0, ledger.foodStockAge1) +
      Math.max(0, ledger.foodStockAge0);

    ledger.storageOverflow = kept(ledger.storageOverflow, loss.overflow);
    const age3 = kept(ledger.foodStockAge3 ?? 0, loss.carryover);
    const age2 = kept(ledger.foodStockAge2, loss.fresh);
    ledger.foodStockAge3UnitCost =
      age3 + age2 > 0
        ? rn((age3 * (ledger.foodStockAge3UnitCost ?? 0) + age2 * ledger.foodStockAge2UnitCost) / (age3 + age2), 2)
        : 0;
    ledger.foodStockAge3 = rn(age3 + age2, 2);
    ledger.foodStockAge2 = kept(ledger.foodStockAge1, loss.fresh);
    ledger.foodStockAge2UnitCost = ledger.foodStockAge1UnitCost;
    ledger.foodStockAge1 = kept(ledger.foodStockAge0, loss.fresh);
    ledger.foodStockAge1UnitCost = ledger.foodStockAge0UnitCost;

    const after = ledger.storageOverflow + ledger.foodStockAge3 + ledger.foodStockAge2 + ledger.foodStockAge1;
    ledger.foodStockAge0 = rn(producedThisQuarter, 2);
    ledger.foodStockAge0UnitCost = producedThisQuarter > 0 ? farmgateUnitCost : 0;
    return rn(before - after, 2);
  }

  /** Caps total stock at `cap`, trimming the oldest bucket first into overflow. */
  private applyStorageCap(ledger: FoodLedger, cap: number): void {
    trackGranary(ledger, "granary.storageCap", () => this.applyStorageCapNow(ledger, cap));
  }

  private applyStorageCapNow(ledger: FoodLedger, cap: number): void {
    let excess = ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0) - cap;
    if (excess <= 0) return;

    const fromAge3 = Math.min(ledger.foodStockAge3 ?? 0, excess);
    ledger.foodStockAge3 = rn((ledger.foodStockAge3 ?? 0) - fromAge3, 2);
    excess -= fromAge3;

    const fromAge2 = excess > 0 ? Math.min(ledger.foodStockAge2, excess) : 0;
    ledger.foodStockAge2 = rn(ledger.foodStockAge2 - fromAge2, 2);
    excess -= fromAge2;

    const fromAge1 = excess > 0 ? Math.min(ledger.foodStockAge1, excess) : 0;
    ledger.foodStockAge1 = rn(ledger.foodStockAge1 - fromAge1, 2);
    excess -= fromAge1;

    const fromAge0 = excess > 0 ? Math.min(ledger.foodStockAge0, excess) : 0;
    ledger.foodStockAge0 = rn(ledger.foodStockAge0 - fromAge0, 2);

    ledger.storageOverflow = rn(ledger.storageOverflow + fromAge3 + fromAge2 + fromAge1 + fromAge0, 2);
  }

  /** Pays the farmgate cost from the market's treasury; any shortfall accrues as rural debt. */
  private settleFarmgatePayment(
    market: Market,
    months: readonly number[],
    producedThisQuarter: number,
    farmgateUnitCost: number,
    annualUrbanDemand: number,
    titheBought = 0,
    landTaxBought = 0
  ): void {
    const cost = producedThisQuarter > 0 ? rn(producedThisQuarter * farmgateUnitCost, 2) : 0;
    const treasury = market.marketTreasury ?? {
      balance: 0
    };
    recordFarmgateCost(treasury, months, cost);
    market.marketTreasury = treasury;
    if (producedThisQuarter <= 0) return;
    // The whole farmgate price is the market's cost now: what the cash does not pay becomes the grain claim.
    if (isMarketGoodMoneyObserved())
      observeMarketGoodMoney({
        marketId: market.i,
        goodId: getGoods().find(good => good.tags.includes("stapleFood"))?.i,
        channel: "food.farmgate",
        amount: -cost,
        units: producedThisQuarter
      });

    const paidFromBalance = Math.min(Math.max(0, treasury.balance), cost);
    postMarketCash(treasury, -paidFromBalance, "food.farmgate");
    // The parish's tithe grain was bought with the families' (lordsDues.ts): its part of the price is
    // paid now to the parish purse, and its part of the credit is repaid to it later.
    const titheShare = titheBought > 0 ? Math.min(1, titheBought / producedThisQuarter) : 0;
    const titheDue = rn(titheBought * farmgateUnitCost, 2);
    const tithePaid = rn(paidFromBalance * titheShare, 2);
    const titheOwed = rn(titheDue - tithePaid, 2);
    // So is the lords' land tax grain, paid to them.
    const landTaxDue = rn(landTaxBought * farmgateUnitCost, 2);
    const landTaxPaid = rn(paidFromBalance * Math.min(1 - titheShare, landTaxBought / producedThisQuarter), 2);
    // What was not paid is owed to the farms, capped at about a year's sales (payables.ts).
    accrueFarmgateCredit(
      treasury,
      cost - paidFromBalance,
      titheOwed,
      rn(annualUrbanDemand * farmgateUnitCost * FARMGATE_PAYABLE_YEARS, 2),
      rn(landTaxDue - landTaxPaid, 2)
    );
    market.marketTreasury = treasury;

    // L2 Phase 2 (docs/plan/economy-coupling-audit.md): this payment used to vanish once it left
    // the market's treasury. Only the cash portion actually paid this cycle reaches farmers now —
    // the remainder, owed as grain credit (payables.ts), is an IOU settleUrbanRevenue() credits later, once retail
    // sales repay it.
    if (titheDue > 0) creditTitheGrainSale(market, titheDue, tithePaid);
    if (landTaxDue > 0) creditLandTaxSale(market, landTaxDue, landTaxPaid);
    creditRuralHouseholdWealth(market, rn(paidFromBalance - tithePaid - landTaxPaid, 2), "food.farmgate");
  }

  /**
   * Compatibility entry point for old saves and focused callers. New simulation ticks use the
   * monthly method below; both paths share the same producer calendars.
   */
  generateQuarterlyLedger(quarterIndex: number) {
    const safeQuarterIndex = Math.max(0, Math.min(3, Math.floor(quarterIndex % 4)));
    this.generateLedger([safeQuarterIndex * 3 + 1, safeQuarterIndex * 3 + 2, safeQuarterIndex * 3 + 3], 3, true);
  }

  /** Adds one month's crop-specific harvest after that month's consumption settlement. */
  generateMonthlyLedger(month: number, period?: number) {
    const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
    // Age buckets retain their three-month bands for save compatibility; only the final month of
    // each band advances them. Harvest itself is credited every month, so price and stock now
    // follow monthly calendars without shrinking the legacy nine-month storage horizon.
    this.generateLedger([safeMonth], 1, safeMonth % 3 === 0, period);
  }

  private generateLedger(
    months: readonly number[],
    periodMonths: number,
    advanceAgeBuckets: boolean,
    settlementPeriod?: number
  ): void {
    const pack = this.worldContext.pack;
    const markets = getMarkets();
    const marketCellColumn = getMarketCellColumn();
    let harvestProfiles: Map<number, number[]> | undefined;
    const marketHarvestProfiles = () => (harvestProfiles ??= this.getMarketHarvestProfiles());

    if (!markets.length || !pack.cells || !pack.burgs) return;
    // The brewers' grain is this month's ale demand, not a snapshot left by last month's production
    // pass, which a reloaded world does not have.
    refreshAleHouseholdDemand();

    const populationRate = this.worldContext.populationRate ?? 1000;
    const urbanization = this.worldContext.urbanization ?? 1;
    const cultivableArea = getCultivableArea();
    const cultivatedArea = getCultivatedArea();
    const foodPotential = getFoodPotential();
    const ruralFoodCapacity = getRuralFoodCapacity();
    const cropLaborCoverage = getCropLaborCoverage();
    // This year's weather (docs/plan/harvest-weather-variability.md §4.4); older saves read as a normal year.
    const harvestWeather = getHarvestWeatherFactor();
    this.seedRuralHouseholdFoodStock(false);
    const ruralHouseholdFoodStock = getRuralHouseholdFoodStock();
    const hasAgriculturalLandUse =
      cultivableArea.length === pack.cells.i.length &&
      cultivatedArea.length === pack.cells.i.length &&
      foodPotential.length === pack.cells.i.length;
    const hasRuralHouseholdFoodStock = ruralHouseholdFoodStock.length === pack.cells.i.length;

    const stapleFoodGood = getStapleFoodGood();
    const cropGoods = getGoods().filter(good => Boolean(good.crop));

    const titheInKind = isTitheInKind();
    const landTaxShare = getMarketSettings().landTaxHarvestShare;
    const mainStapleId = getMainStapleGood(cropGoods)?.i;
    const landTaxCropId = landTaxShare > 0 ? mainStapleId : undefined;
    const ration = getGrainRation();
    const ruralNeedLots = getRuralNeedLots(ration);
    const townNeedLots = getTownNeedLots(ration);
    for (const market of markets) {
      let ruralPopulation = 0;
      let annualMarketFoodIntake = 0;
      // The parish's tenth of the harvest, set aside before the families store or sell any of it.
      let titheIntake = 0;
      // This period's field harvest with the year's weather and at normal weather, for the staple price
      // (docs/plan/staple-price-harvest-coverage.md §10).
      let periodHarvest = 0;
      let periodNormalHarvest = 0;
      const titheByCrop = new Map<number, number>();
      // The lords' share of the main staple's harvest, set aside too (docs/plan/money-nengu-japan.md §3.1).
      let landTaxIntake = 0;
      // Each cell's larder target and stock after this harvest, for the parish's alms.
      const cellLarders: { cellId: number; target: number }[] = [];
      // The farm families' own larders, outside the market: harvest kept and surplus lost.
      let larderIntake = 0;
      let larderLoss = 0;
      const cropWholesale = new Map<number, number>();
      const annualCropWeightByGood = new Map<number, number>();
      const cellWholesale: {
        cellId: number;
        wholesale: number;
        landTax: number;
        cap: number;
      }[] = [];

      for (const cellId of pack.cells.i) {
        if (marketCellColumn[cellId] !== market.i || pack.cells.h[cellId] < 20) continue;

        const rural = pack.cells.pop[cellId] * populationRate;
        // Grain eaters only: fishing and herding households feed themselves in part
        // (docs/plan/rural-food-labor-audit.md, problem A).
        const ruralGrainEaters = rural * getRuralGrainDietShare(pack.cells, cellId, ruralFoodCapacity);
        ruralPopulation += ruralGrainEaters;
        let annualHarvest = 0;
        let normalAnnualHarvest = 0;
        if (hasAgriculturalLandUse) {
          const landCoverage =
            cultivableArea[cellId] > 0 ? minmax(cultivatedArea[cellId] / cultivableArea[cellId], 0, 1) : 0;
          // cultivatedArea is the maintained field area; the part of its work-days the village could
          // not do even with peak-month hours, household help and neighbour aid goes unharvested
          // (docs/plan/farm-labour-calibration.md §3 proposal 4). Older saves read as fully worked.
          const laborCoverage =
            cropLaborCoverage.length === pack.cells.i.length ? minmax(cropLaborCoverage[cellId] ?? 1, 0, 1) : 1;
          const weather = harvestWeather.length === pack.cells.i.length ? Math.max(0, harvestWeather[cellId] ?? 1) : 1;
          normalAnnualHarvest = foodPotential[cellId] * landCoverage * laborCoverage;
          annualHarvest = normalAnnualHarvest * weather;
        } else {
          // Compatibility path for tests and maps created before the agricultural
          // columns exist. New economy generation always takes the land-use path.
          const capacity = pack.cells.capacity[cellId] * populationRate;
          const saturation = capacity > 0 ? rural / capacity : 0;
          const cultivation = minmax(0.25 + 0.75 * saturation, 0.25, 1);
          annualHarvest = capacity * ruralNeedLots * cultivation;
          normalAnnualHarvest = annualHarvest;
        }

        const cropMix = getCurrentCropMix(this.worldContext, cellId, cropGoods);
        // A modern catalogue must not turn an unsuitable field into anonymous
        // Grain. Legacy catalogues without crop profiles retain the aggregate
        // Food Ledger behavior until they are migrated.
        if (cropGoods.length > 0 && !cropMix.length) continue;

        // Crop mix entries are annual shares. Their shared crop calendars determine when that
        // annual field output reaches this Market, so a northern Wheat cell and an equatorial
        // irrigated Millet cell no longer inherit one global quarterly profile.
        const harvestWeight = cropMix.length
          ? cropMix.reduce((total, entry) => {
              const periodShare = months.reduce(
                (sum, harvestMonth) =>
                  sum + (getCropHarvestWeight(entry.good, cellId, harvestMonth, entry.irrigated) ?? 0),
                0
              );
              return total + entry.share * periodShare;
            }, 0)
          : periodMonths / 12;
        const fieldHarvest = annualHarvest * harvestWeight;
        periodHarvest += fieldHarvest;
        periodNormalHarvest += normalAnnualHarvest * harvestWeight;
        const tithe = titheInKind ? fieldHarvest * HARVEST_TITHE_SHARE : 0;
        titheIntake += tithe;
        let landTax = 0;
        // The mix lists a crop twice where some of its fields are irrigated.
        for (const entry of landTaxCropId === undefined ? [] : cropMix)
          if (entry.good.i === landTaxCropId)
            for (const harvestMonth of months)
              landTax +=
                annualHarvest *
                entry.share *
                (getCropHarvestWeight(entry.good, cellId, harvestMonth, entry.irrigated) ?? 0) *
                landTaxShare;
        landTaxIntake += landTax;
        const harvest = fieldHarvest - tithe - landTax;
        for (const harvestMonth of cropMix.length ? months : []) {
          recordCropResidueHarvest(
            cellId,
            settlementPeriod ?? getSimulationYear() * 12 + harvestMonth - 1,
            cropMix.map(entry => ({
              good: entry.good,
              units:
                annualHarvest *
                entry.share *
                (getCropHarvestWeight(entry.good, cellId, harvestMonth, entry.irrigated) ?? 0)
            }))
          );
        }

        const hasCellHouseholdFoodStock =
          hasRuralHouseholdFoodStock && cellId >= 0 && cellId < ruralHouseholdFoodStock.length;
        let wholesale = harvest;
        if (!hasCellHouseholdFoodStock) {
          // Kept only for malformed legacy callers that have not gone through
          // the bootstrap migration. Normal maps always retain household stock.
        } else {
          const householdTarget = ruralGrainEaters * ruralNeedLots * RURAL_HOUSEHOLD_FOOD_RESERVE_YEARS;
          const surplus = ruralHouseholdFoodStock[cellId] - householdTarget;
          if (surplus > 0) {
            const loss = (surplus * RURAL_HOUSEHOLD_SURPLUS_ANNUAL_LOSS * periodMonths) / 12;
            ruralHouseholdFoodStock[cellId] -= loss;
            larderLoss += loss;
          }
          cellLarders.push({ cellId, target: householdTarget });
          const householdShortfall = Math.max(0, householdTarget - ruralHouseholdFoodStock[cellId]);
          const retainedByHouseholds = Math.min(harvest, householdShortfall);
          ruralHouseholdFoodStock[cellId] += retainedByHouseholds;
          larderIntake += retainedByHouseholds;
          wholesale -= retainedByHouseholds;
          const cap = householdTarget + ruralGrainEaters * ruralNeedLots * RURAL_HOUSEHOLD_SURPLUS_STORE_YEARS;
          if (wholesale > 0 || landTax > 0) cellWholesale.push({ cellId, wholesale, landTax, cap });
        }
        annualMarketFoodIntake += wholesale + tithe + landTax;

        // Food Ledger keeps wheat-equivalent nutrition, while every unit also
        // retains a real crop identity for consumption and player trade.
        for (const entry of cropMix) {
          annualCropWeightByGood.set(
            entry.good.i,
            (annualCropWeightByGood.get(entry.good.i) ?? 0) + annualHarvest * entry.share
          );
          const periodShare = months.reduce(
            (sum, harvestMonth) => sum + (getCropHarvestWeight(entry.good, cellId, harvestMonth, entry.irrigated) ?? 0),
            0
          );
          const share = harvestWeight > 0 ? (entry.share * periodShare) / harvestWeight : 0;
          let offered = (wholesale + tithe) * share;
          if (landTax > 0) {
            // The families offer the crops left to them, with less of the taxed one.
            const taxed = entry.good.i === landTaxCropId ? fieldHarvest * share * landTaxShare : 0;
            const left = Math.max(0, (fieldHarvest - tithe) * share - taxed);
            offered = (harvest > 0 ? (wholesale * left) / harvest : 0) + tithe * share + taxed;
          }
          cropWholesale.set(entry.good.i, (cropWholesale.get(entry.good.i) ?? 0) + offered);
          if (tithe > 0) titheByCrop.set(entry.good.i, (titheByCrop.get(entry.good.i) ?? 0) + tithe * share);
        }
        if (tithe > 0 && !cropMix.length) titheByCrop.set(0, (titheByCrop.get(0) ?? 0) + tithe);
      }

      const urbanPopulation = pack.burgs
        .filter(b => b.i && !b.removed && b.market === market.i)
        .reduce((sum, b) => sum + (b.population ?? 0) * populationRate * urbanization, 0);

      const annualRuralNeed = ruralPopulation * ruralNeedLots;
      const annualUrbanNeed = urbanPopulation * townNeedLots;
      // Rural households normally eat their private provisions. Market stock
      // therefore targets urban demand; rural shortages draw from it later in
      // settleMonthlyFoodConsumption.
      // Farm families in deficit cells buy from the market once their larders run out; that demand
      // is stocked like the towns' (docs/plan/craft-wage-subsistence-scale.md §10). It used to be
      // ignored here, so surplus cells' grain went unsold while deficit cells emptied the market.
      const annualDemand = annualUrbanNeed + Math.max(0, market.foodLedger?.ruralMarketDraw ?? 0);

      const ruralNeed = rn((annualRuralNeed * periodMonths) / 12, 2);
      const urbanNeed = rn((annualUrbanNeed * periodMonths) / 12, 2);

      if (!market.foodLedger) market.foodLedger = emptyFoodLedger();
      const ledger = market.foodLedger;

      // The market buys only what it can hold and sell: up to its storage target plus this
      // period's urban consumption. Farmers keep the rest (docs/plan/initial-wealth-calibration.md
      // §5.2). Buying the whole harvest on credit left a debt that urban sales could never repay.
      // `storageOverflow` is aged-out or over-cap grain that no longer feeds the towns (only mills and
      // export read it). Counting it as held stock let a market that had ever overflowed buy at most one
      // quarter's urban need at harvest, leaving the towns without grain for the rest of the year
      // (docs/plan/craft-wage-subsistence-scale.md §10).
      const held = ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0);
      // The granary holds STORAGE_CAP_MONTHS plus what is eaten this period. Capping at the bare
      // STORAGE_CAP_MONTHS used to heap this period's purchase into overflow the moment it was paid
      // for (docs/plan/grain-storage-life.md §1).
      // Towns bought their brewing grain from the surrounding villages too. Without it the brewers
      // drew down the towns' bread surplus and the next months went short (urban-craft-staffing.md
      // §10.7, §10.8). The export reserve stays the eaters' own, so brewing takes only this share.
      const annualBrewingGrain = getAnnualBrewingGrain(market);
      // Grain sent to other markets and spoiled in the granary over the last year also left the
      // granary. Without it the cap covered the towns and brewers alone, and every export or loss
      // came out of their next year's stock (urban-craft-staffing.md §10.12).
      const annualFoodAndOutflowDemand = annualDemand + getAnnualGranaryOutflow(ledger);
      const annualPurchaseDemand = annualFoodAndOutflowDemand + annualBrewingGrain;
      ledger.brewingGrainDemand = rn(annualBrewingGrain, 2);
      const hasFullOfferHistory = Boolean(ledger.offeredIntakeByMonth?.every(o => o >= 0));
      const harvestProfile = hasFullOfferHistory ? undefined : marketHarvestProfiles().get(market.i);
      const storageCap = getGrainPurchaseCap(ledger, annualPurchaseDemand, months, periodMonths);
      // Until a year of offers is known, the market buys only to bridge to its next harvests by the
      // crop calendar, but keeps the grain it already holds: the start stock carries an export
      // reserve on top of the bridge, and trimming it to the bridge heaped it over the cap to rot.
      const purchaseCap = hasFullOfferHistory
        ? storageCap
        : getGrainPurchaseCap(ledger, annualPurchaseDemand, months, periodMonths, harvestProfile);
      const foodPurchaseCap = getGrainPurchaseCap(
        ledger,
        annualFoodAndOutflowDemand,
        months,
        periodMonths,
        harvestProfile
      );
      const brewingPurchaseCap = Math.max(0, purchaseCap - foodPurchaseCap);
      const purchasable = Math.max(0, purchaseCap - held);
      // The parish's barn: a year of tithe at most, offered again with this harvest (lords-share.md §2.2).
      const newTithe = titheIntake;
      if (titheInKind || ledger.parishGrainStore) {
        ledger.parishTitheByMonth ??= new Array(12).fill(0);
        const byMonth = ledger.parishTitheByMonth;
        for (const month of months) byMonth[month - 1] = 0;
        byMonth[months[months.length - 1] - 1] = rn(newTithe, 2);
      }
      // The market buys this harvest first; the barn's grain, which need not be sold now, only fills
      // the room left under the cap, so it never takes a farmer's sale away.
      const freshIntake = annualMarketFoodIntake;
      const offeredByCrop = new Map(cropWholesale);
      const cropShareByGood = new Map<number, number>();
      let freshBought = 0;
      if (annualCropWeightByGood.size > 1 && freshIntake > 0 && purchasable > 0) {
        // Allocate food+outflow storage cap across all crops by their annual market harvest share
        // (not just the crops harvesting this month, since legumes harvest later than cool cereals),
        // and brewing cap exclusively across brewing cereals (Barley/Wheat/Rye/Oats). Buying only
        // each crop's deficit against its current granary stock prevents non-brewing legumes from
        // backfilling granary space emptied by cereal-only brewing, milling, feed, or exports.
        const brewingGrains = getBrewersGrains();
        const goodsById = new Map(getGoods().map(g => [g.i, g]));
        let totalAnnualWeight = 0;
        let brewingAnnualWeight = 0;
        for (const [goodId, weight] of annualCropWeightByGood) {
          if (!(weight > 0)) continue;
          totalAnnualWeight += weight;
          const name = goodsById.get(goodId)?.name;
          if (name && brewingGrains.has(name)) brewingAnnualWeight += weight;
        }
        const desiredByGood = new Map<number, number>();
        let totalDesired = 0;
        for (const [goodId, amount] of cropWholesale) {
          if (!(amount > 0)) continue;
          const name = goodsById.get(goodId)?.name;
          const isBrewing = Boolean(name && brewingGrains.has(name));
          const annualWeight = annualCropWeightByGood.get(goodId) ?? 0;
          const foodTarget = totalAnnualWeight > 0 ? foodPurchaseCap * (annualWeight / totalAnnualWeight) : 0;
          const brewingTarget =
            isBrewing && brewingAnnualWeight > 0 ? brewingPurchaseCap * (annualWeight / brewingAnnualWeight) : 0;
          const cropBucket = ledger.stapleCropInventories?.[goodId];
          const cropHeld = cropBucket
            ? (cropBucket.age0 ?? 0) + (cropBucket.age1 ?? 0) + (cropBucket.age2 ?? 0) + (cropBucket.age3 ?? 0)
            : 0;
          const desired = Math.min(amount, Math.max(0, foodTarget + brewingTarget - cropHeld));
          desiredByGood.set(goodId, desired);
          totalDesired += desired;
        }
        // Where the families keep their other grain, the lords' land tax fills what the market still lacks.
        if (landTaxCropId !== undefined && landTaxIntake > 0) {
          const wanted = desiredByGood.get(landTaxCropId) ?? 0;
          const spare = Math.min((cropWholesale.get(landTaxCropId) ?? 0) - wanted, purchasable - totalDesired);
          if (spare > 0) {
            desiredByGood.set(landTaxCropId, wanted + spare);
            totalDesired += spare;
          }
        }
        const desiredScale = totalDesired > 0 ? Math.min(1, purchasable / totalDesired) : 0;
        for (const [goodId, amount] of cropWholesale) {
          const bought = (desiredByGood.get(goodId) ?? 0) * desiredScale;
          cropWholesale.set(goodId, bought);
          cropShareByGood.set(goodId, amount > 0 ? bought / amount : 0);
          freshBought += bought;
        }
      } else {
        const uniformShare = freshIntake > 0 ? Math.min(1, purchasable / freshIntake) : 0;
        if (uniformShare < 1)
          for (const [goodId, amount] of cropWholesale) cropWholesale.set(goodId, amount * uniformShare);
        for (const [goodId] of offeredByCrop) cropShareByGood.set(goodId, uniformShare);
        freshBought = freshIntake * uniformShare;
      }
      const purchaseShare = freshIntake > 0 ? Math.min(1, freshBought / freshIntake) : 0;
      const barnRoom = Math.max(0, purchasable - freshBought);
      const barn = new Map<number, number>();
      for (const [key, units] of Object.entries(ledger.parishGrainStore ?? {}))
        if (units > 0) barn.set(Number(key), units);
      delete ledger.parishGrainStore;
      const barnUnits = [...barn.values()].reduce((sum, units) => sum + units, 0);
      const barnShare = barnUnits > 0 ? Math.min(1, barnRoom / barnUnits) : 0;
      // The parish's grain left unsold, by crop: this harvest's tithe and the barn's.
      const parishUnsoldByCrop = new Map<number, number>();
      let titheFreshBought = 0;
      for (const [goodId, units] of titheByCrop) {
        const share = cropShareByGood.get(goodId) ?? purchaseShare;
        parishUnsoldByCrop.set(goodId, units * (1 - share));
        titheFreshBought += units * share;
      }
      for (const [goodId, units] of barn) {
        parishUnsoldByCrop.set(goodId, (parishUnsoldByCrop.get(goodId) ?? 0) + units * (1 - barnShare));
        if (goodId) {
          offeredByCrop.set(goodId, (offeredByCrop.get(goodId) ?? 0) + units);
          cropWholesale.set(goodId, (cropWholesale.get(goodId) ?? 0) + units * barnShare);
        }
      }
      const barnSold = barnUnits * barnShare;
      // Then the lords' storehouse, by the same rule.
      const stored = mainStapleId === undefined ? 0 : Math.max(0, ledger.landTaxStore ?? 0);
      const storeSold = Math.min(stored, Math.max(0, barnRoom - barnSold));
      if (stored > 0 && mainStapleId !== undefined) {
        offeredByCrop.set(mainStapleId, (offeredByCrop.get(mainStapleId) ?? 0) + stored);
        cropWholesale.set(mainStapleId, (cropWholesale.get(mainStapleId) ?? 0) + storeSold);
      }
      annualMarketFoodIntake += barnUnits + stored;
      const foodProduced = rn(freshBought + barnSold + storeSold, 2);
      const titheBought = (titheByCrop.size > 0 ? titheFreshBought : titheIntake * purchaseShare) + barnSold;
      // Only this harvest's sales: the barn's grain is stock offered again every month, and counting it
      // as a sale each time inflated the offers (docs/analytics/price-spread-20261126.md §2).
      recordOfferedIntake(ledger, months, freshIntake);
      recordFieldHarvest(ledger, months, periodHarvest, periodNormalHarvest);
      // What the Market does not buy goes back to the barns of the cells that offered it.
      let keptByHouseholds = 0;
      const landTaxBought =
        landTaxIntake > 0 ? landTaxIntake * (cropShareByGood.get(landTaxCropId ?? 0) ?? purchaseShare) : 0;
      // The lords store what they may sell later; the rest is the villages'.
      const storeCap = (annualPurchaseDemand * LAND_TAX_STORE_MONTHS) / 12;
      const toStore = Math.min(landTaxIntake - landTaxBought, Math.max(0, storeCap - (stored - storeSold)));
      const landTaxStored = stored - storeSold + toStore;
      if (landTaxStored > 0) ledger.landTaxStore = rn(landTaxStored, 2);
      else delete ledger.landTaxStore;
      const landTaxUnsoldShare = landTaxIntake > 0 ? 1 - (landTaxBought + toStore) / landTaxIntake : 0;
      let familiesUnsoldShare = 1 - purchaseShare;
      if (landTaxIntake > 0) {
        // The crops sell unevenly, and the lords offer one of them only: the families' unsold part is the rest.
        const offered = freshIntake - titheIntake - landTaxIntake;
        const bought = freshBought - titheFreshBought - landTaxBought;
        familiesUnsoldShare = offered > 0 ? minmax(1 - bought / offered, 0, 1) : 0;
      }
      if (purchaseShare < 1)
        for (const { cellId, wholesale, landTax, cap } of cellWholesale) {
          // The land tax the lords do not sell feeds their men, who live in the villages that paid it.
          const unsold = wholesale * familiesUnsoldShare + landTax * landTaxUnsoldShare;
          const kept = Math.min(unsold, Math.max(0, cap - ruralHouseholdFoodStock[cellId]));
          ruralHouseholdFoodStock[cellId] += kept;
          keptByHouseholds += kept;
        }
      // What the market did not buy of the parish's grain goes to its barn, up to a year of tithe;
      // the rest is given to the farm families whose larders are short, and only what no one lacks is lost.
      const parishUnsold = [...parishUnsoldByCrop.values()].reduce((sum, units) => sum + units, 0);
      let parishKept = 0;
      let alms = 0;
      if (parishUnsold > 0.001) {
        const barnCap = (ledger.parishTitheByMonth ?? []).reduce((sum, units) => sum + units, 0);
        const storeShare = Math.min(1, barnCap / parishUnsold);
        const store: Record<number, number> = {};
        for (const [goodId, units] of parishUnsoldByCrop) {
          const kept = units * storeShare;
          if (kept > 0.001) store[goodId] = rn(kept, 2);
          parishKept += kept;
        }
        if (parishKept > 0) ledger.parishGrainStore = store;
        let left = parishUnsold - parishKept;
        const shortfalls = cellLarders.map(({ cellId, target }) => ({
          cellId,
          short: Math.max(0, target - ruralHouseholdFoodStock[cellId])
        }));
        const totalShort = shortfalls.reduce((sum, cell) => sum + cell.short, 0);
        if (left > 0.001 && totalShort > 0) {
          const share = Math.min(1, left / totalShort);
          for (const { cellId, short } of shortfalls) {
            const given = short * share;
            ruralHouseholdFoodStock[cellId] += given;
            alms += given;
          }
          left -= alms;
        }
        parishGrainStats.stored = rn(parishGrainStats.stored + parishKept, 2);
        parishGrainStats.alms = rn(parishGrainStats.alms + alms, 2);
        parishGrainStats.lost = rn(parishGrainStats.lost + Math.max(0, left), 2);
      }
      ledger.unsoldHarvest = rn(
        annualMarketFoodIntake - foodProduced - keptByHouseholds - parishKept - alms - landTaxStored,
        2
      );
      recordAnnualGranaryFlow(
        market,
        stapleFoodGood?.i,
        "source",
        "ruralHarvest",
        larderIntake + keptByHouseholds + alms
      );
      recordAnnualGranaryFlow(market, stapleFoodGood?.i, "sink", "spoilage", larderLoss);
      this.recordAnnualHarvest(market, ledger, cropWholesale, offeredByCrop, foodProduced);

      const previousPrice = stapleFoodGood ? (market.goods[stapleFoodGood.i]?.price ?? stapleFoodGood.value) : 1;
      const farmgateUnitCost = rn(previousPrice * FARMGATE_PRICE_SHARE, 2);
      this.settleFarmgatePayment(
        market,
        months,
        foodProduced,
        farmgateUnitCost,
        annualPurchaseDemand,
        titheBought,
        landTaxBought + storeSold
      );
      // The tithe is a tenth of the whole grain harvest: the families' own store and what they offered.
      accrueHarvestTithe(market, rn((larderIntake + freshIntake) * farmgateUnitCost, 2));

      // A market with catalogued, cell-suitable crops ages and caps stock per named crop (Wheat,
      // Rye, Barley, ...) so each one's own bucket-and-overflow bookkeeping stays real — rather
      // than only the shared aggregate buckets, which used to leave every crop's own age1/age2/
      // overflow frozen at whatever the initial migration seeded (usually nothing), permanently
      // hiding real, unconsumed stock from the player-facing tradeable-stock view. Legacy maps/
      // tests with no crop catalogue keep the original aggregate-only path.
      const trackedCropGoodIds = new Set<number>([
        ...Object.keys(ledger.stapleCropInventories ?? {}).map(Number),
        ...cropWholesale.keys()
      ]);
      const storageLoss = advanceAgeBuckets ? this.getMarketStorageLoss(market) : undefined;
      // Overflow is already over the cap; buying back its spoilage would only heap up more overflow.
      const overflowBefore =
        trackedCropGoodIds.size > 0
          ? Object.values(ledger.stapleCropInventories ?? {}).reduce((sum, inv) => sum + Math.max(0, inv.overflow), 0)
          : Math.max(0, ledger.storageOverflow ?? 0);
      const overflowSpoiled = storageLoss ? overflowBefore * storageLoss.overflow : 0;
      let spoiled = 0;
      if (trackedCropGoodIds.size > 0) {
        for (const goodId of trackedCropGoodIds) {
          const inventory = getStapleCropInventory(ledger, goodId);
          const produced = cropWholesale.get(goodId) ?? 0;
          if (storageLoss) {
            const cropSpoiled = trackGranary(ledger, "granary.quarter", () =>
              advanceStapleCropInventoryQuarterly(inventory, produced, farmgateUnitCost, storageLoss)
            );
            recordAnnualGranaryFlow(market, goodId, "sink", "spoilage", cropSpoiled);
            spoiled += cropSpoiled;
          } else creditStapleCropHarvest(ledger, goodId, produced, farmgateUnitCost);
        }
        applyStapleCropStorageCap(ledger, storageCap);
        refreshLegacyFoodLedgerTotals(ledger);
      } else {
        if (storageLoss) {
          spoiled = this.advanceQuarterlyStock(ledger, foodProduced, farmgateUnitCost, storageLoss);
          recordAnnualGranaryFlow(market, stapleFoodGood?.i, "sink", "spoilage", spoiled);
        } else this.creditAggregateHarvest(ledger, foodProduced, farmgateUnitCost);
        this.applyStorageCap(ledger, storageCap);
      }
      if (storageLoss) ledger.storageSpoiled = rn(spoiled, 2);
      recordGranaryOutflow(
        ledger,
        months,
        (ledger.exportedSincePurchase ?? 0) + Math.max(0, spoiled - overflowSpoiled)
      );
      ledger.exportedSincePurchase = 0;

      const totalStock =
        ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0);
      const exportReserve = getHarvestBridgeReserve(
        annualDemand,
        ledger.offeredIntakeByMonth,
        months[months.length - 1],
        EXPORT_RESERVE_MONTHS
      );
      ledger.exportReserve = rn(exportReserve, 2);
      const eaten = ledger.monthlyConsumption;
      const importTarget = getImportTarget(
        annualDemand,
        ledger.offeredIntakeByMonth,
        months[months.length - 1],
        eaten ? eaten.urbanNeed + eaten.ruralFromMarket : 0
      );

      ledger.foodProduced = foodProduced;
      ledger.ruralNeed = ruralNeed;
      ledger.urbanNeed = urbanNeed;
      ledger.exportable = rn(Math.max(0, totalStock - exportReserve), 2);
      // The brewers draw their grain from the exportable surplus over the same months; that share
      // feeds no one. Counting it as the eaters' stock kept a market short of bread from importing
      // whenever its malt was in (urban-craft-staffing.md §10.9).
      const brewingClaim = Math.min(ledger.exportable, annualBrewingGrain * (IMPORT_TARGET_MONTHS / 12));
      ledger.brewingReserve = rn(brewingClaim, 2);
      ledger.importNeed = rn(Math.max(0, importTarget - (totalStock - brewingClaim)), 2);
      ledger.targetStock = rn(importTarget, 2);
      // satisfiedImport/importCapacityBonus are reset and recomputed by resolveFoodImportNetwork() below.

      if (stapleFoodGood) {
        const marketGood = market.goods[stapleFoodGood.i] ?? {
          stock: 0,
          price: previousPrice
        };
        // Overflow heaped outside the granary is not offered to the towns (grain-storage-life.md §3.4).
        setStock(marketGood, stapleFoodGood.i, rn(ledger.exportable, 2), "food.granarySync");
        market.goods[stapleFoodGood.i] = marketGood;
        // The named crops' rows show their lots' tradeable part, not the harvest added a second time.
        syncStapleCropMarketRows(market, marketGood.price, stapleFoodGood.value);
        markRetailInventoryDirty(market.i);
      }
    }

    resolveFoodImportNetwork(this.worldContext);
  }

  /** Storage losses at the market's central burg climate (docs/plan/grain-storage-life.md §3.2). */
  private getMarketStorageLoss(market: Market): QuarterlyStorageLoss {
    const { pack, grid } = this.worldContext;
    const cellId = pack.burgs[market.centerBurgId]?.cell ?? -1;
    const gridCell = cellId >= 0 ? (pack.cells.g?.[cellId] ?? cellId) : -1;
    const multiplier = getStorageClimateLossMultiplier(
      gridCell >= 0 ? (grid?.cells?.temp?.[gridCell] ?? Number.NaN) : Number.NaN,
      gridCell >= 0 ? (grid?.cells?.prec?.[gridCell] ?? Number.NaN) : Number.NaN
    );
    return {
      ...getQuarterlyStorageLoss(multiplier),
      overflow: OVERFLOW_QUARTERLY_LOSS
    };
  }

  /**
   * The goods annual balance's staple harvest: what the market bought into its granary by crop, and
   * what it left unsold (goods-annual-balance.md §6.4). Grain the farm families kept stays out of the
   * market, like their home wool.
   */
  private recordAnnualHarvest(
    market: Market,
    ledger: FoodLedger,
    boughtByCrop: Map<number, number>,
    offeredByCrop: Map<number, number>,
    bought: number
  ): void {
    const staple = getStapleFoodGood()?.i;
    const unsold = Math.max(0, ledger.unsoldHarvest ?? 0);
    const offered = [...offeredByCrop].filter(([, units]) => units > 0);
    const offeredTotal = offered.reduce((sum, [, units]) => sum + units, 0);
    if (!(offeredTotal > 0)) {
      recordAnnualGranaryFlow(market, staple, "source", "ruralHarvest", bought);
      if (staple !== undefined) recordAnnualUnsold(market, staple, unsold);
      return;
    }
    // The unsold part is split by what each crop offered, so a market that bought nothing still
    // books its unsold harvest under the crops.
    for (const [goodId, units] of offered) {
      recordAnnualGranaryFlow(market, goodId, "source", "ruralHarvest", boughtByCrop.get(goodId) ?? 0);
      recordAnnualUnsold(market, goodId, (unsold * units) / offeredTotal);
    }
  }

  private creditAggregateHarvest(ledger: FoodLedger, units: number, unitCost: number): void {
    trackGranary(ledger, "granary.harvest", () => this.creditAggregateHarvestNow(ledger, units, unitCost));
  }

  private creditAggregateHarvestNow(ledger: FoodLedger, units: number, unitCost: number): void {
    if (!(units > 0)) return;
    const previous = Math.max(0, ledger.foodStockAge0);
    const next = previous + units;
    ledger.foodStockAge0 = rn(next, 2);
    ledger.foodStockAge0UnitCost = rn((previous * ledger.foodStockAge0UnitCost + units * unitCost) / next, 2);
  }
}

export const FoodProduction = new FoodProductionModule();
