/**
 * What the farm families pay their lords and their church each month (docs/plan/lords-share.md §2.2).
 *
 * - Rent and banalities: `lordsRentIncomeShare` of the cash the market's rural households earned
 *   since the last settlement (every credit to the rural purse: farmgate sales, wages, repayments).
 *   Each cell's part, by rural population, goes to the holdings with shares in that cell by their
 *   basis points; the crown's share and any land no holding covers go to the state. A state with no
 *   holding ledger pays its province lord (its church in a theocracy, its towns in a commune).
 * - Tithe: a tenth of the value of the grain harvest (the families' own store and what they offer the
 *   market, at the farmgate price) to the state's church. Only the great tithe of grain is counted.
 *
 * Both are paid out of the rural purse, tithe first; what the purse cannot pay is not owed later.
 * A market's dues build up only while a dues setting is on, so with both off nothing changes.
 */

import { getMarketSettings } from "../../../simulation/marketSettings";
import type { State } from "../../hostTypes";
import { rn } from "../../hostUtils";
import { ensureHoldingsLedger } from "../../nobility/holdings/ledgerRefresh";
import { getHoldingsLedger } from "../../nobility/nobilityContext";
import { getMarketCellColumn, getMarkets, getWorldContext } from "../economyContext";
import { debitRuralHouseholdWealth } from "./householdWealth";
import type { Market } from "./marketTypes";
import { getRightOwnerAccount, type RightOwner } from "./rightsOwnership";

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

/** Adds this period's grain harvest value to the market's tithe base. */
export function accrueHarvestTithe(market: Market, harvestValue: number): void {
  if (getMarketSettings().harvestTithe !== "on" || !market.foodLedger || !(harvestValue > 0)) return;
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
  const result: LordsDuesResult = { rent: 0, tithe: 0, rentDue: 0, titheDue: 0 };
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

    const titheDue = settings.harvestTithe === "on" ? rn(harvest * HARVEST_TITHE_SHARE, 2) : 0;
    const rentDue = rn(income * settings.lordsRentIncomeShare, 2);
    result.titheDue += titheDue;
    result.rentDue += rentDue;
    const tithe = debitRuralHouseholdWealth(market, titheDue);
    const rent = debitRuralHouseholdWealth(market, rentDue);
    if (!(tithe > 0) && !(rent > 0)) continue;

    const titheByState = new Map<number, number>();
    let paid = 0;
    let lastPayee: [RightOwner, number] | undefined;
    for (const { cellId, stateId, points } of cells) {
      titheByState.set(stateId, (titheByState.get(stateId) ?? 0) + points);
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

    let tithePaid = 0;
    let lastChurch = 0;
    for (const [stateId, points] of titheByState) {
      const state = pack.states?.[stateId];
      if (!state?.i || state.removed) continue;
      tithePaid += pay(
        { kind: "church", id: stateId },
        stateId,
        rn(Math.min(tithe - tithePaid, (tithe * points) / total), 2)
      );
      lastChurch = stateId;
    }
    const titheRemainder = rn(tithe - tithePaid, 2);
    if (titheRemainder > 0 && lastChurch) pay({ kind: "church", id: lastChurch }, lastChurch, titheRemainder);
    else if (titheRemainder > 0)
      ledger.ruralHouseholdWealth = rn((ledger.ruralHouseholdWealth ?? 0) + titheRemainder, 2);

    result.rent += rent;
    result.tithe += tithe;
  }
  result.rent = rn(result.rent, 2);
  result.tithe = rn(result.tithe, 2);
  result.rentDue = rn(result.rentDue, 2);
  result.titheDue = rn(result.titheDue, 2);
  return result;
}
