/**
 * L2 Phase 2/3 (docs/plan/economy-coupling-audit.md): closes the household loop Phase 1 only
 * half-opened. Two pooled cash wallets now exist — the urban one per Burg
 * (`BurgMarketLedger.householdWealth`, burgMarketLedgers.ts) and the rural one per Market
 * (`FoodLedger.ruralHouseholdWealth`, credited from foodProduction.ts's farmgate payments). This
 * module is where taxes-generator.ts's poll tax and foodLedgerConsumption.ts's urban food retail
 * actually draw from them — turning both from money creation into a real transfer, and (via urban
 * retail's affordability cap) connecting an empty wallet to L3 food stress.
 *
 * Rural population is not addressable by Burg — `drawRuralMonthlyNeed` already works cell-by-cell
 * under a Market's catchment — so the rural wallet lives on the Market's FoodLedger instead of
 * literally the same field as the urban one, and a State's share of it is apportioned by political
 * cell ownership (`cells.state`), not by the Market's center-Burg state: a Market's catchment can
 * straddle a border, and minting.ts's single-owner-market heuristic (fine for picking one mint)
 * would misattribute rural cash split across states.
 */

import {
  getEconomicMonth,
  getMarketCellColumn,
  getMarkets,
  getWorldContext,
  isEconomyContextReady
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { pow } from "@/simulation/deterministicMath";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postBurgCash, postMarketCash, setRuralHouseholdCash } from "./accounts";
import { creditHouseholdWealth, debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getEconomyStartProfile } from "./economyStartMode";
import { getBurgMonthlyFoodBill } from "./foodLedgerConsumption";
import { emptyFoodLedger } from "./foodProduction";
import { WAIN_KG } from "./goodMeasureCatalog";
import { getHarvestCashReserve } from "./harvestCashReserve";
import { getBurgAverageMonthlyFuelCost } from "./heating";
import { getMarketRuralPopulation } from "./marketPopulation";
import type { Market } from "./marketTypes";
import {
  getOpenAccountCommitments,
  isLongDistanceTradeEnabled,
  MARKET_TRADE_INVEST_SHARE,
  MerchantTradeCapital
} from "./merchantTradeCapital";
import { craftClaims, settlePayables, sumClaims } from "./payables";
import { getLocalStaplePrice, getSubsistenceWage } from "./subsistenceWage";

/**
 * What a farm family starts with, over what a town family does (`householdWealthPerPopulation`). Until 2026-12-24
 * only the first market of a new map was given its families' purses and the others split those, so the farms of a
 * whole map held 6-16% of the profile's amount on the European calibration maps. Every market is seeded now, with the
 * mean of what they held, which the economy was calibrated on
 * (docs/analytics/japan-technology-calibration-20261224.md §5).
 */
const RURAL_START_PURSE_SHARE = 0.11;

/**
 * One-time bootstrap for a Market's rural household wallet, from the same population-point scale
 * as `householdWealthPerPopulation` — see that profile field's doc comment. `cells.pop` is
 * unscaled population points, the same unit `burg.population` uses.
 */
function seedRuralHouseholdWealth(market: Market): number {
  const { pack } = getWorldContext();
  if (!pack.cells?.i) return 0;
  const marketCellColumn = getMarketCellColumn();
  const profile = getEconomyStartProfile(getWorldContext().options ?? {});
  let ruralPopulationPoints = 0;
  for (const cellId of pack.cells.i) {
    if (marketCellColumn[cellId] !== market.i || pack.cells.h[cellId] < 20) continue;
    ruralPopulationPoints += Math.max(0, pack.cells.pop[cellId] ?? 0);
  }
  return rn(ruralPopulationPoints * profile.householdWealthPerPopulation * RURAL_START_PURSE_SHARE, 2);
}

function ensureRuralHouseholdWealthSeeded(market: Market): number {
  if (!market.foodLedger) return 0;
  if (market.foodLedger.ruralHouseholdWealth === undefined) {
    const moved = transferToNewMarket(market);
    if (moved !== null) setRuralHouseholdCash(market.foodLedger, moved, "rural.newMarket");
    else {
      // A new map: every market at once, or the next ones would pass for markets founded in mid-game.
      for (const each of new Set([market, ...getMarkets()]))
        if (each.foodLedger) setRuralHouseholdCash(each.foodLedger, seedRuralHouseholdWealth(each), "rural.seed");
    }
  }
  return market.foodLedger.ruralHouseholdWealth!;
}

/** Rural population points per market in a market-cell column. */
export function getRuralPopulationByMarket(column: ArrayLike<number>): Map<number, number> {
  const { pack } = getWorldContext();
  const population = new Map<number, number>();
  for (const cellId of pack.cells?.i ?? []) {
    if (pack.cells.h[cellId] < 20) continue;
    const marketId = column[cellId];
    if (marketId) population.set(marketId, (population.get(marketId) ?? 0) + Math.max(0, pack.cells.pop[cellId] ?? 0));
  }
  return population;
}

