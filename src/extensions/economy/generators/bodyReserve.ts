/**
 * How well fed a town's people have been, `Burg.bodyReserve` from 1 (strong) to 0 (starved): it falls with each month
 * short of food and comes back over the months eaten in full (docs/plan/living-shortfall-penalties.md §3.4). Host
 * demography makes the weak die more of cold, bad water and the illnesses of childhood; the deaths of hunger itself
 * stay with `Burg.foodSecurity`.
 */
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";

/** A month short by less than this counts as eaten in full: it is rounding, or a meal missed. */
const FULL_MONTH_SHORTAGE = 0.01;

/** Settles one month of the town's staple: what its people needed and what they got, lodgers left out. */
export function settleBodyReserve(burg: Burg, needed: number, eaten: number): void {
  if (!(needed > 0)) return;
  const shortage = Math.max(0, Math.min(1, (needed - eaten) / needed));
  const { bodyReserveLoss, bodyReserveRecovery } = getMarketSettings();
  const change = shortage < FULL_MONTH_SHORTAGE ? bodyReserveRecovery : -shortage * bodyReserveLoss;
  burg.bodyReserve = rn(Math.max(0, Math.min(1, (burg.bodyReserve ?? 1) + change)), 4);
}
