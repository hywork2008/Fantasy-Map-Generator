import { asNumber, asStockArray, clamp01, isRecord } from "../sliceReaders";
import type { Pack, SignalMap } from "./signalTypes";

/** What the armies want of gunpowder and lack of sulfur. */
export function applyMilitaryDemandSignals(map: SignalMap, economy: Record<string, unknown>): void {
  for (const ledger of asStockArray(economy.militaryResourceLedgers)) {
    const stateId = asNumber(ledger.stateId);
    const signals = map.get(stateId);
    if (!signals) continue;
    const demand = isRecord(ledger.annualDemand) ? ledger.annualDemand : {};
    const unmet = isRecord(ledger.unmetDemand) ? ledger.unmetDemand : {};
    signals.gunpowderDemand = asNumber(demand.gunpowder);
    const sulfurDemand = asNumber(demand.sulfur);
    signals.gunpowderSulfurPressure = sulfurDemand > 0 ? clamp01(asNumber(unmet.sulfur) / sulfurDemand) : 0;
  }
}

/** The best waterworks and the worst health pressure among a state's towns. */
export function applyUrbanWaterSignals(map: SignalMap, pack: Pack, economy: Record<string, unknown>): void {
  for (const water of asStockArray(economy.urbanWaterSystems)) {
    const burgId = asNumber(water.burgId);
    const burg = pack.burgs?.[burgId];
    if (!burg?.state) continue;
    const signals = map.get(burg.state);
    if (!signals) continue;
    signals.urbanWaterMaxTier = Math.max(signals.urbanWaterMaxTier, asNumber(water.tier));
    signals.urbanWaterMaxMunicipalSanitation = Math.max(
      signals.urbanWaterMaxMunicipalSanitation,
      asNumber(water.municipalSanitation)
    );
    signals.epidemicPressure = Math.max(signals.epidemicPressure, asNumber(water.healthPressure));
  }
}
