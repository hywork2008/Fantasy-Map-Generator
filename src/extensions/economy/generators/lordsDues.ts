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
 * - Land tax in kind (`landTaxHarvestShare`, Japan's nengu, docs/plan/money-nengu-japan.md §3.1): a share of the main
 *   staple's harvest, set aside like the tithe. The market pays its part of the price to the lords of the land, cell
 *   by cell as the rent; what it does not buy goes back to the larders of the villages, where the lords' men live.
 *
 * Money dues are paid out of the rural purse, tithe first; what the purse cannot pay is not owed later.
 * A market's dues build up only while a dues setting is on, so with both off nothing changes.
 */

import {
  getMarketCellColumn,
  getMarkets,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHoldingEffectiveRentRate } from "@/extensions/nobility/holdings/governanceActions";
import { ensureHoldingsLedger } from "@/extensions/nobility/holdings/ledgerRefresh";
import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postLordPurseCash, setRuralHouseholdCash } from "./accounts";
import type { Market } from "./marketTypes";
import { getLordPurses, getRightOwnerAccount, type RightOwner } from "./rightsOwnership";
import { debitRuralHouseholdWealth } from "./ruralHouseholdWealth";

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
  /** Land tax grain sold since the last settlement: the price paid to the lords, and the price it was sold at. */
  landTax: number;
  landTaxDue: number;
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
  creditParishPurse(market, paid);
}

/** Land tax grain sold since the last settlement: [value at the farmgate price, price paid now]. */
let landTaxInKind: [number, number] = [0, 0];

/** The lords' part of a harvest the market bought, as `creditTitheGrainSale` for the parish's. */
export function creditLandTaxSale(market: Market, due: number, paid: number): void {
  if (due > 0) landTaxInKind[0] = rn(landTaxInKind[0] + due, 2);
  if (!(paid > 0)) return;
  landTaxInKind[1] = rn(landTaxInKind[1] + paid, 2);
  payLandlords(market, paid, "lords.landTax");
}

/**
 * Pays `amount` to the lords of the market's farmland, by the rural people of each cell and each lord's share of it.
 * Where no lord is left to pay, the farm families keep it.
 */
export function payLandlords(market: Market, amount: number, channel: string): void {
  if (!(amount > 0)) return;
  const states = getWorldContext().pack.states;
  const cells = (ruralCellsByMarket().get(market.i) ?? []).filter(({ stateId }) => {
    const state = states?.[stateId];
    return state?.i && !state.removed;
  });
  const total = cells.reduce((sum, cell) => sum + cell.points, 0);
  const sharesByState = cellSharesByState();
  const parts = new Map<string, { owner: RightOwner; stateId: number; part: number }>();
  const add = (owner: RightOwner, stateId: number, part: number) => {
    const key = `${stateId}:${owner.kind}:${owner.id}`;
    const entry = parts.get(key) ?? { owner, stateId, part: 0 };
    entry.part += part;
    parts.set(key, entry);
  };
  for (const { cellId, stateId, points } of cells) {
    const part = (amount * points) / total;
    const ledger = sharesByState.get(stateId);
    if (!ledger) {
      add(fallbackRentOwner(states[stateId], cellId), stateId, part);
      continue;
    }
    let leftBp = 10_000;
    for (const [holdingId, basisPoints] of ledger.get(cellId) ?? []) {
      const bp = Math.min(leftBp, Math.max(0, basisPoints));
      if (!(bp > 0)) continue;
      leftBp -= bp;
      add({ kind: "holding", id: holdingId }, stateId, (part * bp) / 10_000);
    }
    if (leftBp > 0) add({ kind: "state", id: stateId }, stateId, (part * leftBp) / 10_000);
  }
  // Rounded so that the payments add up to the amount.
  let shared = 0;
  let paid = 0;
  for (const { owner, stateId, part } of parts.values()) {
    shared += part;
    const now = rn(rn(shared, 2) - paid, 2);
    paid = rn(paid + pay(owner, stateId, now, channel), 2);
  }
  const left = rn(amount - paid, 2);
  if (left !== 0 && market.foodLedger)
    setRuralHouseholdCash(market.foodLedger, rn((market.foodLedger.ruralHouseholdWealth ?? 0) + left, 2), channel);
}

