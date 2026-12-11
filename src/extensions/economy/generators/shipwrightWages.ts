/**
 * Shipwrights' wages (docs/plan/ship-value.md §6.4). Each 2.5 points of a hull, its owner pays the
 * shipwrights of those points together with their materials, into the yard town's households, under
 * one channel on both sides. The rate is the yard market's town wage times the shipwrights' multiple
 * (`fmg-shipwright-wage-multiple`).
 */

import type { ShipbuildingOwner } from "@/extensions/hostTypes";
import { getShipwrightWageMultiple } from "@/simulation/shipyardBuildSettings";
import { DEFAULT_PEOPLE_PER_POPULATION_POINT } from "./craftScale";
import type { Market } from "./marketTypes";
import { getSubsistenceWage } from "./subsistenceWage";

export const SHIPWRIGHT_WAGES_CHANNEL = "shipbuilding.wages";

/** A shipwright's wage for a month at the yard market: the town wage of one person times the multiple. */
export function getShipwrightWagePerPersonMonth(market: Pick<Market, "goods"> | undefined): number {
  return (getSubsistenceWage(market) / DEFAULT_PEOPLE_PER_POPULATION_POINT) * getShipwrightWageMultiple();
}

/** One payment of shipwrights' wages, as the GDP audits read it (`getShipwrightLabourIncome()`). */
export interface ShipwrightWagePayment {
  yardBurgId: number;
  marketId: number;
  owner: ShipbuildingOwner;
  payer: "burg" | "state";
  amount: number;
}

type Observer = (payment: ShipwrightWagePayment) => void;
let observer: Observer | null = null;

/** Measurement hook: every wage payment as it is made. */
export function setShipwrightWageObserver(next: Observer | null): void {
  observer = next;
}

export function noteShipwrightWagePayment(payment: ShipwrightWagePayment): void {
  observer?.(payment);
}