/**
 * When market territories are redrawn (a market town founded, a market dissolved or regenerated, a border moved), the
 * farm families' cash and their own flax and wool go with their farms, in one pass: each former market's amounts as
 * they stood before the redraw, split by the share of its rural people that moved (docs/plan/economy/
 * regeneration-balance.md §4.2 step 3, settlement-remaining-tasks.md T19, T22). A market without a granary yet gets
 * an empty one to hold the cash. Before, a new market's purse was taken from every market pro rata to its cash, so a
 * town founded in one State drew farm money from its neighbour's richest market (docs/plan/money-supply-mint.md
 * §11.10); and a dissolved market's whole purse went to the first market that took its farms. Each move is capped
 * by what is left of the former amount: rounding every share up could otherwise move more than the purse held and
 * leave the former market a negative remainder (settlement-remaining-tasks.md T26).
 */
export function moveFarmHoldings(previous: ArrayLike<number>, next: ArrayLike<number>): void {
  if (!isEconomyContextReady() || previous.length !== next.length) return;
  const { pack } = getWorldContext();
  if (!pack.cells?.i) return;
  const markets = new Map(getMarkets().map(market => [market.i, market]));
  // On a new map nothing is held yet: the start profile seeds it.
  const holds = (market: Market) =>
    (market.foodLedger?.ruralHouseholdWealth ?? 0) > 0 ||
    (market.gardenFlaxStock ?? 0) > 0 ||
    (market.homeWoolStock ?? 0) > 0;
  if (![...markets.values()].some(holds)) return;
  const people = new Map<number, number>();
  const moved = new Map<number, Map<number, number>>();
  for (const cellId of pack.cells.i) {
    if (pack.cells.h[cellId] < 20) continue;
    const from = previous[cellId];
    if (!from) continue;
    const points = Math.max(0, pack.cells.pop?.[cellId] ?? 0);
    people.set(from, (people.get(from) ?? 0) + points);
    const to = next[cellId];
    if (!to || to === from || !points) continue;
    const byTo = moved.get(from) ?? new Map<number, number>();
    byTo.set(to, (byTo.get(to) ?? 0) + points);
    moved.set(from, byTo);
  }
  const held = new Map(
    [...moved.keys()].map(id => {
      const market = markets.get(id);
      return [
        id,
        {
          purse: Math.max(0, market?.foodLedger?.ruralHouseholdWealth ?? 0),
          flax: Math.max(0, market?.gardenFlaxStock ?? 0),
          wool: Math.max(0, market?.homeWoolStock ?? 0)
        }
      ];
    })
  );
  for (const [fromId, byTo] of moved) {
    const from = markets.get(fromId);
    const total = people.get(fromId) ?? 0;
    const amounts = held.get(fromId)!;
    const left = { ...amounts };
    if (!from || !(total > 0)) continue;
    for (const [toId, points] of byTo) {
      const to = markets.get(toId);
      if (!to) continue;
      const share = points / total;
      const purse = Math.min(rn(amounts.purse * share, 2), left.purse);
      left.purse = rn(left.purse - Math.max(0, purse), 2);
      if (purse > 0 && from.foodLedger) {
        to.foodLedger ??= emptyFoodLedger();
        setRuralHouseholdCash(
          from.foodLedger,
          rn((from.foodLedger.ruralHouseholdWealth ?? 0) - purse, 2),
          "rural.farmMove"
        );
        setRuralHouseholdCash(
          to.foodLedger,
          rn((to.foodLedger.ruralHouseholdWealth ?? 0) + purse, 2),
          "rural.farmMove"
        );
      }
      const flax = Math.min(rn(amounts.flax * share, 4), left.flax);
      left.flax = rn(left.flax - Math.max(0, flax), 4);
      if (flax > 0) {
        from.gardenFlaxStock = rn((from.gardenFlaxStock ?? 0) - flax, 4);
        to.gardenFlaxStock = rn((to.gardenFlaxStock ?? 0) + flax, 4);
      }
      const wool = Math.min(rn(amounts.wool * share, 4), left.wool);
      left.wool = rn(left.wool - Math.max(0, wool), 4);
      if (wool > 0) {
        from.homeWoolStock = rn((from.homeWoolStock ?? 0) - wool, 4);
        to.homeWoolStock = rn((to.homeWoolStock ?? 0) + wool, 4);
      }
    }
  }
}

/**
 * A market founded mid-game takes over farms that already belonged to other markets, with their
 * cash. Seeding it from the start profile again duplicated that money every time a market town
 * was founded (docs/plan/initial-wealth-calibration.md §8). Instead it receives the average cash
 * per rural head for its people, taken pro rata from the existing purses. Returns null when no
 * market has a purse yet (a new map), so the start profile applies.
 */
