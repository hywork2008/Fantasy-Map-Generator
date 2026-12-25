import { isLichRaceKey } from "@/extensions/characters/lichPolicy";
import { raceKeyForBurgState } from "../resolveBurgCulture";
import { tierDrinkingHealthBonus } from "../urbanWaterInstitutions";
import type { CarriedWaterState } from "./carriedState";
import { wellHygieneReadiness } from "./civicWaterworks";
import type { UrbanWaterInputs } from "./systemInputs";
import type { WaterConnections } from "./waterConnections";
import type { WaterFlows } from "./waterFlows";
import { clamp01 } from "./waterMath";

/** Share of the waste load still left after sanitary engineering and wastewater treatment. */
export function computeTreatmentFactor(carried: CarriedWaterState, links: WaterConnections, flows: WaterFlows) {
  const {
    wastewaterTreatmentTier,
    wastewaterOperationsFunding,
    sludgeBacklog,
    effluentTestCoverage,
    sanitaryEngineering
  } = carried;
  const { electricityCoverage } = links;
  const { hasSeparateWastewaterRoute } = flows;
  // Sanitary engineering treats / dilutes export and protects intake when separate. Modern Phase 2
  // (docs/plan/modern-urban-water-treatment-and-governance.md §8, §12.4): a funded primary
  // wastewater treatment plant (wastewaterTreatmentTier >= 1) cuts export further still — this is
  // the direct mechanism that separates riverPollutionLoad from a downstream burg's own
  // waterSecurity (§1's whole premise). Unfunded (treatmentOperationsFunding low) gives none of it.
  // Modern Phase 5 (§8, §16): Tier >= 2 (trickling filter / biological treatment) cuts export
  // further still, scaled by both operations funding AND effluentTestCoverage (an unverified
  // biological process is not trusted at face value, same reasoning as Phase 4's chemicalTest-
  // Coverage), and de-rated by any sludge backlog (a clogged plant loses effective capacity — §3.1's
  // "sludge putrefaction, odor, loss of treatment capacity"). Tier >= 3 (activated sludge) is a further cut scaled by
  // operations funding AND local Market.electricityStock coverage — blowers need real power, not
  // just budget; this is a shared capacity signal other plants already just read (electricity-
  // CoverageForMarket), not a purchased/consumed Good like Chlorine.
  // A capacity multiplier on the Tier 2 BENEFIT amount itself (not a separate, independently
  // applied factor) — a full backlog erodes the benefit toward 0 but never flips the term negative
  // (i.e. a fully clogged plant is at worst as bad as no Tier 2 treatment at all, never worse).
  const sludgeCapacityFactor = wastewaterTreatmentTier >= 2 ? 1 - clamp01(sludgeBacklog) * 0.6 : 1;
  const modernWastewaterTreatmentFactor =
    (wastewaterTreatmentTier >= 1 ? 1 - 0.35 * clamp01(wastewaterOperationsFunding) : 1) *
    (wastewaterTreatmentTier >= 2
      ? 1 - 0.3 * clamp01(wastewaterOperationsFunding) * clamp01(effluentTestCoverage) * sludgeCapacityFactor
      : 1) *
    (wastewaterTreatmentTier >= 3 ? 1 - 0.25 * clamp01(wastewaterOperationsFunding) * electricityCoverage : 1);
  const treatmentFactor =
    (1 - sanitaryEngineering * 0.45 - (hasSeparateWastewaterRoute ? 0.15 : 0)) * modernWastewaterTreatmentFactor;

  return treatmentFactor;
}

