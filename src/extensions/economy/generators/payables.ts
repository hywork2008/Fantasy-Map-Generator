/**
 * settlePayables(market, phase) holds the order and the shares in which a market repays its creditors in each step
 * of the month that repays them (docs/plan/economy/advance-time-economy-pipeline.md §4.4). The claims themselves are
 * in marketClaims.ts.
 */

import { getEconomicMonth } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings, isGrainRepaymentMonth } from "@/simulation/marketSettings";
import { postMarketCash } from "./accounts";
import { debitHouseholdWealth } from "./burgMarketLedgers";
import { creditLandTaxSale, creditTitheGrainSale } from "./lordsDues";
import {
  claimsBy,
  dropKeyedClaim,
  openClaims,
  pruneKeyedClaims,
  readClaim,
  writeClaim,
  writeKeyedClaim
} from "./marketClaims";
import type { Market } from "./marketTypes";
import { getGrainTradeOwed, MerchantTradeCapital, repayGrainTradePayables } from "./merchantTradeCapital";
import { creditRuralHouseholdWealth, debitRuralHouseholdWealth } from "./ruralHouseholdWealth";
import type { Saltworks } from "./saltLogisticsTypes";
import { getSaltOwnerAccount } from "./saltOwnership";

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
  const claims = openClaims(treasury);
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
