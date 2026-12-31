/**
 * How well fed people have been, `Burg.bodyReserve` in towns and ruralHunger.ts in the countryside: from 1 (strong) to 0
 * (the reserve is spent) it falls with each month short of food and comes back over the months eaten in full
 * (docs/plan/living-shortfall-penalties.md §3.4). Host demography makes the weak die more of cold, bad water and the
 * illnesses of childhood. Below 0 it counts the hunger that goes on after that, of which people die (hungerDeaths.ts,
 * docs/plan/great-famine-mortality.md §4.4).
 */
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getHungerToll, getTownHungerGroups, HUNGER_RESERVE_FLOOR } from "@/generators/hungerDeaths";
import { getMarketSettings } from "@/simulation/marketSettings";
import { splitMeals } from "./poorMeals";

/** A month short by less than this counts as eaten in full: it is rounding, or a meal missed. */
const FULL_MONTH_SHORTAGE = 0.01;

/**
 * The reserve after a month in which people needed `needed` and got `eaten`. Below 0 a month eaten in full makes good a
 * month without food; strength comes back slower than that. It falls below 0 only in a `dearth` (isDearth): where one
 * town cannot pay among neighbours with bread to spare, its people beg, borrow or leave before they starve.
 */
export function getBodyReserveAfterMonth(reserve: number, needed: number, eaten: number, dearth: boolean): number {
  if (!(needed > 0)) return reserve;
  const shortage = Math.max(0, Math.min(1, (needed - eaten) / needed));
  const { bodyReserveLoss, bodyReserveRecovery } = getMarketSettings();
  if (shortage >= FULL_MONTH_SHORTAGE)
    return rn(Math.max(dearth ? HUNGER_RESERVE_FLOOR : Math.min(0, reserve), reserve - shortage * bodyReserveLoss), 4);
  return rn(reserve < 0 ? Math.min(0, reserve + bodyReserveLoss) : Math.min(1, reserve + bodyReserveRecovery), 4);
}

/** Whether the market's staple costs more than a wage bears (`landPoorBearablePrice` times the usual price). */
export function isDearth(price: number, usualPrice: number): boolean {
  return usualPrice > 0 && price > usualPrice * getMarketSettings().landPoorBearablePrice;
}

/**
 * Settles one month of the town's staple: what its people needed and what they got, lodgers left out. With
 * `townPoorShare` those who live by the day are the first to go short and have a reserve of their own.
 */
export function settleBodyReserve(burg: Burg, needed: number, eaten: number, dearth: boolean): void {
  if (!(needed > 0)) return;
  const { townPoorShare } = getMarketSettings();
  const before = burg.bodyReserve ?? 1;
  if (!(townPoorShare > 0)) {
    burg.bodyReserve = getBodyReserveAfterMonth(before, needed, eaten, dearth);
    delete burg.poorBodyReserve;
    return;
  }
  const meals = splitMeals(needed, eaten, 0, townPoorShare);
  burg.poorBodyReserve = getBodyReserveAfterMonth(
    burg.poorBodyReserve ?? before,
    needed * townPoorShare,
    meals.poor,
    dearth
  );
  burg.bodyReserve = getBodyReserveAfterMonth(before, needed * (1 - townPoorShare), meals.betterOff, dearth);
}

/**
 * The work a town's craftsmen and builders manage this month over their usual, 1 when fed and warm: the hungry and the
 * cold make less, and nobody else in the town has their trade (docs/plan/living-shortfall-penalties.md §3.5). It is laid
 * on what is made, not on the number of hands: three in five of a town's have no work and would stand in at once.
 */
export function getTownWorkCapacity(burg: Burg): number {
  const { hungerWorkLoss, coldWorkLoss } = getMarketSettings();
  const share = (value: number) => Math.max(0, Math.min(1, value));
  const hunger = hungerWorkLoss * getHungerToll(getTownHungerGroups(burg)).weakness;
  const cold = coldWorkLoss * share(burg.coldExposure ?? 0);
  return Math.max(0, 1 - hunger - cold);
}
