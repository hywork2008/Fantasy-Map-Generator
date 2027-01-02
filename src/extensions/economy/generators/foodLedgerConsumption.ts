import {
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getRuralFoodCapacity,
  getRuralHouseholdFoodStock,
  getSimulationMonth,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { minmax, rn } from "@/extensions/hostUtils";
import { getGrainRation } from "@/generators/grainRation";
import { pow } from "@/simulation/deterministicMath";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postBurgCash, postMarketCash } from "./accounts";
import { recordCountrysideFlow } from "./approachLedger";
import { isDearth, settleBodyReserve } from "./bodyReserve";
import { DAYS_PER_YEAR, dailyNeedPerPerson, getBurgDailyNeed } from "./burgFoodNeed";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getMarketPriceLevel } from "./currencySufficiency";
import { openFamineRefugees } from "./famineRefugees";
import { syncStapleCropMarketRows } from "./foodCoLoad";
import { getRuralNeedLots, getTownNeedLots } from "./foodConstants";
import { BURG_TARGET_RESERVE_DAYS } from "./foodProduction";
import { type Good, isGoodEnabled } from "./goods-generator";
import { granaryStock, recordAnnualGranaryDraw, recordAnnualGranaryFlow } from "./goodsAnnualBalance";
import { recordGoodFlow } from "./goodsBalanceLedger";
import {
  buildDietFormsRecord,
  type DietFormsRecord,
  getCropBreadShare,
  openQuernRule,
  ruralDietForms,
  type TownDietForms,
  townDietForms
} from "./grainDietForms";
import { getHarvestBridgeReserve } from "./grainStorage";
import { trackGranary } from "./granaryMoves";
import { getGranaryReserveMultiplier } from "./granaryReserve";
import { getTemporaryLodgerPopulationPointsByBurg } from "./innStays";
import { getParishAlms, rollParishAlms, spendParishAlms } from "./lordsDues";
import { isMarketGoodMoneyObserved, observeMarketGoodMoney } from "./marketGoodMoney";
import type { FoodLedger, Market } from "./marketTypes";
import { millersForSacks } from "./millCapacity";
import { settlePayables } from "./payables";
import { getPoorUnbought } from "./poorMeals";
import { roundMarketPrice } from "./priceElasticity";
import { homeQuernShare } from "./quernRules";
import { getTownRightOwner } from "./rightsOwnership";
import { getRuralGrainDietShare } from "./ruralDiet";
import { ruralFoodObserver } from "./ruralFoodObserver";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { openRuralReserves, type RuralReserveSettler } from "./ruralHunger";
import { drawStapleCropFood } from "./stapleCropInventory";
import { emptyFoodLedger, getStapleFoodGood } from "./stapleFood";
import { setStock } from "./stockMoves";
import { grainPerFlourBatch } from "./townMills";
import { getVillageMillStock, villageMillsAtWork } from "./villageMills";

const STRESS_THRESHOLD = 0.05;
const SEVERE_DEFICIT_THRESHOLD = 0.1;
/**
 * Consecutive severe-deficit quarters before foodSecurity drops into the famine-death
 * band. One bad quarter only cuts births; two in a row can start killing.
 */
const SEVERE_DEFICIT_QUARTERS_BEFORE_DEATH = 2;
/**
 * Food security of a town at the edge of famine. Births and discontent read it; the deaths of hunger follow
 * `Burg.bodyReserve` (hungerDeaths.ts, docs/plan/great-famine-mortality.md §4.4).
 */
export const URBAN_FOOD_FAMINE_DEATH_BAND = 0.85;
/** Months of demand kept back before the first full year of farmers' offers is known. */
const BRIDGE_FLOOR_MONTHS = 3;
const STOCK_GUARD_FLOOR_MONTHS = 1;

/**
 * The market's field harvest over the months recorded so far (up to a year), plus the grain traders
 * and players brought in less what they took out since that harvest (`tradedGrainNet`), against the
 * same fields at normal weather: the supply King's law weighs against a normal harvest. `extraNet`
 * adds a shipment not yet made, for a forecast. Undefined before any harvest is recorded
 * (docs/plan/staple-price-harvest-coverage.md §10, docs/plan/grain-price-integration.md §9).
 */
export function getHarvestCoverage(
  ledger: Pick<FoodLedger, "harvestByMonth" | "normalHarvestByMonth" | "tradedGrainNet">,
  extraNet = 0
): number | undefined {
  const harvest = ledger.harvestByMonth;
  const normal = ledger.normalHarvestByMonth;
  if (harvest?.length !== 12 || normal?.length !== 12) return undefined;
  let actual = 0;
  let expected = 0;
  for (let month = 0; month < 12; month++) {
    if (!(harvest[month] >= 0) || !(normal[month] >= 0)) continue;
    actual += harvest[month];
    expected += normal[month];
  }
  return expected > 0 ? Math.max(0, actual + (ledger.tradedGrainNet ?? 0) + extraNet) / expected : undefined;
}

/**
 * The month's staple price with `netDelta` more grain brought in (negative: sent out) and the
 * granary `stockDelta` fuller, from the terms the month's price was set on: what a trader expects
 * the price to become after a shipment (docs/plan/grain-price-integration.md §9.2). The current
 * price without terms.
 */
export function forecastStaplePrice(ledger: FoodLedger, netDelta: number, stockDelta = netDelta): number | undefined {
  const terms = ledger.staplePriceTerms;
  if (!terms) return undefined;
  const harvest = getHarvestCoverage(ledger, netDelta);
  const stock =
    terms.yearSupplyNeed > 0 ? terms.stockCoverage + stockDelta / terms.yearSupplyNeed : terms.stockCoverage;
  const coverage = Math.max(0, Math.min(harvest ?? terms.harvestDefault ?? stock, stock)) / (terms.paidDemand ?? 1);
  return terms.base * getStaplePriceMultiplier(coverage, terms.seasonal);
}
/** The most of the need left unpaid that the price weighs: some buyers always pay. */
const MAX_UNPAID_GRAIN_SHARE = 0.9;

/**
 * Share of the need the market's buyers pay for, that the staple price weighs the supply against
 * (`grainPriceDemand` "purse", docs/plan/grain-price-integration.md §10.12). Grain the towns cannot
 * pay for stays unsold, and sellers lower the price to sell it, as if the harvest were larger by
 * that much against the demand. King's law alone ("need") weighs the whole need.
 */
