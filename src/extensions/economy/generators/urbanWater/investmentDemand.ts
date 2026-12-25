import type { Burg } from "@/extensions/hostTypes";
import type { UrbanWaterSystem } from "../urbanWaterTypes";
import { workshopIntensity } from "./burgReadings";
import { evaluateWaterDemandSignals, primaryDemandSignal } from "./demandSignals";
import type { BurgWaterGeography } from "./geography";

/** Minimum demand urgency to start or continue a public works project. */
export const WATER_PROJECT_URGENCY_THRESHOLD = 0.35;

/** One burg and its water system at the start of the yearly settlement. */
export interface BurgInvestmentInputs {
  burg: Burg;
  system: UrbanWaterSystem;
  geography: BurgWaterGeography;
  people: number;
}

/** What the burg needs most this year, from last year's metrics. */
export function readInvestmentDemand(args: BurgInvestmentInputs) {
  const { burg, system, geography, people } = args;
  const workshops = workshopIntensity(burg);
  const stormDeficit = Math.max(0, system.stormwaterDemand - system.stormwaterDrainageCapacity);
  const wasteDeficit = Math.max(0, system.wastewaterDemand - system.wastewaterCapacity);

  const signals = evaluateWaterDemandSignals({
    geography,
    people,
    workshops,
    floodExposure: system.floodExposure,
    muddiness: system.muddiness,
    odor: system.odor,
    waterContamination: system.waterContamination,
    sanitationBurden: system.sanitationBurden,
    stormDeficit,
    wasteDeficit,
    irrigationCapacity: system.irrigationCapacity,
    serviceWaterCapacity: system.serviceWaterCapacity,
    hasMarket: (burg.market ?? 0) > 0
  });
  const primary = primaryDemandSignal(signals);
  const demandUrgency = primary?.strength ?? 0;
  const droughtDemand = signals.find(s => s.id === "droughtService")?.strength ?? 0;

  return { stormDeficit, wasteDeficit, primary, demandUrgency, droughtDemand };
}

export type InvestmentDemand = ReturnType<typeof readInvestmentDemand>;