function transferToNewMarket(market: Market): number | null {
  const others = getMarkets().filter(
    other => other !== market && other.foodLedger && other.foodLedger.ruralHouseholdWealth !== undefined
  );
  if (!others.length) return null;
  const { pack } = getWorldContext();
  if (!pack.cells?.i) return 0;
  const marketCellColumn = getMarketCellColumn();
  const ruralPopulation = new Map<number, number>();
  for (const cellId of pack.cells.i) {
    if (pack.cells.h[cellId] < 20) continue;
    const owner = marketCellColumn[cellId];
    ruralPopulation.set(owner, (ruralPopulation.get(owner) ?? 0) + Math.max(0, pack.cells.pop[cellId] ?? 0));
  }
  const pool = others.reduce((sum, other) => sum + Math.max(0, other.foodLedger!.ruralHouseholdWealth ?? 0), 0);
  const othersPopulation = others.reduce((sum, other) => sum + (ruralPopulation.get(other.i) ?? 0), 0);
  const own = ruralPopulation.get(market.i) ?? 0;
  if (!(pool > 0) || !(othersPopulation > 0) || !(own > 0)) return 0;
  const amount = Math.min(pool, (pool / othersPopulation) * own);
  let moved = 0;
  for (const other of others) {
    const wallet = Math.max(0, other.foodLedger!.ruralHouseholdWealth ?? 0);
    const take = rn((amount * wallet) / pool, 2);
    setRuralHouseholdCash(other.foodLedger!, rn(wallet - take, 2), "rural.newMarket");
    moved += take;
  }
  return rn(moved, 2);
}

/** Reads a Market's current pooled rural household wallet balance, seeding it on first touch. */
export function getRuralHouseholdWealth(market: Market | undefined): number {
  if (!market?.foodLedger) return 0;
  return Math.max(0, ensureRuralHouseholdWealthSeeded(market));
}

/** Audit hook: each rural household credit (+) or debit (-) actually applied, by Market. */
export type RuralHouseholdWealthFlowObserver = (marketId: number, amount: number) => void;
let ruralFlowObserver: RuralHouseholdWealthFlowObserver | null = null;

export function setRuralHouseholdWealthFlowObserver(observer: RuralHouseholdWealthFlowObserver | null): void {
  ruralFlowObserver = observer;
}

/**
 * Credits a Market's rural household wallet — the farmgate payment's immediate cash portion
 * (foodProduction.ts's `settleFarmgatePayment`) and, later, its deferred grain credit (`claims.ruralGrain`, payables.ts)
 * once urban retail revenue repays it (foodLedgerConsumption.ts's `settleUrbanRevenue`).
 */
export function creditRuralHouseholdWealth(market: Market | undefined, amount: number, channel: string): void {
  if (!market?.foodLedger || !(amount > 0) || !Number.isFinite(amount)) return;
  const current = ensureRuralHouseholdWealthSeeded(market);
  setRuralHouseholdCash(market.foodLedger, rn(current + amount, 2), channel);
  market.foodLedger.ruralIncomeThisMonth = (market.foodLedger.ruralIncomeThisMonth ?? 0) + amount;
  ruralFlowObserver?.(market.i, amount);
  // The base of the lords' rent (lordsDues.ts, docs/plan/lords-share.md §2.2).
  if (getMarketSettings().lordsRentIncomeShare > 0) {
    const accrual = market.foodLedger.lordsDuesAccrual ?? [0, 0];
    accrual[0] = rn(accrual[0] + amount, 2);
    market.foodLedger.lordsDuesAccrual = accrual;
  }
}

/** Months of farm income kept for their credit (FoodLedger.ruralIncomeMonths). */
const RURAL_INCOME_MONTHS = 12;

/**
 * Closes the month's farm income into the last twelve months; once a month, before the farm families take household
 * goods on account (docs/plan/labor-per-good.md §10.32).
 */
export function closeRuralIncomeMonth(market: Market): void {
  const ledger = market.foodLedger;
  if (!ledger) return;
  const months = [...(ledger.ruralIncomeMonths ?? []), rn(ledger.ruralIncomeThisMonth ?? 0, 2)];
  ledger.ruralIncomeMonths = months.slice(-RURAL_INCOME_MONTHS);
  ledger.ruralIncomeThisMonth = 0;
}

/** The farm families' mean monthly income over the months kept (0 before the first month closes). */
export function getMeanRuralMonthlyIncome(market: Market): number {
  const months = market.foodLedger?.ruralIncomeMonths ?? [];
  return months.length ? months.reduce((sum, value) => sum + value, 0) / months.length : 0;
}

/** Debits up to `amount` from a Market's rural household wallet. Returns the amount actually debited. */
export function debitRuralHouseholdWealth(market: Market | undefined, amount: number, channel: string): number {
  if (!market?.foodLedger || !(amount > 0)) return 0;
  const available = Math.max(0, ensureRuralHouseholdWealthSeeded(market));
  const debited = rn(Math.min(available, amount), 2);
  if (debited <= 0) return 0;
  setRuralHouseholdCash(market.foodLedger, rn(available - debited, 2), channel);
  ruralFlowObserver?.(market.i, -debited);
  return debited;
}