function getPaidDemandShare(ledger: FoodLedger): number {
  if (getMarketSettings().grainPriceDemand !== "purse") return 1;
  return 1 - minmax(ledger.unpaidGrainShare ?? 0, 0, MAX_UNPAID_GRAIN_SHARE);
}

/**
 * Averages the month's unpaid share of the priced grain need into `unpaidGrainShare` (§10.12): the
 * town grain left unbought for want of money, against all the market's buyers' need. The same gap
 * against the towns' own need goes to `urbanUnpaidGrainShare`, which grain merchants heed.
 */
function updateUnpaidGrainShare(ledger: FoodLedger, observation: NonNullable<FoodLedger["monthlyConsumption"]>): void {
  const demand =
    observation.urbanNeed +
    observation.lodgerNeed +
    observation.ruralFromMarket +
    Math.max(0, ledger.brewingGrainDemand ?? 0) / 12;
  const month = demand > 0 ? minmax(observation.urbanBudgetGap / demand, 0, 1) : 0;
  const months = Math.max(1, getMarketSettings().grainUnpaidDemandMonths);
  const town = observation.urbanNeed > 0 ? minmax(observation.urbanBudgetGap / observation.urbanNeed, 0, 1) : 0;
  setAveragedShare(ledger, "unpaidGrainShare", month, months);
  setAveragedShare(ledger, "urbanUnpaidGrainShare", town, months);
}

function setAveragedShare(
  ledger: FoodLedger,
  key: "unpaidGrainShare" | "urbanUnpaidGrainShare",
  month: number,
  months: number
): void {
  const share = (ledger[key] ?? 0) + (month - (ledger[key] ?? 0)) / months;
  if (share > 0.0001) ledger[key] = rn(share, 4);
  else delete ledger[key];
}

/**
 * King's law (Davenant 1699, 1690s England): harvest shortfall -> price relative to a normal year
 * (docs/plan/staple-price-harvest-coverage.md §3.2).
 */
const KING_LAW: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.1, 1.3],
  [0.2, 1.8],
  [0.3, 2.6],
  [0.4, 3.8],
  [0.5, 5.5]
];

function kingLawMultiplier(shortfall: number): number {
  for (let i = 1; i < KING_LAW.length; i++) {
    const [s1, p1] = KING_LAW[i];
    if (shortfall <= s1) {
      const [s0, p0] = KING_LAW[i - 1];
      return p0 + ((p1 - p0) * (shortfall - s0)) / (s1 - s0);
    }
  }
  const [sa, pa] = KING_LAW[KING_LAW.length - 2];
  const [sb, pb] = KING_LAW[KING_LAW.length - 1];
  return pb + ((pb - pa) * (shortfall - sb)) / (sb - sa);
}

/**
 * Staple price multiple for the harvest against a normal one (or stock against need), times
 * the seasonal storage rise, within the floor and ceiling.
 */
export function getStaplePriceMultiplier(coverage: number, seasonal = 1): number {
  const { staplePriceCeiling, staplePriceFloor, stapleSurplusElasticity } = getMarketSettings();
  if (!(coverage > 0)) return staplePriceCeiling;
  const multiplier =
    coverage < 1 ? kingLawMultiplier(1 - coverage) : pow(coverage, -1 / Math.abs(stapleSurplusElasticity));
  return minmax(multiplier * seasonal, staplePriceFloor, staplePriceCeiling);
}

/** Draws up to `amount` from the ledger's stock, oldest bucket first. Returns the amount actually drawn. */
function drawFromLedgerFifo(ledger: FoodLedger, amount: number): number {
  return trackGranary(ledger, "granary.eaten", () => drawFromLedgerFifoNow(ledger, amount));
}

function drawFromLedgerFifoNow(ledger: FoodLedger, amount: number): number {
  if (amount <= 0) return 0;
  if (ledger.stapleCropInventories && Object.keys(ledger.stapleCropInventories).length) {
    return drawStapleCropFood(ledger, amount);
  }
  let remaining = amount;

  const fromAge3 = Math.min(ledger.foodStockAge3 ?? 0, remaining);
  ledger.foodStockAge3 = rn((ledger.foodStockAge3 ?? 0) - fromAge3, 2);
  remaining -= fromAge3;

  const fromAge2 = remaining > 0 ? Math.min(ledger.foodStockAge2, remaining) : 0;
  ledger.foodStockAge2 = rn(ledger.foodStockAge2 - fromAge2, 2);
  remaining -= fromAge2;

  const fromAge1 = remaining > 0 ? Math.min(ledger.foodStockAge1, remaining) : 0;
  ledger.foodStockAge1 = rn(ledger.foodStockAge1 - fromAge1, 2);
  remaining -= fromAge1;

  const fromAge0 = remaining > 0 ? Math.min(ledger.foodStockAge0, remaining) : 0;
  ledger.foodStockAge0 = rn(ledger.foodStockAge0 - fromAge0, 2);
  remaining -= fromAge0;

  return rn(amount - remaining, 2);
}

function getTemporaryLodgerDailyNeed(populationPoints: number, populationRate: number, urbanization: number): number {
  return Math.max(0, populationPoints) * populationRate * urbanization * dailyNeedPerPerson();
}

/** Tops up a burg's small local reserve from the market pool, capped by what the market can spare. */
function topUpBurgFoodReserve(burg: Burg, ledger: FoodLedger, populationRate: number, urbanization: number): void {
  // A state-funded public granary deepens the buffer this burg tries to hold, which is what makes
  // the Public Works budget matter to the L3 famine loop (economy-coupling-audit.md L8 stage 2).
  const target =
    getBurgDailyNeed(burg, populationRate, urbanization) * BURG_TARGET_RESERVE_DAYS * getGranaryReserveMultiplier(burg);
  const shortfall = Math.max(0, target - (burg.foodReserve ?? 0));
  if (shortfall <= 0) return;
  const drawn = drawFromLedgerFifo(ledger, shortfall);
  burg.foodReserve = rn((burg.foodReserve ?? 0) + drawn, 2);
}

