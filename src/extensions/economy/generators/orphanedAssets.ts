/**
 * Who takes over what a removed town, state or province held (docs/plan/economy/orphaned-asset-attribution.md §2, §3.4,
 * §4 items 2 and 4; settlement-remaining-tasks.md T24). The editor removes these records (runtime/worldCommands: removeBurg,
 * removeState, mergeStates, removeEntity "province"); the economy hands over their money and debts first, inside the
 * same commit (CoreRemovalHandler), so nothing is lost and nothing lies dead on a removed record.
 *
 * - A town: its households' purse goes to the farm households of its cell's market, its workshops' book credit is
 *   repaid from its treasury as far as it goes, and the rest of the treasury and its guilds' chests go back to whoever
 *   chartered it, by state form (§2.2 column ②, removedTownAccount). Money the markets owe it later for consigned goods
 *   goes there too (payRemovedTown).
 * - A state merged into another: the ruling state takes its treasury, departments, household purse, navy arrears,
 *   loans both ways (a loan between the two is cancelled) and credit pool.
 * - A state removed outright: navy arrears are paid as far as the treasury goes; its public money and its provinces'
 *   lords' purses go to the towns it leaves by population (to the farms of its land when it has none); the household
 *   purse of a monarchy or anarchy goes to its living ruler; its debts and the loans other states owe it are written off.
 * - A province removed alone: its lords' purse goes to its state's treasury.
 *
 * Write-offs move no money (the coin moved when the debt was made); they are reported on the event
 * `fmg:economy-claims-written-off` and in getLastWriteOffs().
 */

