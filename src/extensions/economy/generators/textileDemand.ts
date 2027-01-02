import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { laborPeople } from "./craftScale";
import { isGoodEnabled } from "./goods-generator";
import { recordAnnualHomeDemand } from "./goodsAnnualBalance";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { getHeldTextileWant, type HeldTextileKind, settleHeldTextiles } from "./heldTextiles";
import { dyeLinenGarments } from "./linenDyeing";
import type { Market, TextileLedger } from "./marketTypes";
import { setRuntimeOnly } from "./runtimeOnly";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import {
  estimateRuralTextileProduction,
  type RuralTextileProduction,
  settleRuralTextileProduction
} from "./ruralTextileProduction";
import { setStock } from "./stockMoves";
import { estimateTextileCommissions, settleTextileCommissions } from "./textileCommissions";
import {
  BEDDING_HOUSEHOLD_SIZE,
  BLANKETS_PER_LOT,
  getBeddingCashBudget,
  getBlanketReplacementYears,
  getBlanketsPerHousehold,
  getClothingClimateMultiplier,
  getLinenWardrobeShare,
  getUndyedWoolWardrobeShare,
  MONTHLY_HOUSEHOLD_TEXTILE_CASH_SHARE
} from "./textileHouseholdPolicy";
import {
  CLOTH_LOTS_PER_GARMENT,
  COTTON_LOTS_PER_CLOTH,
  HEMP_LOTS_PER_CLOTH,
  HOUSEHOLD_GARMENT_NAMES,
  LINEN_BALES_PER_GARMENT,
  UNDYED_WOOL_GARMENTS,
  WOOL_LOTS_PER_CLOTH
} from "./textileRecipeContracts";
import { getTownFoodAndFuelKept } from "./townEssentials";
import { getWardrobesPerPersonYear, PEOPLE_PER_TEXTILE_MARKET_LOT } from "./wardrobeNeeds";

export {
  BEDDING_HOUSEHOLD_SIZE,
  BLANKETS_PER_LOT,
  getBlanketReplacementYears,
  getClothingClimateMultiplier,
  MONTHLY_HOUSEHOLD_TEXTILE_CASH_SHARE
} from "./textileHouseholdPolicy";
export { getWardrobesPerPersonYear, PEOPLE_PER_TEXTILE_MARKET_LOT } from "./wardrobeNeeds";

import { postMarketCash } from "./accounts";
import { observeMarketGoodMoney } from "./marketGoodMoney";

export const INITIAL_TEXTILE_WORK_MONTHS = 3;
export const MIN_TEXTILE_MONTHLY_MARGIN_PER_WORKER = 1.05;

/**
 * Three constants split out of the former single MIN_TEXTILE_WORKERS = 2
 * (docs/plan/craft-demand-calibration.md §2.0, PR 3): a real-people burg-size floor, a lot-count
 * floor, and a margin floor. Under applyCalibration, the burg-size check compares real labor
 * people instead of raw population points — at the default populationRate 1000 this is numerically
 * identical to the legacy `burg.population >= 2` check.
 */
export const MIN_TEXTILE_BURG_PEOPLE = 2000;
export const MIN_TEXTILE_ORDER_LOTS = 2;
export const MIN_TEXTILE_MARGIN_FLOOR = MIN_TEXTILE_ORDER_LOTS * MIN_TEXTILE_MONTHLY_MARGIN_PER_WORKER;
/** Legacy points-scale burg-size floor, restored when applyCalibration is off. */
const MIN_TEXTILE_WORKERS = 2;
const linenGarmentsName = () => goodInRole("Linen Garments");

/** The linen part of a wardrobe, or none where the catalogue has no linen garments to buy. */
function marketLinenShare(): number {
  return getGoods().some(good => good.name === linenGarmentsName() && isGoodEnabled(good))
    ? getLinenWardrobeShare()
    : 0;
}

function commissionLinen(jobs: readonly { productGoodId: number; productUnits: number }[]): number {
  return commissionOf(jobs, linenGarmentsName());
}

function commissionOf(jobs: readonly { productGoodId: number; productUnits: number }[], name: string): number {
  const good = getGoods().find(entry => entry.name === name);
  return good ? jobs.reduce((sum, job) => sum + (job.productGoodId === good.i ? job.productUnits : 0), 0) : 0;
}

/** The undyed part of the wool wardrobes, or none where the catalogue cannot make both kinds. */
function marketUndyedShare(): number {
  const enabled = (name: string) => getGoods().some(good => good.name === name && isGoodEnabled(good));
  return enabled(UNDYED_WOOL_GARMENTS) && enabled("Wool Garments") ? getUndyedWoolWardrobeShare() : 0;
}

export type TextileDemandProfile = {
  populationLots: number;
  climateMultiplier: number;
  annualDemand: number;
  monthlyDemand: number;
};

export type TextileGuildWorkPlan = TextileDemandProfile & {
  expectedOrders: number;
  availableInputOrders: number;
  projectedMonthlyMargin: number;
  viable: boolean;
};

function actualUrbanPopulation(burg: Burg): number {
  const world = getWorldContext();
  return (
    Math.max(0, burg.population ?? 0) * Math.max(1, world.populationRate ?? 1) * Math.max(0, world.urbanization ?? 1)
  );
}

type MarketCellAggregates = {
  ruralPopulation: Map<number, number>;
  temperature: Map<number, { weighted: number; weight: number }>;
};

// Every market's countryside in one pass over the cells, held for one production cycle. The
// per-market scans ran several times per burg decision and were a sixth of the settlement.
let cycleCacheDepth = 0;
let cycleAggregates: MarketCellAggregates | null = null;

/** Runs `fn` with market cell aggregates cached; cells, territories and pop must not change inside. */
export function withTextileDemandCycleCache<T>(fn: () => T): T {
  cycleCacheDepth++;
  try {
    return fn();
  } finally {
    if (--cycleCacheDepth === 0) cycleAggregates = null;
  }
}

/** Drops the cycle's aggregates after a territory change. */
export function invalidateTextileDemandCache(): void {
  cycleAggregates = null;
}

