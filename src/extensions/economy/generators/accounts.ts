/**
 * The economy's money accounts (docs/plan/economy/advance-time-economy-pipeline.md §4.3, Phase 3).
 *
 * Every write of an account's money goes through a function here, so a move of money is one call that a ledger
 * can see. The migration runs one account kind at a time (market cash first); `npm run lint:money-writes` lists
 * the files that still write a balance directly and must only shrink.
 *
 * The functions keep each call site's arithmetic exactly (the refactor must not change a number):
 * - postMarketCash(t, delta, channel, digits) writes rn(balance + delta, digits), or balance + delta with digits null.
 *   A site that wrote rn(balance - x, d) passes -x: IEEE subtraction is addition of the negation, so the result is
 *   the same bit for bit. Math.round(x * 100) / 100 is rn(x, 2).
 * - setMarketCash(t, next, channel) writes a value the site computed itself, for writes that are not one rounded
 *   addition (a clamp at zero, two terms added in a set order, no rounding).
 *
 * - postBurgCash / setBurgCash do the same for a town's treasury (`burg.treasury`). A missing treasury counts as 0
 *   (`burg.treasury || 0`). Sites wrote `?? 0`, `|| 0` or nothing; the three differ only when the treasury is NaN
 *   or missing where the site assumed it set, a state already broken, which now reads as 0.
 * - postStateCash / setStateCash do the same for a state's treasury (`state.treasury`), with the same rule for a
 *   missing treasury. A foreign creditor, a bond buyer, a conqueror and a salt importer are states too.
 *
 * - postGuildCash / setGuildCash do the same for a domain guild's private treasury (`GuildKnowledgeStock.treasury`),
 *   with the same rule for a missing treasury.
 * - postPersonalCash / setPersonalCash write a personal cash account (`PersonalCashAccount.balance`), which counts
 *   whole cents: the delta is an integer, so the sum is exact and needs no rounding. The ledger gets the change in
 *   money (cents / 100). A role's not yet appointed people hold their cash in a pool written by the range arithmetic
 *   of personalCashLedger.ts; postPersonalPoolCash reports that change, which the range code computes itself.
 * - postCharacterCash / setCharacterCash write a Character's money (`character.wealth`), with the same rounding as a
 *   town. A Character bound to a personal cash account (personalCash.ts) has `wealth` as an accessor onto the
 *   account: the write goes to the account in cents (writeBoundCharacterCash) and posts once under the caller's
 *   channel. A write to `wealth` outside these functions (the Characters extension, which does not depend on the
 *   economy) still reaches a bound account and posts as `character.wealth`.
 * - postUrbanHouseholdCash / setUrbanHouseholdCash write a town's household purse (`BurgMarketLedger.householdWealth`)
 *   and postRuralHouseholdCash / setRuralHouseholdCash a market's farm households' purse
 *   (`FoodLedger.ruralHouseholdWealth`), with the same rounding as a town and the same rule for a missing purse.
 *   Most callers go through burgMarketLedgers.ts's credit/debitHouseholdWealth and householdWealth.ts's
 *   credit/debitRuralHouseholdWealth, which take the channel.
 * - postStatePurseCash / setStatePurseCash write a ruler's household purse (`state.householdPurse`), and
 *   postDepartmentCash / setDepartmentCash one department's purse (`state.departmentBalances[key]`), with the same
 *   rounding as a town and the same rule for a missing purse.
 * - postTradeCapital / setTradeCapital write a market's merchants' trading capital
 *   (`MarketTreasury.tradeWorkingCapital`), and postTradeEscrow / setTradeEscrow / dropTradeEscrow the cash a buying
 *   market's merchants put up for cargo on the way (`MarketTreasury.tradeEscrow`). Capital locked in cargo
 *   (`tradeCapitalLocked`) is not cash and has no account.
 * - postLordPurseCash / setLordPurseCash write an undetailed lord's, province's or parish's purse
 *   (rightsOwnership.ts getLordPurses()[key]). A State's credit pool (`creditPoolBalance`) is the lenders' limit, not
 *   coin (the coin is the capital market's cash, written alongside), and has no account.
 *
 * With no ledger attached (normal play) a post is only the arithmetic. A ledger (measurement, tests) receives each
 * change as `after - before` with the account kind, the channel, and the `measureTickStep` label it ran under.
 */