/**
 * Draws a burg's monthly urban need from its own reserve first, then the market pool for any
 * shortfall — capped by `maxAffordableUnits` (docs/plan/economy-coupling-audit.md L2 Phase 2/3):
 * a population whose household wallet cannot cover this month's retail bill simply does not eat
 * the rest, physical stock notwithstanding. That shortfall then reads exactly like any other
 * unmet urban need to `updateStressCounters`/`computeUrbanFoodSecurity` below — no separate L3
 * wiring needed, an empty purse already becomes a food-stress quarter.
 */
/** The market's Flour its towns eat this month in place of grain (docs/plan/town-flour-share.md §3). */
type TownFlourSale = {
  flour: Good;
  row: { stock: number; price: number };
  /** Staple wains one sack stands for: the grain its recipe grinds. */
  grainPerSack: number;
  /** Share of each town's flour want the market's stock covers, the same for every town. */
  fill: number;
  revenue: number;
  sacks: number;
};

/**
 * Prices the market's Flour at its grain's retail price, at the catalog's ratio of a sack to its grain
 * (value 0.16 against 0.134 wain at 1: 1.19 times the grain), as the assize tied bread to grain
 * (docs/plan/town-flour-share.md §6). Flour is not priced from its own stock (marketPricing.ts hasSettledPrice).
 */
function settleFlourPrice(market: Market, grainRetailPrice: number): void {
  const flour = getGoods().find(good => good.name === "Flour");
  const grain = getStapleFoodGood();
  if (!flour || !grain || !(grain.value > 0) || !(grainRetailPrice > 0)) return;
  const price = Math.max(0.0001, roundMarketPrice((grainRetailPrice * flour.value) / grain.value));
  const row = market.goods[flour.i];
  if (row) row.price = price;
  else market.goods[flour.i] = { stock: 0, price };
}

/**
 * The countryside's bread from its village mills and querns, and the record of both town and country
 * (grain-milling-methods.md §12.3). Moves nothing: the households eat the grain they drew either way.
 */
function settleCountrysideDiet(
  market: Market,
  observation: { ruralNeed: number; ruralSupplied: number },
  cropBreadShare: number,
  towns: readonly TownDietForms[],
  month: number
): DietFormsRecord {
  const village = getVillageMillStock(market.i);
  const flour = getGoods().find(good => good.name === "Flour");
  const grain = getStapleFoodGood();
  const grainPerSack = flour && grain ? grainPerFlourBatch(flour, grain) : 0;
  const sacksPerMill = Math.max(1, getMarketSettings().millSacksPerMonth);
  const millWains = village && grainPerSack > 0 ? villageMillsAtWork(village, month) * sacksPerMill * grainPerSack : 0;
  const mode = getMarketSettings().handQuernSuppression;
  const lordsMills =
    Boolean(village && village.water + village.wind > 0) &&
    getTownRightOwner("mill", market.centerBurgId)?.kind !== "burg";
  const rural = ruralDietForms({
    ruralNeed: observation.ruralNeed,
    ruralSupplied: observation.ruralSupplied,
    breadShare: village?.breadShare ?? cropBreadShare,
    millWains,
    quernsForbidden: mode === "all" || (mode === "lordMills" && lordsMills)
  });
  const sacks = grainPerSack > 0 ? rural.millBread / grainPerSack : 0;
  return buildDietFormsRecord({ towns, rural, villageMillSacks: sacks, villageMillers: millersForSacks(sacks) });
}

/** Opens the month's flour sale for towns wanting `townWant` staple wains as flour, or null when there is none. */
function openTownFlourSale(market: Market, townWant: number): TownFlourSale | null {
  if (!(townWant > 0)) return null;
  const flour = getGoods().find(good => good.name === "Flour");
  const grain = getStapleFoodGood();
  if (!flour || !grain || !isGoodEnabled(flour)) return null;
  const grainPerSack = grainPerFlourBatch(flour, grain);
  const row = market.goods[flour.i];
  const stock = Math.max(0, row?.stock ?? 0);
  if (!row || !(grainPerSack > 0) || !(stock > 0) || !(row.price > 0)) return null;
  const fill = Math.min(1, (stock * grainPerSack) / townWant);
  return { flour, row, grainPerSack, fill, revenue: 0, sacks: 0 };
}

/**
 * A town's households buy the bread share of the month's staple as Flour, as far as the market's stock
 * and their purse go. Returns the staple wains it stands for; the rest they buy as grain.
 */
function buyTownFlour(sale: TownFlourSale, market: Market, burgId: number, flourWant: number): number {
  const wanted = (flourWant * sale.fill) / sale.grainPerSack;
  const stock = Math.max(0, sale.row.stock);
  const affordable = getHouseholdWealth(burgId) / sale.row.price;
  const sacks = Math.floor(Math.min(wanted, stock, affordable) * 100) / 100;
  if (!(sacks > 0)) return 0;
  const paid = debitHouseholdWealth(burgId, rn(sacks * sale.row.price, 2), "food.urbanFlour");
  const bought = Math.min(sacks, Math.floor((paid / sale.row.price) * 100) / 100);
  if (!(bought > 0)) return 0;
  setStock(sale.row, sale.flour.i, rn(Math.max(0, stock - bought), 2), "food.townFlour");
  recordGoodFlow({
    direction: "sink",
    category: "householdFood",
    goodId: sale.flour.i,
    units: bought,
    marketId: market.i,
    burgId
  });
  sale.revenue += paid;
  sale.sacks += bought;
  return rn(bought * sale.grainPerSack, 2);
}

function drawBurgMonthlyNeed(
  burg: Burg,
  ledger: FoodLedger,
  monthlyNeed: number,
  maxAffordableUnits: number
): { satisfied: number; needed: number } {
  const affordableNeed = Math.max(0, Math.min(monthlyNeed, maxAffordableUnits));
  const fromReserve = Math.min(burg.foodReserve ?? 0, affordableNeed);
  burg.foodReserve = rn((burg.foodReserve ?? 0) - fromReserve, 2);
  const stillNeeded = affordableNeed - fromReserve;
  const fromMarket = stillNeeded > 0 ? drawFromLedgerFifo(ledger, stillNeeded) : 0;
  return {
    satisfied: rn(fromReserve + fromMarket, 2),
    needed: rn(monthlyNeed, 2)
  };
}