function collectMarketCellAggregates(): MarketCellAggregates {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const marketCells = getMarketCellColumn();
  const temperatures = world.grid?.cells?.temp;
  const populationRate = Math.max(1, world.populationRate ?? 1);
  const ruralPopulation = new Map<number, number>();
  const temperature = new Map<number, { weighted: number; weight: number }>();
  for (const cellId of cells.i) {
    if (cells.h[cellId] < 20) continue;
    const marketId = marketCells[cellId];
    const pop = cells.pop?.[cellId] ?? 0;
    ruralPopulation.set(marketId, (ruralPopulation.get(marketId) ?? 0) + Math.max(0, pop) * populationRate);
    if (!temperatures) continue;
    const cellTemperature = temperatures[cells.g[cellId]];
    if (!Number.isFinite(cellTemperature)) continue;
    const populationWeight = Math.max(1, pop);
    const entry = temperature.get(marketId);
    if (entry) {
      entry.weighted += cellTemperature * populationWeight;
      entry.weight += populationWeight;
    } else temperature.set(marketId, { weighted: cellTemperature * populationWeight, weight: populationWeight });
  }
  return { ruralPopulation, temperature };
}

function marketCellAggregates(): MarketCellAggregates {
  if (!cycleCacheDepth) return collectMarketCellAggregates();
  cycleAggregates ??= collectMarketCellAggregates();
  return cycleAggregates;
}

function actualRuralPopulation(marketId: number): number {
  // Market-only tests and legacy transitional maps can have markets before the packed-cell columns
  // are present. They have no attributable countryside, so retain the urban-only fallback.
  if (!getWorldContext().pack.cells?.i?.length) return 0;
  return marketCellAggregates().ruralPopulation.get(marketId) ?? 0;
}

function getMarketTemperature(marketId: number): number {
  const world = getWorldContext();
  if (!world.pack.cells?.i?.length || !world.grid?.cells?.temp) return 10;
  const entry = marketCellAggregates().temperature.get(marketId);
  return entry && entry.weight > 0 ? entry.weighted / entry.weight : 10;
}

export function getMarketTextileDemandProfile(marketId: number): TextileDemandProfile {
  const world = getWorldContext();
  const urbanPopulation = world.pack.burgs
    .filter((burg): burg is Burg => Boolean(burg?.i && !burg.removed && burg.market === marketId))
    .reduce((total, burg) => total + actualUrbanPopulation(burg), 0);
  const populationLots = (urbanPopulation + actualRuralPopulation(marketId)) / PEOPLE_PER_TEXTILE_MARKET_LOT;
  const climateMultiplier = getClothingClimateMultiplier(getMarketTemperature(marketId));
  const annualDemand = populationLots * getWardrobesPerPersonYear().total * climateMultiplier;
  return { populationLots, climateMultiplier, annualDemand, monthlyDemand: annualDemand / 12 };
}

function emptyLedger(profile: TextileDemandProfile): TextileLedger {
  return {
    ...profile,
    householdConsumption: 0,
    unmetDemand: 0,
    cumulativeHouseholdConsumption: 0,
    cumulativeUnmetDemand: 0
  };
}

/** Two blankets per household, plus one below 5 C and another below freezing. */
export function getMarketBlanketDemandProfile(marketId: number): TextileDemandProfile {
  const { populationLots } = getMarketTextileDemandProfile(marketId);
  const temperature = getMarketTemperature(marketId);
  const blanketsPerHousehold = getBlanketsPerHousehold(temperature);
  const annualDemand =
    (((populationLots * PEOPLE_PER_TEXTILE_MARKET_LOT) / BEDDING_HOUSEHOLD_SIZE) * blanketsPerHousehold) /
    getBlanketReplacementYears() /
    BLANKETS_PER_LOT;
  return {
    populationLots,
    climateMultiplier: blanketsPerHousehold / 2,
    annualDemand,
    monthlyDemand: annualDemand / 12
  };
}

/** Read-only observation copy that keeps the runtime-only settlement diagnostics a plain clone drops. */
export function cloneTextileLedgerObservation(ledger: TextileLedger | undefined): TextileLedger | null {
  if (!ledger) return null;
  return { ...structuredClone(ledger), settlementDiagnostics: structuredClone(ledger.settlementDiagnostics) };
}

type TextileBuyer = {
  burgId: number | null;
  priorityAllocatedBudget?: number;
  populationLots: number;
  budget: number;
  rural: boolean;
  /** What the buyer wants this month over the steady need; above 1 for a town buying back a thin set. */
  wants: Record<HeldTextileKind, number>;
  debit: (amount: number) => number;
};

/**
 * What a town's households may spend on cloth this month: all but the coming food and fuel. Once a twentieth of the
 * purse, clothes first, which left the thinner purses without a blanket in ten years
 * (docs/plan/living-shortfall-penalties.md §5, §7.6).
 */
function getTownClothBudget(burg: Burg, market: Market): number {
  return Math.max(0, getHouseholdWealth(burg.i) - getTownFoodAndFuelKept(burg, market));
}

/**
 * The part of a town's cloth money kept for blankets, by what the clothes and blankets it wants cost, so that a purse
 * short of both buys some of each; null for the farm families, whose clothes come first and blankets have the rest.
 */
function getTownBlanketMoney(buyer: TextileBuyer, clothesCost: number, blanketCost: number): number | null {
  if (buyer.rural) return null;
  if (!(blanketCost > 0) || !Number.isFinite(blanketCost)) return 0;
  if (!Number.isFinite(clothesCost)) return Math.min(buyer.budget, blanketCost);
  return Math.min(blanketCost, (buyer.budget * blanketCost) / (clothesCost + blanketCost));
}

/** What the clothes and blankets a town wants this month cost, from the last settled need a head. */
function getTownClothCost(burg: Burg, market: Market): number {
  const lots = actualUrbanPopulation(burg) / PEOPLE_PER_TEXTILE_MARKET_LOT;
  const cost = (ledger: TextileLedger | undefined, names: ReadonlySet<string>, kind: HeldTextileKind) => {
    const price = textilePrice(market, names);
    if (!ledger || !(ledger.populationLots > 0) || !Number.isFinite(price)) return 0;
    return (ledger.monthlyDemand / ledger.populationLots) * lots * getHeldTextileWant(burg, kind) * price;
  };
  return (
    cost(market.textileLedger, HOUSEHOLD_GARMENT_NAMES, "clothes") +
    cost(market.blanketLedger, BLANKET_NAMES, "blankets")
  );
}

