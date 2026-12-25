import { simulationContext } from "@/context/simulationContext";
import { asNumber, asStockArray, burgStateId, clamp01, isRecord } from "./sliceReaders";

/**
 * 0..1 local hospital utilization for a state — not a global medicine multiplier.
 * Reads Economy hospital rows when present; otherwise 0.
 */
export function getHospitalCareEffect(stateId: number): number {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return 0;
  let sum = 0;
  let n = 0;
  for (const hospital of asStockArray(economy.hospitalInstallations)) {
    if (hospital.active === false) continue;
    const owner = asNumber(hospital.stateId) || burgStateId(asNumber(hospital.burgId));
    if (owner !== stateId) continue;
    sum += clamp01(
      asNumber(hospital.utilization) * asNumber(hospital.condition, 1) * asNumber(hospital.ratedCare, 0.4)
    );
    n += 1;
  }
  return n > 0 ? clamp01(sum / n) : 0;
}

/** 0..1 fueled acid-plant utilization in a state — not a global chemistry multiplier. */
export function getIndustrialSulfuricAcidEffect(stateId: number): number {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return 0;
  let sum = 0;
  let n = 0;
  for (const plant of asStockArray(economy.acidPlants)) {
    if (plant.active === false) continue;
    const owner = asNumber(plant.stateId) || burgStateId(asNumber(plant.burgId));
    if (owner !== stateId) continue;
    sum += clamp01(asNumber(plant.utilization));
    n += 1;
  }
  return n > 0 ? clamp01(sum / n) : 0;
}