import type { Burg, State } from "@/extensions/hostTypes";
import { rn, setTickStepObserver, type TickStepObserver } from "@/extensions/hostUtils";
import type { GuildKnowledgeStock } from "./guildKnowledgeTypes";
import type { MarketTreasury } from "./marketTypes";
import type { PersonalCashAccount } from "./personalCashLedger";

/** A state's treasury holder. Narrower than State so a caller typed `{ i, treasury? }` can pay too. */
type StateTreasury = Pick<State, "treasury">;

/** A town's household purse holder (BurgMarketLedger). */
type UrbanHouseholdPurse = { householdWealth?: number };

/** A market's farm households' purse holder (FoodLedger). */
type RuralHouseholdPurse = { ruralHouseholdWealth?: number };

/** A ruler's household purse holder (State). */
type StatePurse = { householdPurse?: number };

/** A Character's money holder. Narrower than Character so a caller typed `{ wealth? }` can pay too. */
type CharacterCash = { wealth?: number };

/** The one place a market's balance is written (MarketTreasury.balance is readonly everywhere else). */
type WritableTreasury = { balance: number };

export type AccountKind =
  | "market"
  | "burg"
  | "state"
  | "urbanHousehold"
  | "ruralHousehold"
  | "character"
  | "guild"
  | "statePurse"
  | "department"
  | "tradeCapital"
  | "tradeEscrow"
  | "lordPurse"
  | "external";

/** Receives every change of an account's money while attached. Must not change the world. */
export interface MoneyLedger {
  post(kind: AccountKind, channel: string, delta: number): void;
}

// Every attached ledger: the one slot (setMoneyLedger) and the listeners (addMoneyLedger), combined; null when none,
// so a post in normal play is the arithmetic.
let ledger: MoneyLedger | null = null;
let slot: MoneyLedger | null = null;
const listeners = new Set<MoneyLedger>();

function rebuild(): void {
  const all = [...(slot ? [slot] : []), ...listeners];
  ledger =
    all.length > 1
      ? {
          post(kind, channel, delta) {
            for (const each of all) each.post(kind, channel, delta);
          }
        }
      : (all[0] ?? null);
}

/** Attaches a ledger (or detaches with null). Ledgers added with addMoneyLedger stay. */
export function setMoneyLedger(next: MoneyLedger | null): void {
  slot = next;
  rebuild();
}

/** Adds a ledger alongside the slot (the monthly settlement report); returns its removal. */
export function addMoneyLedger(listener: MoneyLedger): () => void {
  listeners.add(listener);
  rebuild();
  return () => {
    listeners.delete(listener);
    rebuild();
  };
}

/**
 * Adds `delta` (negative pays out) to a market's cash: balance = rn(balance + delta, digits), unrounded when digits
 * is null. Returns the balance.
 */
export function postMarketCash(
  treasury: MarketTreasury,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = treasury.balance;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  (treasury as WritableTreasury).balance = after;
  if (ledger) ledger.post("market", channel, after - before);
  return after;
}

/**
 * Pays `amount` from one market's cash to another's, each side rounded as postMarketCash (the payer is written
 * first). Both sides post under one channel, so its ledger total is the rounding left between them (near zero).
 */
export function transferMarketCash(
  from: MarketTreasury,
  to: MarketTreasury,
  amount: number,
  channel: string,
  digits: number | null = 2
): void {
  postMarketCash(from, -amount, channel, digits);
  postMarketCash(to, amount, channel, digits);
}

