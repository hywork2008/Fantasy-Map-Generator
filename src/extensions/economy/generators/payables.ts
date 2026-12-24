/**
 * A market's claims: what it owes (docs/plan/economy/advance-time-economy-pipeline.md §4.4) and the livestock salt
 * its farms owe it.
 *
 * - The farms, for grain bought on credit (`ruralGrain`; `titheGrain` is the parishes' part of it,
 *   `landTaxGrain` the lords'), for hay
 *   (`ruralHay`) and for wool, honey and fibres (`ruralGoods`).
 * - The towns, for consigned goods that have sold (`craft`, by town then good, as [units, worth]).
 * - The saltworks, for salt bought on credit (`salt`, by saltworks id).
 * - Other markets' merchant houses, for cargo bought on credit (`trade`, by creditor market id); `grainTrade` is the
 *   part of it owed for merchant grain.
 * - `ruralSaltReceivable`: the livestock salt the farms took on account (they owe the market).
 * - `ruralGoodsReceivable`: the household drink and food the farms took on account (they owe the market).
 * - `townGoods`: the household drink and food the town households took on account, by town (they owe the market).
 *
 * Only this module touches where a claim is stored, so the storage can change without the callers. A call site keeps
 * its own arithmetic (a refactor must not change a number): it reads a claim, computes, and writes it back.
 *
 * settlePayables(market, phase) holds the order and the shares in which the market repays its creditors in each
 * step of the month that repays them.
 */

import { getEconomicMonth } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings, isGrainRepaymentMonth } from "@/simulation/marketSettings";
import { postMarketCash } from "./accounts";
import { debitHouseholdWealth } from "./burgMarketLedgers";
import { creditRuralHouseholdWealth, debitRuralHouseholdWealth } from "./householdWealth";
import { creditLandTaxSale, creditTitheGrainSale } from "./lordsDues";
import type { Market, MarketClaims, MarketTreasury } from "./marketTypes";
import { getGrainTradeOwed, MerchantTradeCapital, repayGrainTradePayables } from "./merchantTradeCapital";
import type { Saltworks } from "./saltLogisticsTypes";
import { getSaltOwnerAccount } from "./saltOwnership";

/** A claim held as one amount. */
export type ScalarClaim =
  | "ruralGrain"
  | "titheGrain"
  | "landTaxGrain"
  | "ruralHay"
  | "ruralGoods"
  | "ruralSaltReceivable"
  | "ruralGoodsReceivable";
/** A claim held as an amount per creditor. */
export type KeyedClaim = "salt" | "trade" | "grainTrade" | "townGoods";
/** [units, worth] of one good a town consigned and the market sold. */
export type CraftClaimRow = [number, number];
export type CraftClaims = NonNullable<MarketClaims["craft"]>;

const open = (treasury: MarketTreasury): MarketClaims => {
  treasury.claims ??= {};
  return treasury.claims;
};

/** The claim (undefined when the market never held one; the farms' grain credit reads as 0). */
export function readClaim(treasury: MarketTreasury | undefined, kind: ScalarClaim): number | undefined {
  if (!treasury) return undefined;
  const value = treasury.claims?.[kind];
  return kind === "ruralGrain" ? (value ?? 0) : value;
}

export function writeClaim(treasury: MarketTreasury, kind: ScalarClaim, value: number): void {
  open(treasury)[kind] = value;
}

/** The claims per creditor (undefined when there are none). Write them with writeKeyedClaim / dropKeyedClaim. */
export function claimsBy(
  treasury: MarketTreasury | undefined,
  kind: KeyedClaim
): Readonly<Record<string, number>> | undefined {
  return treasury?.claims?.[kind];
}

/** Sets what is owed to one creditor, creating the record when there is none. */
export function writeKeyedClaim(treasury: MarketTreasury, kind: KeyedClaim, key: string | number, value: number): void {
  const claims = open(treasury);
  claims[kind] ??= {};
  claims[kind][key] = value;
}

/** Removes one creditor's claim (the record stays, empty or not; pruneKeyedClaims removes it). */
export function dropKeyedClaim(treasury: MarketTreasury | undefined, kind: KeyedClaim, key: string | number): void {
  if (treasury?.claims?.[kind]) delete treasury.claims[kind][key];
}

