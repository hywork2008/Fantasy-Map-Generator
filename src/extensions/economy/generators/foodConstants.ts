import type { GrainRation } from "../../../generators/settlementClearance.types";

/**
 * The earlier annual grain of one resident in lots (200 kg); also the lot's definition (a lot is
 * 200 / 0.43 kg). The ration in force is `getGrainRation()` (docs/plan/grain-ration-1300.md).
 */
export const GROSS_FOOD_NEED = 0.43;
const LEGACY_NEED_KG = 200;

/** A country person's grain a year in lots at a grain diet share of 1. */
export function getRuralNeedLots(ration: GrainRation): number {
  return (ration.ruralNeedKg * GROSS_FOOD_NEED) / LEGACY_NEED_KG;
}

/** A town person's grain eaten a year in lots. */
export function getTownNeedLots(ration: GrainRation): number {
  return (ration.townNeedKg * GROSS_FOOD_NEED) / LEGACY_NEED_KG;
}

/** A town person's grain a year in lots, the brewers' ale included: what feeding a town takes. */
export function getTownGrainLots(ration: GrainRation): number {
  return ((ration.townNeedKg + ration.townAleGrainKg) * GROSS_FOOD_NEED) / LEGACY_NEED_KG;
}

/** Grains and other durable staples remain usable for roughly one season in transit. */
export const FOOD_SPOILAGE_HALF_LIFE_DAYS = 90;