function getStateBurgs(stateId: number): Burg[] {
  return (getWorldContext().pack.burgs ?? []).filter(burg => burg.i && !burg.removed && burg.state === stateId);
}

/**
 * Whether State `stateId` has any Burg wallet infrastructure to draw poll tax from at all. A
 * state with zero Burgs (a minimal/synthetic fixture, or a burgless barbarian territory) has no
 * `BurgMarketLedger` to gate against — taxes-generator.ts falls back to pre-Phase-2 creation for
 * that state's urban poll-tax share rather than silently zeroing its revenue.
 */
export function stateHasBurgs(stateId: number): boolean {
  return getStateBurgs(stateId).length > 0;
}

/**
 * Debits up to `amount` of State `stateId`'s urban household cash, spread proportionally across
 * every Burg wallet it owns except the towns in `exclude` (towns in uprising, burgUnrest.ts).
 * Returns the amount actually collected.
 */
export function drawStateUrbanHouseholdWealth(stateId: number, amount: number, exclude?: ReadonlySet<number>): number {
  if (!(amount > 0)) return 0;
  const entries = getStateBurgs(stateId)
    .filter(burg => !exclude?.has(burg.i as number))
    .map(burg => ({ burg, wealth: getHouseholdWealth(burg.i) }))
    .filter(entry => entry.wealth > 0);
  const total = entries.reduce((sum, entry) => sum + entry.wealth, 0);
  if (total <= 0) return 0;

  const scale = Math.min(amount, total) / total;
  let collected = 0;
  for (const { burg, wealth } of entries)
    collected += debitHouseholdWealth(burg.i, rn(wealth * scale, 2), "household.stateDraw");
  return rn(collected, 2);
}

/** Total cash in the household purses of State `stateId`'s towns. */
export function getStateUrbanHouseholdWealth(stateId: number): number {
  return rn(
    getStateBurgs(stateId).reduce((sum, burg) => sum + Math.max(0, getHouseholdWealth(burg.i)), 0),
    2
  );
}

/** Rural population points of State `stateId` inside one Market's catchment. */
function getStateRuralPopulation(stateId: number, market: Market): number {
  const { pack } = getWorldContext();
  if (!pack.cells?.i) return 0;
  const marketCellColumn = getMarketCellColumn();
  let rural = 0;
  for (const cellId of pack.cells.i) {
    if (marketCellColumn[cellId] !== market.i || pack.cells.h[cellId] < 20) continue;
    if (pack.cells.state?.[cellId] === stateId) rural += Math.max(0, pack.cells.pop[cellId] ?? 0);
  }
  return rural;
}

/** This State's share of one Market's rural cell population — by political ownership, not the Market's center-Burg state. */
function getStateRuralPopulationShare(stateId: number, market: Market): number {
  const { pack } = getWorldContext();
  if (!pack.cells?.i) return 0;
  const marketCellColumn = getMarketCellColumn();
  let stateRural = 0;
  let totalRural = 0;
  for (const cellId of pack.cells.i) {
    if (marketCellColumn[cellId] !== market.i || pack.cells.h[cellId] < 20) continue;
    const pop = Math.max(0, pack.cells.pop[cellId] ?? 0);
    totalRural += pop;
    if (pack.cells.state?.[cellId] === stateId) stateRural += pop;
  }
  return totalRural > 0 ? stateRural / totalRural : 0;
}

/**
 * Whether State `stateId` politically owns any rural land at all (`cells.state`) — the data this
 * module's rural attribution needs. Missing/minimal cell data (a synthetic fiscal-math fixture)
 * makes taxes-generator.ts fall back to pre-Phase-2 creation for that state's rural poll-tax
 * share, the same reasoning as `stateHasBurgs` above.
 */
export function stateOwnsRuralLand(stateId: number): boolean {
  const { pack } = getWorldContext();
  if (!pack.cells?.i) return false;
  return pack.cells.i.some(cellId => pack.cells.h[cellId] >= 20 && pack.cells.state?.[cellId] === stateId);
}

/**
 * How much this settlement cycle's rural poll-tax draws have already taken out of a Market's
 * wallet, by Market id — reset once per cycle via `resetRuralHouseholdWealthCycleTracking()`.
 * Without this, a catchment split across two states would compute the second state's share
 * against the pool the first state's draw already shrank, systematically under-collecting
 * whichever state taxes-generator.ts happens to process second (docs/plan/economy-coupling-audit.md
 * L2 Phase 2/3). Restoring the pre-cycle baseline (`current wealth + already collected`) before
 * applying each state's share keeps every state's entitlement anchored to the same total
 * regardless of draw order.
 */
const ruralCollectedThisCycleByMarket = new Map<number, number>();

/**
 * Call once per settlement cycle, before any State's poll tax draws this month
 * (taxes-generator.ts's `collectTaxes()`), so a new month's farmgate credits don't inherit stale
 * bookkeeping from the last one.
 */
