/**
 * What the farm families pay their lords and their church each month (docs/plan/lords-share.md §2.2).
 *
 * - Rent and banalities: `lordsRentIncomeShare` of the cash the market's rural households earned
 *   since the last settlement (every credit to the rural purse: farmgate sales, wages, repayments).
 *   Each cell's part, by rural population, goes to the holdings with shares in that cell by their
 *   basis points; the crown's share and any land no holding covers go to the state. A state with no
 *   holding ledger pays its province lord (its church in a theocracy, its towns in a commune).
 * - Tithe: a tenth of the grain harvest to the market's parish purse, spent in its centre town like a
 *   lord's household. Only the great tithe of grain is counted. In kind (`harvestTithePayment`, the
 *   default), the tenth is set aside from each harvest before the families store or sell it
 *   (foodProduction.ts); the market buys it with the families' grain and the parish purse takes its
 *   part of the price (`creditTitheGrainSale`). In cash, the families pay a tenth of the harvest's
 *   value (their own store and what they offer the market, at the farmgate price) from their purse.
 *
 * Money dues are paid out of the rural purse, tithe first; what the purse cannot pay is not owed later.
 * A market's dues build up only while a dues setting is on, so with both off nothing changes.
 */

import { getMarketSettings } from "../../../simulation/marketSettings";
import type { State } from "../../hostTypes";
import { rn } from "../../hostUtils";
import { ensureHoldingsLedger } from "../../nobility/holdings/ledgerRefresh";
import { getHoldingsLedger } from "../../nobility/nobilityContext";
import { getMarketCellColumn, getMarkets, getWorldContext } from "../economyContext";
import { creditRuralHouseholdWealth, debitRuralHouseholdWealth } from "./householdWealth";
import type { Market } from "./marketTypes";
import { getLordPurses, getRightOwnerAccount, type RightOwner } from "./rightsOwnership";

/** The purse of a market's parish clergy, which receives its tithe. */
export const parishPurseKey = (marketId: number) => `parish:${marketId}`;

/** The tithe: a tenth of the harvest (fixed, docs/plan/lords-share.md §2.2). */
export const HARVEST_TITHE_SHARE = 0.1;

export interface LordsDuesResult {
  rent: number;
  tithe: number;
  /** What was owed before the rural purses ran short. */
  rentDue: number;
  titheDue: number;
}

let lastDues: LordsDuesResult | null = null;

/** The last settlement this session, for measurement probes. */
export function getLastLordsDues(): LordsDuesResult | null {
  return lastDues;
}

/** Whether the tithe is set aside as grain from the harvest. */
export function isTitheInKind(): boolean {
  const settings = getMarketSettings();
  return settings.harvestTithe === "on" && settings.harvestTithePayment === "kind";
}

/** Tithe grain sold since the last settlement: [value at the farmgate price, price paid now]. */
let titheInKind: [number, number] = [0, 0];

/**
 * The parish's part of a harvest the market bought: `due` is the tithe grain's value at the farmgate
 * price, `paid` the part of it the market paid now (the rest stays on the market's grain credit).
 */
export function creditTitheGrainSale(market: Market, due: number, paid: number): void {
  if (due > 0) titheInKind[0] = rn(titheInKind[0] + due, 2);
  if (!(paid > 0)) return;
  titheInKind[1] = rn(titheInKind[1] + paid, 2);
  const purses = getLordPurses();
  purses[parishPurseKey(market.i)] = rn((purses[parishPurseKey(market.i)] ?? 0) + paid, 2);
}

/**
 * Repays `repay` of the market's grain credit: the parish's part, by its share of what is owed, to
 * the parish purse, the rest to the farm families.
 */
export function repayRuralGrainPayable(market: Market, repay: number): void {
  const treasury = market.marketTreasury;
  if (!treasury || !(repay > 0)) return;
  const owed = Math.max(0, treasury.ruralGrainPayable);
  const titheOwed = Math.min(Math.max(0, treasury.titheGrainPayable ?? 0), owed);
  const toParish = owed > 0 ? rn(Math.min(titheOwed, (repay * titheOwed) / owed), 2) : 0;
  treasury.ruralGrainPayable = rn(treasury.ruralGrainPayable - repay, 2);
  if (treasury.titheGrainPayable !== undefined) treasury.titheGrainPayable = rn(titheOwed - toParish, 2);
  if (toParish > 0) creditTitheGrainSale(market, 0, toParish);
  creditRuralHouseholdWealth(market, rn(repay - toParish, 2));
}

/** Adds this period's grain harvest value to the market's tithe base (the tithe in cash). */
export function accrueHarvestTithe(market: Market, harvestValue: number): void {
  const settings = getMarketSettings();
  if (settings.harvestTithe !== "on" || settings.harvestTithePayment !== "cash") return;
  if (!market.foodLedger || !(harvestValue > 0)) return;
  const accrual = market.foodLedger.lordsDuesAccrual ?? [0, 0];
  accrual[1] = rn(accrual[1] + harvestValue, 2);
  market.foodLedger.lordsDuesAccrual = accrual;
}

type CellShares = Map<number, [holdingId: number, basisPoints: number][]>;

function cellSharesByState(): Map<number, CellShares> {
  ensureHoldingsLedger();
  const byState = new Map<number, CellShares>();
  for (const holding of getHoldingsLedger()) {
    if (holding.retiredYear !== undefined) continue;
    const cells = byState.get(holding.stateId) ?? new Map();
    byState.set(holding.stateId, cells);
    const add = (cellId: number, basisPoints: number) => {
      const list = cells.get(cellId) ?? [];
      list.push([holding.id, basisPoints]);
      cells.set(cellId, list);
    };
    for (const cellId of holding.cellIds) add(cellId, 10_000);
    for (const share of holding.shares ?? []) add(share.cellId, share.basisPoints);
  }
  return byState;
}

