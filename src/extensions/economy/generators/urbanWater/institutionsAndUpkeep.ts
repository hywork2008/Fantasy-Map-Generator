import { getWorldContext } from "@/extensions/economy/economyContext";
import { mapSetting } from "@/extensions/hostCore";
import { rn } from "@/extensions/hostUtils";
import { getAcademyBonus } from "../academyKnowledge";
import { postBurgCash } from "../accounts";
import { debitHouseholdWealth } from "../burgMarketLedgers";
import { getComfortableTreasuryLevel } from "../guildTreasury";
import { waterTechRaceBiasFor } from "../raceWaterTechBias";
import { raceKeyForBurgWaterworks } from "../resolveBurgCulture";
import { cleaningTaxRevenue, evolveInstitutions } from "../urbanWaterInstitutions";
import { payBurgWorks } from "../worksPayments";
import { type BurgInvestmentInputs, type InvestmentDemand, WATER_PROJECT_URGENCY_THRESHOLD } from "./investmentDemand";
import { annualMaintenanceNeed, applyMaintenanceYear } from "./maintenance";
import { clamp01 } from "./waterMath";

/** Share of liquid burg treasury available for annual drain maintenance. */
export const WATER_MAINTENANCE_BUDGET_SHARE = 0.08;

/** Permits, regulation and the cleaning tax the households pay for them. */
export function settleInstitutions(args: BurgInvestmentInputs, demand: InvestmentDemand) {
  const { burg, system, people } = args;
  const { demandUrgency } = demand;
  const capitalId = burg.state ? (getWorldContext().pack.states[burg.state]?.capital ?? burg.i!) : burg.i!;
  const administrationBonus = getAcademyBonus(capitalId, "administration");

  // Race-conditioned bias (Fantasy culture sets only) — see raceWaterTechBias.ts. This is a
  // demand/gate bias applied on top of ordinary conditions, never a bypass of geography/scale
  // gates: a burg with nowhere to drain still cannot build a sewer network. A Roman waterworks
  // inheritance belongs to the Giant State that operates its aqueducts and trunk sewer, so it
  // continues to receive that State's technical bias even if a local burg culture differs.
  const waterTechRace = raceKeyForBurgWaterworks(burg, system.hasInheritedRomanWaterworks);
  const raceBias = waterTechRaceBiasFor(waterTechRace, mapSetting("culturesSet"));
  const effectiveUrgencyThreshold = WATER_PROJECT_URGENCY_THRESHOLD * (raceBias?.urgencyThresholdMultiplier ?? 1);

  // Institutional head start feeds connectionPermitCoverage/dischargeRegulation targets only
  // (institutionalTargets() clamps admin to [0.85, 1.35]) — deliberately NOT reused for
  // maxInvestableTier()/canStartAdvancedProject()'s tier-5 gate (SANITARY_ENGINEERING_ADMIN_MIN),
  // which stays purely earned.
  const institutionsAdministrationBonus = administrationBonus + (raceBias?.administrationBonusBonus ?? 0);
  const institutions = evolveInstitutions({
    previous: system,
    tier: system.tier,
    contamination: system.waterContamination,
    sanitationBurden: system.sanitationBurden,
    demandUrgency,
    administrationBonus: institutionsAdministrationBonus,
    // Modern Phase 2/4/5 ladder (docs/plan/modern-urban-water-treatment-and-governance.md §15/§16):
    // one year lagged, same as every other cross-reference into this year's not-yet-settled modern
    // tiers within this same annual pass (settleModernWaterTreatmentInvestment() runs after this
    // function — see buildSystems()'s call order comment).
    drinkingTreatmentTier: system.drinkingTreatmentTier ?? 0,
    wastewaterTreatmentTier: system.wastewaterTreatmentTier ?? 0
  });

  const assessedCleaningTax = cleaningTaxRevenue({
    cleaningTaxRate: institutions.cleaningTaxRate,
    people,
    product: burg.product ?? 0
  });
  // The cleaning tax is paid by the town's households; it used to be credited from nowhere.
  const taxRevenue = debitHouseholdWealth(burg.i, assessedCleaningTax, "water.cleaningTax");
  if (taxRevenue > 0) postBurgCash(burg, taxRevenue, "water.cleaningTax");

  return { administrationBonus, raceBias, effectiveUrgencyThreshold, institutions, taxRevenue };
}

export type CivicSettlement = ReturnType<typeof settleInstitutions>;

/** Maintenance, paid before construction from a separate budget that the cleaning tax adds to. */
export function settleMaintenance(args: BurgInvestmentInputs, demand: InvestmentDemand, civic: CivicSettlement) {
  const { burg, system, people } = args;
  const { stormDeficit, wasteDeficit } = demand;
  const { taxRevenue } = civic;
  const needed = annualMaintenanceNeed({
    tier: system.tier,
    people,
    clogging: system.clogging,
    product: burg.product ?? 0
  });
  const liquid = Math.max(0, burg.treasury ?? 0);
  const cushion = getComfortableTreasuryLevel(burg) * 0.15;
  const maintBudget = Math.max(0, Math.min(liquid - cushion, liquid * WATER_MAINTENANCE_BUDGET_SHARE + taxRevenue));
  const maintSpend = rn(Math.min(maintBudget, needed), 2);
  if (maintSpend > 0) {
    postBurgCash(burg, -maintSpend, "water.maintenance");
    payBurgWorks(burg, maintSpend);
  }
  const coverage = needed > 0 ? clamp01(maintSpend / needed) : 1;

  const { maintenanceCondition, clogging } = applyMaintenanceYear({
    maintenanceCondition: system.maintenanceCondition,
    clogging: system.clogging,
    coverage,
    stormDeficit,
    wasteDeficit,
    tier: system.tier
  });

  return { cushion, maintSpend, coverage, maintenanceCondition, clogging };
}

export type MaintenanceSettlement = ReturnType<typeof settleMaintenance>;