export function resetRuralHouseholdWealthCycleTracking(): void {
  ruralCollectedThisCycleByMarket.clear();
}

/** Total cash in the rural household purses of State `stateId`, by its share of each Market's countryside. */
export function getStateRuralHouseholdWealth(stateId: number): number {
  let total = 0;
  for (const market of getMarkets()) {
    const share = getStateRuralPopulationShare(stateId, market);
    if (share > 0) total += Math.max(0, getRuralHouseholdWealth(market)) * share;
  }
  return rn(total, 2);
}

/**
 * Debits up to `amount` of State `stateId`'s rural household cash, spread proportionally across
 * every Market whose catchment includes land this State owns — each Market debited only by this
 * State's own population share of it, so a catchment split across a border leaves the other
 * state's share untouched. Returns the amount actually collected.
 */
export function drawStateRuralHouseholdWealth(stateId: number, amount: number): number {
  if (!(amount > 0)) return 0;
  const entries = getMarkets()
    .map(market => {
      const share = getStateRuralPopulationShare(stateId, market);
      const alreadyCollected = ruralCollectedThisCycleByMarket.get(market.i) ?? 0;
      const baseline = getRuralHouseholdWealth(market) + alreadyCollected;
      return { market, share, wealth: baseline * share };
    })
    .filter(entry => entry.share > 0 && entry.wealth > 0);
  const total = entries.reduce((sum, entry) => sum + entry.wealth, 0);
  if (total <= 0) return 0;

  const scale = Math.min(amount, total) / total;
  let collected = 0;
  for (const { market, wealth } of entries) {
    const debited = debitRuralHouseholdWealth(market, rn(wealth * scale, 2), "household.stateDraw");
    collected += debited;
    if (debited > 0) {
      ruralCollectedThisCycleByMarket.set(market.i, (ruralCollectedThisCycleByMarket.get(market.i) ?? 0) + debited);
    }
  }
  return rn(collected, 2);
}

/**
 * A capital's population counts this many times over when a State's payroll is spread across its
 * towns: the court, chancery and garrison headquarters sit there. docs/plan/initial-wealth-calibration.md §5.2.
 */
export const CAPITAL_PAYROLL_WEIGHT = 3;

/**
 * Pays public money out as wages and purchases where the State's people live: clerks, judges and
 * soldiers in its towns (the capital weighted up), carters and labourers in its countryside. Before
 * this, administration and troop upkeep left the economy entirely, so households drained into the
 * treasury and never refilled. Returns the amount placed (0 when the State has no towns; the
 * caller's money then leaves the economy as before).
 */
export function payStateHouseholds(
  stateId: number,
  amount: number,
  channel = "household.statePay",
  capitalWeight = CAPITAL_PAYROLL_WEIGHT
): number {
  if (!(amount > 0) || !Number.isFinite(amount) || !isEconomyContextReady()) return 0;
  const burgs = getStateBurgs(stateId);
  if (!burgs.length) return 0;
  const capitalId = getWorldContext().pack.states?.[stateId]?.capital;
  const townWeight = (burg: Burg) => Math.max(0, burg.population ?? 0) * (burg.i === capitalId ? capitalWeight : 1);
  const townTotal = burgs.reduce((sum, burg) => sum + townWeight(burg), 0);
  // A market founded this cycle has no farm purse yet; paying its share there lost the money.
  const ruralByMarket = getMarkets()
    .filter(market => market.foodLedger)
    .map(market => ({ market, rural: getStateRuralPopulation(stateId, market) }))
    .filter(entry => entry.rural > 0);
  const ruralTotal = ruralByMarket.reduce((sum, entry) => sum + entry.rural, 0);
  const total = townTotal + ruralTotal;
  if (!(total > 0)) {
    for (const burg of burgs) creditHouseholdWealth(burg.i, rn(amount / burgs.length, 2), channel);
    return amount;
  }
  for (const { market, rural } of ruralByMarket)
    creditRuralHouseholdWealth(market, rn((amount * rural) / total, 2), channel);
  for (const burg of burgs) {
    const weight = townWeight(burg);
    if (weight > 0) creditHouseholdWealth(burg.i, rn((amount * weight) / total, 2), channel);
  }
  return amount;
}

/** Money spent in one town (a character's living costs): it reaches that town's households. */
export function spendInBurg(burgId: number | undefined, amount: number): boolean {
  if (!burgId || !(amount > 0) || !isEconomyContextReady()) return false;
  const burg = getWorldContext().pack.burgs?.[burgId];
  if (!burg?.i || burg.removed) return false;
  creditHouseholdWealth(burgId, amount, "household.spendInBurg");
  return true;
}

/** Share of the cash above that buffer spent each month in the town. */
export const URBAN_HOUSEHOLD_SPEND_SHARE = 0.2;

