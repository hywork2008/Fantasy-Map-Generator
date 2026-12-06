/**
 * The coin people hold when the map is made, scaled by the generation option `startMoneyScale`
 * (docs/plan/start-money-scale.md). England held about 2.2–8 months of its output in coin around 1300
 * (docs/analytics/money-1300-20261121.md); the default gives about 2.1. Applied once, at the end of a new
 * map's economy generation; loaded maps keep the money they were saved with.
 */

import { getWorldContext } from "@/extensions/economy/context/economyApi";
import { getGuildChapters, getGuildKnowledgeStocks } from "@/extensions/economy/context/knowledge";
import { getBurgMarketLedgers, getMarkets } from "@/extensions/economy/context/trade";
import { normalizeStartMoneyScale } from "@/utils/moneyScale";
import {
  setBurgCash,
  setDepartmentCash,
  setGuildCash,
  setMarketCash,
  setRuralHouseholdCash,
  setStateCash,
  setStatePurseCash,
  setTradeCapital,
  setTradeEscrow,
  setUrbanHouseholdCash
} from "./accounts";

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
    if (state.treasury) setStateCash(state, state.treasury * scale, "startMoney.scale");
    if (state.householdPurse) setStatePurseCash(state, state.householdPurse * scale, "startMoney.scale");
    const departments = state.departmentBalances as Record<string, number> | undefined;
    for (const key of Object.keys(departments ?? {}))
      setDepartmentCash(departments!, key, departments![key] * scale, "startMoney.scale");
  }
  for (const burg of world.pack.burgs ?? [])
    if (burg?.i && !burg.removed && burg.treasury) setBurgCash(burg, burg.treasury * scale, "startMoney.scale");
  for (const ledger of getBurgMarketLedgers())
    if (ledger.householdWealth) setUrbanHouseholdCash(ledger, ledger.householdWealth * scale, "startMoney.scale");
  for (const stock of getGuildKnowledgeStocks())
    if (stock.treasury) setGuildCash(stock, stock.treasury * scale, "startMoney.scale");
  // Chapters carry a treasury only where a guild hall keeps its own funds.
  for (const chapter of getGuildChapters() as { treasury?: number }[]) if (chapter.treasury) chapter.treasury *= scale;
  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    if (treasury) {
      setMarketCash(treasury, treasury.balance * scale, "startMoney.scale");
      if (treasury.tradeEscrow) setTradeEscrow(treasury, treasury.tradeEscrow * scale, "startMoney.scale");
      if (treasury.tradeWorkingCapital) {
        // The locked part is already promised to cargo in flight.
        const locked = treasury.tradeCapitalPaid ? 0 : Math.max(0, treasury.tradeCapitalLocked ?? 0);
        setTradeCapital(treasury, locked + (treasury.tradeWorkingCapital - locked) * scale, "startMoney.scale");
      }
    }
    if (market.foodLedger?.ruralHouseholdWealth)
      setRuralHouseholdCash(market.foodLedger, market.foodLedger.ruralHouseholdWealth * scale, "startMoney.scale");
  }
}

/** At the end of a new map's economy generation: scales the start money by the world's option. */
export function settleStartMoney(): void {
  scaleHeldMoney(normalizeStartMoneyScale(getWorldContext().options?.startMoneyScale));
}