/** Removes the record when no creditor is left in it. */
export function pruneKeyedClaims(treasury: MarketTreasury, kind: KeyedClaim): void {
  const record = treasury.claims?.[kind];
  if (record && !Object.keys(record).length) delete treasury.claims![kind];
}

/** Closes every claim of a market that is gone (its creditors were paid or written off by the caller). */
export function clearClaims(treasury: MarketTreasury): void {
  delete treasury.claims;
}

/** The towns' consignment claims (undefined when there are none). */
export function craftClaims(treasury: MarketTreasury | undefined): Readonly<CraftClaims> | undefined {
  return treasury?.claims?.craft;
}

/** Opens the towns' consignment claims, empty when there are none. */
export function ensureCraftClaims(treasury: MarketTreasury): void {
  open(treasury).craft ??= {};
}

/** A town is owed `units` more of a sold consignment, worth `worth`. */
export function addCraftClaim(
  treasury: MarketTreasury,
  burgId: number,
  goodId: number,
  units: number,
  worth: number
): void {
  const claims = open(treasury);
  claims.craft ??= {};
  const byGood = claims.craft[burgId] ?? {};
  claims.craft[burgId] = byGood;
  const owed = byGood[goodId] ?? [0, 0];
  byGood[goodId] = [owed[0] + units, rn(owed[1] + worth, 2)];
}

/** The absorbing market owes the towns what the dissolved one owed them. */
export function mergeCraftClaims(from: MarketTreasury, target: MarketTreasury): void {
  const source = craftClaims(from);
  if (!source) return;
  const claims = open(target);
  claims.craft ??= {};
  const table = claims.craft;
  for (const [outer, rows] of Object.entries(source)) {
    const into = table[+outer] ?? {};
    table[+outer] = into;
    for (const [inner, row] of Object.entries(rows)) {
      const held = into[+inner] ?? [0, 0];
      into[+inner] = [held[0] + row[0], rn(held[1] + row[1], 2)];
    }
  }
}

/** Owed per kind, each creditor counted at no less than 0. */
function owed(treasury: MarketTreasury | undefined, kind: ScalarClaim | KeyedClaim | "craft"): number[] {
  if (!treasury) return [];
  if (kind === "craft") {
    const out: number[] = [];
    for (const byGood of Object.values(craftClaims(treasury) ?? {}))
      for (const [, worth] of Object.values(byGood)) out.push(Math.max(0, worth));
    return out;
  }
  if (kind === "salt" || kind === "trade" || kind === "grainTrade")
    return Object.values(claimsBy(treasury, kind as KeyedClaim) ?? {}).map(value => Math.max(0, value));
  return [Math.max(0, readClaim(treasury, kind as ScalarClaim) ?? 0)];
}

/** What the market owes for `kinds`, added in the order given (each creditor at no less than 0). */
export function sumClaims(
  treasury: MarketTreasury | undefined,
  kinds: readonly (ScalarClaim | KeyedClaim | "craft")[]
): number {
  let total = 0;
  for (const kind of kinds) for (const value of owed(treasury, kind)) total += value;
  return total;
}

/** The farms' grain credit and the parishes' and lords' parts of it, after a farmgate purchase not fully paid in cash. */
export function accrueFarmgateCredit(
  treasury: MarketTreasury,
  unpaid: number,
  titheOwed: number,
  cap: number,
  landTaxOwed = 0
): void {
  writeClaim(treasury, "ruralGrain", rn(readClaim(treasury, "ruralGrain")! + unpaid, 2));
  if (titheOwed > 0) writeClaim(treasury, "titheGrain", rn((readClaim(treasury, "titheGrain") ?? 0) + titheOwed, 2));
  if (landTaxOwed > 0)
    writeClaim(treasury, "landTaxGrain", rn((readClaim(treasury, "landTaxGrain") ?? 0) + landTaxOwed, 2));
  // Grain on credit that has not sold within about a year (given to penniless farm families, milled, spoiled) is no
  // longer owed: the debt is a claim, not money, and without this cap it grew without bound
  // (docs/plan/initial-wealth-calibration.md §5.2). The written-off credit falls on parish, lords and families by
  // their shares of it.
  const grain = readClaim(treasury, "ruralGrain")!;
  if (grain > cap) {
    const tithe = readClaim(treasury, "titheGrain");
    if (tithe) writeClaim(treasury, "titheGrain", rn((tithe * cap) / grain, 2));
    const landTax = readClaim(treasury, "landTaxGrain");
    if (landTax) writeClaim(treasury, "landTaxGrain", rn((landTax * cap) / grain, 2));
    writeClaim(treasury, "ruralGrain", cap);
  }
}

