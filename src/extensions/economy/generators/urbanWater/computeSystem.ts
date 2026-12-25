import { rn } from "@/extensions/hostUtils";
import type { UrbanWaterSystem } from "../urbanWaterTypes";
import { readCarriedState } from "./carriedState";
import { evaluateWaterDemandSignals, primaryDemandSignal } from "./demandSignals";
import type { UrbanWaterInputs } from "./systemInputs";
import { resolveWaterConnections } from "./waterConnections";
import { computeWaterFlows } from "./waterFlows";
import { computeExportAndHealth } from "./waterHealth";
import {
  computeContamination,
  computeDrinkingWaterSecurity,
  computeStreetConditions,
  computeTreatmentFactor
} from "./waterQuality";

/** One burg's water system as its geography, people, works and institutions make it. */
export function computeUrbanWaterSystem(args: UrbanWaterInputs): UrbanWaterSystem {
  const carried = readCarriedState(args);
  const links = resolveWaterConnections(args, carried);
  const flows = computeWaterFlows(args, carried, links);
  const treatmentFactor = computeTreatmentFactor(carried, links, flows);
  const contamination = computeContamination(args, carried, flows);
  const burden = computeStreetConditions(args, carried, flows);
  const drinkingWaterSecurity = computeDrinkingWaterSecurity(args, carried, flows, contamination);
  const health = computeExportAndHealth(
    args,
    carried,
    flows,
    treatmentFactor,
    contamination,
    burden,
    drinkingWaterSecurity
  );

  const { burg, geography, people, previous } = args;
  const {
    hasMarket,
    drinkingTreatmentTier,
    wastewaterTreatmentTier,
    sourceProtection,
    drinkingTreatmentUpgradeProgress,
    wastewaterTreatmentUpgradeProgress,
    treatmentOperationsFunding,
    wastewaterOperationsFunding,
    chemicalTestCoverage,
    coagulantStockCoverage,
    limeStockCoverage,
    chlorineStockCoverage,
    sludgeBacklog,
    effluentTestCoverage,
    tier,
    maintenanceCondition,
    clogging,
    connectionPermitCoverage,
    cleaningTaxRate,
    dischargeRegulation,
    upstreamPollutionImport,
    waterLifting,
    municipalSanitation,
    sanitaryEngineering,
    hasInheritedRomanWaterworks,
    hasInheritedRomanSewer
  } = carried;
  const { thermalRegime, basinKind, effluentDestination } = links;
  const {
    stormwaterDrainageCapacity,
    wastewaterCapacity,
    serviceWaterCapacity,
    irrigationCapacity,
    workshops,
    stormwaterDemand,
    wastewaterDemand,
    stormDeficit,
    wasteDeficit,
    organic,
    hasDownstreamOutfall,
    hasUpstreamIntake,
    hasSeparateWastewaterRoute,
    mixedLocal
  } = flows;
  const { waterContamination } = contamination;
  const { sanitationBurden, floodExposure, muddiness, odor } = burden;
  const { exportLoad, coalSmokeExposure, healthPressure } = health;

  const signals = evaluateWaterDemandSignals({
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
  });
  const primary = primaryDemandSignal(signals);

  return {
    burgId: burg.i!,
    tier,
    drinkingTreatmentTier,
    wastewaterTreatmentTier,
    drinkingWaterSecurity: rn(drinkingWaterSecurity, 4),
    serviceWaterCapacity: rn(serviceWaterCapacity, 4),
    irrigationCapacity: rn(irrigationCapacity, 4),
    stormwaterDrainageCapacity: rn(stormwaterDrainageCapacity, 4),
    wastewaterCapacity: rn(wastewaterCapacity, 4),
    maintenanceCondition: rn(maintenanceCondition, 4),
    sanitationBurden: rn(sanitationBurden, 4),
    waterContamination: rn(waterContamination, 4),
    floodExposure: rn(floodExposure, 4),
    muddiness: rn(muddiness, 4),
    odor: rn(odor, 4),
    hasUpstreamIntake,
    hasDownstreamOutfall,
    basinKind,
    thermalRegime,
    effluentDestination,
    hasInheritedRomanWaterworks,
    hasInheritedRomanSewer,
    hasSeparateWastewaterRoute,
    stormwaterDemand: rn(stormwaterDemand, 4),
    wastewaterDemand: rn(wastewaterDemand, 4),
    clogging: rn(clogging, 4),
    upgradeProgress: rn(args.upgradeProgress ?? previous?.upgradeProgress ?? 0, 4),
    activeProject: args.activeProject ?? previous?.activeProject ?? null,
    primaryDemandSignal: args.primaryDemandSignal ?? primary?.id ?? null,
    demandUrgency: rn(args.demandUrgency ?? primary?.strength ?? 0, 4),
    lastMaintenanceCoverage: rn(args.lastMaintenanceCoverage ?? previous?.lastMaintenanceCoverage ?? 1, 4),
    lastMaintenanceSpend: rn(args.lastMaintenanceSpend ?? previous?.lastMaintenanceSpend ?? 0, 2),
    lastConstructionSpend: rn(args.lastConstructionSpend ?? previous?.lastConstructionSpend ?? 0, 2),
    sourceProtection: rn(sourceProtection, 4),
    drinkingTreatmentUpgradeProgress: rn(drinkingTreatmentUpgradeProgress, 4),
    wastewaterTreatmentUpgradeProgress: rn(wastewaterTreatmentUpgradeProgress, 4),
    treatmentOperationsFunding: rn(treatmentOperationsFunding, 4),
    wastewaterOperationsFunding: rn(wastewaterOperationsFunding, 4),
    chemicalTestCoverage: rn(chemicalTestCoverage, 4),
    coagulantStockCoverage: rn(coagulantStockCoverage, 4),
    limeStockCoverage: rn(limeStockCoverage, 4),
    chlorineStockCoverage: rn(chlorineStockCoverage, 4),
    sludgeBacklog: rn(sludgeBacklog, 4),
    effluentTestCoverage: rn(effluentTestCoverage, 4),
    lastModernConstructionSpend: rn(args.lastModernConstructionSpend ?? previous?.lastModernConstructionSpend ?? 0, 2),
    connectionPermitCoverage: rn(connectionPermitCoverage, 4),
    cleaningTaxRate: rn(cleaningTaxRate, 4),
    dischargeRegulation: rn(dischargeRegulation, 4),
    lastCleaningTaxRevenue: rn(args.lastCleaningTaxRevenue ?? previous?.lastCleaningTaxRevenue ?? 0, 2),
    organicStreetLoad: organic.organicStreetLoad,
    compostingEfficiency: organic.compostingEfficiency,
    pigToiletPractice: organic.pigToiletPractice,
    upstreamPollutionImport: rn(upstreamPollutionImport, 4),
    downstreamPollutionExport: rn(exportLoad, 4),
    coalSmokeExposure: rn(coalSmokeExposure, 4),
    healthPressure: rn(healthPressure, 4),
    localMixedIntakeOutfall: mixedLocal,
    waterLifting: rn(waterLifting, 4),
    municipalSanitation: rn(municipalSanitation, 4),
    sanitaryEngineering: rn(sanitaryEngineering, 4),
    lastPollutionCompensationPaid: rn(
      args.lastPollutionCompensationPaid ?? previous?.lastPollutionCompensationPaid ?? 0,
      2
    ),
    lastPollutionCompensationReceived: rn(
      args.lastPollutionCompensationReceived ?? previous?.lastPollutionCompensationReceived ?? 0,
      2
    ),
    pollutionDiplomaticStrain: rn(args.pollutionDiplomaticStrain ?? previous?.pollutionDiplomaticStrain ?? 0, 4)
  };
}