/**
 * Pays tithe into the market's parish purse and, with `grainChurchAlms` "parish", sets
 * `churchAlmsShare` of it aside as alms. Religious houses gave about 3-5% of their income as alms
 * (Savine on the Valor Ecclesiasticus, 1535; Westminster's 10% was exceptional), and in the famine of
 * 1315-17 the givers' means were soon overwhelmed (docs/plan/grain-price-integration.md §10.9).
 */
function creditParishPurse(market: Market, amount: number): void {
  const purses = getLordPurses();
  postLordPurseCash(purses, parishPurseKey(market.i), amount, "lords.tithe");
  const { grainChurchAlms, churchAlmsShare } = getMarketSettings();
  if (grainChurchAlms !== "parish" || !(churchAlmsShare > 0) || !market.foodLedger) return;
  market.foodLedger.parishAlmsPending = rn((market.foodLedger.parishAlmsPending ?? 0) + amount * churchAlmsShare, 2);
}

const almsSlots = (market: Market): number[] =>
  market.foodLedger?.parishAlms?.length === 12 ? market.foodLedger.parishAlms : new Array(12).fill(0);

/**
 * Opens this settlement month's alms slot: what was set aside twelve months ago and not spent goes
 * back to the purse's ordinary spending, and the alms set aside since are put in its place.
 */
export function rollParishAlms(market: Market, settlementMonth: number): void {
  const ledger = market.foodLedger;
  if (!ledger || ledger.parishAlmsMonth === settlementMonth) return;
  const slots = almsSlots(market);
  const slot = (((settlementMonth - 1) % 12) + 12) % 12;
  slots[slot] = rn(Math.max(0, ledger.parishAlmsPending ?? 0), 2);
  ledger.parishAlms = slots;
  ledger.parishAlmsPending = 0;
  ledger.parishAlmsMonth = settlementMonth;
}

/** The alms the market's parish can still give: what it set aside, as far as its purse holds. */
export function getParishAlms(market: Market): number {
  if (getMarketSettings().grainChurchAlms !== "parish") return 0;
  const kept = almsSlots(market).reduce((sum, value) => sum + Math.max(0, value), 0);
  return rn(Math.max(0, Math.min(kept, getLordPurses()[parishPurseKey(market.i)] ?? 0)), 2);
}

/** Pays `amount` of alms from the parish purse, from the oldest alms first. Returns what was paid. */
export function spendParishAlms(market: Market, amount: number): number {
  const paid = rn(Math.min(Math.max(0, amount), getParishAlms(market)), 2);
  if (!(paid > 0) || !market.foodLedger) return 0;
  const purses = getLordPurses();
  const key = parishPurseKey(market.i);
  postLordPurseCash(purses, key, -paid, "parish.alms");
  const slots = almsSlots(market);
  const newest = ((((market.foodLedger.parishAlmsMonth ?? 1) - 1) % 12) + 12) % 12;
  let left = paid;
  for (let k = 1; k <= 12 && left > 0; k++) {
    const slot = (newest + k) % 12;
    const take = Math.min(left, Math.max(0, slots[slot]));
    slots[slot] = rn(slots[slot] - take, 2);
    left = rn(left - take, 2);
  }
  market.foodLedger.parishAlms = slots;
  return paid;
}