/** Temporary inn guests buy from the market directly; they do not draw a burg household reserve. */
function drawTemporaryLodgerMonthlyNeed(
  ledger: FoodLedger,
  monthlyNeed: number
): { satisfied: number; needed: number } {
  return {
    satisfied: drawFromLedgerFifo(ledger, monthlyNeed),
    needed: rn(monthlyNeed, 2)
  };
}

/**
 * Country families eat from their cell's larder first, the land-poor among them only as far as their wage buys it from
 * their neighbours (ruralHunger.ts). What the larder lacks they buy from the market's granary at last month's price, as
 * far as the granary and their purse go, shared alike by the cells that want it; the parish's `almsBudget` then buys for
 * those still short. What nobody pays for is not eaten: it used to be supplied all the same, which hid the hunger of the
 * poor (docs/plan/great-famine-mortality.md §4.2).
 */
function drawRuralMonthlyNeed(
  market: Market,
  ledger: FoodLedger,
  populationRate: number,
  reserves: RuralReserveSettler,
  almsBudget: number
): { satisfied: number; needed: number; fromMarket: number; paid: number; alms: number; budgetGap: number } {
  const { cells } = getWorldContext().pack;
  const householdStock = getRuralHouseholdFoodStock();
  const marketCellColumn = getMarketCellColumn();
  const hasHouseholdStock = householdStock.length === cells.i.length;
  const ruralFoodCapacity = getRuralFoodCapacity();
  const ruralNeedLots = getRuralNeedLots(getGrainRation());
  const staple = getStapleFoodGood();
  const price = staple ? (market.goods[staple.i]?.price ?? 0) : 0;
  const usual = ledger.staplePriceTerms?.base ?? staple?.value ?? 0;
  const dearth = isDearth(price, usual);
  const { landPoorFamilyShare, landPoorBoughtShare } = getMarketSettings();
  const unbought =
    landPoorFamilyShare * (price > 0 && usual > 0 ? getPoorUnbought(price / usual, landPoorBoughtShare) : 0);

  const meals: { cellId: number; need: number; fromHousehold: number; wanted: number }[] = [];
  let needed = 0;
  let wantedFromMarket = 0;
  let fromHouseholds = 0;
  for (const cellId of cells.i) {
    if (marketCellColumn[cellId] !== market.i || cells.h[cellId] < 20) continue;
    // Grain only: fishing and herding households eat part of their own produce
    // (docs/plan/rural-food-labor-audit.md, problem A).
    const need =
      (Math.max(0, cells.pop[cellId] ?? 0) *
        populationRate *
        ruralNeedLots *
        getRuralGrainDietShare(cells, cellId, ruralFoodCapacity)) /
      12;
    const affordable = need * (1 - unbought);
    const fromHousehold = hasHouseholdStock ? Math.min(Math.max(0, householdStock[cellId] ?? 0), affordable) : 0;
    if (hasHouseholdStock) householdStock[cellId] = rn(Math.max(0, householdStock[cellId] - fromHousehold), 2);
    const wanted = affordable - fromHousehold;
    meals.push({ cellId, need, fromHousehold, wanted });
    needed += need;
    wantedFromMarket += wanted;
    fromHouseholds += fromHousehold;
  }

  const purse = getRuralHouseholdWealth(market);
  const payable = price > 0 ? purse / price : wantedFromMarket;
  const bought = drawFromLedgerFifo(ledger, Math.min(wantedFromMarket, payable));
  const paid = debitRuralHouseholdWealth(market, rn(bought * price, 2), "food.ruralRetail");
  const stillShort = Math.max(0, needed - fromHouseholds - bought);
  const almsUnits = price > 0 ? drawFromLedgerFifo(ledger, Math.min(stillShort, almsBudget / price)) : 0;
  const alms = spendParishAlms(market, rn(almsUnits * price, 2));

  const boughtShare = wantedFromMarket > 0 ? bought / wantedFromMarket : 0;
  const almsShare = stillShort > 0 ? almsUnits / stillShort : 0;
  for (const { cellId, need, fromHousehold, wanted } of meals) {
    const eaten = fromHousehold + wanted * boughtShare;
    const given = (need - eaten) * almsShare;
    reserves(cellId, need, eaten, given, dearth);
    ruralFoodObserver?.({
      cellId,
      marketId: market.i,
      needed: need,
      fromHousehold,
      fromMarket: eaten - fromHousehold + given,
      alms: given
    });
  }
  return {
    satisfied: rn(Math.min(needed, fromHouseholds + bought + almsUnits), 2),
    needed: rn(needed, 2),
    fromMarket: rn(bought + almsUnits, 2),
    paid,
    alms,
    // Short for want of money: the bread the land-poor could not earn, and what the purse did not reach.
    budgetGap: rn(
      Math.max(0, needed * unbought + wantedFromMarket - Math.min(wantedFromMarket, payable) - almsUnits),
      2
    )
  };
}

function updateStressCounters(ledger: FoodLedger, ruralShortfallRate: number, urbanShortfallRate: number): void {
  ledger.ruralFoodStressQuarters = ruralShortfallRate >= STRESS_THRESHOLD ? ledger.ruralFoodStressQuarters + 1 : 0;
  ledger.urbanFoodStressQuarters = urbanShortfallRate >= STRESS_THRESHOLD ? ledger.urbanFoodStressQuarters + 1 : 0;
  ledger.ruralSevereDeficitQuarters =
    ruralShortfallRate >= SEVERE_DEFICIT_THRESHOLD ? ledger.ruralSevereDeficitQuarters + 1 : 0;
  ledger.urbanSevereDeficitQuarters =
    urbanShortfallRate >= SEVERE_DEFICIT_THRESHOLD ? ledger.urbanSevereDeficitQuarters + 1 : 0;
}

/**
 * Maps this quarter's urban shortfall and consecutive severe-deficit streak onto
 * Burg.foodSecurity (0 = famine, 1 = fully fed). Duration gating lives here so
 * the host only reads a 0..1 field:
 * - 0–1 consecutive severe quarters: foodSecurity stays at or above
 *   URBAN_FOOD_FAMINE_DEATH_BAND, so demography reduces births but not deaths.
 * - 2+ consecutive severe quarters: foodSecurity drops below that band and
 *   demography applies famine mortality. Intensity deepens toward 0 over ~5
 *   quarters of total shortfall so a single empty granary does not erase a city.
 */
