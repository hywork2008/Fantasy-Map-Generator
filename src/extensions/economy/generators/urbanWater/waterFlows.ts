import { getWorldContext } from "@/extensions/economy/economyContext";
import {
  intakeMixingShare,
  irrigationPollutionPenalty,
  localMixedIntakeOutfall,
  metropolitanLoad,
  resolveOrganicPathways
} from "../urbanWaterInstitutions";
import {
  hasSeparateWastewaterRoute as computeSeparateWastewaterRoute,
  waterLiftingCapacityBonus
} from "../urbanWaterTech";
import { pigScavengingShare, workshopIntensity } from "./burgReadings";
import type { CarriedWaterState } from "./carriedState";
import { tierBaseCapacities } from "./civicWaterworks";
import { culturalHygieneProfile } from "./hygieneProfile";
import type { UrbanWaterInputs } from "./systemInputs";
import type { WaterConnections } from "./waterConnections";
import { clamp01 } from "./waterMath";

/** calibration TBD — contamination added in a town of 250,000 (docs/plan/epidemic-cholera-and-water-security.md §7). */
const METROPOLITAN_CONTAMINATION = 0.05;

/** Capacities against demands, organic waste pathways, and whether intake and outfall mix. */
export function computeWaterFlows(args: UrbanWaterInputs, carried: CarriedWaterState, links: WaterConnections) {
  const { burg, geography, people, cultureType } = args;
  const {
    hasMarket,
    tier,
    maintenanceCondition,
    clogging,
    connectionPermitCoverage,
    dischargeRegulation,
    upstreamPollutionImport,
    waterLifting,
    municipalSanitation,
    sanitaryEngineering
  } = carried;
  const { hasRegionalWaterConnection, hasRegionalRomanSewerOutfall, basinKind } = links;
  const base = tierBaseCapacities(tier);
  const maint = clamp01(maintenanceCondition);
  const lifting = waterLiftingCapacityBonus(waterLifting);
  const clearFactor = 1 - clamp01(clogging) * 0.65;

  const stormwaterDrainageCapacity = clamp01(
    base.stormwater * maint * clearFactor * (0.75 + geography.slopeAdvantage * 0.4)
  );
  // Connection permits + municipal sanitation raise effective wastewater handling.
  const permitBoost = 1 + connectionPermitCoverage * 0.12 + municipalSanitation * 0.08;
  const wastewaterCapacity = clamp01(base.wastewater * maint * clearFactor * permitBoost);
  const serviceWaterCapacity = clamp01(
    base.service *
      maint *
      (geography.hasRiver || geography.isCoastal || hasRegionalWaterConnection ? 1.1 : 0.85) *
      lifting.service
  );
  let irrigationCapacity = clamp01(base.irrigation * maint * geography.irrigationPotential * 1.2 * lifting.irrigation);
  const drinkingBase =
    base.drinking *
    (geography.hasRiver || geography.isCoastal || hasRegionalWaterConnection ? 1.05 : geography.isDry ? 0.75 : 0.95) *
    lifting.drinking;

  const popFactor = clamp01(people / 12000);
  const rainFactor = clamp01(geography.precipitation / 90);
  const workshops = workshopIntensity(burg);
  // Ports concentrate baths, crews, and craft wastewater.
  const portLoad = burg.port ? 0.1 : 0;
  const stormwaterDemand = clamp01(0.15 + popFactor * 0.45 + rainFactor * 0.35 + geography.naturalFloodRisk * 0.25);
  const wastewaterDemand = clamp01(0.12 + popFactor * 0.55 + workshops * 0.3 + (hasMarket ? 0.08 : 0) + portLoad);

  const stormDeficit = Math.max(0, stormwaterDemand - stormwaterDrainageCapacity);
  const wasteDeficit = Math.max(0, wastewaterDemand - wastewaterCapacity);

  const profile = culturalHygieneProfile(cultureType);
  const pigs = pigScavengingShare(burg);
  const ambientTemperature =
    args.ambientTemperature ??
    (() => {
      const packCells = getWorldContext().pack?.cells;
      const gridCell = packCells?.g?.[burg.cell] ?? burg.cell;
      return getWorldContext().grid?.cells?.temp?.[gridCell] ?? 12;
    })();

  const organic = resolveOrganicPathways({
    profile,
    people,
    ambientTemperature,
    tier,
    isCapital: Boolean(burg.capital),
    isPort: Boolean(burg.port),
    pigScavenging: pigs,
    connectionPermitCoverage,
    irrigationCapacity
  });

  // Night-soil / compost return slightly supports near-burg irrigation utility.
  irrigationCapacity = clamp01(irrigationCapacity * (1 + organic.fertilizerReturn * 0.12));
  irrigationCapacity = irrigationPollutionPenalty(upstreamPollutionImport, irrigationCapacity);

  // A closed-basin river is not a valid outfall (docs/plan/modern-urban-water-treatment-and-
  // governance.md §2.2) — only credit the river clause once basinKind confirms it reaches the sea.
  // Direct coastal discharge and an inherited Roman outfall (which independently avoids closed
  // rivers — see waterConnections.ts) still count regardless of the river's basin.
  const hasDownstreamOutfall =
    (geography.hasRiver && basinKind === "openBasin") || geography.isCoastal || hasRegionalRomanSewerOutfall;
  const hasUpstreamIntake = (geography.hasRiver && !geography.isWetland) || hasRegionalWaterConnection;
  const hasSeparateWastewaterRoute = computeSeparateWastewaterRoute({ tier, sanitaryEngineering });
  const mixedLocal = localMixedIntakeOutfall({
    hasRiver: geography.hasRiver,
    hasSeparateWastewaterRoute,
    dischargeRegulation
  });

  const mixingShare = intakeMixingShare({
    hasRiver: geography.hasRiver,
    hasSeparateWastewaterRoute,
    dischargeRegulation,
    people
  });
  const mixedUsePenalty =
    mixingShare * (0.18 + organic.waterDischargeShare * 0.28 * (1 - dischargeRegulation * 0.7)) +
    (1 - mixingShare) * organic.waterDischargeShare * 0.05 * (1 - sanitaryEngineering * 0.5);
  // Cesspits and dumping of a great town, beyond the waste demand that is full at 12,000 people.
  const crowdingContamination = hasSeparateWastewaterRoute
    ? 0
    : metropolitanLoad(people) * METROPOLITAN_CONTAMINATION * (1 - sanitaryEngineering);

  return {
    maint,
    stormwaterDrainageCapacity,
    wastewaterCapacity,
    serviceWaterCapacity,
    irrigationCapacity,
    drinkingBase,
    popFactor,
    rainFactor,
    workshops,
    portLoad,
    stormwaterDemand,
    wastewaterDemand,
    stormDeficit,
    wasteDeficit,
    organic,
    hasDownstreamOutfall,
    hasUpstreamIntake,
    hasSeparateWastewaterRoute,
    mixedLocal,
    mixingShare,
    mixedUsePenalty,
    crowdingContamination
  };
}

export type WaterFlows = ReturnType<typeof computeWaterFlows>;