/**
 * What a town's households keep back for the coming food, fuel and cloth: building and meat may not touch it
 * (docs/plan/living-shortfall-penalties.md §5, case E).
 */
export function getTownNeedsKept(burg: Burg, market: Market): number {
  return getTownFoodAndFuelKept(burg, market) + getTownClothCost(burg, market);
}

function getTextileBuyers(market: Market): TextileBuyer[] {
  const buyers: TextileBuyer[] = getWorldContext()
    .pack.burgs.filter((burg): burg is Burg => Boolean(burg?.i && !burg.removed && burg.market === market.i))
    .map(burg => ({
      burgId: burg.i ?? null,
      populationLots: actualUrbanPopulation(burg) / PEOPLE_PER_TEXTILE_MARKET_LOT,
      budget: Math.floor(getTownClothBudget(burg, market) * 100) / 100,
      rural: false,
      wants: { blankets: getHeldTextileWant(burg, "blankets"), clothes: getHeldTextileWant(burg, "clothes") },
      debit: amount => debitHouseholdWealth(burg.i, amount, "textile.householdBuy")
    }));
  buyers.push({
    burgId: null,
    populationLots: actualRuralPopulation(market.i) / PEOPLE_PER_TEXTILE_MARKET_LOT,
    budget: Math.floor(getRuralHouseholdWealth(market) * MONTHLY_HOUSEHOLD_TEXTILE_CASH_SHARE * 100) / 100,
    rural: true,
    wants: { blankets: 1, clothes: 1 },
    debit: amount => debitRuralHouseholdWealth(market, amount, "textile.householdBuy")
  });
  return buyers.filter(buyer => buyer.populationLots > 0);
}

function textilePrice(market: Market, names: ReadonlySet<string>): number {
  const prices = getGoods()
    .filter(good => names.has(good.name) && isGoodEnabled(good))
    .map(good => market.goods[good.i]?.price ?? good.value)
    .filter(price => Number.isFinite(price) && price > 0);
  return prices.length ? Math.min(...prices) : Infinity;
}

const BLANKET_NAMES: ReadonlySet<string> = new Set(["Wool Blankets"]);

/** Read-only order quantities, bounded by each buyer's own monthly purse allocation.
 * Wardrobes have first call on the same cash allocation; bedding never reuses that money.
 */
function affordableFinishedDemand(market: Market, blankets: boolean, home?: RuralTextileProduction): number {
  const wardrobe = getMarketTextileDemandProfile(market.i);
  if (!(wardrobe.populationLots > 0)) return 0;
  const bedding = blankets ? getMarketBlanketDemandProfile(market.i) : undefined;
  const garmentPrice = textilePrice(market, HOUSEHOLD_GARMENT_NAMES);
  const blanketPrice = textilePrice(market, BLANKET_NAMES);
  return getTextileBuyers(market).reduce((sum, buyer) => {
    const share = buyer.populationLots / wardrobe.populationLots;
    const wardrobeNeed = Math.max(
      0,
      wardrobe.monthlyDemand * share * buyer.wants.clothes - (buyer.rural ? (home?.garments ?? 0) : 0)
    );
    const budget = Math.max(
      0,
      buyer.budget - (buyer.rural ? (home?.garmentSpending ?? 0) + (home?.blanketSpending ?? 0) : 0)
    );
    const forBlankets = getTownBlanketMoney(
      buyer,
      wardrobeNeed * garmentPrice,
      (blankets ? bedding! : getMarketBlanketDemandProfile(market.i)).monthlyDemand *
        share *
        buyer.wants.blankets *
        blanketPrice
    );
    if (!blankets) return sum + Math.min(wardrobeNeed, (budget - (forBlankets ?? 0)) / garmentPrice);
    const wardrobeReserve = Number.isFinite(garmentPrice) ? Math.min(budget, wardrobeNeed * garmentPrice) : 0;
    const beddingNeed = Math.max(
      0,
      bedding!.monthlyDemand * share * buyer.wants.blankets - (buyer.rural ? (home?.blankets ?? 0) : 0)
    );
    return sum + Math.min(beddingNeed, (forBlankets ?? Math.max(0, budget - wardrobeReserve)) / blanketPrice);
  }, 0);
}

