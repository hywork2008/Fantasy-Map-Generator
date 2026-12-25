import { getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getCultureFuneralMechanics } from "@/extensions/hostCore";
import { miasmaOutfallExportMultiplier } from "@/utils/medicalDoctrinePolicy";
import { healthPressureFromSanitation, pollutionExport } from "../urbanWaterInstitutions";
import { miasmaPracticeForBurg } from "./burgReadings";
import type { CarriedWaterState } from "./carriedState";
import type { UrbanWaterInputs } from "./systemInputs";
import type { WaterFlows } from "./waterFlows";
import { clamp01 } from "./waterMath";
import type { SanitationBurden, WaterContamination } from "./waterQuality";

/** What flows on downstream, and the pressure on health. */
export function computeExportAndHealth(
  args: UrbanWaterInputs,
  carried: CarriedWaterState,
  flows: WaterFlows,
  treatmentFactor: number,
  contamination: WaterContamination,
  burden: SanitationBurden,
  drinkingWaterSecurity: number
) {
  const { burg, people } = args;
  const { dischargeRegulation, upstreamPollutionImport } = carried;
  const { wasteDeficit, organic, hasDownstreamOutfall } = flows;
  const { waterContamination } = contamination;
  const { sanitationBurden } = burden;
  const exportLoad = clamp01(
    pollutionExport({
      wasteDeficit,
      waterDischargeShare: organic.waterDischargeShare,
      openDisposalShare: organic.openDisposalShare,
      dischargeRegulation,
      hasDownstreamOutfall,
      people
    }) *
      Math.max(0.15, treatmentFactor) *
      // Miasma theory flushes the town's filth into its river (§6.4 of technology-tree-and-
      // erroneous-knowledge.md); exactly 1 without the practice.
      miasmaOutfallExportMultiplier(miasmaPracticeForBurg(burg), hasDownstreamOutfall)
  );
  const coalSmokeExposure =
    getMarkets().find(market => market.i === burg.market)?.heatingLedger?.coalSmokeExposure ?? 0;

  const burialRisk =
    getCultureFuneralMechanics(getWorldContext().pack.cultures?.[burg.culture ?? 0])?.sanitationRisk ?? 0;
  // Burial adds at most fifteen percentage points of pressure, mitigated by treatment.
  const healthPressure = clamp01(
    healthPressureFromSanitation({
      waterContamination,
      sanitationBurden,
      organicStreetLoad: organic.organicStreetLoad,
      scavengingRisk: organic.scavengingRisk,
      upstreamPollutionImport,
      drinkingWaterSecurity,
      coalSmokeExposure,
      coldExposure: burg.coldExposure ?? 0
    }) +
      burialRisk * 0.15 * Math.max(0.15, treatmentFactor)
  );

  return { exportLoad, coalSmokeExposure, healthPressure };
}
