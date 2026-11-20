/**
 * Multiplies every holder's coin once, for the money-stock trial (docs/analytics/money-1300-20261121.md §5):
 * state treasuries, purses and departments, town treasuries, town households, guilds, market treasuries
 * (balance and escrow), merchants' uncommitted working capital, rural households, and each state's mint
 * circulation (the legacy price level reads it). Debts (rural grain payables, trade and salt payables) are
 * not coin and stay. Characters' personal cash (about 2% of the money) is left out: its pools are prefix
 * sums by ordinal.
 */
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgMarketLedgers, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getGuildChapters, getGuildKnowledgeStocks } from "../../../src/extensions/economy/context/knowledge";
import { getMintLedgers } from "../../../src/extensions/economy/context/fiscal";

export function scaleMoney(k: number): void {
  if (!(k > 0) || k === 1) return;
  const world = getWorldContext();
  for (const st of world.pack.states as { i?: number; removed?: boolean; treasury?: number; householdPurse?: number; departmentBalances?: Record<string, number> }[]) {
    if (!st?.i || st.removed) continue;
    if (st.treasury) st.treasury *= k;
    if (st.householdPurse) st.householdPurse *= k;
    for (const key of Object.keys(st.departmentBalances ?? {})) st.departmentBalances![key] *= k;
  }
  for (const b of world.pack.burgs as { i?: number; removed?: boolean; treasury?: number }[])
    if (b?.i && !b.removed && b.treasury) b.treasury *= k;
  for (const l of getBurgMarketLedgers()) if (l.householdWealth) l.householdWealth *= k;
  for (const g of getGuildKnowledgeStocks()) if (g.treasury) g.treasury *= k;
  for (const c of getGuildChapters() as { treasury?: number }[]) if (c.treasury) c.treasury *= k;
  for (const m of getMarkets()) {
    const t = m.marketTreasury;
    if (t) {
      t.balance *= k;
      if (t.tradeEscrow) t.tradeEscrow *= k;
      // Only the uncommitted part: the locked part is already promised to cargo in flight.
      if (t.tradeWorkingCapital) {
        const locked = t.tradeCapitalPaid ? 0 : Math.max(0, t.tradeCapitalLocked ?? 0);
        t.tradeWorkingCapital = locked + (t.tradeWorkingCapital - locked) * k;
      }
    }
    if (m.foodLedger?.ruralHouseholdWealth) m.foodLedger.ruralHouseholdWealth *= k;
  }
  for (const ledger of getMintLedgers()) ledger.circulation *= k;
}