function settleHouseholdTextiles(
  market: Market,
  buyers: TextileBuyer[],
  names: ReadonlySet<string>,
  profile: TextileDemandProfile,
  previous: TextileLedger | undefined,
  homeProduction = 0,
  homeSpending = 0,
  commissionProduction = 0,
  commissionSpending = 0,
  /** Wardrobes only: the linen part, and the linen wardrobes among the home and commission ones. */
  fibre?: { linenShare: number; madeLinen: number; undyedShare?: number; madeUndyed?: number }
): TextileLedger {
  const consumptionByBuyer = new Map<TextileBuyer, number>();
  const paidByBuyer = new Map<TextileBuyer, number>();
  const marketUnitsByBuyer = new Map<TextileBuyer, number>();
  const pricedGoods = getGoods().filter(
    good =>
      names.has(good.name) &&
      isGoodEnabled(good) &&
      Number.isFinite(market.goods[good.i]?.price) &&
      market.goods[good.i].price > 0
  );
  const referencePrice = pricedGoods.length ? Math.min(...pricedGoods.map(good => market.goods[good.i].price)) : null;
  const rural = buyers.find(buyer => buyer.rural);
  if (rural) consumptionByBuyer.set(rural, homeProduction + commissionProduction);
  let consumed = homeProduction + commissionProduction;
  let spending = homeSpending + commissionSpending;
  let ruralConsumption = homeProduction + commissionProduction;
  const available = getGoods()
    .filter(
      good =>
        names.has(good.name) &&
        isGoodEnabled(good) &&
        (market.goods[good.i]?.stock ?? 0) > 0 &&
        Number.isFinite(market.goods[good.i].price) &&
        market.goods[good.i].price > 0
    )
    .sort((a, b) => market.goods[a.i].price - market.goods[b.i].price || a.i - b.i);
  const kind: HeldTextileKind = names === BLANKET_NAMES ? "blankets" : "clothes";
  const steadyNeedOf = (buyer: TextileBuyer) =>
    profile.populationLots > 0 ? (profile.monthlyDemand * buyer.populationLots) / profile.populationLots : 0;
  const needOf = (buyer: TextileBuyer) => steadyNeedOf(buyer) * buyer.wants[kind];
  // Linen wardrobes bought or made, by buyer; the rest of each buyer's wardrobes are the wool part.
  const linenByBuyer = new Map<TextileBuyer, number>();
  if (rural && fibre) linenByBuyer.set(rural, fibre.madeLinen);
  // All the linen wardrobes of each buyer, those standing in for wool too: what may go to the dyer.
  const linenToDye = new Map(linenByBuyer);
  // Undyed wool wardrobes bought or made, by buyer: they count to the poorer households' undyed part
  // of the wool wardrobes (docs/plan/dyes-lead-pewter-1300.md §2.3).
  const undyedByBuyer = new Map<TextileBuyer, number>();
  if (rural && fibre?.madeUndyed) undyedByBuyer.set(rural, fibre.madeUndyed);
  const partLeft = (buyer: TextileBuyer, part: "linen" | "wool" | "undyed" | "dyed") => {
    const consumed = consumptionByBuyer.get(buyer) ?? 0;
    const linenPart = needOf(buyer) * fibre!.linenShare;
    // Linen beyond its own part stands in for wool.
    const linenCounted = Math.min(consumed, linenByBuyer.get(buyer) ?? 0, linenPart);
    if (part === "linen") return Math.max(0, linenPart - linenCounted);
    const woolPart = needOf(buyer) - linenPart;
    const woolConsumed = consumed - linenCounted;
    if (part === "wool") return Math.max(0, woolPart - woolConsumed);
    const undyedPart = woolPart * (fibre!.undyedShare ?? 0);
    const undyedCounted = Math.min(woolConsumed, undyedByBuyer.get(buyer) ?? 0, undyedPart);
    return part === "undyed"
      ? Math.max(0, undyedPart - undyedCounted)
      : Math.max(0, woolPart - undyedPart - (woolConsumed - undyedCounted));
  };
  const toBuy = (buyer: TextileBuyer, good: { name: string }, substitute: boolean) => {
    if (!fibre) return Math.max(0, needOf(buyer) - (consumptionByBuyer.get(buyer) ?? 0));
    // Each part from its own fibre first; then linen may stand in for the wool part (§12), and dyed and
    // undyed wool for each other.
    if (substitute) return partLeft(buyer, "wool");
    if (good.name === linenGarmentsName()) return partLeft(buyer, "linen");
    if (!(fibre.undyedShare ?? 0)) return partLeft(buyer, "wool");
    return partLeft(buyer, good.name === UNDYED_WOOL_GARMENTS ? "undyed" : "dyed");
  };
  const passes: { good: (typeof available)[number]; substitute: boolean }[] = available.map(good => ({
    good,
    substitute: false
  }));
  if (fibre) {
    for (const good of available.filter(good => good.name === linenGarmentsName()))
      passes.push({ good, substitute: true });
    if (fibre.undyedShare)
      for (const good of available.filter(good => good.name !== linenGarmentsName()))
        passes.push({ good, substitute: true });
  }
  // Divide each available lot by outstanding paid orders so the first town cannot take all stock.
  for (const { good, substitute } of passes) {
    const row = market.goods[good.i];
    if (!(row.stock > 0)) continue;
    const orders = buyers.map(buyer => Math.min(toBuy(buyer, good, substitute), buyer.budget / row.price));
    const totalOrders = orders.reduce((sum, units) => sum + units, 0);
    const stockShare = totalOrders > 0 ? Math.min(1, Math.max(0, row.stock) / totalOrders) : 0;
    for (const [index, buyer] of buyers.entries()) {
      // Whole cents cap the purchase before either goods or money move. No free fractional goods.
      const cost = Math.floor(Math.min(buyer.budget, orders[index] * stockShare * row.price) * 100 + 1e-9) / 100;
      if (!(cost > 0)) continue;
      const paid = buyer.debit(cost);
      const units = paid / row.price;
      if (!(units > 0)) continue;
      paidByBuyer.set(buyer, (paidByBuyer.get(buyer) ?? 0) + paid);
      marketUnitsByBuyer.set(buyer, (marketUnitsByBuyer.get(buyer) ?? 0) + units);
      buyer.budget = Math.max(0, buyer.budget - paid);
      consumptionByBuyer.set(buyer, (consumptionByBuyer.get(buyer) ?? 0) + units);
      if (fibre && !substitute && good.name === linenGarmentsName())
        linenByBuyer.set(buyer, (linenByBuyer.get(buyer) ?? 0) + units);
      if (fibre && !substitute && good.name === UNDYED_WOOL_GARMENTS)
        undyedByBuyer.set(buyer, (undyedByBuyer.get(buyer) ?? 0) + units);
      if (fibre && good.name === linenGarmentsName()) linenToDye.set(buyer, (linenToDye.get(buyer) ?? 0) + units);
      setStock(row, good.i, Math.max(0, row.stock - units), "textile.householdPurchase");
      market.marketTreasury ??= { balance: 0 };
      const treasury = market.marketTreasury;
      postMarketCash(treasury, paid, "household.textiles");
      observeMarketGoodMoney({
        marketId: market.i,
        goodId: good.i,
        channel: "household.textiles",
        amount: paid,
        units
      });
      consumed += units;
      spending += paid;
      if (buyer.rural) ruralConsumption += units;
      recordGoodFlow({ direction: "sink", category: "householdTextiles", goodId: good.i, units, marketId: market.i });
    }
  }
  dyeLinenGarments(
    market,
    [...linenToDye].map(([buyer, garments]) => ({ buyer, garments }))
  );
  // The steady need left unmet: what one town bought back beyond its own does not cover another's want.
  const boughtBack = buyers.reduce(
    (sum, buyer) =>
      buyer.wants[kind] > 1 ? sum + Math.max(0, (consumptionByBuyer.get(buyer) ?? 0) - steadyNeedOf(buyer)) : sum,
    0
  );
  const unmetDemand = Math.max(0, profile.monthlyDemand - (consumed - boughtBack));
  const settlementDiagnostics: NonNullable<TextileLedger["settlementDiagnostics"]> = {
    buyers: buyers.map(buyer => {
      const need = steadyNeedOf(buyer);
      const wanted = needOf(buyer);
      const supplied = consumptionByBuyer.get(buyer) ?? 0;
      const unmet = Math.max(0, wanted - supplied);
      const held = buyer.priorityAllocatedBudget ?? 0;
      const priorityGap = referencePrice ? Math.min(unmet, held / referencePrice) : 0;
      const budgetGap = referencePrice
        ? Math.min(unmet - priorityGap, Math.max(0, unmet - (Math.max(0, buyer.budget) + held) / referencePrice))
        : 0;
      const remaining = Math.max(0, unmet - priorityGap - budgetGap);
      const remainingStock = pricedGoods.reduce((sum, good) => sum + Math.max(0, market.goods[good.i].stock), 0);
      const stockGap = referencePrice ? Math.max(0, remaining - remainingStock) : 0;
      const constraints: NonNullable<TextileLedger["settlementDiagnostics"]>["buyers"][number]["constraints"] = [];
      if (unmet > 1e-12) {
        if (!referencePrice) constraints.push("noPricedRoute");
        else {
          if (held > 0) constraints.push("priority");
          if (buyer.budget < unmet * referencePrice) constraints.push("budget");
          if (remainingStock < unmet) constraints.push("stock");
          if (remaining - stockGap > 1e-12) constraints.push("allocationOrRounding");
        }
      }
      return {
        burgId: buyer.burgId,
        rural: buyer.rural,
        need,
        wanted,
        supplied,
        marketSupplied: marketUnitsByBuyer.get(buyer) ?? 0,
        marketPaid: paidByBuyer.get(buyer) ?? 0,
        remainingBudget: buyer.budget,
        priorityAllocatedBudget: held,
        unmet,
        priorityGap,
        budgetGap,
        stockGap,
        allocationOrRoundingGap: referencePrice ? remaining - stockGap : 0,
        constraints,
        noPricedRouteGap: referencePrice ? 0 : unmet
      };
    })
  };
  const ledger: TextileLedger = {
    ...(previous ?? emptyLedger(profile)),
    ...profile,
    householdConsumption: rn(consumed, 2),
    unmetDemand: rn(unmetDemand, 2),
    householdSpending: rn(spending, 2),
    ruralHomeProduction: homeProduction,
    commissionDeliveries: commissionProduction,
    cumulativeCommissionDeliveries: (previous?.cumulativeCommissionDeliveries ?? 0) + commissionProduction,
    cumulativeRuralHomeProduction: (previous?.cumulativeRuralHomeProduction ?? 0) + homeProduction,
    urbanConsumption: rn(consumed - ruralConsumption, 2),
    ruralConsumption: rn(ruralConsumption, 2),
    cumulativeHouseholdConsumption: rn((previous?.cumulativeHouseholdConsumption ?? 0) + consumed, 2),
    cumulativeUnmetDemand: rn((previous?.cumulativeUnmetDemand ?? 0) + unmetDemand, 2),
    cumulativeHouseholdSpending: rn((previous?.cumulativeHouseholdSpending ?? 0) + spending, 2)
  };
  setRuntimeOnly(ledger, "settlementDiagnostics", settlementDiagnostics);
  return ledger;
}

