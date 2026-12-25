import type { WaterDemandSignal } from "../urbanWaterTypes";
import type { BurgWaterGeography } from "./geography";
import { clamp01 } from "./waterMath";

/**
 * Demand signals that justify waterworks investment (§4.2).
 * Pure function of current metrics + geography + settlement size.
 */
export function evaluateWaterDemandSignals(args: {
  geography: BurgWaterGeography;
  people: number;
  workshops: number;
  floodExposure: number;
  muddiness: number;
  odor: number;
  waterContamination: number;
  sanitationBurden: number;
  stormDeficit: number;
  wasteDeficit: number;
  irrigationCapacity: number;
  serviceWaterCapacity: number;
  hasMarket: boolean;
}): WaterDemandSignal[] {
  const {
    geography,
    people,
    workshops,
    floodExposure,
    muddiness,
    odor,
    waterContamination,
    sanitationBurden,
    stormDeficit,
    wasteDeficit,
    irrigationCapacity,
    serviceWaterCapacity,
    hasMarket
  } = args;
  const popFactor = clamp01(people / 12000);

  const signals: WaterDemandSignal[] = [
    {
      id: "floodMud",
      strength: clamp01(
        floodExposure * 0.55 + muddiness * 0.35 + stormDeficit * 0.35 + geography.naturalFloodRisk * 0.2
      )
    },
    {
      id: "wetlandExpansion",
      strength: clamp01(
        (geography.isWetland ? 0.45 : 0) +
          popFactor * 0.35 +
          (hasMarket ? 0.15 : 0) +
          stormDeficit * 0.2 +
          geography.naturalFloodRisk * 0.15
      )
    },
    {
      id: "irrigationDrain",
      strength: clamp01(
        geography.irrigationPotential * 0.5 +
          (geography.isDry && geography.hasRiver ? 0.35 : 0) +
          Math.max(0, geography.irrigationPotential - irrigationCapacity) * 0.4
      )
    },
    {
      id: "workshopEffluent",
      strength: clamp01(workshops * 0.7 + wasteDeficit * 0.4 + (hasMarket ? 0.1 : 0) + odor * 0.15)
    },
    {
      id: "densityOdor",
      strength: clamp01(popFactor * 0.45 + odor * 0.4 + sanitationBurden * 0.35)
    },
    {
      id: "waterContamination",
      strength: clamp01(waterContamination * 0.75 + wasteDeficit * 0.25 + (geography.isWetland ? 0.1 : 0))
    },
    {
      id: "droughtService",
      strength: clamp01(
        (geography.isDry ? 0.4 : 0) +
          clamp01((20 - geography.precipitation) / 20) * 0.45 +
          Math.max(0, 0.45 - serviceWaterCapacity) * 0.4
      )
    }
  ];
  return signals;
}

export function primaryDemandSignal(signals: readonly WaterDemandSignal[]): WaterDemandSignal | null {
  let best: WaterDemandSignal | null = null;
  for (const signal of signals) {
    if (!best || signal.strength > best.strength) best = signal;
  }
  return best && best.strength > 0 ? best : null;
}