export function computeUrbanFoodSecurity(urbanShortfallRate: number, urbanSevereDeficitQuarters: number): number {
  const shortfall = minmax(urbanShortfallRate, 0, 1);
  if (shortfall <= 0) return 1;

  if (urbanSevereDeficitQuarters < SEVERE_DEFICIT_QUARTERS_BEFORE_DEATH) {
    return rn(1 - shortfall * (1 - URBAN_FOOD_FAMINE_DEATH_BAND), 4);
  }

  const durationFactor = minmax((urbanSevereDeficitQuarters - 1) / 4, 0.25, 1);
  const belowBand = URBAN_FOOD_FAMINE_DEATH_BAND * shortfall * durationFactor;
  return rn(minmax(URBAN_FOOD_FAMINE_DEATH_BAND - belowBand, 0, URBAN_FOOD_FAMINE_DEATH_BAND), 4);
}

/**
 * Each town's food security from its own shortfall over the quarter and its own streak of severe-deficit
 * quarters (docs/plan/grain-price-integration.md §10.11). The towns of a market buy from one granary
 * but each from its own households' money, so a town that paid for its grain is not starved because
 * its neighbours could not. `previous` a number (an old save) starts each streak at the market's.
 */
function setBurgFoodSecurity(
  ledger: FoodLedger,
  marketBurgs: Burg[],
  quarter: Readonly<Record<string, { needed: number; satisfied: number }>>,
  previous: Record<string, number> | number
): void {
  const streaks: Record<string, number> = {};
  for (const burg of marketBurgs) {
    const food = quarter[burg.i ?? 0];
    const rate = food && food.needed > 0 ? minmax((food.needed - food.satisfied) / food.needed, 0, 1) : 0;
    const before = typeof previous === "number" ? previous : (previous[burg.i ?? 0] ?? 0);
    const streak = rate >= SEVERE_DEFICIT_THRESHOLD ? before + 1 : 0;
    if (streak > 0) streaks[burg.i ?? 0] = streak;
    burg.foodSecurity = computeUrbanFoodSecurity(rate, streak);
  }
  ledger.urbanSevereDeficitQuartersByBurg = streaks;
}

/**
 * Monthly Food Ledger settlement: tops up each burg's local reserve, settles rural household
 * provisions before Market fallback, prices Grain, routes urban retail revenue to the market's treasury,
 * and writes `burg.foodSecurity` at quarter-end for host demography (economy-coupling-audit.md L3).
 * The first step of the calendar month's settlement (monthlySettlement.ts).
 */
