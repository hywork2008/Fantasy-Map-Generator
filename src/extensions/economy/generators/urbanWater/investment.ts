import { getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { evolveWaterTechStocks } from "../urbanWaterTech";
import type { WaterDemandSignalId, WaterSanitationTier, WaterWorksProjectKind } from "../urbanWaterTypes";
import { miasmaPracticeForBurg } from "./burgReadings";
import { settleConstruction } from "./construction";
import { settleInstitutions, settleMaintenance } from "./institutionsAndUpkeep";
import { type BurgInvestmentInputs, readInvestmentDemand } from "./investmentDemand";
import { clamp01 } from "./waterMath";

/** What the settlement changes, for the final reading of the metrics. */
export interface BurgInvestmentResult {
  tier: WaterSanitationTier;
  maintenanceCondition: number;
  clogging: number;
  upgradeProgress: number;
  activeProject: WaterWorksProjectKind | null;
  primaryDemandSignal: WaterDemandSignalId | null;
  demandUrgency: number;
  lastMaintenanceCoverage: number;
  lastMaintenanceSpend: number;
  lastConstructionSpend: number;
  connectionPermitCoverage: number;
  cleaningTaxRate: number;
  dischargeRegulation: number;
  lastCleaningTaxRevenue: number;
  waterLifting: number;
  municipalSanitation: number;
  sanitaryEngineering: number;
}

/**
 * One burg's annual investment: institutions + cleaning tax, then maintenance, then construction.
 * Mutates `burg.treasury`. Returns intermediate state for final metric recompute.
 */
export function settleBurgWaterInvestment(args: BurgInvestmentInputs): BurgInvestmentResult {
  const demand = readInvestmentDemand(args);
  const civic = settleInstitutions(args, demand);
  const upkeep = settleMaintenance(args, demand, civic);
  const construction = settleConstruction(args, demand, civic, upkeep);

  const { burg, system, geography } = args;
  const { primary, demandUrgency, droughtDemand } = demand;
  const { administrationBonus, raceBias, institutions, taxRevenue } = civic;
  const { maintSpend, coverage, maintenanceCondition, clogging } = upkeep;
  const { tier, upgradeProgress, activeProject, constructionSpend, liftingWorksProgress, masonryStock } = construction;

  // ── Phase 4 tech stocks ──────────────────────────────────────────────────
  const period = getWorldContext().options?.historicalPeriod;
  const tech = evolveWaterTechStocks({
    miasmaPractice: miasmaPracticeForBurg(burg),
    previous: {
      waterLifting: system.waterLifting,
      municipalSanitation: system.municipalSanitation,
      sanitaryEngineering: system.sanitaryEngineering
    },
    period,
    tier,
    hasRiver: geography.hasRiver,
    droughtDemand,
    contamination: system.waterContamination,
    sanitationBurden: system.sanitationBurden,
    connectionPermitCoverage: institutions.connectionPermitCoverage,
    dischargeRegulation: institutions.dischargeRegulation,
    cleaningTaxRate: institutions.cleaningTaxRate,
    administrationBonus,
    masonryStock,
    liftingWorksProgress,
    ceilingBonus: raceBias?.ceilingBonus
  });

  const completedUpgrade = tier > system.tier;
  const nextCondition = completedUpgrade ? clamp01(Math.max(maintenanceCondition, 0.82)) : maintenanceCondition;
  const nextClogging = completedUpgrade ? clamp01(clogging * 0.35) : clogging;

  return {
    tier,
    maintenanceCondition: nextCondition,
    clogging: nextClogging,
    upgradeProgress: rn(upgradeProgress, 4),
    activeProject,
    primaryDemandSignal: primary?.id ?? null,
    demandUrgency: rn(demandUrgency, 4),
    lastMaintenanceCoverage: rn(coverage, 4),
    lastMaintenanceSpend: maintSpend,
    lastConstructionSpend: constructionSpend,
    connectionPermitCoverage: institutions.connectionPermitCoverage,
    cleaningTaxRate: institutions.cleaningTaxRate,
    dischargeRegulation: institutions.dischargeRegulation,
    lastCleaningTaxRevenue: taxRevenue,
    waterLifting: tech.waterLifting,
    municipalSanitation: tech.municipalSanitation,
    sanitaryEngineering: tech.sanitaryEngineering
  };
}