import { getSimulationCharacters, hasCharactersContext } from "@/extensions/characters/charactersContext";
import { getEconomySlice } from "@/extensions/economy/context/economyApi";
import { getGuildKnowledgeStocks } from "@/extensions/economy/context/knowledge";
import { listNavyWagesOwed, setNavyWagesOwed } from "@/extensions/economy/context/navyWages";
import { getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { getRulerId } from "@/extensions/nobility/nobilityContext";
import type { CoreRemoval, DataTopic } from "@/runtime/worldRuntime";
import { simEvents } from "@/simulation/events";
import {
  postBurgCash,
  postCharacterCash,
  postDepartmentCash,
  postExternal,
  postLordPurseCash,
  postMarketCash,
  postRuralHouseholdCash,
  postStateCash,
  postStatePurseCash,
  postUrbanHouseholdCash,
  setGuildCash
} from "./accounts";
import {
  characterCollectionKey,
  mergeStateCollections,
  stateCollectionKey,
  transferCollection
} from "./artCollections";
import { creditHouseholdWealth, getBurgMarketLedger } from "./burgMarketLedgers";
import { refreshForeignDebtTotalIfPresent } from "./foreignDebt";
import { getLandLordOwner, getLordPurses, getRightOwnerAccount } from "./rightsOwnership";

/** Pays `amount` (unrounded) under `channel`. */
type Sink = (amount: number, channel: string) => void;

/** Claims closed without payment by a removal, by kind. */
export type WriteOffs = {
  publicDebt: number;
  foreignDebt: number;
  /** Principal other states owed the removed state on its foreign loans. */
  foreignLoansHeld: number;
  /** Loans between a merged state and its successor, cancelled because borrower and lender became one. */
  selfLoansCancelled: number;
  navyWages: number;
  craftCredit: number;
  /** A removed market's debts its cash could not pay, and the salt its farms owed it. */
  marketClaims: number;
};

export const noWriteOffs = (): WriteOffs => ({
  publicDebt: 0,
  foreignDebt: 0,
  foreignLoansHeld: 0,
  selfLoansCancelled: 0,
  navyWages: 0,
  craftCredit: 0,
  marketClaims: 0
});

let lastWriteOffs: WriteOffs = noWriteOffs();

/** What the last removal wrote off. */
export function getLastWriteOffs(): Readonly<WriteOffs> {
  return lastWriteOffs;
}

/** Reports the write-offs of one removal (see the module comment). */
export function reportWriteOffs(writeOffs: WriteOffs, removal: string): void {
  lastWriteOffs = writeOffs;
  if (Object.values(writeOffs).some(value => value > 0))
    simEvents.dispatchEvent(new CustomEvent("fmg:economy-claims-written-off", { detail: { removal, writeOffs } }));
}

const finite = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function liveState(stateId: number | undefined): State | undefined {
  const state = stateId ? getWorldContext().pack.states?.[stateId] : undefined;
  return state?.i && !state.removed ? state : undefined;
}

function liveBurg(burgId: number | undefined): Burg | undefined {
  const burg = burgId ? (getWorldContext().pack.burgs?.[burgId] as Burg | undefined) : undefined;
  return burg?.i && !burg.removed ? burg : undefined;
}

function livingRuler(state: State) {
  if (!hasCharactersContext()) return undefined;
  const rulerId = getRulerId(state);
  return rulerId === undefined ? undefined : getSimulationCharacters().find(c => c.i === rulerId && !c.dead);
}

const stateSink =
  (state: State): Sink =>
  (amount, channel) =>
    postStateCash(state, amount, channel, null);

const burgSink =
  (burg: Burg): Sink =>
  (amount, channel) =>
    postBurgCash(burg, amount, channel, null);

const purseSink =
  (key: string): Sink =>
  (amount, channel) =>
    postLordPurseCash(getLordPurses(), key, amount, channel, null);

/** The state church's purse, or the treasury when the state keeps no departments. */
function churchSink(state: State): Sink {
  const balances = state.departmentBalances;
  return balances
    ? (amount, channel) => postDepartmentCash(balances, "ecclesiastica", amount, channel, null)
    : stateSink(state);
}

/**
 * Splits `amount` over `shares` by weight (equal weights when none is positive); the last share takes what rounding
 * leaves, so the parts add up to `amount`. False when there is no share.
 */
function splitInto(amount: number, shares: readonly { sink: Sink; weight: number }[], channel: string): boolean {
  if (!shares.length) return false;
  const positive = shares.reduce((sum, share) => sum + Math.max(0, share.weight), 0);
  const weight = (share: { weight: number }) => (positive > 0 ? Math.max(0, share.weight) : 1);
  const total = positive > 0 ? positive : shares.length;
  let left = amount;
  shares.forEach((share, index) => {
    const part = index === shares.length - 1 ? left : (amount * weight(share)) / total;
    left -= part;
    if (part) share.sink(part, channel);
  });
  return true;
}

/** The farm households of the markets that hold `cellIds`, by the cells' people. */
function ruralShares(cellIds: Iterable<number>): { sink: Sink; weight: number }[] {
  const { cells } = getWorldContext().pack;
  const column = getMarketCellColumn();
  const markets = new Map(getMarkets().map(market => [market.i, market]));
  const weights = new Map<number, number>();
  for (const cellId of cellIds) {
    if (!(cells.h[cellId] >= 20)) continue;
    const market = markets.get(column[cellId]);
    if (!market?.foodLedger) continue;
    weights.set(market.i, (weights.get(market.i) ?? 0) + Math.max(0, cells.pop[cellId] ?? 0));
  }
  return [...weights].map(([marketId, weight]) => {
    const ledger = markets.get(marketId)!.foodLedger!;
    return { sink: (amount, channel) => postRuralHouseholdCash(ledger, amount, channel, null), weight };
  });
}

/** The treasuries of `burgs`, by population. */
const townShares = (burgs: readonly Burg[]) =>
  burgs.map(burg => ({ sink: burgSink(burg), weight: finite(burg.population) }));

/** The farm households of the market around `cellId`, or none. */
function ruralSinkOfCell(cellId: number | undefined): Sink | undefined {
  if (cellId === undefined) return undefined;
  const market = getMarkets().find(m => m.i === getMarketCellColumn()[cellId]);
  const ledger = market?.foodLedger;
  return ledger ? (amount, channel) => postRuralHouseholdCash(ledger, amount, channel, null) : undefined;
}

/**
 * Where the money of a town that is gone goes back to (§2.2 column ②), by the form of the state that rules it:
 * - Monarchy: the lord of its land (a holding, its holder or the province lord's purse), else the treasury.
 * - Republic: the treasury. Theocracy: the state church (ecclesiastica), else the treasury.
 * - Union: the province's seat town, else the province lords' purse, else the treasury.
 * - Anarchy: the living chief (the ruler), else the treasury.
 * - A free town (no live state): the farm households of its cell's market.
 * Works for a town about to be removed and one already removed (its record keeps its cell and state).
 */
export function removedTownAccount(burg: Burg): Sink | undefined {
  const state = liveState(burg.state);
  if (!state) return ruralSinkOfCell(burg.cell);
  const form = state.form;
  if (form === "Monarchy") {
    const owner = burg.cell !== undefined ? getLandLordOwner(state.i, burg.cell) : undefined;
    const account = owner ? getRightOwnerAccount(owner, state.i) : null;
    return account ? (amount, channel) => account.change(amount, channel) : stateSink(state);
  }
  if (form === "Theocracy") return churchSink(state);
  if (form === "Union") {
    const { pack } = getWorldContext();
    const provinceId = burg.cell !== undefined ? pack.cells.province?.[burg.cell] : 0;
    const province = provinceId ? pack.provinces?.[provinceId] : undefined;
    if (province?.i && !province.removed && province.state === state.i) {
      const seat = liveBurg(province.burg);
      return seat && seat.i !== burg.i ? burgSink(seat) : purseSink(`province:${province.i}`);
    }
    return stateSink(state);
  }
  if (form === "Anarchy") {
    const chief = livingRuler(state);
    return chief ? (amount, channel) => postCharacterCash(chief, amount, channel, null) : stateSink(state);
  }
  return stateSink(state);
}

/** Pays a town that is gone (money the markets owed it): to removedTownAccount, else outside the world. */
export function payRemovedTown(burg: Burg, amount: number, channel: string): void {
  if (!amount) return;
  const sink = removedTownAccount(burg);
  if (sink) sink(amount, channel);
  else postExternal(amount, channel);
}

// ── Towns ─────────────────────────────────────────────────────────────────────

const BURG_CHANNEL = "orphan.burgRemoved";

function handOverTown(burgId: number, writeOffs: WriteOffs): void {
  const burg = liveBurg(burgId);
  if (!burg) return;
  const { pack } = getWorldContext();

  // The households move out to the countryside around, or to the state's other towns.
  const ledger = getBurgMarketLedger(burg.i);
  const households = finite(ledger?.householdWealth);
  if (ledger && households) {
    postUrbanHouseholdCash(ledger, -households, BURG_CHANNEL, null);
    const rural = households > 0 ? ruralSinkOfCell(burg.cell) : undefined;
    const others = (pack.burgs as Burg[]).filter(b => b.i && !b.removed && b.i !== burg.i && b.state === burg.state);
    if (rural) rural(households, BURG_CHANNEL);
    else if (
      !(
        households > 0 &&
        splitInto(
          households,
          others.flatMap(other => {
            const target = getBurgMarketLedger(other.i);
            return target
              ? [
                  {
                    sink: (amount: number, channel: string) => postUrbanHouseholdCash(target, amount, channel, null),
                    weight: finite(other.population)
                  }
                ]
              : [];
          }),
          BURG_CHANNEL
        )
      )
    )
      postExternal(households, BURG_CHANNEL);
  }

  // The workshops' book credit is repaid from the treasury as far as it goes; the rest is written off.
  const credit = ledger?.craftCredit;
  if (credit && credit.owed > 0) {
    const market = getMarkets().find(m => m.i === burg.market);
    const repay = market?.marketTreasury ? Math.min(credit.owed, Math.max(0, finite(burg.treasury))) : 0;
    if (repay > 0) {
      postBurgCash(burg, -repay, "craftCredit.repay", null);
      postMarketCash(market!.marketTreasury!, repay, "craftCredit.repay", null);
    }
    writeOffs.craftCredit += credit.owed - repay;
    credit.owed = 0;
  }

  // The treasury and the guilds' chests go back to whoever chartered the town.
  const sink = removedTownAccount(burg);
  const pay = (amount: number) => (sink ? sink(amount, BURG_CHANNEL) : postExternal(amount, BURG_CHANNEL));
  const treasury = finite(burg.treasury);
  if (treasury) {
    postBurgCash(burg, -treasury, BURG_CHANNEL, null);
    pay(treasury);
  }
  for (const guild of getGuildKnowledgeStocks()) {
    if (guild.burgId !== burg.i || !guild.treasury) continue;
    const held = guild.treasury;
    setGuildCash(guild, 0, BURG_CHANNEL);
    pay(held);
  }
}

// ── States ────────────────────────────────────────────────────────────────────

type Loan = NonNullable<State["foreignLoans"]>[number];

const DEPARTMENTS = ["marshalcy", "chancery", "stewardship", "spymastery", "ecclesiastica", "publicWorks"] as const;

/** Adds a loan to `borrower`'s list, into the one from the same creditor when there is one. */
function addLoan(borrower: State, loan: Loan): void {
  const loans = borrower.foreignLoans ? [...borrower.foreignLoans] : [];
  const existing = loans.find(l => l.creditorStateId === loan.creditorStateId);
  if (existing) existing.principal = existing.principal + loan.principal;
  else loans.push({ ...loan });
  borrower.foreignLoans = loans;
  refreshForeignDebtTotalIfPresent(borrower);
}

/** Every live state other than those listed. */
function otherStates(...exclude: number[]): State[] {
  return (getWorldContext().pack.states ?? []).filter(s => s?.i && !s.removed && !exclude.includes(s.i));
}

const MERGE_CHANNEL = "orphan.stateMerged";

/** Moves everything `from` holds and owes to `into` (§3.4, state merge). */
function mergeStateHoldings(from: State, into: State, writeOffs: WriteOffs): void {
  mergeStateCollections(from.i, into.i);
  // Navy arrears follow the port: the state that rules it after the merge owes them.
  for (const { stateId, burgId, owed } of listNavyWagesOwed()) {
    if (stateId !== from.i) continue;
    setNavyWagesOwed(from.i, burgId, 0);
    const port = liveBurg(burgId);
    const heir = port ? (port.state === from.i ? into : liveState(port.state)) : undefined;
    if (heir) {
      const existing = listNavyWagesOwed().find(row => row.stateId === heir.i && row.burgId === burgId)?.owed ?? 0;
      setNavyWagesOwed(heir.i, burgId, existing + owed);
    } else writeOffs.navyWages += payNavyArrears(from, burgId, owed);
  }

  const treasury = finite(from.treasury);
  if (treasury) {
    postStateCash(from, -treasury, MERGE_CHANNEL, null);
    postStateCash(into, treasury, MERGE_CHANNEL, null);
  }
  const balances = from.departmentBalances;
  if (balances)
    for (const key of DEPARTMENTS) {
      const held = finite(balances[key]);
      if (!held) continue;
      postDepartmentCash(balances, key, -held, MERGE_CHANNEL, null);
      if (into.departmentBalances) postDepartmentCash(into.departmentBalances, key, held, MERGE_CHANNEL, null);
      else postStateCash(into, held, MERGE_CHANNEL, null);
    }
  // The household purse is public money of an office: the successor's treasury, a theocracy's to its church.
  const purse = finite(from.householdPurse);
  if (purse) {
    postStatePurseCash(from, -purse, MERGE_CHANNEL, null);
    (from.form === "Theocracy" ? churchSink(into) : stateSink(into))(purse, MERGE_CHANNEL);
  }

  // What it borrowed is the successor's debt; what it borrowed from the successor is cancelled.
  if (from.publicDebt) {
    into.publicDebt = (into.publicDebt ?? 0) + from.publicDebt;
    from.publicDebt = 0;
  }
  for (const loan of from.foreignLoans ?? []) {
    if (loan.creditorStateId === into.i) writeOffs.selfLoansCancelled += loan.principal;
    else addLoan(into, loan);
  }
  from.foreignLoans = [];
  from.foreignDebt = 0;
  // What it lent is owed to the successor; what the successor owed it is cancelled.
  for (const borrower of otherStates(from.i)) {
    const lent = borrower.foreignLoans?.filter(loan => loan.creditorStateId === from.i);
    if (!lent?.length) continue;
    borrower.foreignLoans = borrower.foreignLoans!.filter(loan => loan.creditorStateId !== from.i);
    for (const loan of lent) {
      if (borrower.i === into.i) writeOffs.selfLoansCancelled += loan.principal;
      else addLoan(borrower, { ...loan, creditorStateId: into.i, creditorName: into.name || loan.creditorName });
    }
    refreshForeignDebtTotalIfPresent(borrower);
  }
  if (from.creditPoolBalance) {
    into.creditPoolBalance = (into.creditPoolBalance ?? 0) + from.creditPoolBalance;
    from.creditPoolBalance = 0;
  }
}

/**
 * Pays a state's navy arrears to a port as far as its treasury goes, in whole cents, and returns what is left unpaid
 * (written off).
 */
function payNavyArrears(state: State, burgId: number, owed: number): number {
  const toCents = (coin: number) => Math.floor(Math.max(0, coin) * 100 + 1e-6);
  const paid = liveBurg(burgId) ? Math.min(toCents(owed), toCents(finite(state.treasury))) / 100 : 0;
  if (paid > 0) {
    postStateCash(state, -paid, "navy.wages", 4);
    creditHouseholdWealth(burgId, paid, "navy.wages");
  }
  return Math.max(0, owed - paid);
}

const REMOVE_CHANNEL = "orphan.stateRemoved";

/** Pays public money a removed state leaves: its towns by population, else the farms of its land, else outside. */
function payFormerLands(stateId: number, towns: readonly Burg[], amount: number): void {
  if (!amount) return;
  if (amount > 0 && splitInto(amount, townShares(towns), REMOVE_CHANNEL)) return;
  if (amount > 0) {
    const { cells } = getWorldContext().pack;
    const land: number[] = [];
    cells.state?.forEach((owner: number, cellId: number) => {
      if (owner === stateId) land.push(cellId);
    });
    if (splitInto(amount, ruralShares(land), REMOVE_CHANNEL)) return;
  }
  postExternal(amount, REMOVE_CHANNEL);
}

/** The living ruler of a state whose household is their own: a monarchy or an anarchy. */
const personalRuler = (state: State) =>
  state.form === "Monarchy" || state.form === "Anarchy" ? livingRuler(state) : undefined;

/** Settles a state removed with no successor (§3.4, §4 items 2 and 4). */
function dissolveStateHoldings(state: State, provinceIds: readonly number[], writeOffs: WriteOffs): void {
  const { pack } = getWorldContext();
  const towns = (pack.burgs as Burg[]).filter(burg => burg.i && !burg.removed && burg.state === state.i);

  // The crews are paid what the treasury can; the rest is written off.
  for (const { stateId, burgId, owed } of listNavyWagesOwed()) {
    if (stateId !== state.i) continue;
    setNavyWagesOwed(state.i, burgId, 0);
    writeOffs.navyWages += payNavyArrears(state, burgId, owed);
  }

  // Its provinces' lords' purses: the province's towns, else all its towns.
  const purses = getLordPurses();
  for (const provinceId of provinceIds) {
    const key = `province:${provinceId}`;
    const held = finite(purses[key]);
    if (held) postLordPurseCash(purses, key, -held, REMOVE_CHANNEL, null);
    delete purses[key];
    if (!held) continue;
    const own = towns.filter(burg => burg.cell !== undefined && pack.cells.province?.[burg.cell] === provinceId);
    payFormerLands(state.i, own.length ? own : towns, held);
  }

  // So does its collection stay with the living ruler of a monarchy or anarchy; others are scattered (artCollections.ts).
  const keeper = personalRuler(state);
  if (keeper)
    transferCollection(stateCollectionKey(state.i), { key: characterCollectionKey(keeper.i), stateId: state.i });

  // The household purse of a monarchy or anarchy stays with the living ruler as personal money.
  let publicMoney = 0;
  const purse = finite(state.householdPurse);
  if (purse) {
    postStatePurseCash(state, -purse, REMOVE_CHANNEL, null);
    const ruler = personalRuler(state);
    if (ruler && purse > 0) postCharacterCash(ruler, purse, REMOVE_CHANNEL, null);
    else publicMoney += purse;
  }
  const balances = state.departmentBalances;
  if (balances)
    for (const key of DEPARTMENTS) {
      const held = finite(balances[key]);
      if (!held) continue;
      postDepartmentCash(balances, key, -held, REMOVE_CHANNEL, null);
      publicMoney += held;
    }
  const treasury = finite(state.treasury);
  if (treasury) {
    postStateCash(state, -treasury, REMOVE_CHANNEL, null);
    publicMoney += treasury;
  }
  payFormerLands(state.i, towns, publicMoney);

  // Its debts and what other states owed it are written off.
  writeOffs.publicDebt += Math.max(0, finite(state.publicDebt));
  writeOffs.foreignDebt += Math.max(0, finite(state.foreignDebt));
  state.publicDebt = 0;
  state.foreignDebt = 0;
  state.foreignLoans = [];
  state.creditPoolBalance = 0;
  for (const borrower of otherStates(state.i)) {
    const lent = borrower.foreignLoans?.filter(loan => loan.creditorStateId === state.i);
    if (!lent?.length) continue;
    for (const loan of lent) writeOffs.foreignLoansHeld += loan.principal;
    borrower.foreignLoans = borrower.foreignLoans!.filter(loan => loan.creditorStateId !== state.i);
    refreshForeignDebtTotalIfPresent(borrower);
  }
}

// ── Provinces ─────────────────────────────────────────────────────────────────

/** A province removed alone: its lords' purse goes to its state's treasury, else its towns, else its farms. */
function handOverProvince(provinceId: number): void {
  const purses = getLordPurses();
  const key = `province:${provinceId}`;
  if (!(key in purses)) return;
  const held = finite(purses[key]);
  if (held) postLordPurseCash(purses, key, -held, "orphan.provinceRemoved", null);
  delete purses[key];
  if (!held) return;
  const { pack } = getWorldContext();
  const province = pack.provinces?.[provinceId];
  const state = liveState(province?.state);
  if (state) {
    postStateCash(state, held, "orphan.provinceRemoved", null);
    return;
  }
  const cells: number[] = [];
  pack.cells.province?.forEach((owner: number, cellId: number) => {
    if (owner === provinceId) cells.push(cellId);
  });
  const towns = (pack.burgs as Burg[]).filter(
    burg => burg.i && !burg.removed && burg.cell !== undefined && pack.cells.province?.[burg.cell] === provinceId
  );
  if (held > 0 && splitInto(held, townShares(towns), "orphan.provinceRemoved")) return;
  if (held > 0 && splitInto(held, ruralShares(cells), "orphan.provinceRemoved")) return;
  postExternal(held, "orphan.provinceRemoved");
}

// ── Entry ─────────────────────────────────────────────────────────────────────

/** The economy's CoreRemovalHandler. Returns the topics it changed. */
export function handleCoreRemoval(removal: CoreRemoval): readonly DataTopic[] {
  if (!getEconomySlice()) return [];
  const writeOffs = noWriteOffs();
  if (removal.kind === "burg") handOverTown(removal.burgId, writeOffs);
  else if (removal.kind === "province") handOverProvince(removal.provinceId);
  else if (removal.kind === "stateMerge") {
    const into = liveState(removal.rulingStateId);
    if (!into) return [];
    for (const id of removal.absorbedStateIds) {
      const from = liveState(id);
      if (from) mergeStateHoldings(from, into, writeOffs);
    }
  } else {
    const state = liveState(removal.stateId);
    if (state) dissolveStateHoldings(state, removal.provinceIds, writeOffs);
  }
  reportWriteOffs(writeOffs, removal.kind);
  return ["extension.economy", "simulation.states", "simulation.burgs"];
}