export function settleMonthlyFoodConsumption(settlementMonth = getSimulationMonth()): void {
  const worldContext = getWorldContext();
  const { pack } = worldContext;
  if (!pack.burgs) return;

  const populationRate = worldContext.populationRate ?? 1000;
  const urbanization = worldContext.urbanization ?? 1;
  const temporaryLodgersByBurg = getTemporaryLodgerPopulationPointsByBurg();
  const stapleFoodGood = getStapleFoodGood();
  const isQuarterEnd = settlementMonth % 3 === 0;
  const ruralReserves = openRuralReserves();
  const refugees = openFamineRefugees();

  for (const market of getMarkets()) {
    // A market founded between monthly cycles must settle its residents before production.
    // Keep existing cell/burg provisions and wallets; never run initial-world bootstrap here.
    market.foodLedger ??= emptyFoodLedger();
    const ledger = market.foodLedger;

    const marketBurgs = pack.burgs.filter(b => b.i && !b.removed && b.market === market.i);
    const granaryBefore = granaryStock(ledger);
    // The crops the month's food is drawn from, before the draws empty them (grain-milling-methods.md §4.7).
    const cropBreadShare = getCropBreadShare(ledger, getGoods());
    for (const burg of marketBurgs) topUpBurgFoodReserve(burg, ledger, populationRate, urbanization);

    rollParishAlms(market, settlementMonth);
    // Town and country share the parish's alms by what each could not pay for last month.
    const lastMonth = ledger.monthlyConsumption;
    const ruralGap = lastMonth?.ruralBudgetGap ?? 0;
    const allGaps = ruralGap + (lastMonth?.urbanBudgetGap ?? 0);
    const ruralSettlement = drawRuralMonthlyNeed(
      market,
      ledger,
      populationRate,
      ruralReserves.settle,
      allGaps > 0 ? (getParishAlms(market) * ruralGap) / allGaps : 0
    );
    ledger.ruralMarketDraw = rn((ledger.ruralMarketDraw ?? 0) * (11 / 12) + ruralSettlement.fromMarket, 2);
    const ruralMonthlyNeed = ruralSettlement.needed;
    const ruralDrawn = ruralSettlement.satisfied;
    // What the farm families ate from their own larders (the market's share is read from the granary).
    recordAnnualGranaryFlow(
      market,
      stapleFoodGood?.i,
      "sink",
      "householdFood",
      ruralDrawn - ruralSettlement.fromMarket
    );

    let urbanMonthlyNeed = 0;
    let urbanDrawn = 0;
    let urbanRevenue = 0;
    const observation = {
      month: settlementMonth,
      ruralNeed: ruralMonthlyNeed,
      ruralSupplied: ruralDrawn,
      ruralFromHousehold: rn(ruralDrawn - ruralSettlement.fromMarket, 2),
      ruralFromMarket: ruralSettlement.fromMarket,
      ruralPaid: ruralSettlement.paid,
      ruralAlms: ruralSettlement.alms,
      ruralBudgetGap: ruralSettlement.budgetGap,
      urbanNeed: 0,
      urbanSupplied: 0,
      urbanPaid: 0,
      urbanBudgetGap: 0,
      urbanStockGap: 0,
      townRelief: 0,
      churchAlms: 0,
      lodgerNeed: 0,
      lodgerSupplied: 0,
      lodgerPaid: 0
    };
    const retailPrice = settleGrainPrice(
      ledger,
      marketBurgs,
      temporaryLodgersByBurg,
      populationRate,
      urbanization,
      settlementMonth,
      getMarketPriceLevel(market)
    );

    settleFlourPrice(market, retailPrice);
    const reliefPrice = getTownReliefPrice(ledger, retailPrice);
    const usualPrice = ledger.staplePriceTerms?.base ?? stapleFoodGood?.value ?? 0;
    const dearth = isDearth(retailPrice, usualPrice);
    // Those who live by the day buy less of a dear staple, however full the town's purse is.
    const { townPoorShare, townPoorBoughtShare } = getMarketSettings();
    const townUnbought =
      townPoorShare * (usualPrice > 0 ? getPoorUnbought(retailPrice / usualPrice, townPoorBoughtShare) : 0);
    let almsLeft = getParishAlms(market);
    /** Each town's need this quarter, its lodgers' included, and what it got (§10.11). */
    ledger.townFoodThisQuarter ??= {};
    const quarterFood = ledger.townFoodThisQuarter;
    const quernTown = openQuernRule();
    // The bread each town buys as flour: what it wants less the households' home share (§14, option A).
    const breadShare = Math.max(0, getMarketSettings().townBreadDietShare);
    const flourWant = (burg: Burg) =>
      getBurgDailyNeed(burg, populationRate, urbanization) *
      (DAYS_PER_YEAR / 12) *
      breadShare *
      (1 - homeQuernShare(quernTown(burg.i ?? 0)));
    const flourSale = openTownFlourSale(
      market,
      marketBurgs.reduce((sum, burg) => sum + flourWant(burg), 0)
    );
    let urbanFlour = 0;
    const dietByBurg: Record<number, TownDietForms> = {};
    for (const burg of marketBurgs) {
      const burgId = burg.i ?? 0;
      const fullNeed = getBurgDailyNeed(burg, populationRate, urbanization) * (DAYS_PER_YEAR / 12);
      // Bread bought from the town's mills first; what flour does not cover is grain (town-flour-share.md §3).
      const flourEaten = flourSale ? buyTownFlour(flourSale, market, burgId, flourWant(burg)) : 0;
      urbanFlour += flourEaten;
      const monthlyNeed = Math.max(0, fullNeed - flourEaten);
      const breadWanted = fullNeed * breadShare;
      // L2 Phase 2/3: residents pay for their own food out of their own wallet, capped by what it
      // holds (docs/plan/economy-coupling-audit.md). In a dearth the town sells grain cheap out of
      // its treasury while that lasts (§10.7). What they still cannot pay, the parish's alms buy as far
      // as they go (§10.9).
      const wealth = getHouseholdWealth(burgId);
      const gap = reliefPrice < retailPrice ? retailPrice - reliefPrice : 0;
      const reliefUnits = gap > 0 ? Math.min(wealth / reliefPrice, Math.max(0, burg.treasury ?? 0) / gap) : 0;
      const purseUnits =
        retailPrice > 0 ? reliefUnits + Math.max(0, wealth - reliefUnits * reliefPrice) / retailPrice : monthlyNeed;
      const ownUnits =
        townUnbought > 0 ? Math.min(purseUnits, Math.max(0, fullNeed * (1 - townUnbought) - flourEaten)) : purseUnits;
      const almsUnits = retailPrice > 0 ? Math.min(Math.max(0, monthlyNeed - ownUnits), almsLeft / retailPrice) : 0;
      const affordableUnits = ownUnits + almsUnits;
      const { satisfied, needed } = drawBurgMonthlyNeed(burg, ledger, monthlyNeed, affordableUnits);
      recordCountrysideFlow(market.i, burgId, stapleFoodGood?.i, satisfied, "inbound");
      urbanMonthlyNeed += needed + flourEaten;
      urbanDrawn += satisfied + flourEaten;
      const diet = townDietForms(breadWanted, flourEaten, satisfied, cropBreadShare, quernTown(burgId));
      dietByBurg[burgId] = diet;
      const relieved = Math.min(satisfied, reliefUnits);
      const townPaid = rn(Math.min(relieved * gap, Math.max(0, burg.treasury ?? 0)), 2);
      if (townPaid > 0) postBurgCash(burg, -townPaid, "food.townRelief");
      observation.townRelief += townPaid;
      const alms = spendParishAlms(market, rn(Math.min(almsUnits, Math.max(0, satisfied - ownUnits)) * retailPrice, 2));
      almsLeft = rn(almsLeft - alms, 2);
      observation.churchAlms += alms;
      const paid =
        debitHouseholdWealth(burgId, rn(satisfied * retailPrice - townPaid - alms, 2), "food.urbanRetail") +
        townPaid +
        alms;
      urbanRevenue += paid;
      observation.urbanNeed += needed + flourEaten;
      observation.urbanSupplied += satisfied + flourEaten;
      observation.urbanPaid += paid;
      const budgetGap = Math.min(needed, Math.max(0, rn(needed - affordableUnits, 2)));
      observation.urbanBudgetGap += budgetGap;
      observation.urbanStockGap += Math.max(0, rn(needed - satisfied - budgetGap, 2));

      const temporaryMonthlyNeed =
        getTemporaryLodgerDailyNeed(temporaryLodgersByBurg.get(burgId) ?? 0, populationRate, urbanization) *
        (DAYS_PER_YEAR / 12);
      const temporaryDraw = drawTemporaryLodgerMonthlyNeed(ledger, temporaryMonthlyNeed);
      urbanMonthlyNeed += temporaryDraw.needed;
      urbanDrawn += temporaryDraw.satisfied;
      // Lodgers are mostly people of the surrounding countryside in town for the market, carting or
      // a pilgrimage: their meals are paid from the market's rural purse, as far as it holds. They
      // used to be paid with money from nowhere (docs/plan/initial-wealth-calibration.md §8).
      const lodgerPaid = debitRuralHouseholdWealth(
        market,
        rn(temporaryDraw.satisfied * retailPrice, 2),
        "food.lodgers"
      );
      urbanRevenue += lodgerPaid;
      const soFar = quarterFood[burgId] ?? { needed: 0, satisfied: 0 };
      quarterFood[burgId] = {
        needed: soFar.needed + needed + flourEaten + temporaryDraw.needed,
        satisfied: soFar.satisfied + satisfied + flourEaten + temporaryDraw.satisfied
      };
      settleBodyReserve(burg, needed + flourEaten, satisfied + flourEaten, dearth);
      observation.lodgerNeed += temporaryDraw.needed;
      observation.lodgerSupplied += temporaryDraw.satisfied;
      observation.lodgerPaid += lodgerPaid;
    }
    // What the farm families and the parish paid for theirs reaches the market with the towns' money and repays its
    // farmgate debt.
    urbanRevenue += observation.ruralPaid + observation.ruralAlms;
    // After the town's own people have eaten.
    urbanRevenue += refugees.settle(market, retailPrice, dearth, units => drawFromLedgerFifo(ledger, units));
    const flourRevenue = rn(flourSale?.revenue ?? 0, 2);
    observation.urbanPaid += flourRevenue;
    ledger.monthlyConsumption = {
      ...observation,
      urbanFlour: rn(urbanFlour, 2),
      dietForms: settleCountrysideDiet(market, observation, cropBreadShare, Object.values(dietByBurg), settlementMonth),
      dietByBurg
    };
    updateUnpaidGrainShare(ledger, observation);
    urbanMonthlyNeed = rn(urbanMonthlyNeed, 2);
    urbanDrawn = rn(urbanDrawn, 2);
    // Every draw above fed households: the burgs' own reserves, the towns, lodgers and farm families.
    recordAnnualGranaryDraw(market, granaryBefore, granaryStock(ledger), "householdFood");

    const sumStock = (stock: Record<number, number>) => Object.values(stock).reduce((sum, v) => sum + v, 0);
    const merchantsPaid = payConsignedGrain(
      market,
      sumStock(granaryBefore),
      sumStock(granaryStock(ledger)),
      urbanRevenue
    );
    // Flour is the market's own grain, ground: its sale pays the farms like grain, not the consigners.
    settleUrbanRevenue(market, rn(urbanRevenue - merchantsPaid + flourRevenue, 2));
    const sales = ledger.grainSalesByMonth?.length === 12 ? ledger.grainSalesByMonth : new Array(12).fill(-1);
    sales[(((settlementMonth - 1) % 12) + 12) % 12] = rn(urbanRevenue + flourRevenue, 2);
    ledger.grainSalesByMonth = sales;

    // exportable is a current surplus, not a quarterly snapshot. Monthly
    // household consumption must reduce it before Goods Editor or Trade reads it.
    const remainingStock = Math.max(
      0,
      ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0)
    );
    // The market keeps back its demand until the next harvest (docs/plan/grain-storage-life.md §3.5).
    const exportReserve = Math.max(Math.max(0, ledger.urbanNeed), ledger.exportReserve ?? 0);
    ledger.exportable = rn(Math.max(0, remainingStock - exportReserve), 2);

    if (isQuarterEnd) {
      // Each sector's own unmet share of what it actually drew this month. Splitting the combined
      // shortfall evenly used to record rural stress while every farm family had eaten, and moved the
      // towns' purse-limited shortfall onto them (docs/plan/farm-labour-calibration.md §10.3).
      const ruralShortfallRate =
        ruralMonthlyNeed > 0 ? minmax((ruralMonthlyNeed - ruralDrawn) / ruralMonthlyNeed, 0, 1) : 0;
      const urbanShortfallRate =
        urbanMonthlyNeed > 0 ? minmax((urbanMonthlyNeed - urbanDrawn) / urbanMonthlyNeed, 0, 1) : 0;
      // Saves from before the per-town streak start each town at the market's streak.
      const previous = ledger.urbanSevereDeficitQuartersByBurg;
      const marketStreak = ledger.urbanSevereDeficitQuarters ?? 0;
      updateStressCounters(ledger, ruralShortfallRate, urbanShortfallRate);
      setBurgFoodSecurity(ledger, marketBurgs, quarterFood, previous ?? marketStreak);
      ledger.townFoodThisQuarter = {};
    }

    if (stapleFoodGood) {
      const marketGood = market.goods[stapleFoodGood.i] ?? {
        stock: 0,
        price: retailPrice
      };
      marketGood.price = rn(retailPrice, 2);
      setStock(marketGood, stapleFoodGood.i, rn(ledger.exportable, 2), "food.granarySync");
      market.goods[stapleFoodGood.i] = marketGood;
      syncStapleCropMarketRows(market, marketGood.price, stapleFoodGood.value);
    }
  }
  ruralReserves.close();
  refugees.close();
}