/** The part of a purse kept as alms, which its household does not spend (lordHouseholds.ts). */
export function getReservedParishAlms(purseKey: string): number {
  const [kind, idText] = purseKey.split(":");
  if (kind !== "parish") return 0;
  const market = getMarkets().find(m => m.i === Number(idText));
  return market ? getParishAlms(market) : 0;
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

function pay(owner: RightOwner, stateId: number, amount: number, channel?: string): number {
  if (!(amount > 0)) return 0;
  const account = getRightOwnerAccount(owner, stateId) ?? getRightOwnerAccount({ kind: "state", id: stateId }, stateId);
  if (!account) return 0;
  account.change(amount, channel);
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
  const result: LordsDuesResult = {
    rent: 0,
    tithe: titheInKind[1],
    rentDue: 0,
    titheDue: titheInKind[0],
    landTax: landTaxInKind[1],
    landTaxDue: landTaxInKind[0]
  };
  titheInKind = [0, 0];
  landTaxInKind = [0, 0];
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
    const baseRentShare = settings.lordsRentIncomeShare;
    const currentYear = getSimulationYear();
    const plannedPayments: { owner: RightOwner; stateId: number; due: number }[] = [];
    let rawRentDue = 0;

    if (baseRentShare > 0 && income > 0) {
      for (const { cellId, stateId, points } of cells) {
        const state = pack.states?.[stateId];
        if (!state?.i || state.removed) continue;
        const cellIncome = (income * points) / total;
        if (!(cellIncome > 0)) continue;
        const shares = sharesByState.get(stateId)?.get(cellId);
        if (!sharesByState.has(stateId)) {
          const due = cellIncome * baseRentShare;
          if (due > 0) {
            plannedPayments.push({ owner: fallbackRentOwner(state, cellId), stateId, due });
            rawRentDue += due;
          }
          continue;
        }
        let coveredBp = 0;
        for (const [holdingId, basisPoints] of shares ?? []) {
          const bp = Math.min(10_000 - coveredBp, Math.max(0, basisPoints));
          if (!(bp > 0)) continue;
          coveredBp += bp;
          const rate = getHoldingEffectiveRentRate(holdingId, baseRentShare, currentYear);
          const due = cellIncome * (bp / 10_000) * rate;
          if (due > 0) {
            plannedPayments.push({ owner: { kind: "holding", id: holdingId }, stateId, due });
            rawRentDue += due;
          }
        }
        const leftBp = Math.max(0, 10_000 - coveredBp);
        if (leftBp > 0) {
          const due = cellIncome * (leftBp / 10_000) * baseRentShare;
          if (due > 0) {
            plannedPayments.push({ owner: { kind: "state", id: stateId }, stateId, due });
            rawRentDue += due;
          }
        }
      }
    }

    const rentDue = rn(rawRentDue, 2);
    result.titheDue += titheDue;
    result.rentDue += rentDue;
    const tithe = debitRuralHouseholdWealth(market, titheDue, "lords.tithe");
    const rent = debitRuralHouseholdWealth(market, rentDue, "lords.rent");
    if (!(tithe > 0) && !(rent > 0)) continue;

    let paid = 0;
    let lastPayee: [RightOwner, number] | undefined;
    if (rent > 0 && rawRentDue > 0) {
      const ratio = rent / rawRentDue;
      for (const { owner, stateId, due } of plannedPayments) {
        const part = rn(Math.min(rent - paid, due * ratio), 2);
        if (!(part > 0)) continue;
        paid = rn(paid + pay(owner, stateId, part), 2);
        lastPayee = [owner, stateId];
      }
    }
    // Rounding by cell leaves a few pennies; they go to the last payee rather than vanish.
    const remainder = rn(rent - paid, 2);
    if (remainder > 0 && lastPayee) pay(lastPayee[0], lastPayee[1], remainder);
    else if (remainder > 0)
      setRuralHouseholdCash(ledger, rn((ledger.ruralHouseholdWealth ?? 0) + remainder, 2), "lords.rent");

    // The parish clergy and the religious houses holding the parish took the tithe into local barns
    // and spent it locally: it goes to the market's parish purse (lordHouseholds.ts spends it).
    if (tithe > 0) creditParishPurse(market, tithe);

    result.rent += rent;
    result.tithe += tithe;
  }
  result.rent = rn(result.rent, 2);
  result.tithe = rn(result.tithe, 2);
  result.rentDue = rn(result.rentDue, 2);
  result.titheDue = rn(result.titheDue, 2);
  return result;
}