/**
 * Repays `repay` of the market's grain credit: the parish's and the lords' parts, by their shares of what is owed, to
 * the parish purse and the lords of the land, the rest to the farm families. The caller has taken the cash from the market.
 */
export function repayRuralGrainPayable(market: Market, repay: number): void {
  const treasury = market.marketTreasury;
  if (!treasury || !(repay > 0)) return;
  const grain = readClaim(treasury, "ruralGrain")!;
  const owedNow = Math.max(0, grain);
  const tithe = readClaim(treasury, "titheGrain");
  const titheOwed = Math.min(Math.max(0, tithe ?? 0), owedNow);
  const toParish = owedNow > 0 ? rn(Math.min(titheOwed, (repay * titheOwed) / owedNow), 2) : 0;
  const landTax = readClaim(treasury, "landTaxGrain");
  const landTaxOwed = Math.min(Math.max(0, landTax ?? 0), rn(owedNow - titheOwed, 2));
  const toLords = landTaxOwed > 0 ? rn(Math.min(landTaxOwed, repay - toParish, (repay * landTaxOwed) / owedNow), 2) : 0;
  writeClaim(treasury, "ruralGrain", rn(grain - repay, 2));
  if (tithe !== undefined) writeClaim(treasury, "titheGrain", rn(titheOwed - toParish, 2));
  if (toParish > 0) creditTitheGrainSale(market, 0, toParish);
  if (landTax !== undefined) writeClaim(treasury, "landTaxGrain", rn(landTaxOwed - toLords, 2));
  if (toLords > 0) creditLandTaxSale(market, 0, toLords);
  creditRuralHouseholdWealth(market, rn(repay - toParish - toLords, 2), "rural.grainRepay");
}

/** Pays the farms up to `amount` of the hay the market owes them; returns what it paid. */
function repayRuralHay(market: Market, amount: number): number {
  const treasury = market.marketTreasury;
  const hay = readClaim(treasury, "ruralHay");
  if (!treasury || !hay) return 0;
  const repay = rn(Math.min(Math.max(0, amount), Math.max(0, treasury.balance), hay), 2);
  if (!(repay > 0)) return 0;
  writeClaim(treasury, "ruralHay", rn(hay - repay, 2));
  postMarketCash(treasury, -repay, "rural.hayPayable");
  creditRuralHouseholdWealth(market, repay, "rural.hayRepay");
  return repay;
}

/** Pays the farms up to `amount` of the rural goods the market owes them; returns what it paid. */
function repayRuralGoods(market: Market, amount: number): number {
  const treasury = market.marketTreasury;
  const goods = readClaim(treasury, "ruralGoods");
  if (!treasury || !goods) return 0;
  const repay = rn(Math.min(Math.max(0, amount), Math.max(0, treasury.balance), goods), 2);
  if (!(repay > 0)) return 0;
  writeClaim(treasury, "ruralGoods", rn(goods - repay, 2));
  postMarketCash(treasury, -repay, "rural.goodsPayable");
  creditRuralHouseholdWealth(market, repay, "rural.goodsRepay");
  return repay;
}

const cents = (value: number): number => Math.round(value * 100) / 100;

