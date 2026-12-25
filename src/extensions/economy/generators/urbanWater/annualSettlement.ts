import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { raceKeyForBurgState } from "../resolveBurgCulture";
import { settleModernWaterTreatmentInvestment } from "../urbanWaterModernTreatment";
import type { UrbanWaterSystem } from "../urbanWaterTypes";
import { cultureTypeForBurg, modernizationAffinityForBurg } from "./burgReadings";
import { computeUrbanWaterSystem } from "./computeSystem";
import { systemDefaults } from "./generationSeeds";
import type { BurgWaterGeography } from "./geography";
import { settleBurgWaterInvestment } from "./investment";

/** One burg of the yearly settlement: `draft` is its reading before any money is spent. */
interface AnnualSettlementInputs {
  burg: Burg;
  draft: UrbanWaterSystem;
  previous: UrbanWaterSystem;
  geography: BurgWaterGeography;
  people: number;
  ambientTemperature: number;
  hasRegionalSchemeConnection: boolean;
}

/** Settles the year's investments of one burg, then reads its water system again with their results. */
export function settleAnnualBurg(args: AnnualSettlementInputs): UrbanWaterSystem {
  const { burg, draft, previous, geography, people, ambientTemperature, hasRegionalSchemeConnection } = args;
  const investment = settleBurgWaterInvestment({
    burg,
    system: draft,
    geography,
    people
  });
  // Modern Phase 2/4 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §12.4,
  // §15.2): runs after the legacy investment above spends its share of this year's treasury —
  // the legacy ladder's maintenance/construction needs are more foundational and take priority
  // over this newer, secondary initiative.
  //
  // Explicitly skipped for Giants (already seeded, computeUrbanWaterSystem's isGiantState
  // branch always overrides the tier/funding fields below regardless of what this call would
  // compute) — NOT because settleModernWaterTreatmentInvestment() no-ops for them on its own.
  // Before Phase 4 it happened to no-op anyway, because Giants' previous.drinkingTreatmentTier/
  // wastewaterTreatmentTier both read back as 1 (isGiantState-forced) and the function's old
  // "both tiers already ≥ 1" early-return caught that immediately. Phase 4 removed that guard
  // (it also wrongly zeroed ongoing operations funding for any ordinary burg once both tiers
  // reached 1 — §15.2) so it no longer doubles as a Giant no-op; without this explicit skip,
  // Giants would spend real treasury on Tier 2/3 construction/ops whose result
  // computeUrbanWaterSystem discards outright.
  const modernInvestment = settleModernInvestment(burg, draft, people);
  return computeUrbanWaterSystem({
    burg,
    geography,
    people,
    cultureType: cultureTypeForBurg(burg),
    ambientTemperature,
    hasRegionalSchemeConnection,
    previous: systemDefaults({
      burgId: burg.i!,
      tier: investment.tier,
      maintenanceCondition: investment.maintenanceCondition,
      clogging: investment.clogging,
      upgradeProgress: investment.upgradeProgress,
      activeProject: investment.activeProject,
      primaryDemandSignal: investment.primaryDemandSignal,
      demandUrgency: investment.demandUrgency,
      lastMaintenanceCoverage: investment.lastMaintenanceCoverage,
      lastMaintenanceSpend: investment.lastMaintenanceSpend,
      lastConstructionSpend: investment.lastConstructionSpend,
      drinkingTreatmentTier: modernInvestment.drinkingTreatmentTier,
      wastewaterTreatmentTier: modernInvestment.wastewaterTreatmentTier,
      sourceProtection: modernInvestment.sourceProtection,
      drinkingTreatmentUpgradeProgress: modernInvestment.drinkingTreatmentUpgradeProgress,
      wastewaterTreatmentUpgradeProgress: modernInvestment.wastewaterTreatmentUpgradeProgress,
      treatmentOperationsFunding: modernInvestment.treatmentOperationsFunding,
      wastewaterOperationsFunding: modernInvestment.wastewaterOperationsFunding,
      chemicalTestCoverage: modernInvestment.chemicalTestCoverage,
      coagulantStockCoverage: modernInvestment.coagulantStockCoverage,
      limeStockCoverage: modernInvestment.limeStockCoverage,
      chlorineStockCoverage: modernInvestment.chlorineStockCoverage,
      sludgeBacklog: modernInvestment.sludgeBacklog,
      effluentTestCoverage: modernInvestment.effluentTestCoverage,
      lastModernConstructionSpend: modernInvestment.lastModernConstructionSpend,
      connectionPermitCoverage: investment.connectionPermitCoverage,
      cleaningTaxRate: investment.cleaningTaxRate,
      dischargeRegulation: investment.dischargeRegulation,
      lastCleaningTaxRevenue: investment.lastCleaningTaxRevenue,
      waterLifting: investment.waterLifting,
      municipalSanitation: investment.municipalSanitation,
      sanitaryEngineering: investment.sanitaryEngineering,
      hasInheritedRomanWaterworks: previous.hasInheritedRomanWaterworks,
      hasInheritedRomanSewer: previous.hasInheritedRomanSewer ?? previous.hasInheritedRomanWaterworks,
      pollutionDiplomaticStrain: previous?.pollutionDiplomaticStrain ?? 0
    }),
    tier: investment.tier,
    maintenanceCondition: investment.maintenanceCondition,
    clogging: investment.clogging,
    upgradeProgress: investment.upgradeProgress,
    activeProject: investment.activeProject,
    primaryDemandSignal: investment.primaryDemandSignal,
    demandUrgency: investment.demandUrgency,
    lastMaintenanceCoverage: investment.lastMaintenanceCoverage,
    lastMaintenanceSpend: investment.lastMaintenanceSpend,
    lastConstructionSpend: investment.lastConstructionSpend,
    drinkingTreatmentTier: modernInvestment.drinkingTreatmentTier,
    wastewaterTreatmentTier: modernInvestment.wastewaterTreatmentTier,
    sourceProtection: modernInvestment.sourceProtection,
    drinkingTreatmentUpgradeProgress: modernInvestment.drinkingTreatmentUpgradeProgress,
    wastewaterTreatmentUpgradeProgress: modernInvestment.wastewaterTreatmentUpgradeProgress,
    treatmentOperationsFunding: modernInvestment.treatmentOperationsFunding,
    wastewaterOperationsFunding: modernInvestment.wastewaterOperationsFunding,
    chemicalTestCoverage: modernInvestment.chemicalTestCoverage,
    coagulantStockCoverage: modernInvestment.coagulantStockCoverage,
    limeStockCoverage: modernInvestment.limeStockCoverage,
    chlorineStockCoverage: modernInvestment.chlorineStockCoverage,
    sludgeBacklog: modernInvestment.sludgeBacklog,
    effluentTestCoverage: modernInvestment.effluentTestCoverage,
    lastModernConstructionSpend: modernInvestment.lastModernConstructionSpend,
    connectionPermitCoverage: investment.connectionPermitCoverage,
    cleaningTaxRate: investment.cleaningTaxRate,
    dischargeRegulation: investment.dischargeRegulation,
    lastCleaningTaxRevenue: investment.lastCleaningTaxRevenue,
    waterLifting: investment.waterLifting,
    municipalSanitation: investment.municipalSanitation,
    sanitaryEngineering: investment.sanitaryEngineering,
    pollutionDiplomaticStrain: previous?.pollutionDiplomaticStrain ?? 0
  });
}