/** Sets a market's cash to a value the caller computed from it (a missing balance counts as 0). Returns the balance. */
export function setMarketCash(treasury: MarketTreasury, next: number, channel: string): number {
  const before = treasury.balance || 0;
  (treasury as WritableTreasury).balance = next;
  if (ledger) ledger.post("market", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a town's treasury: rn(treasury + delta, digits), unrounded when digits is
 * null. A missing treasury counts as 0. Returns the treasury.
 */
export function postBurgCash(burg: Burg, delta: number, channel: string, digits: number | null = 2): number {
  const before = burg.treasury || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  burg.treasury = after;
  if (ledger) ledger.post("burg", channel, after - before);
  return after;
}

/** Sets a town's treasury to a value the caller computed from it (a missing treasury counts as 0). Returns it. */
export function setBurgCash(burg: Burg, next: number, channel: string): number {
  const before = burg.treasury || 0;
  burg.treasury = next;
  if (ledger) ledger.post("burg", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a state's treasury: rn(treasury + delta, digits), unrounded when digits is
 * null. A missing treasury counts as 0. Returns the treasury.
 */
export function postStateCash(state: StateTreasury, delta: number, channel: string, digits: number | null = 2): number {
  const before = state.treasury || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  state.treasury = after;
  if (ledger) ledger.post("state", channel, after - before);
  return after;
}

/** Sets a state's treasury to a value the caller computed from it (a missing treasury counts as 0). Returns it. */
export function setStateCash(state: StateTreasury, next: number, channel: string): number {
  const before = state.treasury || 0;
  state.treasury = next;
  if (ledger) ledger.post("state", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a domain guild's treasury: rn(treasury + delta, digits), unrounded when digits
 * is null. A missing treasury counts as 0. Returns the treasury.
 */
export function postGuildCash(
  guild: GuildKnowledgeStock,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = guild.treasury || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  guild.treasury = after;
  if (ledger) ledger.post("guild", channel, after - before);
  return after;
}

/** Sets a domain guild's treasury to a value the caller computed from it (a missing one counts as 0). Returns it. */
export function setGuildCash(guild: GuildKnowledgeStock, next: number, channel: string): number {
  const before = guild.treasury || 0;
  guild.treasury = next;
  if (ledger) ledger.post("guild", channel, next - before);
  return next;
}

/**
 * Reports a guild's treasury that leaves the economy without a write: the guild is dropped from the list with its
 * money still in it (guildKnowledge.ts, a hall decayed away). Nothing is written.
 */
export function reportGuildCashGone(guild: GuildKnowledgeStock, channel: string): void {
  const held = guild.treasury || 0;
  if (ledger && held) ledger.post("guild", channel, -held);
}

/**
 * Reports a market's cash, trading capital and escrow that leave its treasury without a write: the market is dropped
 * from the list with its treasury (dissolved, its money posted to the absorbing market, or removed). Nothing is
 * written.
 */
export function reportMarketTreasuryGone(treasury: MarketTreasury | undefined, channel: string): void {
  if (!ledger || !treasury) return;
  if (treasury.balance) ledger.post("market", channel, -treasury.balance);
  if (treasury.tradeWorkingCapital) ledger.post("tradeCapital", channel, -treasury.tradeWorkingCapital);
  if (treasury.tradeEscrow) ledger.post("tradeEscrow", channel, -treasury.tradeEscrow);
}

/**
 * Posts money that comes from (negative) or goes to (positive) outside the world, the `external` account
 * (docs/plan/economy/advance-time-economy-pipeline.md §4.3): the other kinds' change plus this sums to 0 over the
 * moves it closes. Nothing is written. The economy's initialization posts what it removed and what it created
 * (economyInitialization.ts).
 */
export function postExternal(delta: number, channel: string): void {
  if (ledger && delta) ledger.post("external", channel, delta);
}

/** Adds `cents` (an integer, negative pays out) to a personal cash account. Returns the balance in cents. */
export function postPersonalCash(account: PersonalCashAccount, cents: number, channel: string): number {
  account.balance += cents;
  if (ledger) ledger.post("character", channel, cents / 100);
  return account.balance;
}

/** Sets a personal cash account to `cents` (an integer). Returns it. */
export function setPersonalCash(account: PersonalCashAccount, cents: number, channel: string): number {
  const before = account.balance;
  account.balance = cents;
  if (ledger) ledger.post("character", channel, (cents - before) / 100);
  return cents;
}

/** Reports a change of a role pool's cash in cents, which personalCashLedger.ts's range arithmetic wrote. */
export function postPersonalPoolCash(cents: number, channel: string): void {
  if (ledger && cents) ledger.post("character", channel, cents / 100);
}

/**
 * Adds `delta` (negative pays out) to a town's household purse: rn(purse + delta, digits), unrounded when digits is
 * null. A missing purse counts as 0. Returns the purse.
 */
export function postUrbanHouseholdCash(
  purse: UrbanHouseholdPurse,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = purse.householdWealth || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  purse.householdWealth = after;
  if (ledger) ledger.post("urbanHousehold", channel, after - before);
  return after;
}

/** Sets a town's household purse to a value the caller computed (a missing purse counts as 0). Returns it. */
export function setUrbanHouseholdCash(purse: UrbanHouseholdPurse, next: number, channel: string): number {
  const before = purse.householdWealth || 0;
  purse.householdWealth = next;
  if (ledger) ledger.post("urbanHousehold", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a market's farm households' purse: rn(purse + delta, digits), unrounded when
 * digits is null. A missing purse counts as 0. Returns the purse.
 */
export function postRuralHouseholdCash(
  purse: RuralHouseholdPurse,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = purse.ruralHouseholdWealth || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  purse.ruralHouseholdWealth = after;
  if (ledger) ledger.post("ruralHousehold", channel, after - before);
  return after;
}

/** Sets a market's farm households' purse to a value the caller computed (a missing purse counts as 0). Returns it. */
export function setRuralHouseholdCash(purse: RuralHouseholdPurse, next: number, channel: string): number {
  const before = purse.ruralHouseholdWealth || 0;
  purse.ruralHouseholdWealth = next;
  if (ledger) ledger.post("ruralHousehold", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a ruler's household purse: rn(purse + delta, digits), unrounded when digits is
 * null. A missing purse counts as 0. Returns the purse.
 */
export function postStatePurseCash(
  state: StatePurse,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = state.householdPurse || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  state.householdPurse = after;
  if (ledger) ledger.post("statePurse", channel, after - before);
  return after;
}

/** Sets a ruler's household purse to a value the caller computed (a missing purse counts as 0). Returns it. */
export function setStatePurseCash(state: StatePurse, next: number, channel: string): number {
  const before = state.householdPurse || 0;
  state.householdPurse = next;
  if (ledger) ledger.post("statePurse", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to one department's purse: rn(purse + delta, digits), unrounded when digits is
 * null. A missing purse counts as 0. Returns the purse.
 */
export function postDepartmentCash<K extends string>(
  balances: Partial<Record<K, number>>,
  key: K,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = balances[key] || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  balances[key] = after;
  if (ledger) ledger.post("department", channel, after - before);
  return after;
}

/** Sets one department's purse to a value the caller computed (a missing purse counts as 0). Returns it. */
export function setDepartmentCash<K extends string>(
  balances: Partial<Record<K, number>>,
  key: K,
  next: number,
  channel: string
): number {
  const before = balances[key] || 0;
  balances[key] = next;
  if (ledger) ledger.post("department", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a market's trading capital: rn(capital + delta, digits), unrounded when digits
 * is null. A missing capital counts as 0. Returns the capital.
 */
export function postTradeCapital(
  treasury: MarketTreasury,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = treasury.tradeWorkingCapital || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  treasury.tradeWorkingCapital = after;
  if (ledger) ledger.post("tradeCapital", channel, after - before);
  return after;
}

/** Sets a market's trading capital to a value the caller computed (a missing capital counts as 0). Returns it. */
export function setTradeCapital(treasury: MarketTreasury, next: number, channel: string): number {
  const before = treasury.tradeWorkingCapital || 0;
  treasury.tradeWorkingCapital = next;
  if (ledger) ledger.post("tradeCapital", channel, next - before);
  return next;
}

/**
 * Adds `delta` (negative pays out) to a market's escrow: rn(escrow + delta, digits), unrounded when digits is null.
 * A missing escrow counts as 0. Returns the escrow.
 */
export function postTradeEscrow(
  treasury: MarketTreasury,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = treasury.tradeEscrow || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  treasury.tradeEscrow = after;
  if (ledger) ledger.post("tradeEscrow", channel, after - before);
  return after;
}

/** Sets a market's escrow to a value the caller computed (a missing escrow counts as 0). Returns it. */
export function setTradeEscrow(treasury: MarketTreasury, next: number, channel: string): number {
  const before = treasury.tradeEscrow || 0;
  treasury.tradeEscrow = next;
  if (ledger) ledger.post("tradeEscrow", channel, next - before);
  return next;
}

/** Removes a market's escrow field (the residue it held leaves the economy). */
export function dropTradeEscrow(treasury: MarketTreasury, channel: string): void {
  const before = treasury.tradeEscrow || 0;
  delete treasury.tradeEscrow;
  if (ledger && before) ledger.post("tradeEscrow", channel, -before);
}

/**
 * Adds `delta` (negative pays out) to a lord's purse: rn(purse + delta, digits), unrounded when digits is null. A
 * missing purse counts as 0. Returns the purse.
 */
export function postLordPurseCash(
  purses: Record<string, number>,
  key: string,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = purses[key] || 0;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  purses[key] = after;
  if (ledger) ledger.post("lordPurse", channel, after - before);
  return after;
}

/** Sets a lord's purse to a value the caller computed (a missing purse counts as 0). Returns it. */
export function setLordPurseCash(purses: Record<string, number>, key: string, next: number, channel: string): number {
  const before = purses[key] || 0;
  purses[key] = next;
  if (ledger) ledger.post("lordPurse", channel, next - before);
  return next;
}

/** Channel of the postCharacterCash / setCharacterCash call running now, for the bound accessor's write. */
let characterChannel: string | null = null;
let characterPosted = false;

function writeCharacterCash(character: CharacterCash, before: number, next: number, channel: string): number {
  characterChannel = channel;
  characterPosted = false;
  try {
    character.wealth = next;
  } finally {
    characterChannel = null;
  }
  const after = character.wealth || 0;
  if (ledger && !characterPosted) ledger.post("character", channel, after - before);
  return after;
}

/**
 * Adds `delta` (negative pays out) to a Character's money: rn(wealth + delta, digits), unrounded when digits is
 * null. A missing wealth counts as 0. Returns the wealth.
 */
export function postCharacterCash(
  character: CharacterCash,
  delta: number,
  channel: string,
  digits: number | null = 2
): number {
  const before = character.wealth || 0;
  return writeCharacterCash(character, before, digits === null ? before + delta : rn(before + delta, digits), channel);
}

/** Sets a Character's money to a value the caller computed (a missing wealth counts as 0). Returns the wealth. */
export function setCharacterCash(character: CharacterCash, next: number, channel: string): number {
  return writeCharacterCash(character, character.wealth || 0, next, channel);
}

/** The write of a bound `Character.wealth` accessor (personalCash.ts): sets the account to `cents`. */
export function writeBoundCharacterCash(account: PersonalCashAccount, cents: number): void {
  setPersonalCash(account, cents, characterChannel ?? "character.wealth");
  characterPosted = true;
}

export interface MoneyFlowTotals {
  /** step label → channel → account kind → summed change. Step "-" is a change made outside any measured step. */
  readonly byStep: Map<string, Map<string, Map<AccountKind, number>>>;
}

/**
 * A ledger that sums the changes by step, channel and account kind. It follows the step labels through the tick
 * profiler's observer slot, so it cannot run together with another observer (the money-flow recorder).
 */
export function startMoneyFlowTotals(): {
  readonly totals: MoneyFlowTotals;
  stop(): void;
} {
  const byStep: MoneyFlowTotals["byStep"] = new Map();
  const steps: string[] = [];
  const observer: TickStepObserver = {
    enter: label => void steps.push(label),
    exit: () => void steps.pop()
  };
  setTickStepObserver(observer);
  setMoneyLedger({
    post(kind, channel, delta) {
      const step = steps.length ? steps[steps.length - 1] : "-";
      let byChannel = byStep.get(step);
      if (!byChannel) {
        byChannel = new Map();
        byStep.set(step, byChannel);
      }
      let byKind = byChannel.get(channel);
      if (!byKind) {
        byKind = new Map();
        byChannel.set(channel, byKind);
      }
      byKind.set(kind, (byKind.get(kind) ?? 0) + delta);
    }
  });
  return {
    totals: { byStep },
    stop() {
      setMoneyLedger(null);
      setTickStepObserver(null);
    }
  };
}