export type PayablesPhase =
  /**
   * The monthly surplus payout: grain on quarter days, then hay, rural goods and the merchant houses. What the farms
   * are paid is added to `total.paid` (the payout's running total over the markets, rounded at each addition).
   */
  | { phase: "surplusPayout"; total: { paid: number } }
  /** The month's staple sales in the towns: `revenue` comes in, part repays the merchants' grain and the farms. */
  | { phase: "stapleSale"; revenue: number }
  /** Fodder sold from hay bought on credit: up to `amount` of the hay credit. */
  | { phase: "fodderSale"; amount: number }
  /**
   * The consigned town goods that sold: paid from the market's cash, shared with the farms' credit due this month
   * when `shareWithRural`. `payTown` moves the cash and records the sale.
   */
  | {
      phase: "craftConsignment";
      shareWithRural: boolean;
      burgs: readonly Burg[];
      payTown: (burg: Burg, goodId: number, pay: number, units: number) => void;
    }
  /** Salt credit, from `cash`, oldest saltworks first; a vanished works' credit lapses. */
  | { phase: "salt"; operations: readonly Saltworks[]; cash: number }
  /** The farms pay down the livestock salt they took on account, from `allowance`. */
  | { phase: "ruralSaltReceivable"; allowance: number }
  | { phase: "ruralGoodsReceivable"; allowance: number }
  | { phase: "townGoodsReceivable"; burgId: number; allowance: number };

/** Repays the market's creditors in this phase's order and shares. Returns what was paid. */
export function settlePayables(market: Market, step: PayablesPhase): number {
  switch (step.phase) {
    case "surplusPayout":
      return settleSurplusPayout(market, step.total);
    case "stapleSale":
      return settleStapleSale(market, step.revenue);
    case "fodderSale":
      return repayRuralHay(market, step.amount);
    case "craftConsignment":
      return settleCraftConsignment(market, step.shareWithRural, step.burgs, step.payTown);
    case "salt":
      return settleSalt(market, step.operations, step.cash);
    case "ruralSaltReceivable":
      return settleRuralSaltReceivable(market, step.allowance);
    case "ruralGoodsReceivable":
      return settleRuralGoodsReceivable(market, step.allowance);
    case "townGoodsReceivable":
      return settleTownGoodsReceivable(market, step.burgId, step.allowance);
  }
}

/** Whether the month being settled (outside a settlement, the current one) repays the farms' grain credit. */
function isGrainRepaymentDue(): boolean {
  return isGrainRepaymentMonth(getEconomicMonth());
}

/**
 * Farmers are paid what they are owed from any cash, before the market keeps a reserve or anyone takes a profit; with
 * quarter-day repayment only in those months (docs/plan/grain-quarter-day-payment.md). Then the hay it bought on
 * credit, from cash the Fodder sales alone did not repay (army orders), the wool, honey and fibres
 * (rural-goods-farmgate-payment.md §3.1), and the houses whose cargo it bought on credit
 * (long-distance-merchant-reach-capital.md §5.1). Returns what the farms were paid.
 */
function settleSurplusPayout(market: Market, total: { paid: number }): number {
  const treasury = market.marketTreasury!;
  const before = total.paid;
  const repay = isGrainRepaymentDue()
    ? rn(Math.min(Math.max(0, treasury.balance), Math.max(0, readClaim(treasury, "ruralGrain")!)), 2)
    : 0;
  if (repay > 0) {
    postMarketCash(treasury, -repay, "rural.grainPayable");
    repayRuralGrainPayable(market, repay);
    total.paid = rn(total.paid + repay, 2);
  }
  total.paid = rn(total.paid + repayRuralHay(market, Number.POSITIVE_INFINITY), 2);
  total.paid = rn(total.paid + repayRuralGoods(market, Number.POSITIVE_INFINITY), 2);
  MerchantTradeCapital.repayPayables(market);
  return total.paid - before;
}

/**
 * The staple sales come into the market's cash. On quarter days part repays the farms' grain credit, shared with the
 * merchants' grain credit by what each is owed (Simulation settings `grainDebtRepayment` "shared"). Repaying the farms
 * is the deferred half of the farmgate payment reaching their wallet (docs/plan/economy-coupling-audit.md); the
 * parish's tithe grain part goes to its purse. Returns what the farms were repaid.
 */