/** The modern treatment ladder; Giants keep the readings of their inherited works. */
function settleModernInvestment(burg: Burg, draft: UrbanWaterSystem, people: number) {
  return raceKeyForBurgState(burg) === "giant"
    ? {
        drinkingTreatmentTier: draft.drinkingTreatmentTier ?? 0,
        wastewaterTreatmentTier: draft.wastewaterTreatmentTier ?? 0,
        sourceProtection: draft.sourceProtection,
        drinkingTreatmentUpgradeProgress: draft.drinkingTreatmentUpgradeProgress,
        wastewaterTreatmentUpgradeProgress: draft.wastewaterTreatmentUpgradeProgress,
        treatmentOperationsFunding: draft.treatmentOperationsFunding,
        wastewaterOperationsFunding: draft.wastewaterOperationsFunding,
        chemicalTestCoverage: draft.chemicalTestCoverage,
        coagulantStockCoverage: draft.coagulantStockCoverage,
        limeStockCoverage: draft.limeStockCoverage,
        chlorineStockCoverage: draft.chlorineStockCoverage,
        sludgeBacklog: draft.sludgeBacklog,
        effluentTestCoverage: draft.effluentTestCoverage,
        lastModernConstructionSpend: 0
      }
    : settleModernWaterTreatmentInvestment({
        burg,
        people,
        period: getWorldContext().options?.historicalPeriod,
        hasUpstreamIntake: draft.hasUpstreamIntake,
        hasDownstreamOutfall: draft.hasDownstreamOutfall,
        modernizationAffinity: modernizationAffinityForBurg(burg),
        waterContamination: draft.waterContamination,
        sanitaryEngineering: draft.sanitaryEngineering,
        previous: {
          drinkingTreatmentTier: draft.drinkingTreatmentTier ?? 0,
          wastewaterTreatmentTier: draft.wastewaterTreatmentTier ?? 0,
          sourceProtection: draft.sourceProtection,
          drinkingTreatmentUpgradeProgress: draft.drinkingTreatmentUpgradeProgress,
          wastewaterTreatmentUpgradeProgress: draft.wastewaterTreatmentUpgradeProgress,
          sludgeBacklog: draft.sludgeBacklog
        }
      });
}