/**
 * Grain retail price from remaining-quarter coverage: current stock plus this quarter's expected
 * remaining local production, against this quarter's expected remaining demand. No FoodShipment
 * in-transit term yet — cross-market trade in this milestone stays on the interim capacity-only
 * resolver in `foodImportNetwork.ts`.
 */
function settleGrainPrice(
  ledger: FoodLedger,
  marketBurgs: Burg[],
  temporaryLodgersByBurg: ReadonlyMap<number, number>,
  populationRate: number,
  urbanization: number,
  simulationMonth: number,
  priceLevel = 1
): number {
  const stapleFoodGood = getStapleFoodGood();
  // The staple's base price follows the money-supply price level, so the living wage (set by the
  // staple price) and food costs move together (docs/plan/money-supply-mint.md §4.3).
  const basePrice = (stapleFoodGood?.value ?? 1) * priceLevel;
  const currentStock = ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0);

  const urbanPopulation = marketBurgs.reduce(
    (sum, burg) =>
      sum + ((burg.population ?? 0) + (temporaryLodgersByBurg.get(burg.i ?? 0) ?? 0)) * populationRate * urbanization,
    0
  );
  // Rural households have their own cell-level provisions. Market price is
  // driven by the demand that buys from the Market: burgs, lodgers and farm buy-back.
  // Farm families buying back once their larders run out draw on the same stock
  // (docs/plan/craft-wage-subsistence-scale.md §11).
  // Brewers draw on the same stock, as the quarterly purchase counts them; grain sent to other
  // markets answers their prices, not this one's (docs/plan/staple-price-harvest-coverage.md §7).
  const annualDemand =
    urbanPopulation * getTownNeedLots(getGrainRation()) +
    Math.max(0, ledger.ruralMarketDraw ?? 0) +
    Math.max(0, ledger.brewingGrainDemand ?? 0);
  const month = ((simulationMonth - 1) % 12) + 1;
  const { stapleCarryoverMonths, stapleSeasonalRisePerMonth } = getMarketSettings();
  const yearSupplyNeed = annualDemand * (1 + stapleCarryoverMonths / 12);
  const offers = ledger.offeredIntakeByMonth;
  let coverageRatio = 1;
  let seasonal = 1;
  // Grain left unsold for want of money weighs as supply against a smaller demand (§10.12).
  const paidDemand = getPaidDemandShare(ledger);
  const harvestCoverage = getHarvestCoverage(ledger);
  if (offers?.length === 12 && offers.every(offer => offer >= 0)) {
    // King's law weighs a harvest against a normal one: the market's fields this year against the
    // same fields at normal weather, so surplus regions that offer more than their towns eat are not
    // priced at the floor. Stock short of the need until the next sales (at least a month) raises the
    // price however the harvest went.
    // Within the year the price climbs by storage cost and interest from the farmers' main sales
    // month, centred on the year (docs/plan/staple-price-harvest-coverage.md §9, §10).
    const bridgeNeed = getHarvestBridgeReserve(annualDemand, offers, month, STOCK_GUARD_FLOOR_MONTHS, 0);
    const stockCoverage = yearSupplyNeed > 0 ? 1 + (currentStock - bridgeNeed) / yearSupplyNeed : 1;
    coverageRatio = Math.max(0, Math.min(harvestCoverage ?? 1, stockCoverage));
    const mainSalesMonth = offers.indexOf(Math.max(...offers)) + 1;
    const monthsSinceSales = (month - mainSalesMonth + 12) % 12;
    seasonal = 1 + stapleSeasonalRisePerMonth * (monthsSinceSales - 5.5);
    ledger.staplePriceTerms = {
      stockCoverage,
      yearSupplyNeed,
      seasonal,
      base: basePrice,
      harvestDefault: 1,
      paidDemand
    };
  } else if (yearSupplyNeed > 0) {
    // Until a year of sales is known, the stock is weighed against a floor of months to come.
    const neededStock =
      getHarvestBridgeReserve(annualDemand, offers, month, BRIDGE_FLOOR_MONTHS, 0) +
      (annualDemand / 12) * stapleCarryoverMonths;
    // A harvest already in short of normal raises the price from the first year after the map starts.
    const stockCoverage = 1 + (currentStock - neededStock) / yearSupplyNeed;
    coverageRatio = Math.max(
      0,
      harvestCoverage === undefined ? stockCoverage : Math.min(harvestCoverage, stockCoverage)
    );
    ledger.staplePriceTerms = {
      stockCoverage,
      yearSupplyNeed,
      seasonal,
      base: basePrice,
      harvestDefault: null,
      paidDemand
    };
  } else delete ledger.staplePriceTerms;
  const priceMultiplier = getStaplePriceMultiplier(coverageRatio / paidDemand, seasonal);
  return rn(basePrice * priceMultiplier, 2);
}

