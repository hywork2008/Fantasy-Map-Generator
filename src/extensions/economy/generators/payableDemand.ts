/**
 * How much of what a market's households ask of a good they can pay for, for the good's price
 * (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A5). Cauldrons, nails and cider stood in stock for months
 * while the farm families' budget in town was spent before their turn, and the price went by all they wanted. The
 * budget itself says nothing when the prices are set: it opens after them. So the share is the one the last month
 * with stock showed, and a market out of the good keeps the share it had: an empty shelf does not lower the demand.
 */
import { rn } from "@/extensions/hostUtils";
import type { Market } from "./marketTypes";

/** Records a month's purchase: `offered` units asked for and in stock, `bought` of them paid for. */
export function recordPayableShare(market: Market, goodId: number, offered: number, bought: number): void {
  if (!(offered > 0)) return;
  market.payableShares ??= {};
  market.payableShares[goodId] = rn(Math.min(1, Math.max(0, bought) / offered), 4);
}

/** Share of the households' wanted units they could pay for when they last found the good in stock; 1 until then. */
export function getPayableShare(market: Market | undefined, goodId: number): number {
  return market?.payableShares?.[goodId] ?? 1;
}