/** How contaminated the burg's own water is. */
export function computeContamination(args: UrbanWaterInputs, carried: CarriedWaterState, flows: WaterFlows) {
  const { burg, geography } = args;
  const {
    drinkingTreatmentTier,
    sourceProtection,
    treatmentOperationsFunding,
    chemicalTestCoverage,
    coagulantStockCoverage,
    limeStockCoverage,
    chlorineStockCoverage,
    clogging,
    connectionPermitCoverage,
    dischargeRegulation,
    upstreamPollutionImport,
    sanitaryEngineering
  } = carried;
  const { wasteDeficit, organic, hasUpstreamIntake, mixedLocal, mixedUsePenalty } = flows;
  // §22 (docs/plan/modern-urban-water-treatment-and-governance.md): general era-driven public-
  // health knowledge (keeping a well away from a latrine, informal/occasional water treatment) that
  // helps a Burg with no real drinking-treatment plant yet (drinkingTreatmentTier < 1) — whether it
  // has no river/regional-scheme intake to ever build one on, or simply hasn't built one yet —
  // independent of any capital investment. See wellHygieneReadiness()
  // (civicWaterworks.ts) for the full reasoning; read here and in modernDrinkingBonus.
  const wellHygiene = wellHygieneReadiness(burg, drinkingTreatmentTier);

  const waterContamination = clamp01(
    wasteDeficit * 0.4 +
      organic.openDisposalShare * 0.18 +
      mixedUsePenalty +
      organic.scavengingRisk * 0.12 +
      (geography.isWetland ? 0.1 : 0) +
      clogging * 0.08 +
      upstreamPollutionImport * 0.35 * (1 - sanitaryEngineering * 0.2) -
      (hasUpstreamIntake && !mixedLocal ? 0.14 : hasUpstreamIntake ? 0.05 : 0) -
      connectionPermitCoverage * 0.06 -
      dischargeRegulation * 0.08 -
      sanitaryEngineering * 0.1 -
      // Modern Phase 2: source protection alone helps a little; a funded slow-sand-filtration
      // plant (drinkingTreatmentTier >= 1) helps a lot more — §4's Stage A vs. Stage B distinction.
      sourceProtection * 0.06 -
      (drinkingTreatmentTier >= 1 ? 0.12 * clamp01(treatmentOperationsFunding) : 0) -
      // Modern Phase 4 (§8, §15): rapid filtration/coagulation (Tier >= 2) needs funded operation,
      // verified dosing (chemicalTestCoverage), AND a real Alum stock (coagulantStockCoverage) to
      // earn its reduction — untested dosing is not trusted at face value (§1), and dosing gear with
      // no Alum to dose is inert regardless of budget/testing. Controlled chlorination (Tier >= 3) is
      // a further, real-Chlorine-stock-gated reduction on top, also contingent on the plant running.
      (drinkingTreatmentTier >= 2
        ? 0.1 * clamp01(treatmentOperationsFunding) * clamp01(chemicalTestCoverage) * clamp01(coagulantStockCoverage)
        : 0) -
      // §17.2: Lime is a smaller, INDEPENDENT top-up on the Alum-gated term above, not another
      // required factor stacked onto it — a Tier 2 plant with Alum but no local Lime still gets the
      // full Alum-gated reduction above, just misses this smaller pH-correction/softening extra.
      (drinkingTreatmentTier >= 2 ? 0.03 * clamp01(treatmentOperationsFunding) * clamp01(limeStockCoverage) : 0) -
      (drinkingTreatmentTier >= 3 ? 0.14 * clamp01(chlorineStockCoverage) * clamp01(treatmentOperationsFunding) : 0) -
      // §22: free knowledge, no treatmentOperationsFunding gate — see wellHygiene's own doc comment.
      wellHygiene * 0.08
  );

  return { wellHygiene, waterContamination };
}

export type WaterContamination = ReturnType<typeof computeContamination>;