/**
 * Urban retail revenue repays outstanding rural debt first, remainder becomes merchant capital. With
 * quarter-day repayment the debt is repaid only in those months (docs/plan/grain-quarter-day-payment.md).
 * With `grainDebtRepayment` "shared" the grain sales are split between the farms' grain debt and the
 * debt for merchant grain shipments by what each is owed; the merchants' part is paid every month
 * (docs/plan/grain-price-integration.md §10.6).
 */
/**
 * The price a town sells grain at in a dearth, its treasury paying the rest: `grainReliefPriceMultiple`
 * times the market's base grain price. Bruges in 1317 bought grain with the town's money and sold it to
 * licensed bakers at or below cost, bearing the loss (docs/plan/grain-price-integration.md §10.7).
 * Returns the retail price when relief is off or the price is below it.
 */
function getTownReliefPrice(ledger: FoodLedger, retailPrice: number): number {
  const { grainTownRelief, grainReliefPriceMultiple } = getMarketSettings();
  const base = ledger.staplePriceTerms?.base;
  if (grainTownRelief !== "councils" || !(base && base > 0)) return retailPrice;
  return Math.min(retailPrice, base * grainReliefPriceMultiple);
}

/**
 * Pays the merchants whose grain lies on consignment in this market (`grainTradeFinance` "consign",
 * docs/plan/grain-price-integration.md §10.10): the month's household draw comes from the whole
 * granary, so their grain's share of the stock before it is their share of what was sold and of what
 * its buyers paid. Their units fall by what was sold of them, and never above the granary. Returns
 * what was paid; it goes to each consigning market's treasury.
 */
function payConsignedGrain(market: Market, stockBefore: number, stockAfter: number, revenue: number): number {
  const ledger = market.foodLedger;
  const consigned = ledger?.consignedGrain;
  if (!ledger || !consigned) return 0;
  const ids = Object.keys(consigned).sort((a, b) => Number(a) - Number(b));
  const total = ids.reduce((sum, id) => sum + Math.max(0, consigned[id]), 0);
  const share = stockBefore > 0 ? Math.min(1, total / stockBefore) : 0;
  const sold = Math.max(0, stockBefore - stockAfter) * share;
  const toPay = Math.max(0, revenue) * share;
  // What is left of their grain cannot be more than the granary holds after the month.
  const left = Math.min(Math.max(0, total - sold), Math.max(0, stockAfter));
  let paid = 0;
  for (const id of ids) {
    const part = total > 0 ? Math.max(0, consigned[id]) / total : 0;
    const amount = rn(toPay * part, 2);
    const creditor = getMarkets().find(m => m.i === Number(id))?.marketTreasury;
    if (creditor && amount > 0) {
      postMarketCash(creditor, amount, "food.consignmentRepay");
      paid += amount;
    }
    const units = rn(left * part, 2);
    if (units > 0.01) consigned[id] = units;
    else delete consigned[id];
  }
  if (!Object.keys(consigned).length) delete ledger.consignedGrain;
  ledger.consignedGrainPaid = rn(paid, 2);
  return rn(paid, 2);
}

function settleUrbanRevenue(market: Market, revenue: number): void {
  if (isMarketGoodMoneyObserved())
    observeMarketGoodMoney({
      marketId: market.i,
      goodId: getGoods().find(good => good.tags.includes("stapleFood"))?.i,
      channel: "food.stapleSale",
      amount: revenue,
      units: 0
    });
  settlePayables(market, { phase: "stapleSale", revenue });
}
