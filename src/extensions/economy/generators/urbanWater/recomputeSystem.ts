import type { Burg } from "@/extensions/hostTypes";
import type { UrbanWaterSystem } from "../urbanWaterTypes";
import { ambientTemperatureForBurg, cultureTypeForBurg } from "./burgReadings";
import { computeUrbanWaterSystem } from "./computeSystem";
import type { BurgWaterGeography } from "./geography";

/** Reads the metrics again after a transfer between burgs, without a new year of works or decay. */
export function recomputeSystemPreservingState(
  burg: Burg,
  geography: BurgWaterGeography,
  people: number,
  system: UrbanWaterSystem,
  overrides: Partial<{
    upstreamPollutionImport: number;
    lastPollutionCompensationPaid: number;
    lastPollutionCompensationReceived: number;
    pollutionDiplomaticStrain: number;
  }>
): UrbanWaterSystem {
  return computeUrbanWaterSystem({
    burg,
    geography,
    people,
    cultureType: cultureTypeForBurg(burg),
    ambientTemperature: ambientTemperatureForBurg(burg),
    previous: system,
    tier: system.tier,
    maintenanceCondition: system.maintenanceCondition,
    clogging: system.clogging,
    upgradeProgress: system.upgradeProgress,
    activeProject: system.activeProject,
    primaryDemandSignal: system.primaryDemandSignal,
    demandUrgency: system.demandUrgency,
    lastMaintenanceCoverage: system.lastMaintenanceCoverage,
    lastMaintenanceSpend: system.lastMaintenanceSpend,
    lastConstructionSpend: system.lastConstructionSpend,
    connectionPermitCoverage: system.connectionPermitCoverage,
    cleaningTaxRate: system.cleaningTaxRate,
    dischargeRegulation: system.dischargeRegulation,
    lastCleaningTaxRevenue: system.lastCleaningTaxRevenue,
    waterLifting: system.waterLifting,
    municipalSanitation: system.municipalSanitation,
    sanitaryEngineering: system.sanitaryEngineering,
    upstreamPollutionImport: overrides.upstreamPollutionImport ?? system.upstreamPollutionImport,
    lastPollutionCompensationPaid: overrides.lastPollutionCompensationPaid ?? system.lastPollutionCompensationPaid,
    lastPollutionCompensationReceived:
      overrides.lastPollutionCompensationReceived ?? system.lastPollutionCompensationReceived,
    pollutionDiplomaticStrain: overrides.pollutionDiplomaticStrain ?? system.pollutionDiplomaticStrain
  });
}