function settleStapleSale(market: Market, revenue: number): number {
  if (revenue <= 0) return 0;
  const treasury = market.marketTreasury ?? { balance: 0 };
  const merchantOwed = getMarketSettings().grainDebtRepayment === "shared" ? getGrainTradeOwed(treasury) : 0;
  const farmOwed = Math.max(0, readClaim(treasury, "ruralGrain")!);
  const merchantShare = merchantOwed > 0 ? merchantOwed / (merchantOwed + farmOwed) : 0;
  const repayment = isGrainRepaymentDue() ? Math.min(farmOwed, revenue * (1 - merchantShare)) : 0;
  postMarketCash(treasury, revenue - repayment, "food.stapleSale");
  market.marketTreasury = treasury;
  if (merchantShare > 0) repayGrainTradePayables(market, rn(revenue * merchantShare, 2));
  repayRuralGrainPayable(market, repayment);
  return repayment;
}

/**
 * Pays the towns for their consigned goods that sold. When the cash cannot cover both these and the farms' credit due
 * this month (quarter-day grain, hay and rural goods), it is split by what each is owed, so neither creditor starves
 * the other. The salt works, the merchant houses and open-account cargo are paid later, from what is left. A removed
 * town is still owed: `payTown` pays whoever took over its money (orphanedAssets.ts payRemovedTown). Returns what the
 * towns were paid.
 */
function settleCraftConsignment(
  market: Market,
  shareWithRural: boolean,
  burgs: readonly Burg[],
  payTown: (burg: Burg, goodId: number, pay: number, units: number) => void
): number {
  const treasury = market.marketTreasury!;
  const claims = open(treasury);
  claims.craft ??= {};
  const payables = claims.craft;
  let total = 0;
  for (const [burgIdStr, byGood] of Object.entries(payables)) {
    const burg = burgs[+burgIdStr];
    if (!burg?.i) delete payables[+burgIdStr];
    else for (const [, row] of Object.entries(byGood)) total += row[1];
  }
  const rawCash = Math.max(0, treasury.balance);
  if (!(total > 0) || !(rawCash > 0)) return 0;
  const repayGrainNow = shareWithRural && isGrainRepaymentDue();
  const ruralDue = shareWithRural
    ? (repayGrainNow ? Math.max(0, readClaim(treasury, "ruralGrain") ?? 0) : 0) +
      Math.max(0, readClaim(treasury, "ruralHay") ?? 0) +
      Math.max(0, readClaim(treasury, "ruralGoods") ?? 0)
    : 0;
  const cash = ruralDue > 0 && rawCash < total + ruralDue ? rn(rawCash * (total / (total + ruralDue)), 2) : rawCash;
  if (!(cash > 0)) return 0;
  const scale = Math.min(1, cash / total);
  let paid = 0;
  for (const [burgIdStr, byGood] of Object.entries(payables)) {
    const burg = burgs[+burgIdStr];
    for (const [goodIdStr, row] of Object.entries(byGood)) {
      const pay = rn(row[1] * scale, 2);
      if (!(pay > 0) || !(row[0] > 0)) continue;
      const units = row[0] * scale;
      payTown(burg, +goodIdStr, pay, units);
      paid += pay;
      row[0] -= units;
      row[1] = rn(row[1] - pay, 2);
      if (!(row[1] > 0)) delete byGood[+goodIdStr];
    }
    if (!Object.keys(byGood).length) delete payables[+burgIdStr];
  }
  return paid;
}

/** Repays Salt credit from free cash, oldest saltworks id first; a vanished works' credit lapses. */
function settleSalt(market: Market, operations: readonly Saltworks[], cash: number): number {
  const treasury = market.marketTreasury;
  const payables = claimsBy(treasury, "salt");
  if (!treasury || !payables) return 0;
  let repaid = 0;
  for (const id of Object.keys(payables).sort((a, b) => Number(a) - Number(b))) {
    const operation = operations.find(o => o.i === Number(id));
    const account = operation ? getSaltOwnerAccount(operation) : null;
    if (!account) {
      dropKeyedClaim(treasury, "salt", id);
      continue;
    }
    const pay = cents(Math.min(payables[id], Math.max(0, cash - repaid)));
    if (!(pay > 0)) continue;
    postMarketCash(treasury, -pay, "salt.finance", null);
    account.change(pay);
    repaid = cents(repaid + pay);
    writeKeyedClaim(treasury, "salt", id, cents(payables[id] - pay));
    if (!(payables[id] > 0)) dropKeyedClaim(treasury, "salt", id);
  }
  pruneKeyedClaims(treasury, "salt");
  return repaid;
}

