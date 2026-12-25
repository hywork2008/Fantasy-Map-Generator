import { getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import type { UrbanWaterSystem } from "../urbanWaterTypes";

/** Map UrbanWaterSystem metrics to the host 0–100 civic sanitation score. */
export function sanitationScoreFromSystem(system: UrbanWaterSystem): number {
  const score =
    system.drinkingWaterSecurity * 34 +
    (1 - system.sanitationBurden) * 24 +
    (1 - system.waterContamination) * 18 +
    (1 - system.floodExposure) * 7 +
    (1 - system.odor) * 5 +
    (1 - system.healthPressure) * 12;
  return Math.max(0, Math.min(100, rn(score, 1)));
}

/**
 * Water-quality-specific civic score, independent of `sanitation`'s broader blend (waste
 * disposal, flood, odor). Extracts just the two water-supply sub-signals sanitationScoreFromSystem
 * already computes, at the same 34:18 ratio (rescaled to 60:40) — no new raw data.
 * Design: docs/plan/epidemic-cholera-and-water-security.md §3.1.
 */
export function waterSecurityScoreFromSystem(system: UrbanWaterSystem): number {
  const score = system.drinkingWaterSecurity * 60 + (1 - system.waterContamination) * 40;
  return Math.max(0, Math.min(100, rn(score, 1)));
}

/** Running sum/count pair used to average a burg civic score up to its Province/State. */
interface RollupAccumulator {
  sum: number;
  n: number;
}

/**
 * Averages both burg civic scores (unweighted by population, matching the pre-existing sanitation
 * rollup) up to Province/State in a single burgs pass. Design: docs/plan/epidemic-cholera-and-water-security.md §3.1.
 */
export function rollupProvinceAndStateCivicScores(): void {
  const world = getWorldContext();
  const burgs = world.pack.burgs;
  const provinces = world.pack.provinces;
  const states = world.pack.states;
  if (!provinces?.length && !states?.length) return;

  const sanitationByProvince = new Map<number, RollupAccumulator>();
  const sanitationByState = new Map<number, RollupAccumulator>();
  const waterSecurityByProvince = new Map<number, RollupAccumulator>();
  const waterSecurityByState = new Map<number, RollupAccumulator>();

  const accumulate = (map: Map<number, RollupAccumulator>, id: number, value: number) => {
    if (id <= 0) return;
    const entry = map.get(id) ?? { sum: 0, n: 0 };
    entry.sum += value;
    entry.n += 1;
    map.set(id, entry);
  };

  for (const burg of burgs) {
    if (!burg?.i || burg.removed) continue;
    const provinceId = burg.province ?? 0;
    const stateId = burg.state ?? 0;

    const sanitation = burg.sanitation;
    if (typeof sanitation === "number" && Number.isFinite(sanitation)) {
      accumulate(sanitationByProvince, provinceId, sanitation);
      accumulate(sanitationByState, stateId, sanitation);
    }

    const waterSecurity = burg.waterSecurity;
    if (typeof waterSecurity === "number" && Number.isFinite(waterSecurity)) {
      accumulate(waterSecurityByProvince, provinceId, waterSecurity);
      accumulate(waterSecurityByState, stateId, waterSecurity);
    }
  }

  const applyRollup = (map: Map<number, RollupAccumulator>, id: number): number | undefined => {
    const entry = map.get(id);
    return entry && entry.n > 0 ? rn(entry.sum / entry.n, 1) : undefined;
  };

  if (provinces) {
    for (const province of provinces) {
      if (!province?.i || province.removed) continue;
      const sanitation = applyRollup(sanitationByProvince, province.i);
      if (sanitation !== undefined) province.sanitation = sanitation;
      const waterSecurity = applyRollup(waterSecurityByProvince, province.i);
      if (waterSecurity !== undefined) province.waterSecurity = waterSecurity;
    }
  }
  if (states) {
    for (const state of states) {
      if (!state?.i || state.removed) continue;
      const sanitation = applyRollup(sanitationByState, state.i);
      if (sanitation !== undefined) state.sanitation = sanitation;
      const waterSecurity = applyRollup(waterSecurityByState, state.i);
      if (waterSecurity !== undefined) state.waterSecurity = waterSecurity;
    }
  }
}
