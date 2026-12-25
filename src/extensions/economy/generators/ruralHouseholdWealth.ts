/**
 * The farm families' purse at each market: its start, and every credit and debit of it.
 * What the families earn, need and spend is worked out in householdWealth.ts and its callers.
 */

import { getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { setRuralHouseholdCash } from "./accounts";
import { getEconomyStartProfile } from "./economyStartMode";
import type { Market } from "./marketTypes";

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
export function seedRuralHouseholdWealth(market: Market): number {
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

export function ensureRuralHouseholdWealthSeeded(market: Market): number {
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