/** Sanitation burden, flooding, mud and odor. */
export function computeStreetConditions(args: UrbanWaterInputs, carried: CarriedWaterState, flows: WaterFlows) {
  const { burg, geography } = args;
  const { wastewaterTreatmentTier, sludgeBacklog, tier, clogging, connectionPermitCoverage } = carried;
  const {
    stormwaterDrainageCapacity,
    popFactor,
    rainFactor,
    workshops,
    portLoad,
    stormDeficit,
    wasteDeficit,
    organic
  } = flows;
  const isUndeadState = isLichRaceKey(raceKeyForBurgState(burg));
  const undeadZombieShare = isUndeadState ? (typeof burg?.zombieShare === "number" ? burg.zombieShare : 0.75) : 0;

  const baseSanitationBurden = clamp01(
    0.18 +
      wasteDeficit * 0.5 +
      stormDeficit * 0.18 +
      organic.organicStreetLoad * 0.35 +
      workshops * 0.08 +
      popFactor * 0.12 +
      portLoad * 0.05 -
      organic.fertilizerReturn * 0.1 -
      organic.scavengingRelief * 0.12 -
      connectionPermitCoverage * 0.08 -
      tier * 0.03 +
      clogging * 0.1
  );
  // Undead realms: undead do not eat or excrete, so sewers are unnecessary and sanitation burden is absent.
  const sanitationBurden = isUndeadState ? 0 : baseSanitationBurden;

  const floodExposure = clamp01(
    geography.naturalFloodRisk * 0.65 + stormDeficit * 0.45 - stormwaterDrainageCapacity * 0.25
  );
  const muddiness = clamp01(stormDeficit * 0.55 + rainFactor * 0.25 + (geography.isWetland ? 0.2 : 0) - tier * 0.05);
  const baseOdor = clamp01(
    sanitationBurden * 0.45 +
      wasteDeficit * 0.25 +
      organic.organicStreetLoad * 0.25 +
      organic.scavengingRisk * 0.1 +
      clogging * 0.1 +
      // Modern Phase 5 (§8, §16): unaddressed sludge from biological treatment is a local nuisance
      // in its own right, not just a downstream-export penalty (§3.1's "sludge putrefaction, odor…").
      (wastewaterTreatmentTier >= 2 ? clamp01(sludgeBacklog) * 0.15 : 0)
  );
  // Undead realms: Lich and Skeletons emit no odor (0%), but Zombies create sewer-level putrid stench scaled by zombie share.
  const odor = isUndeadState ? clamp01(undeadZombieShare * 0.85) : baseOdor;

  return { sanitationBurden, floodExposure, muddiness, odor };
}

export type SanitationBurden = ReturnType<typeof computeStreetConditions>;

/** Whether the burg has enough safe water to drink. */
export function computeDrinkingWaterSecurity(
  args: UrbanWaterInputs,
  carried: CarriedWaterState,
  flows: WaterFlows,
  contamination: WaterContamination
) {
  const { geography } = args;
  const {
    drinkingTreatmentTier,
    sourceProtection,
    treatmentOperationsFunding,
    chemicalTestCoverage,
    coagulantStockCoverage,
    limeStockCoverage,
    chlorineStockCoverage,
    tier,
    dischargeRegulation,
    upstreamPollutionImport
  } = carried;
  const { maint, drinkingBase, hasUpstreamIntake, mixedLocal } = flows;
  const { wellHygiene, waterContamination } = contamination;
  const tierDrinkBonus = tierDrinkingHealthBonus({
    tier,
    localMixed: mixedLocal,
    dischargeRegulation,
    hasUpstreamIntake
  });
  // Modern Phase 2: same source-protection/filtration split as computeContamination() above — a
  // protected intake helps a little on its own, a funded Tier 1 filtration plant helps a lot more.
  // Modern Phase 4 (§8, §15): Tier 2/3 add further, gated bonuses — see the matching
  // waterContamination terms above for the same reasoning.
  const modernDrinkingBonus =
    sourceProtection * 0.05 +
    (drinkingTreatmentTier >= 1 ? 0.2 * clamp01(treatmentOperationsFunding) : 0) +
    (drinkingTreatmentTier >= 2
      ? 0.15 * clamp01(treatmentOperationsFunding) * clamp01(chemicalTestCoverage) * clamp01(coagulantStockCoverage)
      : 0) +
    // §17.2: same independent Lime top-up as the waterContamination term above.
    (drinkingTreatmentTier >= 2 ? 0.04 * clamp01(treatmentOperationsFunding) * clamp01(limeStockCoverage) : 0) +
    (drinkingTreatmentTier >= 3 ? 0.2 * clamp01(chlorineStockCoverage) * clamp01(treatmentOperationsFunding) : 0) +
    // §22: same free knowledge term as the waterContamination term above.
    wellHygiene * 0.1;
  const drinkingWaterSecurity = clamp01(
    (drinkingBase + tierDrinkBonus + modernDrinkingBonus) *
      maint *
      (1 - waterContamination * 0.55) *
      (geography.isDry && !geography.hasRiver ? 0.7 : 1) *
      (1 - upstreamPollutionImport * 0.25)
  );

  return drinkingWaterSecurity;
}