/**
 * A town's household cash above the reserve it keeps for food and fuel: what it can spend on trades,
 * services and the market's drinks and foods (docs/plan/market-goods-settlement.md §2.1). The reserve
 * is `urbanHouseholdReserveMonths` of its essentials at today's prices (docs/plan/town-household-reserve.md):
 * the old fixed coin buffer (the start profile's cash) was about 10 months of food at the start prices
 * and 5 once grain had doubled, so it shrank as prices rose.
 */
export function getUrbanHouseholdSpendable(burg: Burg): number {
  const market = burg.market ? getMarkets().find(candidate => candidate?.i === burg.market) : undefined;
  const monthly = market ? getBurgMonthlyFoodBill(burg, market) + getBurgAverageMonthlyFuelCost(burg, market) : 0;
  const buffer = monthly * getMarketSettings().urbanHouseholdReserveMonths;
  return Math.max(0, getHouseholdWealth(burg.i) - buffer);
}

/**
 * Town households spend cash above their buffer on local trades and services (bakers' bread aside:
 * clothes, repairs, carting, ale, rent). That spending is the town's business income, credited to
 * `burg.treasury`, which pays local works and remits to the State. Without it, wages paid into a
 * town only piled up. docs/plan/initial-wealth-calibration.md §5.2.
 */
export function spendUrbanHouseholdSurplus(): number {
  if (!isEconomyContextReady()) return 0;
  const { pack } = getWorldContext();
  let spent = 0;
  for (const burg of pack.burgs ?? []) {
    if (!burg?.i || burg.removed) continue;
    const excess = getUrbanHouseholdSpendable(burg);
    if (!(excess > 0)) continue;
    const amount = debitHouseholdWealth(burg.i, rn(excess * URBAN_HOUSEHOLD_SPEND_SHARE, 2), "household.urbanSurplus");
    if (!(amount > 0)) continue;
    postBurgCash(burg, amount, "household.urbanSpend");
    spent += amount;
  }
  return rn(spent, 2);
}

/** Share of a market's rural purse its farm families spend each month in the market's towns. */
export const RURAL_HOUSEHOLD_TOWN_SPEND_SHARE = 0.05;

/**
 * Share of farm families' town spending the town keeps as market dues, tolls and excise; the rest
 * is the earnings of the townspeople who made and sold the goods (docs/plan/farm-labour-calibration.md §11).
 */
export const RURAL_TOWN_SPEND_DUES_SHARE = 0.25;

/**
 * Farm families buy what the farm does not make — salt, tools, cloth, pots, the smith, the miller,
 * the fair — in their market's towns (docs/plan/craft-wage-subsistence-scale.md §9). Most of the
 * money is the earnings of the town's artisans, shopkeepers and carters and goes to its households;
 * the dues share goes to `burg.treasury`. Split by town population. Crediting all of it to the
 * treasury left it there until the annual surplus sweep, while town households ran out of food money.
 */
/** Most of its purse farm families spend in town in one month, whatever the rule. */
const RURAL_TOWN_SPEND_MAX_SHARE = 0.5;

/** Farm families' monthly town need in coins: the per-head need at today's local wage level, or in the staple. */
function getRuralTownNeed(market: Market, purse: number): number {
  const ledger = market.foodLedger!;
  const people = getMarketRuralPopulation(getWorldContext(), market.i);
  const wage = getSubsistenceWage(market);
  if (!(people > 0) || !(wage > 0)) return 0;
  const { ruralTownNeedStapleKg, ruralTownServices } = getMarketSettings();
  if (ruralTownNeedStapleKg > 0)
    return (people * (ruralTownNeedStapleKg / WAIN_KG) * getLocalStaplePrice(market) * ruralTownServices) / 12;
  // A purse spent to nothing before the need was first asked for would leave the country without a need in town for
  // good, and the towns without their main income: the need is then that of the purse the families began with.
  let perHead = ledger.ruralTownNeedPerHead ?? 0;
  if (!(perHead > 0)) {
    const basis = purse > 0 ? purse : seedRuralHouseholdWealth(market);
    perHead = (basis * RURAL_HOUSEHOLD_TOWN_SPEND_SHARE) / (people * wage);
    ledger.ruralTownNeedPerHead = perHead;
  }
  return perHead * ruralTownServices * people * wage;
}

/**
 * What a market's farm families spend this month in its towns, goods from its stock included
 * (docs/plan/rural-town-spending.md §4.2): their need × (purse ÷ reserve)^ε, ε by which side of the
 * reserve the purse is on, at most half the purse. `purseShare` keeps the old fixed share.
 */
export function getRuralTownSpend(market: Market): number {
  if (!market.foodLedger) return 0;
  const purse = Math.max(0, ensureRuralHouseholdWealthSeeded(market));
  const settings = getMarketSettings();
  if (settings.ruralTownSpending === "purseShare") return purse * RURAL_HOUSEHOLD_TOWN_SPEND_SHARE;
  const need = getRuralTownNeed(market, purse);
  if (!(need > 0) || !(purse > 0)) return 0;
  const ratio = purse / (need * settings.ruralPurseMonths);
  const elasticity = ratio >= 1 ? settings.ruralSpendElasticityAbove : settings.ruralSpendElasticityBelow;
  return Math.min(purse * RURAL_TOWN_SPEND_MAX_SHARE, need * pow(ratio, elasticity));
}