function textileSettlementRequest(market: Market) {
  const buyers = getTextileBuyers(market);
  const wardrobe = getMarketTextileDemandProfile(market.i);
  const garmentPrice = textilePrice(market, HOUSEHOLD_GARMENT_NAMES);
  const bedding = getMarketBlanketDemandProfile(market.i);
  const blanketPrice = textilePrice(market, BLANKET_NAMES);
  const costOf = (buyer: TextileBuyer, profile: TextileDemandProfile, kind: HeldTextileKind, price: number) =>
    wardrobe.populationLots > 0
      ? ((profile.monthlyDemand * buyer.populationLots) / wardrobe.populationLots) * buyer.wants[kind] * price
      : 0;
  /** The money each town keeps for blankets while it buys clothes; null where clothes come first. */
  const blanketMoney = buyers.map(buyer =>
    getTownBlanketMoney(
      buyer,
      costOf(buyer, wardrobe, "clothes", garmentPrice),
      costOf(buyer, bedding, "blankets", blanketPrice)
    )
  );
  const beddingBudgets = buyers.map((buyer, index) => {
    const wardrobeNeed =
      wardrobe.populationLots > 0
        ? ((wardrobe.monthlyDemand * buyer.populationLots) / wardrobe.populationLots) * buyer.wants.clothes
        : 0;
    return blanketMoney[index] ?? getBeddingCashBudget(buyer.budget, wardrobeNeed, garmentPrice);
  });
  const rural = buyers.find(buyer => buyer.rural);
  const ruralIndex = buyers.findIndex(buyer => buyer.rural);
  const ruralShare = wardrobe.populationLots > 0 ? (rural?.populationLots ?? 0) / wardrobe.populationLots : 0;
  const wardrobeStock = getGoods()
    .filter(good => HOUSEHOLD_GARMENT_NAMES.has(good.name) && isGoodEnabled(good))
    .reduce((sum, good) => sum + Math.max(0, market.goods[good.i]?.stock ?? 0), 0);
  const blanket = getGoods().find(good => good.name === "Wool Blankets" && isGoodEnabled(good));
  const blanketStock = blanket ? Math.max(0, market.goods[blanket.i]?.stock ?? 0) : 0;
  // The farm families leave to the shelf only what the towns do not buy of it. Counting on their share by heads, nine
  // tenths, they made that much less at home and then found the towns had bought it
  // (docs/analytics/wool-cloth-stock-20261229.md, docs/analytics/town-blankets-20261229.md).
  const wardrobePerLot = wardrobe.populationLots > 0 ? wardrobe.monthlyDemand / wardrobe.populationLots : 0;
  const beddingPerLot = wardrobe.populationLots > 0 ? bedding.monthlyDemand / wardrobe.populationLots : 0;
  const wardrobeOrders = buyers.map((buyer, index) =>
    Math.min(
      wardrobePerLot * buyer.populationLots * buyer.wants.clothes,
      (buyer.budget - (blanketMoney[index] ?? 0)) / garmentPrice
    )
  );
  const blanketOrders = buyers.map((buyer, index) =>
    Math.min(beddingPerLot * buyer.populationLots * buyer.wants.blankets, beddingBudgets[index] / blanketPrice)
  );
  const leftByTowns = (stock: number, orders: readonly number[]) =>
    Math.max(0, stock - orders.reduce((sum, units, index) => sum + (index === ruralIndex ? 0 : units), 0));
  const wardrobesLeft = leftByTowns(wardrobeStock, wardrobeOrders);
  const blanketsLeft = leftByTowns(blanketStock, blanketOrders);
  const request: Parameters<typeof settleRuralTextileProduction> = [
    market,
    Math.max(0, wardrobe.monthlyDemand * ruralShare - Math.min(wardrobesLeft, wardrobeOrders[ruralIndex] ?? 0)),
    Math.max(0, bedding.monthlyDemand * ruralShare - Math.min(blanketsLeft, blanketOrders[ruralIndex] ?? 0)),
    Math.max(0, (rural?.budget ?? 0) - (beddingBudgets[ruralIndex] ?? 0)),
    beddingBudgets[ruralIndex] ?? 0,
    {
      wardrobeNeed: wardrobe.monthlyDemand * ruralShare,
      wardrobePrice: garmentPrice,
      blanketNeed: bedding.monthlyDemand * ruralShare,
      // What the families' savings buy of it is reckoned with their work (runRuralTextileProduction()).
      blanketStock: blanketsLeft,
      blanketPrice
    }
  ];
  return { buyers, rural, ruralIndex, beddingBudgets, blanketMoney, request };
}

