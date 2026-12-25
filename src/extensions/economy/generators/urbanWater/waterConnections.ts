import { getWorldContext } from "@/extensions/economy/economyContext";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { electricityCoverageForMarket } from "../chemMedCommon";
import { hasSameLandSewerOutfall } from "../urbanSewerage";
import { isSeasonalColdBurg, resolveBurgBasinKind, resolveBurgEffluentDestination } from "../urbanWaterClimate";
import { hasSameLandGravityWaterSource } from "../urbanWaterSupply";
import type { CarriedWaterState } from "./carriedState";
import type { UrbanWaterInputs } from "./systemInputs";

/**
 * §3.15 (docs/plan/electric-power-and-telegraph.md): minimum Market.electricityStock coverage for
 * an electricWaterPumps-adopted State's Burg to count as having a real electric well pump, not
 * just a technology flag — same order as SOURCE_PROTECTION_MIN_FOR_FILTRATION (0.6) in
 * urbanWaterModernTreatment.ts, a real-majority-of-the-time bar rather than a token nonzero value.
 */
export const ELECTRIC_PUMP_MIN_COVERAGE = 0.5;

/** Where the water comes from and where it can go: imported water, pumps, inherited sewers, river basin. */
export function resolveWaterConnections(args: UrbanWaterInputs, carried: CarriedWaterState) {
  const { burg, geography } = args;
  const { hasInheritedRomanWaterworks, hasInheritedRomanSewer } = carried;
  const hasRegionalRomanWaterConnection =
    hasInheritedRomanWaterworks && hasSameLandGravityWaterSource(burg, getWorldContext().pack.cells);
  // Read once, shared by hasElectricPumpAccess below and the Tier 3 activated-sludge blower factor
  // in waterQuality.ts (used to be computed independently in each spot; both read the same Market fact).
  const electricityCoverage = electricityCoverageForMarket(burg.market ?? 0);
  // docs/plan/electric-power-and-telegraph.md §3.15: once a State's electricWaterPumps technology
  // is adopted AND this Burg's own Market has real, sustained Market.electricityStock coverage
  // (not the tech flag alone — same "real coverage, not tech flag" principle as every other
  // electricity-gated term of the water system), an electric well pump gives a river-less Burg a genuine
  // local water source it could otherwise never earn, no matter how long it waited.
  const hasElectricPumpAccess =
    isTechnologyStageAtLeast(getTechnologyStage("electricWaterPumps", burg.state ?? 0), "adopted") &&
    electricityCoverage >= ELECTRIC_PUMP_MIN_COVERAGE;
  // Phase 3: an ordinary (non-Giant) burg gets the same kind of imported-water credit once its
  // RegionalWaterScheme reaches "operating" (regionalWaterAuthority.ts), and now also once it has
  // a working electric pump — all three are deliberately ORed into one slot below rather than kept
  // as parallel branches, since all represent the same underlying fact ("this burg's water didn't
  // depend on a natural river/coastal source to exist").
  const hasRegionalWaterConnection =
    hasRegionalRomanWaterConnection || Boolean(args.hasRegionalSchemeConnection) || hasElectricPumpAccess;
  // `hasSameLandSewerOutfall` now avoids closed-basin rivers unconditionally (urbanSewerage.ts,
  // 2026-08-23 — it used to require a seasonalColdBurgIds gate), so no climate filter is needed here.
  const hasRegionalRomanSewerOutfall =
    hasInheritedRomanSewer &&
    hasSameLandSewerOutfall(burg, getWorldContext().pack.cells, getWorldContext().pack.rivers, {
      features: getWorldContext().pack.features
    });

  const thermalRegime: "temperate" | "seasonalCold" = isSeasonalColdBurg(getWorldContext(), burg)
    ? "seasonalCold"
    : "temperate";
  // Every burg's own geographic fact (docs/plan/modern-urban-water-treatment-and-governance.md
  // §2.2), not just Giant/seasonal-cold ones — see resolveBurgBasinKind()'s doc comment.
  const basinKind = resolveBurgBasinKind({
    cellId: burg.cell,
    cells: getWorldContext().pack.cells,
    rivers: getWorldContext().pack.rivers,
    features: getWorldContext().pack.features
  });
  const effluentDestination = resolveBurgEffluentDestination({
    hasRiver: geography.hasRiver,
    isCoastal: geography.isCoastal,
    basinKind
  });

  return {
    electricityCoverage,
    hasRegionalWaterConnection,
    hasRegionalRomanSewerOutfall,
    thermalRegime,
    basinKind,
    effluentDestination
  };
}

export type WaterConnections = ReturnType<typeof resolveWaterConnections>;