/**
 * Opens this month's town budget for the goods farm families buy from the market's stock (the
 * household goods of foodProcessingLedger.ts, footwear), once a month; returns what is left of the
 * goods' part. The goods take at most `1 − ruralTownPaymentShare` of the budget: bought first from
 * the whole of it, they left nothing for the towns where the purse was thin, and the payments to the
 * towns are most of the town households' income (docs/plan/rural-town-payment-share.md).
 */
export function openRuralTownBudget(market: Market): number {
  const ledger = market.foodLedger;
  if (ledger && ledger.ruralTownBudget === undefined && getMarketSettings().ruralTownSpending === "need") {
    ledger.ruralTownBudget = getRuralTownSpend(market);
    ledger.ruralTownGoodsPaid = 0;
  }
  return peekRuralTownGoodsBudget(market);
}

/**
 * What openRuralTownBudget would return now, without opening the month's budget: for an estimate made before the
 * households buy, such as the farms' tools in the smiths' floor (farmToolsDemand.ts).
 */
export function peekRuralTownGoodsBudget(market: Market): number {
  const ledger = market.foodLedger;
  const goodsShare = 1 - getMarketSettings().ruralTownPaymentShare;
  if (ledger?.ruralTownBudget !== undefined)
    return Math.max(0, ledger.ruralTownBudget * goodsShare - (ledger.ruralTownGoodsPaid ?? 0));
  const budget = getRuralTownSpend(market);
  return ledger && getMarketSettings().ruralTownSpending === "need" ? budget * goodsShare : budget;
}

/** Records what the household goods took of this month's town budget. */
export function recordRuralTownGoodsPaid(market: Market, paid: number): void {
  if (market.foodLedger?.ruralTownBudget === undefined || !(paid > 0)) return;
  market.foodLedger.ruralTownGoodsPaid = (market.foodLedger.ruralTownGoodsPaid ?? 0) + paid;
}

/** The rest of this month's town budget after the household goods; clears the budget. */
function takeRuralTownBudgetLeft(market: Market): number {
  const ledger = market.foodLedger!;
  const budget = ledger.ruralTownBudget ?? getRuralTownSpend(market);
  const left = Math.max(0, budget - (ledger.ruralTownGoodsPaid ?? 0));
  delete ledger.ruralTownBudget;
  delete ledger.ruralTownGoodsPaid;
  return left;
}

export function spendRuralHouseholdsInTowns(): number {
  if (!isEconomyContextReady()) return 0;
  const { pack } = getWorldContext();
  const townsByMarket = new Map<number, Burg[]>();
  for (const burg of pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market || !((burg.population ?? 0) > 0)) continue;
    const towns = townsByMarket.get(burg.market) ?? [];
    towns.push(burg);
    townsByMarket.set(burg.market, towns);
  }
  let spent = 0;
  for (const market of getMarkets()) {
    const towns = townsByMarket.get(market.i);
    if (!towns?.length) continue;
    if (!market.foodLedger) continue;
    const amount = debitRuralHouseholdWealth(market, rn(takeRuralTownBudgetLeft(market), 2), "household.ruralInTowns");
    if (!(amount > 0)) continue;
    const population = towns.reduce((sum, burg) => sum + (burg.population ?? 0), 0);
    for (const burg of towns) {
      const share = (amount * (burg.population ?? 0)) / population;
      const dues = rn(share * RURAL_TOWN_SPEND_DUES_SHARE, 2);
      postBurgCash(burg, dues, "household.ruralTownDues");
      creditHouseholdWealth(burg.i, rn(share - dues, 2), "household.ruralInTowns");
    }
    spent = rn(spent + amount, 2);
  }
  return spent;
}

/** Spreads a market's wage bill over its member towns by population; false when it has none. */
/**
 * Pays a market's surplus wages in its towns, by town population, and in its countryside, by rural
 * population times `ruralWeight`. Returns false when there is no one to pay.
 */
function payMarketWages(
  market: Market,
  towns: Burg[] | undefined,
  townPopulation: number,
  ruralPopulation: number,
  ruralWeight: number,
  amount: number
): boolean {
  const rural = market.foodLedger ? Math.max(0, ruralPopulation) * Math.max(0, ruralWeight) : 0;
  const town = towns?.length ? Math.max(0, townPopulation) : 0;
  const total = town + rural;
  if (!(total > 0) || !(amount > 0)) return false;
  if (rural > 0) creditRuralHouseholdWealth(market, rn((amount * rural) / total, 2), "household.marketWages");
  if (town > 0)
    for (const burg of towns!)
      creditHouseholdWealth(burg.i, rn((amount * (burg.population ?? 0)) / total, 2), "household.marketWages");
  return true;
}

/** Share of a market's cash above its reserve paid out each month. */
export const MARKET_SURPLUS_PAYOUT_SHARE = 0.2;