/** Rural households first pay down the livestock salt they owe, from the month's allowance. */
function settleRuralSaltReceivable(market: Market, allowance: number): number {
  const due = readClaim(market.marketTreasury, "ruralSaltReceivable") ?? 0;
  if (!(due > 0) || !market.marketTreasury) return 0;
  const paid = debitRuralHouseholdWealth(market, Math.min(due, allowance), "salt.ruralReceivable");
  writeClaim(market.marketTreasury, "ruralSaltReceivable", rn(due - paid, 2));
  postMarketCash(market.marketTreasury, paid, "salt.ruralReceivable", null);
  return paid;
}

/** The farms repay the household goods they took on account, from the month's town goods budget (§10.32). */
function settleRuralGoodsReceivable(market: Market, allowance: number): number {
  const due = readClaim(market.marketTreasury, "ruralGoodsReceivable") ?? 0;
  if (!(due > 0) || !market.marketTreasury || !(allowance > 0)) return 0;
  const paid = debitRuralHouseholdWealth(market, Math.min(due, allowance), "household.ruralGoodsRepay");
  writeClaim(market.marketTreasury, "ruralGoodsReceivable", rn(due - paid, 2));
  postMarketCash(market.marketTreasury, paid, "household.ruralGoodsRepay");
  return paid;
}

/** A town's households repay the household goods they took on account, from their purse above its buffer (§10.33). */
function settleTownGoodsReceivable(market: Market, burgId: number, allowance: number): number {
  const treasury = market.marketTreasury;
  const due = claimsBy(treasury, "townGoods")?.[burgId] ?? 0;
  if (!treasury || !(due > 0) || !(allowance > 0)) return 0;
  const paid = debitHouseholdWealth(burgId, Math.min(due, allowance), "household.townGoodsRepay");
  if (!(paid > 0)) return 0;
  const left = rn(due - paid, 2);
  if (left > 0) writeKeyedClaim(treasury, "townGoods", burgId, left);
  else {
    dropKeyedClaim(treasury, "townGoods", burgId);
    pruneKeyedClaims(treasury, "townGoods");
  }
  postMarketCash(treasury, paid, "household.townGoodsRepay");
  return paid;
}

/** A town's households take household goods worth `amount` on account: they owe the market it (§10.33). */
export function addTownGoodsReceivable(market: Market, burgId: number, amount: number): void {
  if (!(amount > 0)) return;
  market.marketTreasury ??= { balance: 0 };
  const due = claimsBy(market.marketTreasury, "townGoods")?.[burgId] ?? 0;
  writeKeyedClaim(market.marketTreasury, "townGoods", burgId, rn(due + amount, 2));
}

/** The farm families take household goods worth `amount` on account: they owe the market it (§10.32). */
export function addRuralGoodsReceivable(market: Market, amount: number): void {
  if (!(amount > 0)) return;
  market.marketTreasury ??= { balance: 0 };
  writeClaim(
    market.marketTreasury,
    "ruralGoodsReceivable",
    rn((readClaim(market.marketTreasury, "ruralGoodsReceivable") ?? 0) + amount, 2)
  );
}

/** Moves the farms' claims on a dissolved market to the one absorbing it (the other claims move with the treasury). */
export function mergeClaims(from: MarketTreasury, target: MarketTreasury): void {
  writeClaim(target, "ruralGrain", rn(readClaim(target, "ruralGrain")! + readClaim(from, "ruralGrain")!, 2));
  for (const kind of ["titheGrain", "landTaxGrain", "ruralHay", "ruralGoods"] as const) {
    const value = readClaim(from, kind);
    if (value) writeClaim(target, kind, rn((readClaim(target, kind) ?? 0) + value, 2));
  }
}
