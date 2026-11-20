/**
 * The coin people hold when the map is made, scaled by Simulation settings `startMoneyScale`
 * (docs/plan/start-money-scale.md). England held about 2.2–8 months of its output in coin around 1300
 * (docs/analytics/money-1300-20261121.md); the default gives about 2.1. Applied once per world, at its first
 * month: a later change of the setting leaves an advanced world's money as it is.
 */
import { getMarketSettings } from "../../../simulation/marketSettings";
import { getEconomySlice, getWorldContext } from "../context/economyApi";
import { getGuildChapters, getGuildKnowledgeStocks } from "../context/knowledge";
import { getBurgMarketLedgers, getMarkets } from "../context/trade";
import { isUnadvancedWorld } from "./worldBirthHerds";

/** Saved in the economy slice: "pending" until the first month, then the scale applied (1 for none). */
export const START_MONEY_KEY = "startMoneyScale";

/**
 * Multiplies every holder's coin by `scale`: state treasuries, purses and departments, town treasuries
 * and households, guilds, market treasuries (balance, escrow and merchants' uncommitted capital) and
 * rural households. Debts are not coin and stay. Characters' personal cash, about 2% of the money, is
 * left as it is: its pools are cumulative sums by ordinal.
 */
export function scaleHeldMoney(scale: number): void {
  if (!(scale > 0) || scale === 1) return;
  const world = getWorldContext();
  for (const state of world.pack.states ?? []) {
    if (!state?.i || state.removed) continue;
    if (state.treasury) state.treasury *= scale;
    if (state.householdPurse) state.householdPurse *= scale;
    const departments = state.departmentBalances as Record<string, number> | undefined;
    for (const key of Object.keys(departments ?? {})) departments![key] *= scale;
  }
  for (const burg of world.pack.burgs ?? []) if (burg?.i && !burg.removed && burg.treasury) burg.treasury *= scale;
  for (const ledger of getBurgMarketLedgers()) if (ledger.householdWealth) ledger.householdWealth *= scale;
  for (const stock of getGuildKnowledgeStocks()) if (stock.treasury) stock.treasury *= scale;
  // Chapters carry a treasury only where a guild hall keeps its own funds.
  for (const chapter of getGuildChapters() as { treasury?: number }[]) if (chapter.treasury) chapter.treasury *= scale;
  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    if (treasury) {
      treasury.balance *= scale;
      if (treasury.tradeEscrow) treasury.tradeEscrow *= scale;
      if (treasury.tradeWorkingCapital) {
        // The locked part is already promised to cargo in flight.
        const locked = treasury.tradeCapitalPaid ? 0 : Math.max(0, treasury.tradeCapitalLocked ?? 0);
        treasury.tradeWorkingCapital = locked + (treasury.tradeWorkingCapital - locked) * scale;
      }
    }
    if (market.foodLedger?.ruralHouseholdWealth) market.foodLedger.ruralHouseholdWealth *= scale;
  }
}

const PENDING = "pending";

/**
 * On generation or load: a world not yet advanced waits for its first month to take the setting, so
 * it can be changed until then; a world already advanced keeps the money it has.
 */
export function settleStartMoney(): void {
  const slice = getEconomySlice();
  if (!slice || slice[START_MONEY_KEY] !== undefined) return;
  slice[START_MONEY_KEY] = isUnadvancedWorld() ? PENDING : 1;
}

/** At the first month, before anything spends: scales the start money once. Returns true when it scaled. */
export function applyPendingStartMoney(): boolean {
  const slice = getEconomySlice();
  if (!slice || slice[START_MONEY_KEY] !== PENDING) return false;
  const scale = getMarketSettings().startMoneyScale;
  slice[START_MONEY_KEY] = scale;
  if (scale === 1) return false;
  scaleHeldMoney(scale);
  return true;
}