export interface TextileMarketOrders {
  wardrobes: number;
  blankets: number;
  inputs: Readonly<Record<number, number>>;
}

// Orders by market while the scope is open. The burg loop holds one scope for the whole loop, so each market's
// orders are planned once, at the first burg that asks, and the later burgs' output does not re-plan them; a
// scope per production decision re-planned them for every decision and was most of the loop
// (normal-weather-20261128.md §10, advance-time-speed-20261212.md §3.1).
let ordersScopeDepth = 0;
let scopedOrders: Map<Market, TextileMarketOrders> | null = null;

/** Runs `fn` with each market's textile orders computed once, at the first request inside the scope. */
export function withTextileOrdersCache<T>(fn: () => T): T {
  if (ordersScopeDepth++ === 0) scopedOrders = new Map();
  try {
    return fn();
  } finally {
    if (--ordersScopeDepth === 0) scopedOrders = null;
  }
}

/** Same as withTextileOrdersCache(), held across the awaits of an incremental loop. */
export async function withTextileOrdersCacheAsync<T>(fn: () => Promise<T>): Promise<T> {
  if (ordersScopeDepth++ === 0) scopedOrders = new Map();
  try {
    return await fn();
  } finally {
    if (--ordersScopeDepth === 0) scopedOrders = null;
  }
}

/** One cash/labor-constrained rural plan, shared by finished and intermediate demand. No settlement. */
export function getTextileMarketOrders(market: Market): TextileMarketOrders {
  if (!scopedOrders) return computeTextileMarketOrders(market);
  let orders = scopedOrders.get(market);
  if (!orders) {
    orders = computeTextileMarketOrders(market);
    scopedOrders.set(market, orders);
  }
  return orders;
}

function computeTextileMarketOrders(market: Market): TextileMarketOrders {
  const { request, rural } = textileSettlementRequest(market);
  const home = estimateRuralTextileProduction(...request);
  const commission = estimateTextileCommissions(market, home, {
    ...request[5]!,
    budget: rural?.budget ?? 0,
    garmentNeed: request[1]
  });
  const delivered = {
    ...home,
    garments: home.garments + commission.garments,
    blankets: home.blankets + commission.blankets,
    garmentSpending: home.garmentSpending + commission.garmentSpending,
    blanketSpending: home.blanketSpending + commission.blanketSpending
  };
  const inputs = { ...home.inputOrders };
  for (const job of commission.jobs) {
    inputs[job.inputGoodId] = (inputs[job.inputGoodId] ?? 0) + job.inputUnits;
    if (job.dyeGoodId !== undefined && job.dyeUnits)
      inputs[job.dyeGoodId] = (inputs[job.dyeGoodId] ?? 0) + job.dyeUnits;
  }
  return {
    wardrobes: affordableFinishedDemand(market, false, delivered),
    blankets: affordableFinishedDemand(market, true, delivered),
    inputs
  };
}

/**
 * The raw wool lots a month of the farm families' wool clothes and bedding needs, made or not, from this month's
 * plan (`woolNeedLots`); for a world not yet run, before the first settled plan.
 */
export function estimateHomeWoolNeedLots(market: Market): number {
  const { request } = textileSettlementRequest(market);
  return Math.max(0, estimateRuralTextileProduction(...request).woolNeedLots ?? 0);
}

export function getAffordableTextileDemand(market: Market, blankets: boolean): number {
  const orders = getTextileMarketOrders(market);
  return blankets ? orders.blankets : orders.wardrobes;
}

