/**
 * Every money account's balance, summed by account kind (docs/plan/economy/advance-time-economy-pipeline.md §4.3).
 *
 * Read at two points with a money ledger attached between them (accounts.ts startMoneyFlowTotals), each kind's
 * change must equal what the ledger received for it: a write of money that does not go through accounts.ts shows as
 * the difference. Removed States and towns are counted too: removing one moves no money.
 *
 * Not accounts: a State's credit pool (the lenders' limit; the coin is the capital market's cash), capital locked in
 * cargo, claims (payables, debts), and a guild chapter's treasury (no writer but the start money scaling).
 */
import {
  getSimulationCharacters,
  hasCharactersContext,
  peekSimulationCharacters
} from "@/extensions/characters/charactersContext";
import { getWorldContext } from "@/extensions/economy/context/economyApi";
import { getGuildKnowledgeStocks } from "@/extensions/economy/context/knowledge";
import { getBurgMarketLedgers, getMarkets } from "@/extensions/economy/context/trade";
import type { AccountKind } from "./accounts";
import { readPersonalCash } from "./personalCash";
import { poolBalance } from "./personalCashLedger";
import { getLordPurses } from "./rightsOwnership";

export type MoneyBalances = Record<Exclude<AccountKind, "external">, number>;

const finite = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * Money held by every account kind. `observe: true` reads without changing the world (the settlement report):
 * Characters not yet bound to a cash account are counted by their own wealth and are not bound here.
 */
export function readMoneyBalances({ observe = false }: { readonly observe?: boolean } = {}): MoneyBalances {
  const out: MoneyBalances = {
    market: 0,
    burg: 0,
    state: 0,
    urbanHousehold: 0,
    ruralHousehold: 0,
    character: 0,
    guild: 0,
    statePurse: 0,
    department: 0,
    tradeCapital: 0,
    tradeEscrow: 0,
    lordPurse: 0
  };
  const add = (kind: keyof MoneyBalances, value: unknown) => {
    out[kind] += finite(value);
  };
  const { pack } = getWorldContext();
  for (const state of pack.states ?? []) {
    if (!state?.i) continue;
    add("state", state.treasury);
    add("statePurse", state.householdPurse);
    for (const value of Object.values(state.departmentBalances ?? {})) add("department", value);
  }
  for (const burg of pack.burgs ?? []) if (burg?.i) add("burg", burg.treasury);
  for (const ledger of getBurgMarketLedgers()) add("urbanHousehold", ledger.householdWealth);
  for (const market of getMarkets()) {
    add("market", market.marketTreasury?.balance);
    add("tradeCapital", market.marketTreasury?.tradeWorkingCapital);
    add("tradeEscrow", market.marketTreasury?.tradeEscrow);
    add("ruralHousehold", market.foodLedger?.ruralHouseholdWealth);
  }
  for (const guild of getGuildKnowledgeStocks()) add("guild", guild.treasury);
  for (const value of Object.values(getLordPurses())) add("lordPurse", value);

  // A Character bound to a personal cash account reads its wealth from it: count the accounts and the role pools
  // once, and the wealth of a Character without an account.
  const personal = readPersonalCash();
  let cents = 0;
  for (const account of Object.values(personal?.accounts ?? {})) cents += account.balance;
  for (const pool of Object.values(personal?.pools ?? {})) cents += poolBalance(pool);
  out.character = cents / 100;
  if (hasCharactersContext())
    for (const character of observe ? peekSimulationCharacters() : getSimulationCharacters()) {
      if (character.cashAccountId && personal?.accounts[character.cashAccountId]) continue;
      add("character", character.wealth);
    }
  return out;
}