const isCommune = (state: State) => state.form === "Republic" || state.form === "Union" || state.form === "Anarchy";

/** Who takes a cell's rent in a state without a holding ledger. */
function fallbackRentOwner(state: State, cellId: number): RightOwner {
  const { pack } = getWorldContext();
  const province = pack.provinces?.[pack.cells.province?.[cellId] ?? 0];
  if (state.form === "Theocracy") return { kind: "church", id: state.i };
  if (isCommune(state)) {
    const burg = province?.burg ? pack.burgs?.[province.burg] : undefined;
    return burg?.i && !burg.removed && burg.state === state.i
      ? { kind: "burg", id: burg.i }
      : { kind: "state", id: state.i };
  }
  return province?.i && !province.removed && province.state === state.i
    ? { kind: "province", id: province.i }
    : { kind: "state", id: state.i };
}

function pay(owner: RightOwner, stateId: number, amount: number): number {
  if (!(amount > 0)) return 0;
  const account = getRightOwnerAccount(owner, stateId) ?? getRightOwnerAccount({ kind: "state", id: stateId }, stateId);
  if (!account) return 0;
  account.change(amount);
  return amount;
}

/** Rural population points of each market's catchment, by state and cell. */
function ruralCellsByMarket(): Map<number, { cellId: number; stateId: number; points: number }[]> {
  const { pack } = getWorldContext();
  const column = getMarketCellColumn();
  const byMarket = new Map<number, { cellId: number; stateId: number; points: number }[]>();
  for (const cellId of pack.cells?.i ?? []) {
    if (pack.cells.h[cellId] < 20) continue;
    const marketId = column[cellId];
    const points = Math.max(0, pack.cells.pop[cellId] ?? 0);
    const stateId = pack.cells.state?.[cellId] ?? 0;
    if (!marketId || !(points > 0) || !stateId) continue;
    const list = byMarket.get(marketId) ?? [];
    list.push({ cellId, stateId, points });
    byMarket.set(marketId, list);
  }
  return byMarket;
}

/** One month's rent and tithe from every market's farm families. Money only moves. */
export function settleLordsDues(): LordsDuesResult {
  const settings = getMarketSettings();
  const result: LordsDuesResult = { rent: 0, tithe: titheInKind[1], rentDue: 0, titheDue: titheInKind[0] };
  titheInKind = [0, 0];
  lastDues = result;
  const markets = getMarkets().filter(market => market.foodLedger?.lordsDuesAccrual);
  if (!markets.length) return result;
  const { pack } = getWorldContext();
  const sharesByState = cellSharesByState();
  const cellsByMarket = ruralCellsByMarket();

  for (const market of markets) {
    const ledger = market.foodLedger!;
    const [income, harvest] = ledger.lordsDuesAccrual!;
    delete ledger.lordsDuesAccrual;
    const cells = cellsByMarket.get(market.i);
    const total = cells?.reduce((sum, cell) => sum + cell.points, 0) ?? 0;
    if (!cells || !(total > 0)) continue;

    const titheDue =
      settings.harvestTithe === "on" && settings.harvestTithePayment === "cash"
        ? rn(harvest * HARVEST_TITHE_SHARE, 2)
        : 0;
    const rentDue = rn(income * settings.lordsRentIncomeShare, 2);
    result.titheDue += titheDue;
    result.rentDue += rentDue;
    const tithe = debitRuralHouseholdWealth(market, titheDue);
    const rent = debitRuralHouseholdWealth(market, rentDue);
    if (!(tithe > 0) && !(rent > 0)) continue;

    let paid = 0;
    let lastPayee: [RightOwner, number] | undefined;
    for (const { cellId, stateId, points } of cells) {
      const state = pack.states?.[stateId];
      if (!state?.i || state.removed) continue;
      const cellRent = rn(Math.min(rent - paid, (rent * points) / total), 2);
      if (!(cellRent > 0)) continue;
      const shares = sharesByState.get(stateId)?.get(cellId);
      if (!sharesByState.has(stateId)) {
        const owner = fallbackRentOwner(state, cellId);
        paid += pay(owner, stateId, cellRent);
        lastPayee = [owner, stateId];
        continue;
      }
      let left = cellRent;
      for (const [holdingId, basisPoints] of shares ?? []) {
        const part = rn(Math.min(left, (cellRent * basisPoints) / 10_000), 2);
        left = rn(left - pay({ kind: "holding", id: holdingId }, stateId, part), 2);
      }
      paid += cellRent - left + pay({ kind: "state", id: stateId }, stateId, left);
      lastPayee = [{ kind: "state", id: stateId }, stateId];
    }
    // Rounding by cell leaves a few pennies; they go to the last payee rather than vanish.
    const remainder = rn(rent - paid, 2);
    if (remainder > 0 && lastPayee) pay(lastPayee[0], lastPayee[1], remainder);
    else if (remainder > 0) ledger.ruralHouseholdWealth = rn((ledger.ruralHouseholdWealth ?? 0) + remainder, 2);

    // The parish clergy and the religious houses holding the parish took the tithe into local barns
    // and spent it locally: it goes to the market's parish purse (lordHouseholds.ts spends it).
    if (tithe > 0) {
      const purses = getLordPurses();
      purses[parishPurseKey(market.i)] = rn((purses[parishPurseKey(market.i)] ?? 0) + tithe, 2);
    }

    result.rent += rent;
    result.tithe += tithe;
  }
  result.rent = rn(result.rent, 2);
  result.tithe = rn(result.tithe, 2);
  result.rentDue = rn(result.rentDue, 2);
  result.titheDue = rn(result.titheDue, 2);
  return result;
}
