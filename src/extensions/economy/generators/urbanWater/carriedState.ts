import { getWorldContext } from "@/extensions/economy/economyContext";
import { raceKeyForBurgState } from "../resolveBurgCulture";
import type { WaterSanitationTier } from "../urbanWaterTypes";
import { modernizationAffinityForBurg } from "./burgReadings";
import { initialTier } from "./civicWaterworks";
import type { UrbanWaterInputs } from "./systemInputs";
import { clamp01 } from "./waterMath";

/** The state a burg brings into this reading: settled overrides, last year's record, or a fresh start. */
export function readCarriedState(args: UrbanWaterInputs) {
  const { burg, geography, people, previous } = args;
  const hasMarket = (burg.market ?? 0) > 0;
  // Giants retain basic potable-water and wastewater treatment as a State capability, even when
  // a burg has a different local culture or an old save did not yet store the two tier fields.
  const isGiantState = raceKeyForBurgState(burg) === "giant";
  const drinkingTreatmentTier: WaterSanitationTier = isGiantState
    ? 1
    : (args.drinkingTreatmentTier ?? previous?.drinkingTreatmentTier ?? 0);
  const wastewaterTreatmentTier: WaterSanitationTier = isGiantState
    ? 1
    : (args.wastewaterTreatmentTier ?? previous?.wastewaterTreatmentTier ?? 0);
  // Modern Phase 2 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §12.4): Giants
  // inherit source protection and funding at the same generous level as their other institutional
  // seeds (giantRomanWaterworksSeed()'s connectionPermitCoverage: 0.86 etc.) rather than going
  // through settleModernWaterTreatmentInvestment(), which only ever raises other burgs toward this
  // same floor. Non-Giants read the settled values (or 0 for a fresh, not-yet-invested burg).
  const sourceProtection = isGiantState ? 1 : (args.sourceProtection ?? previous?.sourceProtection ?? 0);
  const drinkingTreatmentUpgradeProgress = isGiantState
    ? 0
    : (args.drinkingTreatmentUpgradeProgress ?? previous?.drinkingTreatmentUpgradeProgress ?? 0);
  const wastewaterTreatmentUpgradeProgress = isGiantState
    ? 0
    : (args.wastewaterTreatmentUpgradeProgress ?? previous?.wastewaterTreatmentUpgradeProgress ?? 0);
  const treatmentOperationsFunding = isGiantState
    ? 0.9
    : (args.treatmentOperationsFunding ?? previous?.treatmentOperationsFunding ?? 0);
  const wastewaterOperationsFunding = isGiantState
    ? 0.9
    : (args.wastewaterOperationsFunding ?? previous?.wastewaterOperationsFunding ?? 0);
  // Modern Phase 4 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §15): Giants stay
  // at Roman-grade Tier 1 (drinkingTreatmentTier above is locked to 1 for them), so neither field
  // is ever meaningfully >0 for a Giant burg — 0 here, not a generous seed like the Phase 2 fields
  // above, since there is no chemical dosing or testing regime to represent at Tier 1.
  const chemicalTestCoverage = isGiantState ? 0 : (args.chemicalTestCoverage ?? previous?.chemicalTestCoverage ?? 0);
  const coagulantStockCoverage = isGiantState
    ? 0
    : (args.coagulantStockCoverage ?? previous?.coagulantStockCoverage ?? 0);
  const limeStockCoverage = isGiantState ? 0 : (args.limeStockCoverage ?? previous?.limeStockCoverage ?? 0);
  const chlorineStockCoverage = isGiantState ? 0 : (args.chlorineStockCoverage ?? previous?.chlorineStockCoverage ?? 0);
  // Modern Phase 5 (docs/plan/modern-urban-water-treatment-and-governance.md §8, §16): Giants stay
  // at Roman-grade wastewaterTreatmentTier 1 (locked above), so neither field is ever meaningfully
  // >0 for a Giant burg — same reasoning as the Phase 4 fields directly above.
  const sludgeBacklog = isGiantState ? 0 : (args.sludgeBacklog ?? previous?.sludgeBacklog ?? 0);
  const effluentTestCoverage = isGiantState ? 0 : (args.effluentTestCoverage ?? previous?.effluentTestCoverage ?? 0);
  const tier: WaterSanitationTier =
    args.tier ??
    previous?.tier ??
    initialTier({
      people,
      geography,
      isCapital: Boolean(burg.capital),
      hasMarket,
      // §18.1: the generation-time civic-waterworks bonus (lateMedieval..rocketryEra, scaled by the
      // burg's own culture) — see initialTier()'s own doc comment.
      historicalPeriod: getWorldContext().options?.historicalPeriod,
      modernizationAffinity: modernizationAffinityForBurg(burg)
    });

  const maintenanceCondition =
    args.maintenanceCondition ??
    previous?.maintenanceCondition ??
    clamp01(0.72 + tier * 0.06 + geography.slopeAdvantage * 0.08);
  const clogging = args.clogging ?? previous?.clogging ?? 0;
  const connectionPermitCoverage = args.connectionPermitCoverage ?? previous?.connectionPermitCoverage ?? 0;
  const cleaningTaxRate = args.cleaningTaxRate ?? previous?.cleaningTaxRate ?? 0;
  const dischargeRegulation = args.dischargeRegulation ?? previous?.dischargeRegulation ?? 0;
  const upstreamPollutionImport = args.upstreamPollutionImport ?? previous?.upstreamPollutionImport ?? 0;
  const waterLifting = args.waterLifting ?? previous?.waterLifting ?? 0;
  const municipalSanitation = args.municipalSanitation ?? previous?.municipalSanitation ?? 0;
  const sanitaryEngineering = args.sanitaryEngineering ?? previous?.sanitaryEngineering ?? 0;
  const hasInheritedRomanWaterworks = previous?.hasInheritedRomanWaterworks ?? false;
  // `hasInheritedRomanWaterworks` used to record both facilities. Keep it as the migration
  // default while storing aqueduct and trunk-sewer connectivity independently from now on.
  const hasInheritedRomanSewer = previous?.hasInheritedRomanSewer ?? hasInheritedRomanWaterworks;

  return {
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
  };
}

export type CarriedWaterState = ReturnType<typeof readCarriedState>;
