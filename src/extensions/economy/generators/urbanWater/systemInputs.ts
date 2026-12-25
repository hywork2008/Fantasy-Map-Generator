import type { Burg, CultureType } from "@/extensions/hostTypes";
import type {
  UrbanWaterSystem,
  WaterDemandSignalId,
  WaterSanitationTier,
  WaterWorksProjectKind
} from "../urbanWaterTypes";
import type { BurgWaterGeography } from "./geography";

/** What one reading of a burg's water system is computed from. */
export interface UrbanWaterInputs {
  burg: Burg;
  geography: BurgWaterGeography;
  people: number;
  cultureType: CultureType | string | undefined;
  ambientTemperature?: number;
  /** Preserve tier / maintenance / investment across annual refreshes when provided. */
  previous?: UrbanWaterSystem | null;
  /** Override maintenance after budget settlement (Phase 2). */
  maintenanceCondition?: number;
  clogging?: number;
  tier?: WaterSanitationTier;
  upgradeProgress?: number;
  activeProject?: WaterWorksProjectKind | null;
  primaryDemandSignal?: WaterDemandSignalId | null;
  demandUrgency?: number;
  lastMaintenanceCoverage?: number;
  lastMaintenanceSpend?: number;
  lastConstructionSpend?: number;
  /** Modern Phase 2 (docs/plan/modern-urban-water-treatment-and-governance.md §8) overrides —
   * settleModernWaterTreatmentInvestment()'s result, mirrors the legacy overrides above. */
  drinkingTreatmentTier?: WaterSanitationTier;
  wastewaterTreatmentTier?: WaterSanitationTier;
  sourceProtection?: number;
  drinkingTreatmentUpgradeProgress?: number;
  wastewaterTreatmentUpgradeProgress?: number;
  treatmentOperationsFunding?: number;
  wastewaterOperationsFunding?: number;
  /** Modern Phase 4 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §15) overrides —
   * settleModernWaterTreatmentInvestment()'s Tier 2/3 results, same threading pattern as the
   * Phase 2 fields above. */
  chemicalTestCoverage?: number;
  coagulantStockCoverage?: number;
  limeStockCoverage?: number;
  chlorineStockCoverage?: number;
  /** Modern Phase 5 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §16) overrides —
   * settleModernWaterTreatmentInvestment()'s wastewater Tier 2/3 results. */
  sludgeBacklog?: number;
  effluentTestCoverage?: number;
  lastModernConstructionSpend?: number;
  connectionPermitCoverage?: number;
  cleaningTaxRate?: number;
  dischargeRegulation?: number;
  lastCleaningTaxRevenue?: number;
  upstreamPollutionImport?: number;
  waterLifting?: number;
  municipalSanitation?: number;
  sanitaryEngineering?: number;
  lastPollutionCompensationPaid?: number;
  lastPollutionCompensationReceived?: number;
  pollutionDiplomaticStrain?: number;
  /** Phase 3 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §9, §14): true once this
   * burg is a member of an "operating" RegionalWaterScheme (regionalWaterAuthority.ts). Computed by
   * the caller (buildSystems(), one year lagged the same way Dams'/PowerGrid's floor writes are —
   * see regionalWaterAuthority.ts's header comment) and fed in like every other Phase 2/3 override
   * above, rather than read from economyContext directly, so computeUrbanWaterSystem() stays a pure
   * computation over its args. */
  hasRegionalSchemeConnection?: boolean;
}