/** Settles paid wardrobes first and independent bedding second after manufacturing and trade. */
export function settleTextileHouseholdDemand(onCommissionLabor?: (burgId: number, points: number) => void): void {
  // The wool the families spun from their own keep, set beside the market's priced demand in the goods balance
  // (labor-per-good.md §10.16).
  const woolGood = getGoods().find(good => good.name === "Wool");
  for (const market of getMarkets()) {
    const { buyers, rural, ruralIndex, beddingBudgets, blanketMoney, request } = textileSettlementRequest(market);
    const openingBudgets = buyers.map(buyer => buyer.budget);
    buyers.forEach((buyer, index) => {
      buyer.budget -= blanketMoney[index] ?? 0;
    });
    const keptBefore = Math.max(0, market.homeWoolStock ?? 0);
    const home = settleRuralTextileProduction(...request);
    market.ruralTextileProduction = home;
    if (woolGood) recordAnnualHomeDemand(market, woolGood.i, keptBefore - Math.max(0, market.homeWoolStock ?? 0));
    const reservation = request[5]!;
    const commission = settleTextileCommissions(
      market,
      home,
      {
        ...reservation,
        budget: rural?.budget ?? 0,
        garmentNeed: request[1]
      },
      onCommissionLabor
    );
    if (rural) {
      beddingBudgets[ruralIndex] = Math.max(
        0,
        getBeddingCashBudget(
          rural.budget,
          reservation.wardrobeNeed,
          reservation.wardrobePrice,
          home.garments + commission.garments,
          home.garmentSpending + commission.garmentSpending
        ) -
          home.blanketSpending -
          commission.blanketSpending
      );
      rural.budget = Math.max(
        0,
        rural.budget -
          home.garmentSpending -
          home.blanketSpending -
          commission.garmentSpending -
          commission.blanketSpending
      );
    }
    market.textileLedger = settleHouseholdTextiles(
      market,
      buyers,
      HOUSEHOLD_GARMENT_NAMES,
      getMarketTextileDemandProfile(market.i),
      market.textileLedger,
      home.garments,
      home.garmentSpending,
      commission.garments,
      commission.garmentSpending,
      {
        linenShare: marketLinenShare(),
        madeLinen: (home.linenGarments ?? 0) + commissionLinen(commission.jobs),
        undyedShare: marketUndyedShare(),
        madeUndyed: (home.undyedGarments ?? 0) + commissionOf(commission.jobs, UNDYED_WOOL_GARMENTS)
      }
    );
    // Hold money back only for wardrobes the market still has on its shelf this month: cash held for
    // wardrobes that cannot be bought would never reach bedding (docs/plan/textile-basket-scale.md §3.4).
    const buyableReserve = getMarketSettings().beddingCashReserve === "buyableWardrobes";
    const wardrobeStockLeft = buyableReserve
      ? getGoods()
          .filter(good => HOUSEHOLD_GARMENT_NAMES.has(good.name) && isGoodEnabled(good))
          .reduce((sum, good) => sum + Math.max(0, market.goods[good.i]?.stock ?? 0), 0)
      : 0;
    const wardrobeUnmet = market.textileLedger.settlementDiagnostics?.buyers ?? [];
    const totalWardrobeUnmet = wardrobeUnmet.reduce((sum, row) => sum + row.unmet, 0);
    const garmentPrice = textilePrice(market, HOUSEHOLD_GARMENT_NAMES);
    for (const [index, buyer] of buyers.entries()) {
      const unmet = wardrobeUnmet[index]?.unmet ?? 0;
      const buyable = totalWardrobeUnmet > 0 ? Math.min(unmet, (wardrobeStockLeft * unmet) / totalWardrobeUnmet) : 0;
      const kept = blanketMoney[index];
      const allowed =
        buyableReserve || kept !== null
          ? (kept ?? 0) + Math.max(0, buyer.budget - (Number.isFinite(garmentPrice) ? buyable * garmentPrice : 0))
          : Math.min(buyer.budget, beddingBudgets[index]);
      buyer.priorityAllocatedBudget = Math.max(
        0,
        openingBudgets[index] - allowed - (buyer.rural ? home.blanketSpending + commission.blanketSpending : 0)
      );
      buyer.budget = allowed;
    }
    market.blanketLedger = settleHouseholdTextiles(
      market,
      buyers,
      BLANKET_NAMES,
      getMarketBlanketDemandProfile(market.i),
      market.blanketLedger,
      home.blankets,
      home.blanketSpending,
      commission.blankets,
      commission.blanketSpending
    );
    settleTownHeldTextiles(market);
  }
}

/** Wears and refills what each town holds by the month just settled; a kind the catalogue lacks is left alone. */
function settleTownHeldTextiles(market: Market): void {
  const { burgs } = getWorldContext().pack;
  const sold = (names: ReadonlySet<string>) => getGoods().some(good => names.has(good.name) && isGoodEnabled(good));
  const rowsOf = (ledger: TextileLedger | undefined, names: ReadonlySet<string>) =>
    new Map((sold(names) ? (ledger?.settlementDiagnostics?.buyers ?? []) : []).map(row => [row.burgId, row]));
  const clothes = rowsOf(market.textileLedger, HOUSEHOLD_GARMENT_NAMES);
  const blankets = rowsOf(market.blanketLedger, BLANKET_NAMES);
  const month = (row: { need: number; supplied: number } | undefined) =>
    row ? { need: row.need, bought: row.supplied } : undefined;
  for (const burgId of new Set([...clothes.keys(), ...blankets.keys()])) {
    const burg = burgId === null ? undefined : burgs[burgId];
    if (burg) settleHeldTextiles(burg, { clothes: month(clothes.get(burgId)), blankets: month(blankets.get(burgId)) });
  }
}

export function getBlanketProductionHeadroom(market: Market, localInventory: number): number {
  const blanket = getGoods().find(good => good.name === "Wool Blankets");
  if (!blanket) return 0;
  return Math.max(
    0,
    getAffordableTextileDemand(market, true) -
      Math.max(0, market.goods[blanket.i]?.stock ?? 0) -
      Math.max(0, localInventory)
  );
}

/**
 * Caps a burg's output of an ordinary wardrobe to the market's next month of household orders. The households buy the
 * wool and the linen part each from its own fibre, linen alone standing in for the other (settleHouseholdTextiles()):
 * the wool side is made up to its part, and what lies unsold of it beyond that part does not stop the linen. Counted as
 * one shelf, Japan's unsold cotton clothes kept the towns' tailors from the ramie ones
 * (docs/analytics/wool-cloth-stock-20261229.md).
 */