/**
 * A market's margin (retail minus farmgate) used to pile up in `marketTreasury.balance` with no
 * outlet. Above an operating reserve it is now paid out (docs/plan/initial-wealth-calibration.md
 * §5.2): profit to the market's merchants, and the wages of the grain dealers, measurers, porters
 * and carters in every member town, by town population — the grain is sold where people live, so
 * this work grows with the town (docs/plan/farm-labour-calibration.md §12). It used to go to the
 * centre town alone. The countryside's carters, threshers and hay hands are paid too, by rural
 * population (Simulation settings `surplusRuralWeight`): the margin is made on grain and hay bought
 * from the farms, and with the towns alone it never went back (docs/analytics/hay-trade-modes-20261101.md §8).
 */
export function payOutMarketSurplus(creditMerchant: (characterId: number, amount: number) => boolean): number {
  if (!isEconomyContextReady()) return 0;
  const { pack } = getWorldContext();
  const profile = getEconomyStartProfile(getWorldContext().options ?? {});
  const memberPopulation = new Map<number, number>();
  const memberTowns = new Map<number, Burg[]>();
  for (const burg of pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    memberPopulation.set(burg.market, (memberPopulation.get(burg.market) ?? 0) + (burg.population ?? 0));
    if ((burg.population ?? 0) > 0) memberTowns.set(burg.market, [...(memberTowns.get(burg.market) ?? []), burg]);
  }
  const ruralPopulation = getRuralPopulationByMarket(getMarketCellColumn());
  const { surplusRuralWeight, surplusReserveFactor, harvestReserveMonths, merchantProfitShare, merchantProfitUse } =
    getMarketSettings();
  const total = { paid: 0 };
  // Open-account cargo on its way is paid for on arrival; that cash is not surplus (§12).
  const openAccount = isLongDistanceTradeEnabled() ? getOpenAccountCommitments() : null;
  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    if (!treasury) continue;
    // Salt bought on credit is owed to the works and repaid from this cash (salt-supply-calibration.md §3.4).
    const saltOwed = sumClaims(treasury, ["salt"]);
    // Sold consigned craft goods owed to member towns are not market surplus.
    const craftOwed = Object.values(craftClaims(treasury) ?? {}).reduce(
      (sum, byGood) => sum + Object.values(byGood).reduce((inner, [, worth]) => inner + Math.max(0, worth), 0),
      0
    );
    const reserve =
      (memberPopulation.get(market.i) ?? 0) * profile.burgTreasuryPerPopulation * surplusReserveFactor +
      getHarvestCashReserve(treasury, getEconomicMonth(), harvestReserveMonths) +
      (openAccount?.get(market.i) ?? 0) +
      saltOwed +
      craftOwed;
    // The farms, then the merchant houses, are repaid before the market keeps a reserve (payables.ts).
    settlePayables(market, { phase: "surplusPayout", total });
    const excess = treasury.balance - reserve;
    if (!(excess > 0)) continue;
    // Part of the cash above the reserve goes into the market's own house while it is short of
    // capital, before the payout (long-distance-merchant-reach-capital.md §5.2).
    const invested = MerchantTradeCapital.investFromMarket(market, rn(excess * MARKET_TRADE_INVEST_SHARE, 2));
    const payout = rn((excess - invested) * MARKET_SURPLUS_PAYOUT_SHARE, 2);
    const merchants = [market.managerCharacterId, ...(market.rivalCharacterIds ?? [])].filter(
      (id): id is number => typeof id === "number"
    );
    // The merchants' profit (Simulation settings `merchantProfitShare`). Kept as wealth, it sat
    // under their years of reserve and left the towns and countryside; as a stake in their own
    // house it goes back out through its trade, and what the house does not want is paid as wages
    // (docs/analytics/hay-trade-modes-20261101.md §12).
    let profit = merchants.length ? rn(payout * merchantProfitShare, 2) : 0;
    if (profit > 0) {
      const each = rn(profit / merchants.length, 2);
      profit = 0;
      for (const id of merchants) {
        if (merchantProfitUse === "wealth") {
          if (creditMerchant(id, each)) profit = rn(profit + each, 2);
        } else if (creditMerchant(id, 0)) {
          profit = rn(profit + MerchantTradeCapital.investFromCharacter(market, id, each), 2);
        }
      }
    }
    const local = rn(payout - profit, 2);
    if (
      !payMarketWages(
        market,
        memberTowns.get(market.i),
        memberPopulation.get(market.i) ?? 0,
        ruralPopulation.get(market.i) ?? 0,
        surplusRuralWeight,
        local
      )
    ) {
      if (!(profit > 0)) continue;
      postMarketCash(treasury, -profit, "market.surplusPayout");
      total.paid = rn(total.paid + profit, 2);
      continue;
    }
    postMarketCash(treasury, -payout, "market.surplusPayout");
    total.paid = rn(total.paid + payout, 2);
  }
  return total.paid;
}