export function getGarmentProductionHeadroom(
  market: Market,
  inventory: readonly number[],
  good: { name: string }
): number {
  const garments = getGoods().filter(entry => HOUSEHOLD_GARMENT_NAMES.has(entry.name));
  if (!garments.length) return 0;
  const orders = getAffordableTextileDemand(market, false);
  const linenName = linenGarmentsName();
  const woolPart = orders * (1 - marketLinenShare());
  let linen = 0;
  let wool = 0;
  for (const garment of garments) {
    const held = Math.max(0, market.goods[garment.i]?.stock ?? 0) + Math.max(0, inventory[garment.i] ?? 0);
    if (garment.name === linenName) linen += held;
    else wool += held;
  }
  const room = orders - Math.min(wool, woolPart) - linen;
  return Math.max(0, good.name === linenName ? room : Math.min(room, woolPart - wool));
}

/**
 * Formal textile chapters require real short-horizon orders, material and margin. No stock or
 * working capital is created here; this is a read-only eligibility calculation for guild placement.
 */
export function getTextileGuildWorkPlan(burg: Burg): TextileGuildWorkPlan {
  const market = getMarkets().find(candidate => candidate.i === burg.market);
  const fallback: TextileDemandProfile = { populationLots: 0, climateMultiplier: 1, annualDemand: 0, monthlyDemand: 0 };
  if (!market)
    return { ...fallback, expectedOrders: 0, availableInputOrders: 0, projectedMonthlyMargin: 0, viable: false };

  const profile = getMarketTextileDemandProfile(market.i);
  const wool = getGoods().find(good => good.name === "Wool");
  const hemp = getGoods().find(good => good.name === "Hemp");
  const cotton = getGoods().find(good => good.name === "Cotton");
  const cloth = getGoods().find(good => good.name === "Cloth");
  const linen = getGoods().find(good => good.name === goodInRole("Linen"));
  const garments = getGoods().find(good => good.name === "Garments");
  if (!wool || !hemp || !cotton || !cloth || !linen || !garments) {
    return { ...profile, expectedOrders: 0, availableInputOrders: 0, projectedMonthlyMargin: 0, viable: false };
  }

  const woolOrders = Math.max(0, market.goods[wool.i]?.stock ?? 0) / (WOOL_LOTS_PER_CLOTH * CLOTH_LOTS_PER_GARMENT);
  const hempOrders = Math.max(0, market.goods[hemp.i]?.stock ?? 0) / (HEMP_LOTS_PER_CLOTH * CLOTH_LOTS_PER_GARMENT);
  const cottonOrders =
    Math.max(0, market.goods[cotton.i]?.stock ?? 0) / (COTTON_LOTS_PER_CLOTH * CLOTH_LOTS_PER_GARMENT);
  const clothOrders = Math.max(0, market.goods[cloth.i]?.stock ?? 0) / CLOTH_LOTS_PER_GARMENT;
  const linenOrders = Math.max(0, market.goods[linen.i]?.stock ?? 0) / LINEN_BALES_PER_GARMENT;
  const woolCloth = getGoods().find(good => good.name === "Wool Cloth");
  const woolGarments = getGoods().find(good => good.name === "Wool Garments");
  const undyedCloth = getGoods().find(good => good.name === "Undyed Wool Cloth");
  const woolClothOrders =
    (woolCloth && woolGarments ? Math.max(0, market.goods[woolCloth.i]?.stock ?? 0) / CLOTH_LOTS_PER_GARMENT : 0) +
    (undyedCloth ? Math.max(0, market.goods[undyedCloth.i]?.stock ?? 0) / CLOTH_LOTS_PER_GARMENT : 0);
  // Raw wool is already included once above; alternative recipes must not duplicate that stock.
  const availableInputOrders = woolOrders + hempOrders + cottonOrders + clothOrders + linenOrders + woolClothOrders;
  const expectedOrders = Math.min(
    getAffordableTextileDemand(market, false) * INITIAL_TEXTILE_WORK_MONTHS,
    availableInputOrders
  );
  const garmentPrice = market.goods[garments.i]?.price ?? garments.value;
  const clothPrice = market.goods[cloth.i]?.price ?? cloth.value;
  const linenGarments = getGoods().find(good => good.name === linenGarmentsName());
  const linenGarmentPrice = linenGarments
    ? (market.goods[linenGarments.i]?.price ?? linenGarments.value)
    : garmentPrice;
  const linenPrice = market.goods[linen.i]?.price ?? linen.value;
  const ordinaryOrders = woolOrders + hempOrders + cottonOrders + clothOrders;
  const availableMargin =
    ordinaryOrders * Math.max(0, garmentPrice - clothPrice * CLOTH_LOTS_PER_GARMENT) +
    linenOrders * Math.max(0, linenGarmentPrice - linenPrice * LINEN_BALES_PER_GARMENT) +
    woolClothOrders *
      Math.max(
        0,
        (woolGarments ? (market.goods[woolGarments.i]?.price ?? woolGarments.value) : garmentPrice) -
          (woolCloth ? (market.goods[woolCloth.i]?.price ?? woolCloth.value) : clothPrice) * CLOTH_LOTS_PER_GARMENT
      );
  const projectedMonthlyMargin =
    availableInputOrders > 0
      ? (availableMargin * (expectedOrders / availableInputOrders)) / INITIAL_TEXTILE_WORK_MONTHS
      : 0;
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const burgMeetsSizeFloor = applyCalibration
    ? laborPeople(burg.population ?? 0, Math.max(0, getWorldContext().populationRate ?? 0) || 1) >=
      MIN_TEXTILE_BURG_PEOPLE
    : (burg.population ?? 0) >= MIN_TEXTILE_WORKERS;
  const viable =
    burgMeetsSizeFloor &&
    expectedOrders >= MIN_TEXTILE_ORDER_LOTS &&
    projectedMonthlyMargin >= MIN_TEXTILE_MARGIN_FLOOR;

  return { ...profile, expectedOrders, availableInputOrders, projectedMonthlyMargin, viable };
}

export function isTextileGuildWorkViable(burgId: number): boolean {
  const burg = getWorldContext().pack.burgs[burgId] as Burg | undefined;
  return Boolean(burg?.i && !burg.removed && getTextileGuildWorkPlan(burg).viable);
}
